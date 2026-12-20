'use strict';
// Импорт модпаков: Modrinth (.mrpack) и CurseForge (zip с manifest.json).
// Создаёт новую сборку, скачивает файлы, распаковывает overrides.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const store = require('./store');
const zip = require('./zip');
const { pMap } = require('./http');
const mods = require('./mods');

// Спецификация .mrpack разрешает скачивание только с этих хостов
const MRPACK_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com'];
const MRPACK_LOADERS = [
  ['fabric-loader', 'fabric'],
  ['quilt-loader', 'quilt'],
  ['neoforge', 'neoforge'],
  ['forge', 'forge'],
];

function allowedMrpackUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && MRPACK_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

function overridesMap(prefixes) {
  return (name) => {
    for (const p of prefixes) {
      if (name.startsWith(p + '/')) return name.slice(p.length + 1) || null;
    }
    return null;
  };
}

/**
 * Читает модпак и готовит план: что скачать, какие overrides распаковать, какая игра и загрузчик.
 * Ничего не пишет на диск (кроме запроса списка файлов CurseForge).
 */
async function readPack(zipPath, emit, deps) {
  const names = zip.listEntries(zipPath);
  if (names.includes('modrinth.index.json')) {
    const idx = JSON.parse(zip.readEntry(zipPath, 'modrinth.index.json').toString('utf8'));
    if (idx.game !== 'minecraft') throw new Error('Это модпак не для Minecraft');
    const dep = idx.dependencies || {};
    if (!dep.minecraft) throw new Error('В модпаке не указана версия Minecraft');
    const found = MRPACK_LOADERS.find(([k]) => dep[k]);
    const downloads = [];
    const skipped = [];
    for (const f of (idx.files || []).filter((x) => !(x.env && x.env.client === 'unsupported'))) {
      const url = (f.downloads || []).find(allowedMrpackUrl);
      if (!url) skipped.push({ title: path.basename(String(f.path)), reason: 'нет разрешённого адреса для скачивания' });
      else downloads.push({ path: String(f.path), url, sha1: f.hashes && f.hashes.sha1, sha512: f.hashes && f.hashes.sha512 });
    }
    return {
      kind: 'mrpack', name: idx.name || 'Модпак', version: idx.versionId || null, mcVersion: dep.minecraft,
      loader: found ? found[1] : 'vanilla', loaderVersion: found ? dep[found[0]] : null,
      downloads, skipped, overrides: ['overrides', 'client-overrides'],
    };
  }
  if (names.includes('manifest.json')) {
    const manifest = JSON.parse(zip.readEntry(zipPath, 'manifest.json').toString('utf8'));
    if (manifest.manifestType && manifest.manifestType !== 'minecraftModpack') throw new Error('Неизвестный тип манифеста');
    const mc = manifest.minecraft && manifest.minecraft.version;
    if (!mc) throw new Error('В модпаке не указана версия Minecraft');
    const provider = deps.providerFor('curseforge'); // бросит понятную ошибку, если нет API-ключа
    const { loader, version } = parseCurseLoader(manifest);
    const wanted = (manifest.files || []).filter((f) => f.required !== false);
    const skipped = (manifest.files || []).filter((f) => f.required === false).map((f) => ({ title: 'Необязательный мод #' + f.projectID, reason: 'необязательный — пропущен', url: `https://www.curseforge.com/projects/${f.projectID}` }));
    emit('Запрос списка файлов', 0, 1, true);
    const info = await provider.filesByIds(wanted.map((f) => f.fileID));
    const byId = new Map(info.map((f) => [f.id, f]));
    const downloads = [];
    for (const f of wanted) {
      const meta = byId.get(f.fileID);
      if (!meta) {
        skipped.push({ title: `Мод #${f.projectID}`, reason: 'файл недоступен', url: `https://www.curseforge.com/projects/${f.projectID}` });
      } else if (!meta.downloadUrl) {
        skipped.push({ title: meta.displayName || meta.fileName, reason: 'автор запретил скачивание сторонними программами — скачайте вручную', url: `https://www.curseforge.com/projects/${f.projectID}` });
      } else {
        const type = /\.jar$/i.test(meta.fileName) ? 'mod' : /\.zip$/i.test(meta.fileName) ? 'resourcepack' : null;
        try {
          if (!type) throw new Error('неизвестный тип файла');
          const sha1 = (meta.hashes || []).find((h) => h.algo === 1);
          const relPath = (type === 'mod' ? 'mods/' : 'resourcepacks/') + mods.safeFileName(meta.fileName, type);
          downloads.push({
            path: relPath,
            url: meta.downloadUrl,
            sha1: sha1 && sha1.value,
            meta: {
              source: 'curseforge',
              id: String(f.projectID),
              fileId: String(f.fileID),
              title: meta.displayName || meta.fileName,
              version: meta.displayName || undefined,
            },
          });
        } catch (e) {
          skipped.push({ title: String(meta.fileName), reason: e.message });
        }
      }
    }
    return {
      kind: 'curseforge', name: manifest.name || 'Модпак', version: manifest.version || null, mcVersion: mc, loader, loaderVersion: version,
      downloads, skipped, overrides: [manifest.overrides || 'overrides'],
    };
  }
  throw new Error('Не похоже на модпак: нет modrinth.index.json или manifest.json');
}

// Эти файлы игрок обычно настраивает под себя — при обновлении модпака не перезаписываем, если уже есть.
const KEEP_ON_UPDATE = ['options.txt', 'optionsof.txt', 'optionsshaders.txt', 'servers.dat'];

/** Скачивает файлы и распаковывает overrides в папку игры. Возвращает список записанных путей (относительно папки игры). */
async function applyPack(plan, zipPath, gameDir, emit, deps, { keepExisting = false } = {}) {
  const written = [];
  let done = 0;
  await pMap(plan.downloads, store.threads(6), async (f) => {
    const dest = P.safeJoin(gameDir, f.path);
    await deps.download(f.url, dest, { sha1: f.sha1, sha512: f.sha512 });
    written.push(path.relative(gameDir, dest).split(path.sep).join('/'));
    emit('Файлы модпака', ++done, plan.downloads.length);
  });
  emit('Настройки и ресурсы модпака', 0, 1, true);
  const map = overridesMap(plan.overrides);
  const keep = (rel) => keepExisting && rel && KEEP_ON_UPDATE.includes(rel.toLowerCase()) && fs.existsSync(P.safeJoin(gameDir, rel));
  written.push(...zip.extractZip(zipPath, gameDir, { map: (name) => { const rel = map(name); return keep(rel) ? null : rel; } }));
  return written;
}

/** Что запомнить в сборке о модпаке (для обновления). */
function packInfo(plan, origin, written) {
  return {
    source: (origin && origin.source) || null,
    id: (origin && origin.id) || null,
    fileId: (origin && origin.fileId) || null,
    name: plan.name,
    version: (origin && origin.version) || plan.version || null,
    // только содержимое — его можно безопасно заменять при обновлении
    files: [...new Set(written)].filter((f) => /^(mods|resourcepacks|shaderpacks)\/[^/]+$/.test(f)).slice(0, 5000),
  };
}

/** Записывает в mods.json сведения об источнике файлов модпака (например, CurseForge), чтобы identify() не перебивал их на Modrinth. */
function savePackModsMeta(instId, downloads, existingMeta = null) {
  const metaFile = path.join(P.instanceDir(instId), 'mods.json');
  const meta = existingMeta || store.readJson(metaFile, {});
  let changed = false;
  for (const d of downloads || []) {
    if (!d || !d.meta || !d.path) continue;
    const rel = String(d.path).replace(/\\/g, '/');
    const key = rel.startsWith('mods/') ? rel.slice(5) : rel;
    if (!key) continue;
    const prev = meta[key] || {};
    meta[key] = { ...prev, ...d.meta, title: d.meta.title || prev.title, icon: prev.icon };
    changed = true;
  }
  if (changed || existingMeta) store.writeJson(metaFile, meta);
}

async function importPack(zipPath, emit, deps, origin) {
  const plan = await readPack(zipPath, emit, deps);
  const inst = store.createInstance({ name: plan.name, mcVersion: plan.mcVersion, loader: plan.loader, loaderVersion: plan.loaderVersion });
  const gameDir = P.gameDir(inst.id);
  let written;
  try {
    written = await applyPack(plan, zipPath, gameDir, emit, deps);
  } catch (e) {
    store.deleteInstance(inst.id); // не оставляем недоделанную сборку
    throw e;
  }
  savePackModsMeta(inst.id, plan.downloads);
  const fresh = store.getInstance(inst.id);
  fresh.modpack = packInfo(plan, origin || (await identifyPack(zipPath, plan, deps)), written);
  store.saveInstance(fresh);
  return { instance: store.getInstance(inst.id), skipped: plan.skipped };
}

/** Узнаём, откуда модпак, импортированный из файла (по SHA-1 на Modrinth) — тогда его можно обновлять. */
async function identifyPack(zipPath, plan, deps) {
  if (plan.kind !== 'mrpack') return null;
  try {
    const sha1 = crypto.createHash('sha1').update(fs.readFileSync(zipPath)).digest('hex');
    const mr = deps.providerFor('modrinth');
    const v = (await mr.byHashes([sha1]))[sha1];
    if (v && v.project_id) return { source: 'modrinth', id: v.project_id, fileId: v.id, version: v.version_number };
  } catch {
    /* без сети — обновлять можно будет только из файла */
  }
  return null;
}

function parseCurseLoader(manifest) {
  const loaders = (manifest.minecraft && manifest.minecraft.modLoaders) || [];
  const pick = loaders.find((l) => l.primary) || loaders[0];
  if (!pick || !pick.id) return { loader: 'vanilla', version: null };
  const i = pick.id.indexOf('-');
  const kind = i < 0 ? pick.id : pick.id.slice(0, i);
  if (!['forge', 'fabric', 'quilt', 'neoforge'].includes(kind)) {
    throw new Error('Неподдерживаемый загрузчик в модпаке: ' + pick.id);
  }
  return { loader: kind, version: i < 0 ? null : pick.id.slice(i + 1) };
}

/** Импорт из локального файла. origin — откуда модпак (если ставили из каталога). */
async function importFile(zipPath, onProgress = () => {}, deps = mods.defaultDeps, origin = null) {
  const emit = (phase, done, total) => onProgress({ phase, done, total });
  return importPack(zipPath, emit, deps, origin);
}

async function search({ source, query, offset, limit, sort, category }, deps = mods.defaultDeps) {
  return mods.searchPaged(
    deps.providerFor(source),
    source,
    { query: String(query || '').slice(0, 100), offset: Math.max(0, Number(offset) || 0), type: 'modpack', sort: mods.cleanSort(sort), category: mods.cleanCategory(category) },
    limit,
  );
}

/** Импорт нескольких файлов подряд (перетаскивание или выбор в диалоге). Ошибка одного файла не мешает остальным. */
async function importPaths(paths, onProgress = () => {}, deps = mods.defaultDeps) {
  const out = [];
  for (const p of paths) {
    const name = path.basename(String(p));
    if (!/\.(mrpack|zip)$/i.test(name)) {
      out.push({ name, error: 'Поддерживаются файлы .mrpack и .zip' });
      continue;
    }
    try {
      out.push({ name, result: await importFile(p, onProgress, deps) });
    } catch (e) {
      out.push({ name, error: e.message });
    }
  }
  return out;
}

/** Доступные версии модпака из каталога (для выбора при установке или смене версии). */
async function versions({ source, id }, deps = mods.defaultDeps) {
  return deps.providerFor(source).listFiles({ id: String(id), type: 'modpack' });
}

/** Скачивает выбранную (или последнюю) версию модпака из каталога и импортирует. */
async function installFromCatalog(ref, onProgress = () => {}, deps = mods.defaultDeps) {
  const provider = deps.providerFor(ref.source);
  const file = await provider.resolveFile({ id: String(ref.id), type: 'modpack', fileId: ref.fileId });
  if (!file) throw new Error('У модпака нет доступных файлов');
  if (file.manual) return { manual: true, url: file.pageUrl, skipped: [] };
  const ext = /\.mrpack$/i.test(file.fileName) ? '.mrpack' : '.zip';
  const tmp = P.safeJoin(P.ensure(P.get().cache), 'modpack-' + crypto.randomBytes(6).toString('hex') + ext);
  onProgress({ phase: 'Скачиваю модпак', done: 0, total: 1 });
  try {
    await deps.download(file.url, tmp, { sha1: file.sha1, sha512: file.sha512 });
    return await importFile(tmp, onProgress, deps, { source: ref.source, id: String(ref.id), fileId: file.fileId || null, version: file.versionName || null });
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function parsePackVer(v) {
  const s = String(v || '').trim().replace(/^v(?=\d)/i, '');
  const m = /^(\d+(?:\.\d+)*)(?:[-+._ ]?(alpha|a|beta|b|rc|pre)[.-]?(\d+)?)?/i.exec(s);
  if (!m) return null;
  const nums = m[1].split('.').map(Number);
  const tagMap = { a: 1, alpha: 1, b: 2, beta: 2, pre: 3, rc: 4 };
  const tag = m[2] ? (tagMap[m[2].toLowerCase()] || 0) : 5; // 5 = стабильный release
  const preNum = m[3] ? Number(m[3]) : 0;
  return { nums, tag, preNum };
}

/** Сравнивает версии модпака: >0 если a новее b, <0 если старше, null если нельзя сравнить. */
function cmpPackVer(a, b) {
  const pa = parsePackVer(a);
  const pb = parsePackVer(b);
  if (!pa || !pb) return null;
  const len = Math.max(pa.nums.length, pb.nums.length);
  for (let i = 0; i < len; i++) {
    const d = (pa.nums[i] || 0) - (pb.nums[i] || 0);
    if (d !== 0) return d;
  }
  if (pa.tag !== pb.tag) return pa.tag - pb.tag;
  return pa.preNum - pb.preNum;
}

async function pickNewerPackFile(provider, mp) {
  if (typeof provider.listFiles === 'function') {
    const list = await provider.listFiles({ id: String(mp.id), type: 'modpack' }).catch(() => null);
    if (Array.isArray(list) && list.length) {
      const cur = list.find((v) => mp.fileId && String(v.fileId) === String(mp.fileId));
      const curVer = (cur && cur.name) || mp.version;
      const curTime = cur && cur.date ? Date.parse(cur.date) : NaN;
      const isSameChannel = (v) => !cur || cur.versionType !== 'release' || v.versionType === 'release';
      const newer = list.filter((v) => {
        if (!v || !v.fileId || (mp.fileId && String(v.fileId) === String(mp.fileId))) return false;
        if (!isSameChannel(v)) return false;
        const cmp = curVer ? cmpPackVer(v.name, curVer) : null;
        if (cmp !== null) return cmp > 0;
        const t = v.date ? Date.parse(v.date) : NaN;
        if (Number.isFinite(t) && Number.isFinite(curTime)) return t > curTime;
        return false;
      });
      if (newer.length) {
        newer.sort((a, b) => (cmpPackVer(b.name, a.name) || 0) || ((Date.parse(b.date || 0) || 0) - (Date.parse(a.date || 0) || 0)));
        return { fileId: newer[0].fileId, versionName: newer[0].name, manual: false, pageUrl: null };
      }
      return null;
    }
  }
  const file = await provider.resolveFile({ id: String(mp.id), type: 'modpack' });
  if (!file) return null;
  if (file.fileId && String(file.fileId) === String(mp.fileId)) return null;
  const cmp = mp.version && file.versionName ? cmpPackVer(file.versionName, mp.version) : null;
  if (cmp !== null && cmp <= 0) return null;
  return file;
}

// ---------- обновление модпака на месте ----------
/** Есть ли новая версия модпака: { available, current, latest } или { known:false }, если источник неизвестен. */
async function checkUpdate(instId, deps = mods.defaultDeps) {
  const inst = store.getInstance(instId);
  const mp = inst.modpack;
  if (!mp || !mp.source || !mp.id) return { known: false };
  const file = await pickNewerPackFile(deps.providerFor(mp.source), mp);
  if (!file) return { known: true, available: false, current: mp.version || null };
  return { known: true, available: true, current: mp.version || null, latest: file.versionName || null, manual: !!file.manual, url: file.pageUrl };
}

/**
 * Обновляет модпак в той же сборке: миры, скриншоты, свои моды и настройки игрока остаются.
 * Старые файлы модпака (моды/ресурспаки/шейдеры), которых нет в новой версии, убираются;
 * новые скачиваются; настройки модпака (config и т.п.) обновляются, options.txt не трогается.
 * zipPath — если обновляем из своего файла; иначе скачиваем последнюю версию из источника.
 */
async function updatePack(instId, { zipPath = null, fileId = null } = {}, onProgress = () => {}, deps = mods.defaultDeps) {
  const inst = store.getInstance(instId);
  const mp = inst.modpack || {};
  const emit = (phase, done, total) => onProgress({ phase, done, total, instId });
  let tmp = null;
  let origin = null;
  if (!zipPath) {
    if (!mp.source || !mp.id) throw new Error('Неизвестно, откуда этот модпак — обновите его из файла');
    const provider = deps.providerFor(mp.source);
    let targetFileId = fileId;
    if (!targetFileId) {
      const newer = await pickNewerPackFile(provider, mp);
      if (!newer) return { upToDate: true, version: mp.version };
      targetFileId = newer.fileId;
    }
    const file = await provider.resolveFile({ id: String(mp.id), type: 'modpack', fileId: targetFileId || undefined });
    if (!file) throw new Error('У модпака нет доступных файлов');
    if (file.manual) return { manual: true, url: file.pageUrl };
    if (!fileId && file.fileId && String(file.fileId) === String(mp.fileId)) return { upToDate: true, version: mp.version };
    const ext = /\.mrpack$/i.test(file.fileName) ? '.mrpack' : '.zip';
    tmp = P.safeJoin(P.ensure(P.get().cache), 'modpack-' + crypto.randomBytes(6).toString('hex') + ext);
    emit('Скачиваю модпак', 0, 1);
    await deps.download(file.url, tmp, { sha1: file.sha1, sha512: file.sha512 });
    zipPath = tmp;
    origin = { source: mp.source, id: mp.id, fileId: file.fileId || null, version: file.versionName || null };
  }
  try {
    const plan = await readPack(zipPath, emit, deps);
    const gameDir = P.gameDir(instId);
    const newFiles = new Set(plan.downloads.map((d) => String(d.path).replace(/\\/g, '/')));
    // резервная копия заменяемых файлов — если что-то пойдёт не так, вернём как было
    const backup = path.join(P.instanceDir(instId), 'modpack-backup');
    fs.rmSync(backup, { recursive: true, force: true });
    const removed = [];
    for (const rel of mp.files || []) {
      if (newFiles.has(rel) || !/^(mods|resourcepacks|shaderpacks)\/[^/]+$/.test(rel)) continue;
      for (const f of [rel, rel + '.disabled']) {
        const full = P.safeJoin(gameDir, f);
        if (!fs.existsSync(full)) continue;
        const to = P.safeJoin(backup, f);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.renameSync(full, to);
        removed.push(f);
      }
    }
    let written;
    try {
      written = await applyPack(plan, zipPath, gameDir, emit, deps, { keepExisting: true });
    } catch (e) {
      for (const f of removed) { // откат
        const to = P.safeJoin(gameDir, f);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        try { fs.renameSync(P.safeJoin(backup, f), to); } catch {}
      }
      throw e;
    }
    // файл модпака, который игрок выключил, остаётся выключенным
    for (const rel of newFiles) {
      const on = P.safeJoin(gameDir, rel);
      if (fs.existsSync(on) && fs.existsSync(on + '.disabled')) {
        fs.rmSync(on + '.disabled', { force: true });
        fs.renameSync(on, on + '.disabled');
      }
    }
    // убираем из описания модов записи об удалённых файлах
    const metaFile = path.join(P.instanceDir(instId), 'mods.json');
    const meta = store.readJson(metaFile, {});
    for (const f of removed) {
      const rel = f.replace(/\.disabled$/, '');
      delete meta[rel.startsWith('mods/') ? rel.slice(5) : rel];
    }
    savePackModsMeta(instId, plan.downloads, meta);
    const fresh = store.getInstance(instId);
    const changedGame = fresh.mcVersion !== plan.mcVersion || fresh.loader !== plan.loader || (plan.loaderVersion && fresh.loaderVersion !== plan.loaderVersion);
    fresh.mcVersion = plan.mcVersion;
    fresh.loader = plan.loader;
    if (plan.loaderVersion || changedGame) fresh.loaderVersion = plan.loaderVersion || null;
    if (changedGame) fresh.launchVersionId = null; // игра/загрузчик поставятся заново при запуске
    fresh.modpack = packInfo(plan, origin || { source: mp.source, id: mp.id, fileId: mp.fileId, version: plan.version }, written);
    store.saveInstance(fresh);
    fs.rmSync(backup, { recursive: true, force: true });
    return { instance: store.getInstance(instId), skipped: plan.skipped, removed: removed.length, added: plan.downloads.length, version: fresh.modpack.version };
  } finally {
    if (tmp) fs.rmSync(tmp, { force: true });
  }
}

// ---------- экспорт своей сборки в .mrpack ----------
const EXPORT_PARTS = ['config', 'resourcepacks', 'shaderpacks', 'options', 'kubejs', 'defaultconfigs'];

function walkFiles(dir, base = '', out = [], limit = 20000) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    if (out.length >= limit) break;
    const rel = base ? base + '/' + e.name : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, rel, out, limit);
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

const LOADER_KEYS = { fabric: 'fabric-loader', quilt: 'quilt-loader', forge: 'forge', neoforge: 'neoforge' };

/**
 * Собирает .mrpack из сборки. Моды/паки, найденные на Modrinth, попадают в список скачивания (как положено
 * по формату), остальные — в overrides. opts: { name, version, include: ['config','resourcepacks',...], disabled: false }.
 */
async function exportMrpack(instId, outPath, opts = {}, onProgress = () => {}, deps = { ...mods.defaultDeps, loaderVersion: null }) {
  const inst = store.getInstance(instId);
  const include = new Set((opts.include || ['config', 'resourcepacks', 'shaderpacks']).filter((x) => EXPORT_PARTS.includes(x)));
  const gameDir = P.gameDir(instId);
  const emit = (phase, done, total) => onProgress({ phase, done, total, instId });
  let loaderVersion = inst.loaderVersion;
  if (inst.loader !== 'vanilla' && !loaderVersion) {
    loaderVersion = deps.loaderVersion ? await deps.loaderVersion(inst) : null;
    if (!loaderVersion) throw new Error('Запустите сборку хотя бы раз, чтобы лаунчер узнал версию загрузчика, или выберите её в настройках');
  }
  // содержимое, которое может уйти ссылками на Modrinth
  const candidates = [];
  const folders = [['mods', /\.jar$/i]];
  if (include.has('resourcepacks')) folders.push(['resourcepacks', /\.zip$/i]);
  if (include.has('shaderpacks')) folders.push(['shaderpacks', /\.zip$/i]);
  const overrides = [];
  for (const [folder, re] of folders) {
    const dir = path.join(gameDir, folder);
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && folder === 'shaderpacks') { for (const f of walkFiles(path.join(dir, e.name), e.name)) overrides.push(folder + '/' + f); continue; }
      if (!e.isFile()) continue;
      if (/\.disabled$/i.test(e.name) && !opts.disabled) continue;
      if (!re.test(e.name.replace(/\.disabled$/i, ''))) continue;
      candidates.push(folder + '/' + e.name);
    }
  }
  emit('Проверяю файлы на Modrinth', 0, candidates.length);
  const hashes = new Map();
  for (const rel of candidates) {
    const buf = await fs.promises.readFile(path.join(gameDir, rel));
    hashes.set(rel, { sha1: crypto.createHash('sha1').update(buf).digest('hex'), sha512: crypto.createHash('sha512').update(buf).digest('hex'), size: buf.length });
  }
  let found = {};
  try {
    if (hashes.size) found = await deps.providerFor('modrinth').byHashes([...new Set([...hashes.values()].map((h) => h.sha1))]);
  } catch {
    found = {}; // без сети всё уйдёт в overrides — модпак всё равно рабочий
  }
  const files = [];
  for (const rel of candidates) {
    const h = hashes.get(rel);
    const v = found[h.sha1];
    const f = v && (v.files || []).find((x) => x.hashes && x.hashes.sha1 === h.sha1);
    if (f && allowedMrpackUrl(f.url) && !/\.disabled$/i.test(rel)) {
      files.push({ path: rel, hashes: { sha1: h.sha1, sha512: h.sha512 }, env: { client: 'required', server: rel.startsWith('mods/') ? 'required' : 'unsupported' }, downloads: [f.url], fileSize: h.size });
    } else {
      overrides.push(rel);
    }
  }
  for (const part of ['config', 'kubejs', 'defaultconfigs']) {
    if (include.has(part) && fs.existsSync(path.join(gameDir, part))) for (const f of walkFiles(path.join(gameDir, part), part)) overrides.push(f);
  }
  if (include.has('options') && fs.existsSync(path.join(gameDir, 'options.txt'))) overrides.push('options.txt');

  const dependencies = { minecraft: inst.mcVersion };
  if (LOADER_KEYS[inst.loader]) dependencies[LOADER_KEYS[inst.loader]] = loaderVersion;
  const index = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: String(opts.version || '1.0.0').slice(0, 32),
    name: String(opts.name || inst.name).slice(0, 64),
    summary: 'Kivra Launcher',
    files,
    dependencies,
  };
  const w = zip.createZipWriter(outPath);
  try {
    w.add('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2)));
    let done = 0;
    for (const rel of overrides) {
      const name = rel.replace(/\.disabled$/i, '');
      w.add('overrides/' + name, await fs.promises.readFile(P.safeJoin(gameDir, rel)));
      emit('Упаковываю файлы', ++done, overrides.length);
    }
    w.close();
  } catch (e) {
    w.abort();
    throw e;
  }
  return { file: outPath, linked: files.length, included: overrides.length };
}

module.exports = { importFile, importPaths, installFromCatalog, search, versions, parseCurseLoader, readPack, checkUpdate, updatePack, exportMrpack, EXPORT_PARTS };
