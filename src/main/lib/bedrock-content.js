'use strict';
// Контент для Minecraft: Bedrock Edition из каталога CurseForge (официальный API, тот же ключ CurseForge):
// аддоны, карты, текстуры, скины и т.п. Файл скачивается и передаётся игре — Bedrock сам его импортирует.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const store = require('./store');
const zip = require('./zip');
const http = require('./http');

const API = 'https://api.curseforge.com/v1';
const MCPEDL_API = 'https://api.mcpedl.com/api/submissions';
const FALLBACK_GAME_ID = 78022; // Minecraft Bedrock в CurseForge (если список игр недоступен)
const SORT_FIELDS = { popular: 2, updated: 3, newest: 11 };
const FILE_HOSTS = ['edge.forgecdn.net', 'mediafilez.forgecdn.net', 'media.forgecdn.net'];
const BEDROCK_EXT = /\.(mcpack|mcaddon|mcworld|mctemplate)$/i;

function headers() {
  const key = store.getSecrets().curseforgeKey;
  if (!key) throw new Error('Нужен API-ключ CurseForge: «Настройки» → CurseForge. Ключ бесплатный: console.curseforge.com');
  return { 'x-api-key': key };
}

async function cfGet(url, deps) {
  try {
    return await deps.getJson(url, headers());
  } catch (e) {
    if (e && (e.status === 401 || e.status === 403)) {
      throw new Error('API-ключ CurseForge не подошёл или заблокирован — проверьте ключ в «Настройках»');
    }
    throw e;
  }
}

const defaultDeps = { getJson: (u, h) => http.getJson(u, h), download: (u, d, o) => http.download(u, d, o) };

let gameCache = null;
let classCache = null;

/** id игры «Minecraft Bedrock» в CurseForge (ищем по slug, чтобы не зависеть от числа). */
async function gameId(deps = defaultDeps) {
  if (gameCache) return gameCache;
  try {
    for (let index = 0; index < 500; index += 50) {
      const r = await cfGet(`${API}/games?index=${index}&pageSize=50`, deps);
      const hit = (r.data || []).find((g) => g.slug === 'minecraft-bedrock');
      if (hit) return (gameCache = hit.id);
      if (!r.data || r.data.length < 50) break;
    }
  } catch (e) {
    if (/ключ/i.test(e.message) || e.status === 401 || e.status === 403) throw e;
  }
  return (gameCache = FALLBACK_GAME_ID);
}

/** Разделы каталога Bedrock: [{ id, name, slug }]. */
async function classes(deps = defaultDeps) {
  if (classCache) return classCache;
  const g = await gameId(deps);
  const r = await cfGet(`${API}/categories?gameId=${g}&classesOnly=true`, deps);
  const list = (r.data || []).filter((c) => c && c.id && c.name).map((c) => ({ id: String(c.id), name: c.name, slug: c.slug || '' }));
  list.sort((a, b) => (a.slug === 'addons' ? -1 : b.slug === 'addons' ? 1 : a.name.localeCompare(b.name)));
  if (!list.length) throw new Error('Каталог Bedrock в CurseForge недоступен для этого ключа');
  return (classCache = list);
}

const LIMITS = [10, 20, 50, 100, 200];

function mcpedlKindMatch(x, kind) {
  if (!kind) return true;
  const cats = (x.categories || []).map((c) => String((c && (c.slug || c.name)) || c).toLowerCase());
  const text = `${x.title || ''} ${x.slug || ''}`.toLowerCase();
  if (kind === 'addons') return x.type_id === 1 || cats.includes('addons') || cats.includes('mods');
  if (kind === 'maps') return x.type_id === 2 || cats.includes('maps');
  if (kind === 'shaders') return (x.type_id === 3 || cats.includes('texture-packs')) && (cats.includes('shaders') || text.includes('shader') || text.includes('rtx'));
  if (kind === 'textures') return x.type_id === 3 || cats.includes('texture-packs');
  if (kind === 'skins') return x.type_id === 4 || cats.includes('skins') || text.includes('skin');
  return true;
}

async function searchMcpedl({ query = '', classId = '', sort = 'popular', limit = 20 } = {}, deps = defaultDeps) {
  const want = LIMITS.includes(Number(limit)) ? Number(limit) : 20;
  const sortMap = { popular: 'popular', updated: 'newest', newest: 'newest' };
  const pagesNeeded = classId ? 3 : Math.max(1, Math.ceil(want / 15));
  const reqs = Array.from({ length: Math.min(pagesNeeded, 5) }, (_, i) => {
    const qs = new URLSearchParams({ sort: sortMap[sort] || 'popular', page: String(i + 1) });
    if (query) qs.set('s', String(query).slice(0, 100));
    return deps.getJson(`${MCPEDL_API}?${qs}`, { Accept: 'application/json' });
  });
  const pages = await Promise.all(reqs);
  const seen = new Set();
  const items = [];
  for (const res of pages) {
    for (const x of (res && res.data) || []) {
      const slug = String(x.slug || x.id || '');
      if (!slug || seen.has(slug)) continue;
      if (!mcpedlKindMatch(x, classId)) continue;
      seen.add(slug);
      const files = Array.isArray(x.downloads) ? x.downloads : [];
      const best = files.find((f) => f && f.downloadUrl && allowedHost(f.downloadUrl) && (BEDROCK_EXT.test(f.filename || f.downloadUrl) || /\.zip$/i.test(f.filename || f.downloadUrl)));
      const icon = x.image || (Array.isArray(x.submission_images) && x.submission_images[0]) || null;
      items.push({
        source: 'mcpedl',
        id: slug,
        slug,
        title: x.title || slug,
        description: x.short_description || x.summary || '',
        icon,
        downloads: Number(x.downloadCount || 0),
        author: x.display_name || x.username || '',
        url: x.url && /^https:\/\//.test(x.url) ? x.url : `https://mcpedl.com/${encodeURIComponent(slug)}/`,
        fileUrl: best ? best.downloadUrl : null,
        fileName: best ? (best.filename || best.name || slug + '.mcpack') : null,
        restricted: !best,
        // для страницы мода: у MCPEDL нет отдельного API страницы, всё берём из выдачи
        summary: String(x.summary || x.short_description || '').slice(0, 20000),
        gallery: (Array.isArray(x.submission_images) ? x.submission_images : []).filter((u) => typeof u === 'string' && /^https:\/\//.test(u)).slice(0, 30),
        versions: (Array.isArray(x.tags) ? x.tags : []).map((t) => t && t.name).filter((n) => typeof n === 'string' && /^\d+\.\d+(\.\d+)?$/.test(n)),
        categories: (Array.isArray(x.cf_tags) ? x.cf_tags : []).map((t) => t && t.name).filter((n) => typeof n === 'string').slice(0, 6),
        updated: x.update_date ? String(x.update_date).replace(' ', 'T') : null,
      });
    }
  }
  return { total: items.length, items: items.slice(0, want) };
}

async function search({ source = 'curseforge', query = '', classId = '', sort = 'popular', offset = 0, limit = 20 } = {}, deps = defaultDeps) {
  if (source === 'mcpedl') return searchMcpedl({ query, classId, sort, limit }, deps);
  const g = await gameId(deps);
  const want = LIMITS.includes(Number(limit)) ? Number(limit) : 20;
  const pages = Math.ceil(want / 50);
  const results = await Promise.all(Array.from({ length: pages }, (_, i) => {
    const qs = new URLSearchParams({
      gameId: String(g),
      sortField: String(SORT_FIELDS[sort] || 2),
      sortOrder: 'desc',
      index: String(Math.max(0, Number(offset) || 0) + i * 50),
      pageSize: String(Math.min(50, want)),
    });
    if (query) qs.set('searchFilter', String(query).slice(0, 100));
    if (/^\d{1,9}$/.test(String(classId))) qs.set('classId', String(classId));
    return cfGet(`${API}/mods/search?${qs}`, deps);
  }));
  const seen = new Set();
  const items = [];
  for (const r of results) {
    for (const m of r.data || []) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      items.push({
        source: 'curseforge',
        id: String(m.id),
        title: m.name,
        description: m.summary,
        icon: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || null,
        downloads: m.downloadCount,
        author: (m.authors && m.authors[0] && m.authors[0].name) || '',
        url: (m.links && m.links.websiteUrl) || `https://www.curseforge.com/minecraft-bedrock`,
        restricted: m.allowModDistribution === false,
      });
    }
  }
  return { total: Math.max(0, ...results.map((r) => (r.pagination && r.pagination.totalCount) || 0)), items: items.slice(0, want) };
}

function allowedHost(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && FILE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * .zip, который Bedrock не открывает сам, превращаем в понятный ему тип:
 * manifest.json в корне — пак (.mcpack); паки в подпапках — аддон (.mcaddon); level.dat — мир (.mcworld).
 */
function bedrockKind(zipPath) {
  const names = zip.listEntries(zipPath).map((n) => n.replace(/\\/g, '/'));
  if (names.includes('manifest.json')) return '.mcpack';
  if (names.includes('level.dat')) return '.mcworld';
  if (names.some((n) => /^[^/]+\/manifest\.json$/.test(n))) return '.mcaddon';
  if (names.some((n) => /^[^/]+\/level\.dat$/.test(n))) return null; // мир во вложенной папке — Bedrock так не примет
  return null;
}

const safeName = (s) => String(s || 'file').replace(/[^\p{L}\p{N}_.+()\[\] -]/gu, '_').replace(/^\.+/, '').slice(0, 120) || 'file';

async function downloadAndOpen(url, rawName, title, sha1, { openPath }, deps) {
  if (!allowedHost(url)) throw new Error('Файл лежит на неизвестном сайте — скачайте его со страницы проекта');
  const dir = P.ensure(path.join(P.get().cache, 'bedrock'));
  const name = safeName(rawName);
  if (!BEDROCK_EXT.test(name) && !/\.zip$/i.test(name)) {
    throw new Error('Этот файл не для Bedrock (нужен .mcpack, .mcaddon, .mcworld или .zip)');
  }
  const dest = P.safeJoin(dir, crypto.randomBytes(4).toString('hex') + '-' + name);
  await deps.download(url, dest, sha1 ? { sha1 } : {});
  let ready = dest;
  if (/\.zip$/i.test(dest)) {
    const ext = bedrockKind(dest);
    if (!ext) {
      fs.rmSync(dest, { force: true });
      throw new Error('Внутри архива нет пака или мира Bedrock — откройте страницу проекта и посмотрите инструкцию автора');
    }
    ready = dest.replace(/\.zip$/i, ext);
    fs.renameSync(dest, ready);
  }
  const err = await openPath(ready);
  if (err) throw new Error(err);
  return { title: title || name, file: path.basename(ready) };
}

/**
 * Скачивает последний файл проекта и передаёт игре (openPath открывает его в Bedrock — игра импортирует сама).
 * Возвращает { title, file } или { manual, url }, если требуется страница проекта.
 */
async function install(idOrItem, { openPath }, deps = defaultDeps) {
  if (idOrItem && typeof idOrItem === 'object' && idOrItem.source === 'mcpedl') {
    const page = (idOrItem.url && /^https:\/\//.test(idOrItem.url)) ? idOrItem.url : `https://mcpedl.com/${encodeURIComponent(idOrItem.slug || idOrItem.id || '')}/`;
    if (!idOrItem.fileUrl || !allowedHost(idOrItem.fileUrl)) {
      return { manual: true, url: page, title: idOrItem.title || 'MCPEDL' };
    }
    return downloadAndOpen(idOrItem.fileUrl, idOrItem.fileName || (idOrItem.slug + '.mcpack'), idOrItem.title, null, { openPath }, deps);
  }
  const id = String(idOrItem || '');
  if (!/^\d{1,10}$/.test(id)) throw new Error('Неизвестный проект');
  const proj = (await cfGet(`${API}/mods/${id}`, deps)).data || {};
  const page = (proj.links && proj.links.websiteUrl) || 'https://www.curseforge.com/minecraft-bedrock';
  const files = ((await cfGet(`${API}/mods/${id}/files?pageSize=20`, deps)).data || [])
    .filter((f) => f && f.isAvailable !== false)
    .sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
  const file = files.find((f) => f.releaseType === 1) || files[0];
  if (!file) throw new Error('У проекта нет доступных файлов');
  if (!file.downloadUrl) return { manual: true, url: page, title: proj.name };
  const sha1 = (file.hashes || []).find((h) => h.algo === 1);
  return downloadAndOpen(file.downloadUrl, file.fileName, proj.name, sha1 && sha1.value, { openPath }, deps);
}

/** Чистим старые скачанные файлы (Bedrock к этому времени уже импортировал их к себе). */
function cleanupCache(maxAgeMs = 7 * 24 * 3600 * 1000) {
  const dir = path.join(P.get().cache, 'bedrock');
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > maxAgeMs) { fs.rmSync(full, { force: true, recursive: true }); n++; }
    } catch {}
  }
  return n;
}

/** mcpedl.com: открытого API нет, файлы раздаются через страницы сайта — открываем разделы в браузере. */
const MCPEDL = [
  ['Моды', 'https://mcpedl.com/category/mods/'],
  ['Карты', 'https://mcpedl.com/category/maps/'],
  ['Текстуры', 'https://mcpedl.com/category/texture-packs/'],
  ['Шейдеры', 'https://mcpedl.com/category/texture-packs/shaders/'],
  ['Скины', 'https://mcpedl.com/category/skins/'],
];

const _reset = () => { gameCache = null; classCache = null; };

module.exports = { gameId, classes, search, install, bedrockKind, cleanupCache, allowedHost, MCPEDL, FALLBACK_GAME_ID, _reset };
