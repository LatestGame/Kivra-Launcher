'use strict';
// Скины: личная библиотека PNG-файлов + применение скина к выбранному аккаунту через сервис Minecraft.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const store = require('./store');
const http = require('./http');
const auth = require('./auth');

const PROFILE_URL = 'https://api.minecraftservices.com/minecraft/profile';
const SKIN_URL = PROFILE_URL + '/skins';
const CAPE_URL = PROFILE_URL + '/capes/active';
const MAX_SKIN_BYTES = 200 * 1024;
const MAX_SKINS = 200;
const VARIANTS = ['classic', 'slim'];
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const dir = () => P.ensure(path.join(P.get().base, 'skins'));
const indexFile = () => path.join(dir(), 'skins.json');
const readIndex = () => {
  const a = store.readJson(indexFile(), []);
  return Array.isArray(a) ? a.filter((x) => x && /^[a-f0-9]{12}$/.test(x.id)) : [];
};
const writeIndex = (list) => store.writeJson(indexFile(), list);
const fileOf = (id) => path.join(dir(), id + '.png');

/** Проверяет, что это PNG 64×64 или 64×32 (формат скина Minecraft). */
function validatePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG) || buf.toString('latin1', 12, 16) !== 'IHDR') {
    throw new Error('Это не PNG-файл');
  }
  if (buf.length > MAX_SKIN_BYTES) throw new Error('Файл слишком большой для скина');
  const w = buf.readUInt32BE(16);
  const hgt = buf.readUInt32BE(20);
  if (w !== 64 || (hgt !== 64 && hgt !== 32)) throw new Error(`Скин должен быть 64×64 (или 64×32), а не ${w}×${hgt}`);
  return { width: w, height: hgt };
}

const cleanName = (n, fallback) => String(n || fallback || 'Скин').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Скин';
const cleanVariant = (v) => (VARIANTS.includes(v) ? v : 'classic');

function list() {
  return readIndex().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

function addBuffer(buf, name, variant) {
  validatePng(buf);
  const idx = readIndex();
  if (idx.length >= MAX_SKINS) throw new Error('В библиотеке слишком много скинов');
  const id = crypto.randomBytes(6).toString('hex');
  fs.writeFileSync(fileOf(id), buf);
  const item = { id, name: cleanName(name), variant: cleanVariant(variant), addedAt: Date.now() };
  idx.push(item);
  writeIndex(idx);
  return item;
}

/** Импорт нескольких PNG; ошибка одного файла не мешает остальным. */
function importPaths(paths) {
  const out = [];
  for (const p of paths.slice(0, 50)) {
    const name = path.basename(String(p), path.extname(String(p)));
    try {
      if (!/\.png$/i.test(String(p))) throw new Error('Нужен файл .png');
      out.push({ name, skin: addBuffer(fs.readFileSync(p), name) });
    } catch (e) {
      out.push({ name, error: e.message });
    }
  }
  return out;
}

function find(id) {
  const item = readIndex().find((x) => x.id === String(id));
  if (!item) throw new Error('Скин не найден');
  return item;
}

function image(id) {
  const item = find(id);
  return 'data:image/png;base64,' + fs.readFileSync(fileOf(item.id)).toString('base64');
}

function update(id, patch) {
  const idx = readIndex();
  const item = idx.find((x) => x.id === String(id));
  if (!item) throw new Error('Скин не найден');
  if (typeof patch.name === 'string') item.name = cleanName(patch.name, item.name);
  if (patch.variant !== undefined) item.variant = cleanVariant(patch.variant);
  writeIndex(idx);
  return item;
}

function remove(id) {
  const item = find(id);
  fs.rmSync(fileOf(item.id), { force: true });
  writeIndex(readIndex().filter((x) => x.id !== item.id));
}

async function token(deps, opts) {
  const acc = store.selectedAccountRaw();
  if (!acc) throw new Error('Сначала войдите в аккаунт Microsoft (раздел «Аккаунты»)');
  if (acc.type !== 'msa') throw new Error('Скины и плащи меняются только у аккаунта Microsoft — выберите его в разделе «Аккаунты»');
  const authRes = await deps.launchAuth(acc, opts ? { forApi: true, ...opts } : { forApi: true });
  return authRes.token;
}

const isAuthErr = (e) => !!(e && (e.status === 401 || /\bHTTP 401\b/.test(String(e.message || ''))));

async function withMsaToken(deps, fn) {
  const first = await token(deps);
  try {
    return await fn(first);
  } catch (e) {
    if (!isAuthErr(e)) throw e;
    const fresh = await token(deps, { forceRefresh: true }).catch(() => '');
    if (!fresh || fresh === first) throw e;
    return fn(fresh);
  }
}

const defaultDeps = { launchAuth: auth.launchAuth, request: http.request, getJson: http.getJson };

// Кэш текущего скина: повторные открытия вкладки не ходят в сеть (5 минут или до смены скина).
const CUR_TTL = 5 * 60 * 1000;
let curCache = null; // { accId, at, value }

/** Текущий скин выбранного аккаунта (из кэша, если свежий). force — запросить заново. */
async function current(deps = defaultDeps, { force = false } = {}) {
  const acc = store.selectedAccountRaw();
  if (!force && acc && curCache && curCache.accId === acc.id && Date.now() - curCache.at < CUR_TTL) return curCache.value;
  const value = await fetchCurrent(deps, { force });
  curCache = acc ? { accId: acc.id, at: Date.now(), value } : null;
  return value;
}

const ALLOWED_TEX_HOST = /(^|\.)(minecraft\.net|ely\.by)$/;
const ELY_PROFILE_URL = 'https://skinsystem.ely.by/profile/';
const elyProfCache = new Map(); // lowerName -> { at, value }

/** Скачивает текстуру с серверов Mojang или Ely.by (http поднимаем до https; чужие адреса запрещены) и отдаёт data-URL. */
async function texture(url, deps = defaultDeps, check = validatePng) {
  const u = new URL(url);
  // Mojang и Ely.by часто отдают адрес текстуры с http:// — тот же сервер по https работает, поэтому поднимаем протокол сами.
  if (u.protocol === 'http:' && ALLOWED_TEX_HOST.test(u.hostname)) u.protocol = 'https:';
  if (u.protocol !== 'https:' || !ALLOWED_TEX_HOST.test(u.hostname)) throw new Error('Неожиданный адрес скина');
  const res = await deps.request(u.toString());
  if (!res.ok) throw new Error('Не удалось скачать текстуру: HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (check) check(buf);
  return 'data:image/png;base64,' + buf.toString('base64');
}

function validateCape(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('Это не PNG-файл');
  if (buf.length > 1024 * 1024) throw new Error('Слишком большой файл плаща');
}

/** Скин и плащ игрока из публичной системы Ely.by по нику. */
async function skinOfEly(name, deps = defaultDeps, { force = false } = {}) {
  const n = String(name || '').trim();
  if (!n) return null;
  const key = n.toLowerCase();
  if (!force) {
    const c = elyProfCache.get(key);
    if (c && Date.now() - c.at < CUR_TTL) return c.value;
  }
  let prof;
  try {
    prof = await deps.getJson(ELY_PROFILE_URL + encodeURIComponent(n));
  } catch (e) {
    if (e && e.status === 404) prof = null;
    else throw e;
  }
  if (!prof || !Array.isArray(prof.properties)) {
    const empty = { id: null, name: n, variant: 'classic', image: null, cape: null, capes: [], accountSkins: [], ely: true };
    elyProfCache.set(key, { at: Date.now(), value: empty });
    return empty;
  }
  const prop = prof.properties.find((p) => p && p.name === 'textures');
  let tex = {};
  if (prop && prop.value) {
    try {
      tex = JSON.parse(Buffer.from(String(prop.value), 'base64').toString('utf8')).textures || {};
    } catch { tex = {}; }
  }
  const skinObj = tex.SKIN && tex.SKIN.url ? tex.SKIN : null;
  const capeObj = tex.CAPE && tex.CAPE.url ? tex.CAPE : null;
  const variant = skinObj && skinObj.metadata && skinObj.metadata.model === 'slim' ? 'slim' : 'classic';
  const [image, cape] = await Promise.all([
    skinObj ? texture(skinObj.url, deps, validatePng).catch(() => null) : null,
    capeObj ? texture(capeObj.url, deps, validateCape).catch(() => null) : null,
  ]);
  const value = {
    id: prof.id || null,
    name: prof.name || n,
    variant,
    image,
    cape,
    url: skinObj ? skinObj.url : null,
    capes: cape ? [{ id: 'ely_cape', alias: 'Ely.by', image: cape, active: true }] : [],
    accountSkins: image ? [{ id: 'ely_cur', variant, image, active: true }] : [],
    ely: true,
  };
  elyProfCache.set(key, { at: Date.now(), value });
  return value;
}

async function fetchCurrent(deps, { force = false } = {}) {
  const acc = store.selectedAccountRaw();
  if (acc && (acc.type === 'ely' || acc.type === 'offline')) {
    if (acc.skinId) {
      try {
        const img = image(acc.skinId);
        const v = cleanVariant(acc.skinVariant || (readIndex().find((x) => x.id === acc.skinId) || {}).variant);
        return {
          id: acc.uuid,
          name: acc.name,
          variant: v,
          image: img,
          capes: [],
          accountSkins: [{ id: acc.skinId, variant: v, image: img, active: true }],
          ely: acc.type === 'ely',
          offline: acc.type === 'offline',
          localSkin: true,
        };
      } catch { /* скин удалён из библиотеки — пробуем Ely.by */ }
    }
    const r = await skinOfEly(acc.name, deps, { force });
    return {
      id: acc.uuid,
      name: acc.name,
      variant: (r && r.variant) || 'classic',
      image: (r && r.image) || null,
      capes: (r && r.capes) || [],
      accountSkins: (r && r.accountSkins) || [],
      ely: acc.type === 'ely',
      offline: acc.type === 'offline',
    };
  }
  let prof;
  try {
    prof = await withMsaToken(deps, (t) => deps.getJson(PROFILE_URL, { Authorization: 'Bearer ' + t }));
  } catch (e) {
    // Если токен истёк/отозван или включён офлайн-режим, показываем скин из публичного профиля Mojang без токена
    if (acc && acc.type === 'msa' && acc.uuid && (isAuthErr(e) || (e && e.status === 403) || /офлайн-режим|истекла/i.test(String(e && e.message)))) {
      const pub = await skinOfUuid(acc.uuid, deps).catch(() => null);
      if (pub) {
        return {
          name: acc.name,
          variant: pub.variant || 'classic',
          image: pub.image || null,
          capes: [],
          accountSkins: pub.image ? [{ id: 'cur', active: true, variant: pub.variant || 'classic', image: pub.image }] : [],
          offline: e.message,
        };
      }
    }
    throw e;
  }
  const skin = (prof.skins || []).find((s) => s.state === 'ACTIVE') || (prof.skins || [])[0] || null;
  // плащи аккаунта (у кого есть): картинки качаем параллельно, сбой одной не мешает остальным
  const capes = await Promise.all((prof.capes || []).filter((c) => c && /^[\w-]{1,64}$/.test(String(c.id))).slice(0, 40).map(async (c) => ({
    id: String(c.id),
    alias: String(c.alias || 'Плащ').slice(0, 40),
    active: c.state === 'ACTIVE',
    image: c.url ? await texture(c.url, deps, validateCape).catch(() => null) : null,
  })));
  // все скины, которые Mojang хранит на аккаунте (обычно только активный)
  const texs = new Map(); // одна текстура — один запрос
  const skinTex = (url) => { if (!texs.has(url)) texs.set(url, texture(url, deps, validatePng)); return texs.get(url); };
  const accountSkins = (await Promise.all((prof.skins || []).slice(0, 20).map(async (sk) => ({
    id: String(sk.id || ''),
    active: sk.state === 'ACTIVE',
    variant: sk.variant === 'SLIM' ? 'slim' : 'classic',
    image: sk.url ? await skinTex(sk.url).catch(() => null) : null,
  })))).filter((x) => x.image);
  const out = { name: prof.name, variant: 'classic', image: null, capes, accountSkins };
  if (!skin || !skin.url) return out;
  out.variant = skin.variant === 'SLIM' ? 'slim' : 'classic';
  out.image = await skinTex(skin.url);
  return out;
}

// Скин любого лицензионного игрока по UUID — публичный сервис Mojang, без токена.
const SESSION_URL = 'https://sessionserver.mojang.com/session/minecraft/profile/';
const profCache = new Map(); // uuid -> { at, value }
async function skinOfUuid(uuid, deps = defaultDeps) {
  const id = String(uuid || '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('Некорректный UUID');
  const c = profCache.get(id);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.value;
  const prof = await deps.getJson(SESSION_URL + id);
  let value = { image: null, variant: 'classic', cape: null };
  const prop = (prof.properties || []).find((p) => p && p.name === 'textures');
  if (prop) {
    const tex = JSON.parse(Buffer.from(String(prop.value), 'base64').toString('utf8')).textures || {};
    if (tex.SKIN && tex.SKIN.url) {
      value.image = await texture(tex.SKIN.url, deps, validatePng);
      value.variant = tex.SKIN.metadata && tex.SKIN.metadata.model === 'slim' ? 'slim' : 'classic';
    }
    if (tex.CAPE && tex.CAPE.url) value.cape = await texture(tex.CAPE.url, deps, validateCape).catch(() => null);
  }
  profCache.set(id, { at: Date.now(), value });
  return value;
}

/** Скин аккаунта из списка «Аккаунты» (Microsoft или Ely.by / офлайн-ник на Ely.by). */
async function ofAccount(accId, deps = defaultDeps) {
  const acc = store.getAccountRaw(String(accId));
  if (!acc) throw new Error('Аккаунт не найден');
  if (acc.type === 'ely' || acc.type === 'offline') {
    if (acc.skinId) {
      try {
        return {
          image: image(acc.skinId),
          variant: cleanVariant(acc.skinVariant || (readIndex().find((x) => x.id === acc.skinId) || {}).variant),
          cape: null,
        };
      } catch {}
    }
    const ely = await skinOfEly(acc.name, deps).catch(() => null);
    return ely ? { image: ely.image, variant: ely.variant, cape: ely.cape } : { image: null, variant: 'classic', cape: null };
  }
  if (acc.type !== 'msa') return { image: null, variant: 'classic', cape: null };
  return skinOfUuid(acc.uuid, deps);
}

/** Надевает плащ (id) или снимает его (null). */
async function setCape(capeId, deps = defaultDeps) {
  if (capeId && !/^[\w-]{1,64}$/.test(String(capeId))) throw new Error('Некорректный плащ');
  const res = await withMsaToken(deps, async (t) => {
    const r = capeId
      ? await deps.request(CAPE_URL, { method: 'PUT', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ capeId: String(capeId) }) })
      : await deps.request(CAPE_URL, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401) { const err = new Error('Сессия Microsoft истекла — войдите в аккаунт заново в разделе «Аккаунты» (HTTP 401)'); err.status = 401; throw err; }
    return r;
  });
  if (!res.ok) throw new Error(capeId ? `Не удалось надеть плащ (HTTP ${res.status})` : `Не удалось снять плащ (HTTP ${res.status})`);
  curCache = null;
  return true;
}

// ---------- гардероб из других лаунчеров ----------
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const importedFile = () => path.join(dir(), 'imported.json');

function launcherSkinSources() {
  const os = require('os');
  const home = os.homedir();
  const win = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const data = win ? appData : mac ? path.join(home, 'Library', 'Application Support') : path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'));
  const mc = win ? path.join(appData, '.minecraft') : path.join(home, mac ? 'Library/Application Support/minecraft' : '.minecraft');
  const modrinthDirs = win ? [path.join(appData, 'ModrinthApp'), path.join(appData, 'com.modrinth.theseus')]
    : mac ? [path.join(data, 'ModrinthApp'), path.join(data, 'com.modrinth.theseus')]
      : [path.join(data, 'ModrinthApp'), path.join(data, 'com.modrinth.theseus'), path.join(home, '.config', 'ModrinthApp')];
  return [
    { name: 'Minecraft Launcher', kind: 'json', file: path.join(mc, 'launcher_custom_skins.json') },
    { name: 'TLauncher', kind: 'json', file: path.join(mc, 'tlauncher_custom_skins.json') },
    ...modrinthDirs.map((d) => ({ name: 'Modrinth App', kind: 'sqlite', file: path.join(d, 'app.db') })),
    { name: 'Prism Launcher', kind: 'folder', dir: path.join(data, 'PrismLauncher', 'skins') },
  ];
}

/** Скины из файла гардероба официального лаунчера / TLauncher. */
function fromJson(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Object.values((data && data.customSkins) || {}).slice(0, MAX_SKINS).map((e) => {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String((e && e.skinImage) || ''));
    if (!m) return null;
    return { buf: Buffer.from(m[1], 'base64'), name: e.name, slim: e.slim === true || String(e.slim).toLowerCase() === 'true' };
  }).filter(Boolean);
}

const isSkinPng = (b) => { try { validatePng(b); return true; } catch { return false; } };

/** Скины из базы Modrinth App: таблицы со «skin» в имени, PNG-текстуры и вариант (SLIM/CLASSIC) по ключу. */
function fromSqlite(file) {
  const sq = require('./sqlite-read');
  const db = sq.open(file);
  const tabs = sq.tables(db).filter((t) => t.type === 'table' && /skin/i.test(t.name));
  const found = [];
  const variants = new Map(); // ключ текстуры -> slim?
  for (const t of tabs) {
    for (const { values } of sq.rows(db, t.root, 5000)) {
      const texts = values.filter((v) => typeof v === 'string');
      const v = texts.find((x) => /^(slim|classic|wide)$/i.test(x));
      for (const val of values) {
        if (Buffer.isBuffer(val) && isSkinPng(val)) found.push({ buf: val, keys: texts, slim: v ? /slim/i.test(v) : null });
      }
      if (v) for (const x of texts) if (x !== v) variants.set(x, /slim/i.test(v));
    }
  }
  return found.map((f) => {
    let slim = f.slim;
    if (slim == null) for (const k of f.keys) if (variants.has(k)) { slim = variants.get(k); break; }
    return { buf: f.buf, name: null, slim: !!slim };
  });
}

/** PNG-скины из папки (например, менеджер скинов Prism Launcher). */
function fromFolder(dir) {
  return fs.readdirSync(dir).filter((f) => /\.png$/i.test(f)).slice(0, MAX_SKINS).map((f) => {
    const full = path.join(dir, f);
    if (fs.statSync(full).size > MAX_SKIN_BYTES) return null;
    let slim = false;
    try { // рядом может лежать .json с вариантом
      const meta = JSON.parse(fs.readFileSync(full.replace(/\.png$/i, '.json'), 'utf8'));
      slim = /slim/i.test(String(meta.variant || meta.model || ''));
    } catch {}
    return { buf: fs.readFileSync(full), name: path.basename(f, path.extname(f)), slim };
  }).filter(Boolean);
}

/**
 * Подтягивает скины из гардероба других лаунчеров (Minecraft Launcher, TLauncher, Modrinth App, Prism Launcher).
 * Каждый скин импортируется один раз: удалённый из библиотеки не вернётся сам.
 */
function importFromLaunchers(sources = launcherSkinSources()) {
  const seen = new Set(store.readJson(importedFile(), []));
  const have = new Set();
  for (const it of readIndex()) {
    try { have.add(sha1(fs.readFileSync(fileOf(it.id)))); } catch {}
  }
  const added = [];
  const from = [];
  for (const src of sources) {
    let list;
    try {
      const kind = src.kind || 'json';
      if (kind === 'folder') { if (!fs.existsSync(src.dir)) continue; list = fromFolder(src.dir); }
      else {
        if (!fs.existsSync(src.file)) continue;
        list = kind === 'sqlite' ? fromSqlite(src.file) : fromJson(src.file);
      }
    } catch {
      continue; // файл занят или в другом формате — пропускаем этот лаунчер
    }
    let n = 0;
    for (const e of list) {
      const h = sha1(e.buf);
      if (seen.has(h) || have.has(h)) { seen.add(h); continue; }
      try {
        added.push(addBuffer(e.buf, e.name || `${src.name} ${++n}`, e.slim ? 'slim' : 'classic'));
        have.add(h);
        if (!from.includes(src.name)) from.push(src.name);
      } catch {
        /* битый или не тот размер — пропускаем */
      }
      seen.add(h);
    }
  }
  store.writeJson(importedFile(), [...seen].slice(-2000));
  return { added: added.length, skins: added, from };
}

/** Применяет скин из библиотеки к выбранному аккаунту. */
async function apply(id, variant, deps = defaultDeps) {
  const item = find(id);
  const v = cleanVariant(variant || item.variant);
  const acc = store.selectedAccountRaw();
  if (acc && (acc.type === 'offline' || acc.type === 'ely')) {
    store.saveAccountRaw({ ...acc, skinId: item.id, skinVariant: v });
    const idx = readIndex();
    const hit = idx.find((x) => x.id === item.id);
    if (hit && hit.variant !== v) {
      hit.variant = v;
      writeIndex(idx);
    }
    curCache = null;
    return { ...item, variant: v, appliedLocally: true };
  }
  const pngBytes = fs.readFileSync(fileOf(item.id));
  const res = await withMsaToken(deps, async (t) => {
    const fd = new FormData();
    fd.append('variant', v);
    fd.append('file', new Blob([pngBytes], { type: 'image/png' }), 'skin.png');
    const r = await deps.request(SKIN_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + t }, body: fd });
    if (r.status === 401) { const err = new Error('Сессия Microsoft истекла — войдите в аккаунт заново в разделе «Аккаунты» (HTTP 401)'); err.status = 401; throw err; }
    return r;
  });
  if (!res.ok) {
    let msg = '';
    try {
      msg = (await res.json()).errorMessage || '';
    } catch {
      /* не JSON */
    }
    throw new Error(`Не удалось сменить скин (HTTP ${res.status}). ${msg}`.trim());
  }
  curCache = null; // скин сменился — при следующем показе возьмём новый
  return { ...item, variant: v };
}

/** Добавляет скин из data-URL (например, скин с аккаунта) в библиотеку. */
function addImage(dataUrl, name, variant) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Это не PNG-файл');
  const buf = Buffer.from(m[1], 'base64');
  const h = sha1(buf);
  const dup = readIndex().find((it) => { try { return sha1(fs.readFileSync(fileOf(it.id))) === h; } catch { return false; } });
  if (dup) return dup;
  return addBuffer(buf, name, variant);
}

/** Сохраняет текущий скин аккаунта в библиотеку. */
async function saveCurrent(deps = defaultDeps) {
  const cur = await current(deps);
  if (!cur.image) throw new Error('У аккаунта нет скина');
  return addBuffer(Buffer.from(cur.image.split(',')[1], 'base64'), cur.name || 'Мой скин', cur.variant);
}

const SKIN_PACK_FILE = 'KivraCustomSkin.zip';
const SKIN_PACK_ENTRY = 'file/' + SKIN_PACK_FILE;
const DEFAULT_SKIN_NAMES = ['alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'steve', 'sunny', 'zuri'];

const crc32Table = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crc32Table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoredZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data || ''), 'utf8');
    const crc = crc32(data);
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(0, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(data.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(name.length, 26);
    locals.push(lfh, name, data);

    const cdfh = Buffer.alloc(46);
    cdfh.writeUInt32LE(0x02014b50, 0);
    cdfh.writeUInt16LE(20, 4);
    cdfh.writeUInt16LE(20, 6);
    cdfh.writeUInt16LE(0x0800, 8);
    cdfh.writeUInt16LE(0, 10);
    cdfh.writeUInt32LE(crc, 16);
    cdfh.writeUInt32LE(data.length, 20);
    cdfh.writeUInt32LE(data.length, 24);
    cdfh.writeUInt16LE(name.length, 28);
    cdfh.writeUInt32LE(offset, 42);
    centrals.push(cdfh, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function packFormatFor(mcVersion) {
  const m = /^1\.(\d+)/.exec(String(mcVersion || ''));
  const minor = m ? Number(m[1]) : 21;
  if (minor >= 21) return 34;
  if (minor === 20) return 15;
  if (minor === 19) return 12;
  if (minor === 18) return 8;
  if (minor === 17) return 7;
  if (minor >= 15) return 5;
  if (minor >= 13) return 4;
  if (minor >= 11) return 3;
  if (minor >= 9) return 2;
  return 1;
}

function updateOptionsResourcePacks(optionsFile, enable) {
  const exists = fs.existsSync(optionsFile);
  if (!exists && !enable) return;
  const rawText = exists ? fs.readFileSync(optionsFile, 'utf8') : '';
  const lines = rawText ? rawText.split(/\r?\n/) : [];
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('resourcePacks:')) continue;
    found = true;
    const rawVal = lines[i].slice('resourcePacks:'.length).trim();
    let list;
    try { list = JSON.parse(rawVal); } catch { list = ['vanilla']; }
    if (!Array.isArray(list)) list = ['vanilla'];
    list = list.filter((x) => x !== SKIN_PACK_ENTRY);
    if (enable) list.push(SKIN_PACK_ENTRY);
    lines[i] = 'resourcePacks:' + JSON.stringify(list);
    break;
  }
  if (!found && enable) {
    lines.push('resourcePacks:' + JSON.stringify(['vanilla', SKIN_PACK_ENTRY]));
  }
  const out = lines.filter((l, idx, arr) => !(idx === arr.length - 1 && l === '')).join('\n') + '\n';
  fs.writeFileSync(optionsFile, out, 'utf8');
}

/**
 * Записывает (или убирает) локальный ресурспак KivraCustomSkin.zip для офлайн/локальных скинов,
 * чтобы в игре отображался выбранный/нарисованный скин вместо стандартного Стива.
 */
function applyOfflineResourcePack(gameDir, mcVersion, acc) {
  const rpDir = path.join(gameDir, 'resourcepacks');
  const zipPath = path.join(rpDir, SKIN_PACK_FILE);
  const optionsPath = path.join(gameDir, 'options.txt');
  const skinId = acc && acc.skinId && /^[a-f0-9]{12}$/.test(String(acc.skinId)) ? String(acc.skinId) : null;
  const skinFile = skinId ? fileOf(skinId) : null;
  if (!skinFile || !fs.existsSync(skinFile)) {
    try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch {}
    try { updateOptionsResourcePacks(optionsPath, false); } catch {}
    return { active: false };
  }
  const pngBytes = fs.readFileSync(skinFile);
  const mcmeta = Buffer.from(JSON.stringify({
    pack: {
      pack_format: packFormatFor(mcVersion),
      supported_formats: { min_inclusive: 1, max_inclusive: 99 },
      description: 'Kivra Custom Skin',
    },
  }, null, 2), 'utf8');
  const paths = [
    'assets/minecraft/textures/entity/steve.png',
    'assets/minecraft/textures/entity/alex.png',
    ...DEFAULT_SKIN_NAMES.map((n) => `assets/minecraft/textures/entity/player/wide/${n}.png`),
    ...DEFAULT_SKIN_NAMES.map((n) => `assets/minecraft/textures/entity/player/slim/${n}.png`),
  ];
  const entries = [
    { name: 'pack.mcmeta', data: mcmeta },
    { name: 'pack.png', data: pngBytes },
    ...paths.map((name) => ({ name, data: pngBytes })),
  ];
  P.ensure(rpDir);
  fs.writeFileSync(zipPath, buildStoredZip(entries));
  updateOptionsResourcePacks(optionsPath, true);
  return { active: true, zipPath };
}

module.exports = { skinOfUuid, skinOfEly, texture, ofAccount, addImage, validatePng, list, importPaths, image, update, remove, current, apply, saveCurrent, addBuffer, setCape, importFromLaunchers, launcherSkinSources, applyOfflineResourcePack };
