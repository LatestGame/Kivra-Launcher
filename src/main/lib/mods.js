'use strict';
// Моды, ресурспаки и шейдеры: поиск, установка (с обязательными зависимостями), выбор версии,
// обновление, включение/выключение и удаление.
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const P = require('./paths');
const store = require('./store');
const { download, pMap } = require('./http');
const modrinth = require('./providers/modrinth');
const curseforge = require('./providers/curseforge');

const TYPES = {
  mod: { folder: 'mods', ext: /\.jar$/i, listRe: /\.jar(\.disabled)?$/i },
  resourcepack: { folder: 'resourcepacks', ext: /\.zip$/i, listRe: /\.zip(\.disabled)?$/i },
  shader: { folder: 'shaderpacks', ext: /\.zip$/i, listRe: /\.zip(\.disabled)?$/i, dirs: true }, // шейдеры бывают и папками
};

const defaultDeps = {
  providerFor(source) {
    if (source === 'modrinth') return modrinth;
    if (source === 'curseforge') return curseforge.create(store.getSecrets().curseforgeKey);
    throw new Error('Неизвестный источник: ' + source);
  },
  download,
};

function typeInfo(type = 'mod') {
  const t = TYPES[type];
  if (!t) throw new Error('Неизвестный тип контента: ' + type);
  return t;
}

const contentDir = (id, type) => P.ensure(path.join(P.gameDir(id), typeInfo(type).folder));
const metaFile = (id) => path.join(P.instanceDir(id), 'mods.json');
const metaCache = new Map(); // file -> { mtimeMs, data }
const dirSizeCache = new Map(); // dir -> { mtimeMs, size }

const readMeta = (id) => {
  const file = metaFile(id);
  try {
    const st = fs.statSync(file);
    const hit = metaCache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs) return { ...hit.data };
    const data = store.readJson(file, {});
    metaCache.set(file, { mtimeMs: st.mtimeMs, data });
    if (metaCache.size > 64) metaCache.delete(metaCache.keys().next().value);
    return { ...data };
  } catch {
    metaCache.delete(file);
    return store.readJson(file, {});
  }
};
const writeMeta = (id, m) => {
  const file = metaFile(id);
  store.writeJson(file, m);
  try {
    const st = fs.statSync(file);
    metaCache.set(file, { mtimeMs: st.mtimeMs, data: { ...m } });
  } catch {
    metaCache.delete(file);
  }
};
/** Для модов ключ — имя файла (как раньше), для остальных типов — «папка/имя». */
const metaKey = (type, name) => (!type || type === 'mod' ? name : `${typeInfo(type).folder}/${name}`);

/**
 * Чистит имя файла: убирает цветовые коды Minecraft («§d», «&a» в начале) и символы,
 * которые нельзя в имени (Windows и наши проверки). Расширение сохраняется.
 * «§dHelpful CPvP Pack.zip» → «Helpful CPvP Pack.zip».
 */
function cleanFileName(name) {
  let n = String(name || '').normalize('NFC');
  n = n.replace(/§[0-9a-fk-orx]/giu, '').replace(/§/g, ''); // цветовые коды и одиночные «§»
  n = n.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ''); // запрещённые в Windows и управляющие
  n = n.replace(/[^\p{L}\p{N}_.+()\[\] \-',!&#@~]/gu, ''); // всё прочее необычное (эмодзи, ✦ и т.п.)
  if (/^\s*\.[^.]+$/.test(n)) n = 'file' + n.trim(); // от имени осталось одно расширение
  n = n.replace(/\s+/g, ' ').replace(/^[ .]+/, '').replace(/[ ]+(\.[^.]+)$/, '$1').trim();
  const ext = path.extname(n);
  if (!n || n === ext) n = 'file' + (ext || '');
  return n.slice(0, 200);
}

/** Имя файла приходит из сети или из чужой папки: без путей, с нужным расширением; лишние символы вычищаются. */
function safeFileName(name, type = 'mod') {
  const base = path.basename(String(name || ''));
  if (base !== name) throw new Error('Недопустимое имя файла: ' + name);
  const clean = cleanFileName(base);
  if (!/^[\p{L}\p{N}_.+()\[\] \-',!&#@~]+$/u.test(clean) || clean === '.' || clean === '..' || !typeInfo(type).ext.test(clean)) {
    throw new Error('Недопустимое имя файла: ' + name);
  }
  return clean;
}

/** Ресурспак переименован — обновляем его имя в options.txt, чтобы он остался включён в игре. */
function renameInOptions(instId, oldName, newName) {
  const file = path.join(P.gameDir(instId), 'options.txt');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  const esc = (v) => JSON.stringify('file/' + v).slice(1, -1);
  const next = text.split(esc(oldName)).join(esc(newName)).split('file/' + oldName).join('file/' + newName);
  if (next !== text) fs.writeFileSync(file, next);
}

/**
 * Файлы, уже лежащие в папке, с цветовыми кодами и странными символами в имени переименовываются в чистые,
 * иначе их нельзя ни выключить, ни удалить. Возвращает число переименованных.
 */
function fixBadNames(instId, type, dir) {
  let fixed = 0;
  let entries;
  try { entries = fs.readdirSync(dir); } catch { return 0; }
  const meta = readMeta(instId);
  let metaChanged = false;
  for (const f of entries) {
    const off = f.endsWith('.disabled');
    const base = off ? f.slice(0, -'.disabled'.length) : f;
    const clean = cleanFileName(base);
    if (clean === base) continue;
    let target = clean;
    const ext = path.extname(clean);
    for (let i = 2; fs.existsSync(path.join(dir, target)) || fs.existsSync(path.join(dir, target + '.disabled')); i++) {
      target = clean.slice(0, clean.length - ext.length) + ' (' + i + ')' + ext;
      if (i > 50) break;
    }
    try {
      fs.renameSync(P.safeJoin(dir, f), P.safeJoin(dir, target + (off ? '.disabled' : '')));
    } catch { continue; }
    fixed++;
    const oldKey = metaKey(type, base);
    if (meta[oldKey]) { meta[metaKey(type, target)] = meta[oldKey]; delete meta[oldKey]; metaChanged = true; }
    if (type === 'resourcepack') { try { renameInOptions(instId, base, target); } catch {} }
  }
  if (metaChanged) writeMeta(instId, meta);
  return fixed;
}

/** Имя уже лежащего в папке элемента: файл с нужным расширением или (для шейдеров) папка. */
function safeLocalName(dir, name, type = 'mod') {
  const base = path.basename(String(name || ''));
  if (base !== name || !/^[\p{L}\p{N}_.+()\[\] \-',!&#@~]+$/u.test(base) || base === '.' || base === '..') throw new Error('Недопустимое имя файла: ' + name);
  if (typeInfo(type).ext.test(base)) return base;
  if (typeInfo(type).dirs && (isDir(path.join(dir, base)) || isDir(path.join(dir, base + '.disabled')))) return base;
  throw new Error('Недопустимое имя файла: ' + name);
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** Размер папки (для шейдеров-папок), с ограничением по числу файлов. */
function dirSize(dir, limit = 20000) {
  let total = 0;
  let n = 0;
  const stack = [dir];
  while (stack.length && n < limit) {
    const d = stack.pop();
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      if (++n > limit) break;
      const f = path.join(d, e.name);
      if (e.isDirectory()) stack.push(f);
      else if (e.isFile()) { try { total += fs.statSync(f).size; } catch {} }
    }
  }
  return total;
}

/** Похоже ли на шейдер-пак: внутри есть папка shaders. */
const looksLikeShaderDir = (p) => isDir(path.join(p, 'shaders'));

function requireModLoader(inst, type) {
  if (type === 'mod' && inst.loader === 'vanilla') {
    throw new Error('В сборке без загрузчика (Vanilla) моды не работают. Создайте сборку с Fabric, Quilt, Forge или NeoForge.');
  }
}

// Максимум результатов, которые API отдаёт за один запрос (Modrinth — 100, CurseForge — 50).
const PAGE_MAX = { modrinth: 100, curseforge: 50 };
const LIMITS = [10, 20, 50, 100, 200];

/** Забирает нужное число результатов, при необходимости несколькими параллельными запросами. */
async function searchPaged(provider, source, params, limit) {
  const want = LIMITS.includes(Number(limit)) ? Number(limit) : 20;
  const page = Math.min(want, PAGE_MAX[source] || 50);
  const start = Math.max(0, Number(params.offset) || 0);
  const pages = Math.ceil(want / page);
  const results = await Promise.all(
    Array.from({ length: pages }, (_, i) => provider.search({ ...params, offset: start + i * page, limit: page })),
  );
  const seen = new Set();
  const items = [];
  for (const r of results) {
    for (const it of r.items || []) {
      const k = it.source + ':' + it.id;
      if (!seen.has(k)) {
        seen.add(k);
        items.push(it);
      }
    }
  }
  return { total: Math.max(...results.map((r) => r.total || 0), 0), items: items.slice(0, want) };
}

const SORTS = ['popular', 'updated', 'newest'];
const cleanSort = (v) => (SORTS.includes(v) ? v : undefined);
const cleanCategory = (v) => (/^[a-z0-9-]{1,32}$/.test(String(v || '')) ? String(v) : undefined);

/** Список категорий источника для типа контента. */
async function categories({ source, type = 'mod' }, deps = defaultDeps) {
  const provider = deps.providerFor(source);
  return provider.categories(type === 'modpack' ? 'modpack' : type);
}

async function search(instId, { source, query, offset, limit, type = 'mod', sort, category }, deps = defaultDeps) {
  const inst = store.getInstance(instId);
  requireModLoader(inst, type);
  return searchPaged(
    deps.providerFor(source),
    source,
    { query: String(query || '').slice(0, 100), mc: inst.mcVersion, loader: inst.loader, offset, type, sort: cleanSort(sort), category: cleanCategory(category) },
    limit,
  );
}

/** Страница проекта: описание, галерея, совместимость (Modrinth / CurseForge). */
async function details({ source, id }, deps = defaultDeps) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id || ''))) throw new Error('Неверный идентификатор проекта');
  return deps.providerFor(source).details(String(id));
}

/** Доступные версии мода/пака для ручного выбора. */
async function versions(instId, { source, id, type = 'mod' }, deps = defaultDeps) {
  const inst = store.getInstance(instId);
  requireModLoader(inst, type);
  return deps.providerFor(source).listFiles({ id: String(id), mc: inst.mcVersion, loader: inst.loader, type });
}

/**
 * Установка. ref: { source, id, title?, type?, fileId?, replace? }
 * fileId — конкретная версия; replace — имя файла, который нужно заменить (обновление).
 */
async function install(instId, ref, onProgress = () => {}, deps = defaultDeps) {
  const inst = store.getInstance(instId);
  const type = ref.type || 'mod';
  requireModLoader(inst, type);
  const dir = contentDir(instId, type);
  const meta = readMeta(instId);
  const results = [];
  const visited = new Set();

  const present = (name) => fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(dir, name + '.disabled'));
  const keyOf = (name) => metaKey(type, name);

  async function one(r, isDep) {
    const key = r.source + ':' + r.id;
    if (visited.has(key)) return;
    visited.add(key);
    const provider = deps.providerFor(r.source);

    const already = Object.entries(meta).find(
      ([k, m]) => m.source === r.source && m.id === r.id && present(path.basename(k)) && (type === 'mod' ? !k.includes('/') : k.startsWith(typeInfo(type).folder + '/'))
    );
    const explicit = !isDep && (r.fileId || r.replace);
    if (already && !explicit) {
      results.push({ title: already[1].title || r.id, status: 'already', dep: isDep });
      return;
    }
    const replaceName = !isDep ? r.replace || (already ? path.basename(already[0]) : null) : null;

    const file = await provider.resolveFile({ id: r.id, mc: inst.mcVersion, loader: inst.loader, type, fileId: isDep ? undefined : r.fileId });
    const proj = await provider.getProject(r.id).catch(() => null);
    const title = r.title || (already && already[1].title) || (proj && proj.title) || r.id;
    if (!file) {
      if (!isDep) throw new Error(`Для Minecraft ${inst.mcVersion}${type === 'mod' ? ` (${inst.loader})` : ''} подходящей версии нет`);
      results.push({ title, status: 'missing' });
      return;
    }
    if (file.manual) {
      if (file.fileName) {
        const hintsFile = path.join(P.instanceDir(instId), 'manual-hints.json');
        const hints = store.readJson(hintsFile, {});
        hints[safeFileName(file.fileName, type)] = {
          source: r.source,
          id: r.id,
          title,
          icon: (proj && proj.icon) || undefined,
          fileId: file.fileId,
          version: file.versionName,
        };
        store.writeJson(hintsFile, hints);
      }
      results.push({ title, status: 'manual', url: file.pageUrl });
      return;
    }

    const name = safeFileName(file.fileName, type);
    const dest = P.safeJoin(dir, name);
    onProgress({ title, phase: 'download' });
    // прежняя версия уходит в архив отката — до загрузки, потому что новый файл может называться так же
    const oldMeta = replaceName && meta[keyOf(replaceName)];
    const kept = oldMeta && String(oldMeta.fileId) !== String(file.fileId) ? keepPrevious(instId, type, dir, replaceName, oldMeta) : null;
    try {
      await deps.download(file.url, dest, { sha1: file.sha1, sha512: file.sha512 });
    } catch (e) {
      if (kept) dropPrevious(instId, kept);
      throw e;
    }
    if (kept) savePrevious(instId, kept);

    // замена старого файла: удаляем его, а выключенное состояние сохраняем
    let wasDisabled = false;
    if (replaceName) {
      const oldOn = P.safeJoin(dir, safeFileName(replaceName, type));
      wasDisabled = fs.existsSync(oldOn + '.disabled');
      if (oldOn !== dest) fs.rmSync(oldOn, { force: true });
      fs.rmSync(oldOn + '.disabled', { force: true });
      if (oldOn !== dest) delete meta[keyOf(replaceName)];
      if (wasDisabled) fs.renameSync(dest, dest + '.disabled');
    }

    meta[keyOf(name)] = { source: r.source, id: r.id, title, icon: (proj && proj.icon) || (already && already[1].icon) || undefined, fileId: file.fileId, version: file.versionName, dep: isDep || undefined };
    writeMeta(instId, meta);
    results.push({ title, status: replaceName ? 'updated' : 'installed', file: name, dep: isDep });

    for (const d of file.deps || []) {
      try {
        await one(d, true);
      } catch (e) {
        results.push({ title: d.id, status: 'error', message: e.message });
      }
    }
  }

  await one({ source: ref.source, id: String(ref.id), title: ref.title, fileId: ref.fileId, replace: ref.replace }, false);
  return results;
}

function list(instId, type = 'mod') {
  const info = typeInfo(type);
  const dir = contentDir(instId, type);
  try { fixBadNames(instId, type, dir); } catch {}
  const meta = readMeta(instId);
  const history = readHistory(instId);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out = [];
  for (const dirent of entries) {
    const f = dirent.name;
    const isFolderEntry = dirent.isDirectory();
    if (!info.listRe.test(f) && !(info.dirs && isFolderEntry)) continue;
    const full = path.join(dir, f);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    const folder = st.isDirectory();
    const enabled = !f.endsWith('.disabled');
    const base = enabled ? f : f.slice(0, -'.disabled'.length);
    const m = meta[metaKey(type, base)] || {};
    let size = st.size;
    if (folder) {
      const hit = dirSizeCache.get(full);
      if (hit && hit.mtimeMs === st.mtimeMs) size = hit.size;
      else {
        size = dirSize(full);
        dirSizeCache.set(full, { mtimeMs: st.mtimeMs, size });
        if (dirSizeCache.size > 128) dirSizeCache.delete(dirSizeCache.keys().next().value);
      }
    }
    out.push({
      fileName: base,
      enabled,
      title: m.title || base,
      icon: typeof m.icon === 'string' && /^https:\/\//.test(m.icon) ? m.icon : null,
      iconKnown: m.icon !== undefined, // иконку уже искали (даже если её нет)
      source: m.source || null,
      id: m.id ? String(m.id) : null,
      version: m.version || null,
      dep: !!m.dep,
      prev: (history.length && previousOf(instId, base, type, { meta, history })) || undefined,
      folder: folder || undefined,
      size,
      mtime: Math.round(st.mtimeMs),
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

// ---------- откат: предыдущая версия после обновления ----------
// Старый файл лежит в <сборка>/mod-history, запись о нём — в mod-history.json. На проект хранится одна прежняя версия.
const historyDir = (id) => path.join(P.instanceDir(id), 'mod-history');
const historyFile = (id) => path.join(P.instanceDir(id), 'mod-history.json');
const readHistory = (id) => { const v = store.readJson(historyFile(id), []); return Array.isArray(v) ? v : []; };
const projectKey = (type, m) => (m && m.source && m.id ? `${type}:${m.source}:${m.id}` : null);
const storedPath = (id, e) => P.safeJoin(historyDir(id), path.basename(String(e.stored)));
const dropPrevious = (id, e) => { try { fs.rmSync(storedPath(id, e), { force: true }); } catch {} };

/** Копирует нынешний файл в архив. Запись появляется только после удачной загрузки (savePrevious). */
function keepPrevious(instId, type, dir, fileName, m) {
  const project = projectKey(type, m);
  if (!project) return null;
  try {
    const on = P.safeJoin(dir, safeFileName(fileName, type));
    const src = fs.existsSync(on) ? on : on + '.disabled';
    if (!fs.existsSync(src)) return null;
    const entry = { project, type, fileName: path.basename(on), stored: crypto.randomBytes(8).toString('hex') + path.extname(on), meta: { ...m }, at: Date.now() };
    P.ensure(historyDir(instId));
    fs.copyFileSync(src, storedPath(instId, entry));
    return entry;
  } catch {
    return null; // нет места или файл занят — обновление важнее, просто без отката
  }
}
function savePrevious(instId, entry) {
  const old = readHistory(instId);
  store.writeJson(historyFile(instId), [...old.filter((e) => e.project !== entry.project), entry]);
  for (const e of old) if (e.project === entry.project) dropPrevious(instId, e);
}
/** Предыдущая версия установленного файла: { version, at } или null. */
function previousOf(instId, fileName, type = 'mod', { meta = readMeta(instId), history = readHistory(instId) } = {}) {
  const project = projectKey(type, meta[metaKey(type, fileName)]);
  const e = project && history.find((x) => x.project === project);
  return e && fs.existsSync(storedPath(instId, e)) ? { version: (e.meta && e.meta.version) || null, at: e.at } : null;
}
/** Возвращает предыдущую версию мода на место нынешней. */
function rollback(instId, fileName, type = 'mod') {
  const dir = contentDir(instId, type);
  const cur = safeLocalName(dir, fileName, type);
  const meta = readMeta(instId);
  const project = projectKey(type, meta[metaKey(type, cur)]);
  const history = readHistory(instId);
  const e = project && history.find((x) => x.project === project);
  if (!e || !fs.existsSync(storedPath(instId, e))) throw new Error('Предыдущая версия не сохранилась');
  const on = P.safeJoin(dir, cur);
  const off = !fs.existsSync(on) && fs.existsSync(on + '.disabled');
  const dest = P.safeJoin(dir, safeFileName(e.fileName, type)) + (off ? '.disabled' : '');
  const part = dest + '.rollback';
  fs.copyFileSync(storedPath(instId, e), part);
  fs.rmSync(on, { force: true });
  fs.rmSync(on + '.disabled', { force: true });
  fs.renameSync(part, dest);
  delete meta[metaKey(type, cur)];
  meta[metaKey(type, e.fileName)] = e.meta;
  writeMeta(instId, meta);
  store.writeJson(historyFile(instId), history.filter((x) => x !== e));
  dropPrevious(instId, e);
  return { fileName: e.fileName, title: e.meta.title || e.fileName, version: e.meta.version || null };
}

function toggle(instId, fileName, enabled, type = 'mod') {
  const dir = contentDir(instId, type);
  const on = P.safeJoin(dir, safeLocalName(dir, fileName, type));
  const off = on + '.disabled';
  if (enabled && fs.existsSync(off)) fs.renameSync(off, on);
  if (!enabled && fs.existsSync(on)) fs.renameSync(on, off);
}

function remove(instId, fileName, type = 'mod') {
  const dir = contentDir(instId, type);
  const on = P.safeJoin(dir, safeLocalName(dir, fileName, type));
  fs.rmSync(on, { force: true, recursive: true });
  fs.rmSync(on + '.disabled', { force: true, recursive: true });
  const meta = readMeta(instId);
  const project = projectKey(type, meta[metaKey(type, fileName)]);
  delete meta[metaKey(type, fileName)];
  writeMeta(instId, meta);
  const history = readHistory(instId);
  const gone = project ? history.filter((e) => e.project === project) : [];
  if (gone.length) {
    store.writeJson(historyFile(instId), history.filter((e) => e.project !== project));
    for (const e of gone) dropPrevious(instId, e);
  }
}

/** Сравнивает установленные файлы с последними версиями в источниках. */
function hasOtherMcVersion(text, instMc) {
  if (!text || !instMc) return false;
  const s = String(text);
  const mcMatches = s.match(/(?<![\d.])1\.\d{1,2}(?:\.\d{1,2})?(?![\d.])/g) || [];
  if (!mcMatches.length) return false;
  if (mcMatches.includes(instMc)) return false;
  return mcMatches.some((v) => {
    const minor = Number(v.split('.')[1]);
    return Number.isFinite(minor) && minor >= 7; // отсекаем числа вроде 1.20.4 на сборке 1.20.1
  });
}

function parseModVer(raw, instMc) {
  let s = String(raw || '').trim();
  if (instMc) {
    const escMc = instMc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`(?:^|[-_+ ])${escMc}(?=$|[-_+ ])`, 'g'), ' ');
  }
  s = s.replace(/\b(?:fabric|forge|neoforge|quilt)\b/gi, ' ').replace(/^[\s\-_+v]+/i, '').trim();
  const m = /(\d+(?:\.\d+)+)(?:[-+._ ]?(alpha|a|beta|b|rc|pre)[.-]?(\d+)?)?/i.exec(s)
    || /^(\d+)(?:[-+._ ]?(alpha|a|beta|b|rc|pre)[.-]?(\d+)?)?/i.exec(s);
  if (!m) return null;
  const nums = m[1].split('.').map(Number);
  const tagMap = { a: 1, alpha: 1, b: 2, beta: 2, pre: 3, rc: 4 };
  const tag = m[2] ? (tagMap[m[2].toLowerCase()] || 0) : 5;
  const preNum = m[3] ? Number(m[3]) : 0;
  return { nums, tag, preNum };
}

function cmpModVer(a, b, instMc) {
  const pa = parseModVer(a, instMc);
  const pb = parseModVer(b, instMc);
  if (!pa || !pb) return null;
  const len = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < len; i++) {
    const d = (pa.nums[i] || 0) - (pb.nums[i] || 0);
    if (d !== 0) return d;
  }
  if (pa.tag !== pb.tag) return pa.tag - pb.tag;
  return pa.preNum - pb.preNum;
}

async function checkUpdates(instId, type = 'mod', deps = defaultDeps) {
  const inst = store.getInstance(instId);
  const meta = readMeta(instId);
  const dir = contentDir(instId, type);
  const folder = typeInfo(type).folder;
  const entries = Object.entries(meta).filter(([k, m]) => {
    const inType = type === 'mod' ? !k.includes('/') : k.startsWith(folder + '/');
    const name = path.basename(k);
    return inType && m.source && m.id && (fs.existsSync(path.join(dir, name)) || fs.existsSync(path.join(dir, name + '.disabled')));
  });
  const found = [];
  let failed = 0;
  await pMap(entries, 4, async ([k, m]) => {
    try {
      const file = await deps.providerFor(m.source).resolveFile({ id: m.id, mc: inst.mcVersion, loader: inst.loader, type });
      if (!file || !file.fileId || String(file.fileId) === String(m.fileId)) return;
      if (hasOtherMcVersion(file.versionName || file.fileName, inst.mcVersion)) return;
      if (m.version && file.versionName) {
        if (String(m.version).trim().toLowerCase() === String(file.versionName).trim().toLowerCase()) return;
        const cmp = cmpModVer(file.versionName, m.version, inst.mcVersion);
        if (cmp !== null && cmp <= 0) return;
      }
      found.push({ fileName: path.basename(k), title: m.title, source: m.source, id: m.id, current: m.version || null, latest: file.versionName || null });
    } catch {
      failed++;
    }
  });
  found.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return { updates: found, failed, checked: entries.length };
}

async function update(instId, fileName, type = 'mod', onProgress = () => {}, deps = defaultDeps) {
  const key = metaKey(type, fileName);
  const entry = readMeta(instId)[key];
  if (!entry || !entry.source) throw new Error('Этот файл добавлен вручную — обновлять его нечем');
  return install(instId, { source: entry.source, id: entry.id, title: entry.title, type, replace: fileName }, onProgress, deps);
}

/** Копирует файлы, выбранные пользователем вручную (например, скачанные с сайта CurseForge). */
function addFiles(instId, type, paths) {
  const dir = contentDir(instId, type);
  const added = [];
  const skipped = [];
  for (const src of paths || []) {
    const name = path.basename(String(src));
    try {
      if (typeInfo(type).dirs && isDir(src)) {
        if (!looksLikeShaderDir(src)) throw new Error('В папке нет шейдеров (нужна папка shaders внутри)');
        const folderName = cleanFileName(name);
        if (!/^[\p{L}\p{N}_.+()\[\] \-',!&#@~]+$/u.test(folderName)) throw new Error('Недопустимое имя папки');
        const dest = P.safeJoin(dir, folderName);
        if (fs.existsSync(dest)) throw new Error('Такая папка уже есть');
        if (dirSize(src) > 2 * 1024 ** 3) throw new Error('Папка слишком большая');
        fs.cpSync(src, dest, { recursive: true, dereference: false, filter: (s) => { try { return !fs.lstatSync(s).isSymbolicLink(); } catch { return false; } } });
        added.push(folderName);
        continue;
      }
      const clean = safeFileName(name, type);
      fs.copyFileSync(src, P.safeJoin(dir, clean));
      added.push(clean);
    } catch (e) {
      skipped.push({ name, reason: e.message });
    }
  }
  let instanceUpdated = false;
  if (type === 'mod' && added.length) {
    try {
      const inst = store.getInstance(instId);
      if (!inst.lastPlayed || inst.loader === 'vanilla') {
        const gm = require('./importers').inspectModsDir(dir);
        const patch = {};
        if (inst.loader === 'vanilla' && gm.loader && gm.loader !== 'vanilla') patch.loader = gm.loader;
        if (gm.mcVersion && gm.mcVersion !== inst.mcVersion) {
          const fits = gm.compatibleWith(inst.mcVersion);
          if (fits === false || (fits === null && (inst.mcVersion === '26.3' || inst.loader === 'vanilla'))) {
            patch.mcVersion = gm.mcVersion;
          }
        }
        if (Object.keys(patch).length) {
          store.updateInstance(instId, patch);
          instanceUpdated = true;
        }
      }
    } catch {}
  }
  return instanceUpdated ? { added, skipped, instanceUpdated } : { added, skipped };
}


// ---------- распознавание файлов, добавленных не через лаунчер (импорт, «Добавить файлы») ----------
// По SHA-1 файла спрашиваем Modrinth, что это за мод, и записываем источник — тогда в списке видно
// «Modrinth», настоящее название и версию, и работает проверка обновлений.
const identifyChecked = new Map(); // instId:type -> Set(sha1), чтобы не спрашивать одно и то же повторно

async function identify(instId, type = 'mod', deps = defaultDeps) {
  const info = typeInfo(type);
  const dir = contentDir(instId, type);
  const meta = readMeta(instId);
  const hasCfKey = !!store.getSecrets().curseforgeKey;
  const missLevel = hasCfKey ? 2 : 1;
  const key = `${instId}:${type}:${missLevel}`;
  const checked = identifyChecked.get(key) || new Set();
  identifyChecked.set(key, checked);
  const unknown = [];
  // файлы, которых точно нет на Modrinth (1) или нигде, включая CurseForge (2), запоминаем на диске
  const missFile = path.join(P.instanceDir(instId), 'identify-miss.json');
  const miss = store.readJson(missFile, {});
  const hintsFile = path.join(P.instanceDir(instId), 'manual-hints.json');
  const hints = store.readJson(hintsFile, {});
  let hintsApplied = 0;
  const sig = {};
  for (const f of fs.readdirSync(dir)) {
    if (!info.listRe.test(f)) continue;
    const base = f.endsWith('.disabled') ? f.slice(0, -'.disabled'.length) : f;
    if ((meta[metaKey(type, base)] || {}).source) continue;
    if (hints[base] && hints[base].source) {
      meta[metaKey(type, base)] = { ...hints[base] };
      delete hints[base];
      hintsApplied++;
      continue;
    }
    const full = path.join(dir, f);
    const st = fs.statSync(full);
    if (st.isDirectory() || st.size > 256 * 1024 * 1024) continue;
    const s = `${type}/${base}|${st.size}|${Math.round(st.mtimeMs)}`;
    if ((miss[s] || 0) >= missLevel) continue;
    const sha1 = crypto.createHash('sha1').update(await fs.promises.readFile(full)).digest('hex');
    if (checked.has(sha1)) continue;
    sig[sha1] = s;
    unknown.push({ base, sha1 });
  }
  if (hintsApplied) {
    writeMeta(instId, meta);
    store.writeJson(hintsFile, hints);
  }
  if (!unknown.length) return { identified: hintsApplied, unknown: 0, icons: 0 };
  const mr = deps.providerFor('modrinth');
  const found = await mr.byHashes(unknown.map((u) => u.sha1));
  const ids = [...new Set(Object.values(found).map((v) => v.project_id).filter(Boolean))];
  const projs = ids.length ? await mr.projectsByIds(ids) : [];
  const titles = new Map(projs.map((p) => [p.id, p.title]));
  const iconOf = new Map(projs.map((p) => [p.id, p.icon_url || '']));
  let n = 0;
  const fresh = readMeta(instId); // могли измениться, пока ждали сеть
  for (const u of unknown) {
    const v = found[u.sha1];
    if (!v || !v.project_id) continue;
    const k = metaKey(type, u.base);
    if ((fresh[k] || {}).source) continue;
    fresh[k] = { source: 'modrinth', id: v.project_id, title: titles.get(v.project_id) || v.name || u.base, icon: iconOf.get(v.project_id) || '', fileId: v.id, version: v.version_number };
    n++;
  }
  // то, чего нет на Modrinth, пробуем узнать в CurseForge по отпечатку файла (если есть ключ CurseForge)
  const rest = unknown.filter((u) => !found[u.sha1]);
  const cfFound = new Set();
  if (rest.length && store.getSecrets().curseforgeKey) {
    try {
      const cf = deps.providerFor('curseforge');
      const prints = new Map();
      for (const u of rest) {
        const full = fs.existsSync(path.join(dir, u.base)) ? path.join(dir, u.base) : path.join(dir, u.base + '.disabled');
        prints.set(curseforge.fingerprint(await fs.promises.readFile(full)), u);
      }
      const hits = cf.byFingerprints ? await cf.byFingerprints([...prints.keys()]) : {};
      const names = new Map();
      for (const [fp, hit] of Object.entries(hits)) {
        const u = prints.get(Number(fp));
        if (!u) continue;
        const k = metaKey(type, u.base);
        if ((fresh[k] || {}).source) continue;
        if (!names.has(hit.modId) && names.size < 30) {
          const proj = await cf.getProject(hit.modId).catch(() => null);
          names.set(hit.modId, proj || null);
        }
        const proj = names.get(hit.modId);
        fresh[k] = { source: 'curseforge', id: hit.modId, title: (proj && proj.title) || hit.displayName || u.base, icon: (proj && proj.icon) || '', fileId: hit.fileId, version: hit.displayName || undefined };
        cfFound.add(u.sha1);
        n++;
      }
    } catch {
      /* без сети или ключ не подошёл — останутся «добавлен вручную» */
    }
  }
  if (n) writeMeta(instId, fresh);
  let missed = 0;
  for (const u of unknown) {
    checked.add(u.sha1);
    if (!found[u.sha1] && !cfFound.has(u.sha1)) {
      miss[sig[u.sha1]] = missLevel;
      missed++;
    }
  }
  if (missed) store.writeJson(missFile, miss);
  return { identified: n, unknown: unknown.length - n, icons: 0 };
}

// ---------- дубликаты: один и тот же мод несколько раз (например, старая версия, положенная вручную) ----------
/**
 * Находит дубликаты: файлы одного проекта (по источнику) или с одинаковым содержимым.
 * Оставляем включённый и самый новый; остальные предлагаем убрать.
 * Возвращает [{ title, keep, remove: [fileName] }].
 */
async function duplicates(instId, type = 'mod') {
  const items = list(instId, type).filter((m) => !m.folder);
  const meta = readMeta(instId);
  const dir = contentDir(instId, type);
  const groups = new Map();
  for (const m of items) {
    const e = meta[metaKey(type, m.fileName)] || {};
    let key = e.source && e.id ? `${e.source}:${e.id}` : null;
    if (!key) {
      const full = path.join(dir, m.enabled ? m.fileName : m.fileName + '.disabled');
      if (m.size > 256 * 1024 * 1024) continue;
      key = 'sha1:' + crypto.createHash('sha1').update(await fs.promises.readFile(full)).digest('hex');
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => (b.enabled - a.enabled) || ((b.mtime || 0) - (a.mtime || 0)));
    out.push({ title: g[0].title, keep: g[0].fileName, remove: g.slice(1).map((m) => m.fileName) });
  }
  return out.sort((a, b) => String(a.title).localeCompare(String(b.title)));
}

/** Убирает дубликаты: лишние файлы переносятся в папку сборки «duplicates» (не удаляются насовсем). */
async function removeDuplicates(instId, type = 'mod') {
  const found = await duplicates(instId, type);
  const dir = contentDir(instId, type);
  const backup = P.ensure(path.join(P.instanceDir(instId), 'duplicates', typeInfo(type).folder));
  const meta = readMeta(instId);
  let moved = 0;
  for (const d of found) {
    for (const name of d.remove) {
      const safe = safeLocalName(dir, name, type);
      for (const f of [safe, safe + '.disabled']) {
        const from = P.safeJoin(dir, f);
        if (!fs.existsSync(from)) continue;
        let to = P.safeJoin(backup, f);
        for (let i = 2; fs.existsSync(to); i++) to = P.safeJoin(backup, `${i}-${f}`);
        fs.renameSync(from, to);
        moved++;
      }
      delete meta[metaKey(type, name)];
    }
  }
  writeMeta(instId, meta);
  return { groups: found.length, moved, folder: backup };
}

/** Иконки для модов, установленных раньше (когда иконки ещё не сохранялись). '' — у проекта иконки нет. */
async function fillIcons(instId, type, deps = defaultDeps) {
  const meta = readMeta(instId);
  const prefix = type === 'mod' ? null : typeInfo(type).folder + '/';
  const need = Object.entries(meta).filter(([k, m]) => m && m.source && m.icon === undefined && (prefix ? k.startsWith(prefix) : !k.includes('/')));
  if (!need.length) return 0;
  const icons = new Map();
  const mrIds = [...new Set(need.filter(([, m]) => m.source === 'modrinth').map(([, m]) => m.id))];
  if (mrIds.length) {
    for (const p of await deps.providerFor('modrinth').projectsByIds(mrIds)) icons.set('modrinth:' + p.id, p.icon_url || '');
  }
  const cfIds = [...new Set(need.filter(([, m]) => m.source === 'curseforge').map(([, m]) => m.id))].slice(0, 40);
  for (const id of cfIds) {
    try {
      const p = await deps.providerFor('curseforge').getProject(id);
      icons.set('curseforge:' + id, (p && p.icon) || '');
    } catch {
      /* нет ключа CurseForge или сети — попробуем в другой раз */
    }
  }
  const fresh = readMeta(instId);
  let n = 0;
  for (const [k] of need) {
    const m = fresh[k];
    if (!m || m.icon !== undefined || !icons.has(m.source + ':' + m.id)) continue;
    m.icon = icons.get(m.source + ':' + m.id);
    n++;
  }
  if (n) writeMeta(instId, fresh);
  return n;
}

// ---------- «Оптимизировать»: набор модов для производительности ----------
// Каждый пункт — список вариантов (берётся первый, под который есть версия для этой сборки).
// match — признаки в имени файла: если такой мод уже лежит в папке (в том числе добавленный вручную), пропускаем.
// Sodium и Embeddium — одно и то же назначение (разные порты), поэтому они в одном пункте и не ставятся вместе.
const OPTIMIZE = {
  fabric: [
    { title: 'Sodium (графика)', ids: ['sodium'], match: ['sodium', 'embeddium', 'rubidium'] },
    { title: 'Lithium (логика игры)', ids: ['lithium'], match: ['lithium'] },
    { title: 'FerriteCore (память)', ids: ['ferrite-core'], match: ['ferritecore'] },
    { title: 'ModernFix', ids: ['modernfix'], match: ['modernfix'] },
    { title: 'Entity Culling', ids: ['entityculling'], match: ['entityculling'] },
    { title: 'ImmediatelyFast', ids: ['immediatelyfast'], match: ['immediatelyfast'] },
    { title: 'Krypton (сеть)', ids: ['krypton'], match: ['krypton'] },
    { title: 'Dynamic FPS', ids: ['dynamic-fps'], match: ['dynamic_fps', 'dynamic-fps', 'dynamicfps'] },
    { title: 'MemoryLeakFix', ids: ['memoryleakfix'], match: ['memoryleakfix'] },
    // для старых версий игры
    { title: 'Phosphor (освещение)', ids: ['phosphor'], match: ['phosphor', 'starlight'], max: [1, 20, 1] },
    { title: 'Starlight (освещение)', ids: ['starlight'], match: ['phosphor', 'starlight'], max: [1, 20, 1], onlyIfMissing: 'Phosphor (освещение)' },
    { title: 'LazyDFU (быстрый запуск)', ids: ['lazydfu'], match: ['lazydfu'], max: [1, 19, 4] },
  ],
  forge: [
    { title: 'Embeddium (графика)', ids: ['embeddium', 'rubidium'], match: ['sodium', 'embeddium', 'rubidium'] },
    { title: 'FerriteCore (память)', ids: ['ferrite-core'], match: ['ferritecore'] },
    { title: 'ModernFix', ids: ['modernfix'], match: ['modernfix'] },
    { title: 'Entity Culling', ids: ['entityculling'], match: ['entityculling'] },
    { title: 'Dynamic FPS', ids: ['dynamic-fps'], match: ['dynamic_fps', 'dynamic-fps', 'dynamicfps'] },
    { title: 'MemoryLeakFix', ids: ['memoryleakfix'], match: ['memoryleakfix'] },
    // для старых версий игры (Forge 1.12.2 и старше)
    { title: 'FoamFix', ids: ['foamfix-optimization-mod'], match: ['foamfix'], max: [1, 12, 2] },
    { title: 'VanillaFix', ids: ['vanillafix'], match: ['vanillafix'], max: [1, 12, 2] },
    { title: 'Phosphor Forge (освещение)', ids: ['phosphor-forge', 'starlight-forge'], match: ['phosphor', 'starlight'], max: [1, 16, 5] },
  ],
  neoforge: [
    { title: 'Sodium (графика)', ids: ['sodium', 'embeddium'], match: ['sodium', 'embeddium', 'rubidium'] },
    { title: 'FerriteCore (память)', ids: ['ferrite-core'], match: ['ferritecore'] },
    { title: 'ModernFix', ids: ['modernfix'], match: ['modernfix'] },
    { title: 'Entity Culling', ids: ['entityculling'], match: ['entityculling'] },
    { title: 'ImmediatelyFast', ids: ['immediatelyfast'], match: ['immediatelyfast'] },
    { title: 'Dynamic FPS', ids: ['dynamic-fps'], match: ['dynamic_fps', 'dynamic-fps', 'dynamicfps'] },
    { title: 'MemoryLeakFix', ids: ['memoryleakfix'], match: ['memoryleakfix'] },
  ],
};
OPTIMIZE.quilt = OPTIMIZE.fabric; // Quilt загружает моды Fabric

/** «1.20.1» -> [1, 20, 1]; нестандартные номера (снимки, 26.3 и т.п.) считаем самыми новыми. */
function parseMc(v) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?$/.exec(String(v || ''));
  if (!m) return [999, 0, 0];
  if (Number(m[1]) !== 1) return [999, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}
function cmpVer(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Рекомендуемый объём памяти под игру по ОЗУ компьютера (половина ОЗУ, от 2 до 8 ГБ). */
function recommendedMemoryMb(totalBytes = os.totalmem()) {
  const gb = totalBytes / 1024 ** 3;
  const mb = Math.floor((Math.min(8, Math.max(2, Math.floor(gb / 2))) * 1024) / 512) * 512;
  return mb;
}

/** Подбирает память: слишком мало (<2 ГБ) или больше 3/4 ОЗУ — меняем на рекомендуемую. */
function optimizeMemory(inst, totalBytes = os.totalmem()) {
  const rec = recommendedMemoryMb(totalBytes);
  const totalMb = Math.floor(totalBytes / 1024 ** 2);
  const cur = inst.memoryMb || 0;
  if (cur >= 2048 && cur <= totalMb * 0.75) return { title: 'Память игры', status: 'memory', from: cur, to: cur, changed: false };
  store.updateInstance(inst.id, { memoryMb: rec });
  return { title: 'Память игры', status: 'memory', from: cur, to: rec, changed: true };
}

/**
 * «Оптимизировать»: подбирает память под ваш компьютер (для любой сборки)
 * и ставит моды оптимизации (Modrinth), подходящие версии игры и загрузчику.
 * Возвращает [{ title, status: installed|already|missing|error|memory|skipped, ... }].
 */
async function optimize(instId, onProgress = () => {}, deps = defaultDeps) {
  const inst = store.getInstance(instId);
  const results = [optimizeMemory(inst)];
  if (inst.loader === 'vanilla') {
    results.push({ title: 'Моды', status: 'skipped', message: 'В сборке Vanilla моды не работают — создайте сборку с Fabric, Quilt, Forge или NeoForge.' });
    return results;
  }
  const set = OPTIMIZE[inst.loader];
  if (!set) throw new Error('Для этого загрузчика набор оптимизации не задан');
  const mc = parseMc(inst.mcVersion);
  const dir = contentDir(instId, 'mod');
  const status = {};
  for (const item of set) {
    if (item.max && cmpVer(mc, item.max) > 0) continue;
    if (item.min && cmpVer(mc, item.min) < 0) continue;
    if (item.onlyIfMissing && status[item.onlyIfMissing] && status[item.onlyIfMissing] !== 'missing') continue;
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => f.toLowerCase()) : [];
    if (files.some((f) => item.match.some((m) => f.includes(m)))) {
      results.push({ title: item.title, status: 'already' });
      status[item.title] = 'already';
      continue;
    }
    let done = false;
    let lastError = null;
    for (const id of item.ids) {
      try {
        const r = await install(instId, { source: 'modrinth', id, title: item.title, type: 'mod' }, onProgress, deps);
        for (const x of r) results.push(x);
        done = true;
        status[item.title] = 'installed';
        break;
      } catch (e) {
        lastError = e;
        if (!/подходящей версии нет/.test(e.message)) break; // сеть/диск — другой вариант не поможет
      }
    }
    if (!done) {
      const missing = !lastError || /подходящей версии нет/.test(lastError.message);
      results.push(missing ? { title: item.title, status: 'missing' } : { title: item.title, status: 'error', message: lastError.message });
      status[item.title] = missing ? 'missing' : 'error';
    }
  }
  return results;
}

module.exports = {
  categories,
  cleanSort,
  cleanCategory, search, searchPaged, versions, details, install, list, toggle, remove, checkUpdates, update, addFiles, safeFileName, cleanFileName, fixBadNames, defaultDeps, identify, fillIcons, duplicates, removeDuplicates, rollback, previousOf, safeLocalName, isDir, optimize, optimizeMemory, recommendedMemoryMb, parseMc, OPTIMIZE };
