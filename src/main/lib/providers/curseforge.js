'use strict';
const { getJson, postJson } = require('../http');

const API = 'https://api.curseforge.com/v1';
const GAME_MINECRAFT = 432;
const CLASS_IDS = { mod: 6, resourcepack: 12, shader: 6552, modpack: 4471 };
const LOADER_IDS = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const REQUIRED_DEP = 3;
const SORT_FIELDS = { popular: 2, updated: 3, newest: 11 };
const RELEASE_NAMES = { 1: 'release', 2: 'beta', 3: 'alpha' };

/** Для Quilt сначала ищем моды Quilt, затем совместимые Fabric. */
function loaderTypes(loader) {
  if (loader === 'quilt') return [LOADER_IDS.quilt, LOADER_IDS.fabric];
  return LOADER_IDS[loader] ? [LOADER_IDS[loader]] : [];
}

function classId(type) {
  const c = CLASS_IDS[type || 'mod'];
  if (!c) throw new Error('Неизвестный тип контента: ' + type);
  return c;
}

function create(apiKey) {
  if (!apiKey) {
    throw new Error('Нужен API-ключ CurseForge: «Настройки» → CurseForge. Ключ бесплатный: console.curseforge.com');
  }
  const headers = { 'x-api-key': apiKey };
  const get = async (path) => {
    try {
      return await getJson(API + path, headers);
    } catch (e) {
      if (e && (e.status === 401 || e.status === 403)) {
        throw new Error('API-ключ CurseForge не подошёл или заблокирован — проверьте ключ в «Настройках»');
      }
      throw e;
    }
  };

  async function search({ query, mc, loader, offset = 0, limit = 20, type = 'mod', sort, category }) {
    const qs = new URLSearchParams({
      gameId: String(GAME_MINECRAFT),
      classId: String(classId(type)),
      sortField: String(SORT_FIELDS[sort] || 2), // по умолчанию — популярность
      sortOrder: 'desc',
      index: String(offset),
      pageSize: String(limit),
    });
    if (query) qs.set('searchFilter', query);
    if (/^\d{1,9}$/.test(String(category || ''))) qs.set('categoryId', String(category));
    if (mc && type !== 'modpack') qs.set('gameVersion', mc);
    if (type === 'mod' && LOADER_IDS[loader]) qs.set('modLoaderType', String(LOADER_IDS[loader]));
    const data = await get(`/mods/search?${qs}`);
    return {
      total: (data.pagination && data.pagination.totalCount) || 0,
      items: (data.data || []).map((m) => ({
        source: 'curseforge',
        id: String(m.id),
        slug: m.slug,
        title: m.name,
        description: m.summary,
        icon: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || null,
        downloads: m.downloadCount,
        author: (m.authors && m.authors[0] && m.authors[0].name) || '',
        url: (m.links && m.links.websiteUrl) || `https://www.curseforge.com/projects/${m.id}`,
        restricted: m.allowModDistribution === false,
      })),
    };
  }

  const catCache = {};
  /** Категории CurseForge (подкатегории выбранного типа контента). */
  async function categories(type = 'mod') {
    const cid = classId(type);
    if (!catCache[cid]) {
      catCache[cid] = get(`/categories?gameId=${GAME_MINECRAFT}&classId=${cid}`).catch((e) => { delete catCache[cid]; throw e; });
    }
    const res = await catCache[cid];
    return (res.data || []).filter((c) => !c.isClass && c.parentCategoryId === cid).map((c) => ({ id: String(c.id), name: c.slug || c.name, title: c.name }));
  }

  async function getProject(id) {
    const m = (await get(`/mods/${encodeURIComponent(id)}`)).data;
    return { title: m.name, icon: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || null, url: (m.links && m.links.websiteUrl) || `https://www.curseforge.com/projects/${m.id}` };
  }

  async function details(id) {
    const [m, desc] = await Promise.all([
      get(`/mods/${encodeURIComponent(id)}`).then((r) => r.data),
      get(`/mods/${encodeURIComponent(id)}/description`).then((r) => r.data).catch(() => ''),
    ]);
    const http = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
    const idx = m.latestFilesIndexes || [];
    const LN = { 1: 'forge', 4: 'fabric', 5: 'quilt', 6: 'neoforge' };
    return {
      source: 'curseforge',
      id: String(m.id),
      slug: m.slug,
      type: m.classId === 4471 ? 'modpack' : m.classId === 12 ? 'resourcepack' : m.classId === 6552 ? 'shader' : 'mod',
      title: m.name,
      summary: m.summary || '',
      icon: (m.logo && (m.logo.thumbnailUrl || m.logo.url)) || null,
      downloads: m.downloadCount || 0,
      followers: m.thumbsUpCount || 0,
      author: (m.authors && m.authors[0] && m.authors[0].name) || '',
      categories: (m.categories || []).map((c) => c.name).filter(Boolean),
      gameVersions: [...new Set(idx.map((f) => f.gameVersion).filter(Boolean))],
      loaders: [...new Set(idx.map((f) => LN[f.modLoader]).filter(Boolean))],
      environment: { client: '', server: '' },
      gallery: (m.screenshots || []).map((g) => ({ url: g.url, thumb: g.thumbnailUrl || g.url, title: g.title || '', featured: false })).filter((g) => http(g.url)),
      links: { issues: http(m.links && m.links.issuesUrl), source: http(m.links && m.links.sourceUrl), wiki: http(m.links && m.links.wikiUrl), discord: null },
      updated: m.dateModified || null,
      body: { kind: 'html', text: String(desc || '').slice(0, 200000) },
      url: (m.links && m.links.websiteUrl) || `https://www.curseforge.com/projects/${m.id}`,
    };
  }

  async function toFile(f, id) {
    const sha1 = (f.hashes || []).find((h) => h.algo === 1);
    const out = {
      fileName: f.fileName,
      url: f.downloadUrl || null,
      sha1: sha1 && sha1.value,
      size: f.fileLength,
      fileId: String(f.id),
      versionName: f.displayName,
      versionType: RELEASE_NAMES[f.releaseType] || 'release',
      date: f.fileDate,
      deps: (f.dependencies || [])
        .filter((d) => d.relationType === REQUIRED_DEP)
        .map((d) => ({ source: 'curseforge', id: String(d.modId) })),
    };
    if (!out.url) {
      // Автор запретил скачивание сторонними программами — уважаем это и отправляем на сайт.
      const proj = await getProject(id);
      out.manual = true;
      out.pageUrl = `${proj.url.replace(/\/$/, '')}/files/${f.id}`;
    }
    return out;
  }

  function filesQuery({ mc, modLoaderType }) {
    const qs = new URLSearchParams({ pageSize: '50' });
    if (mc) qs.set('gameVersion', mc);
    if (modLoaderType) qs.set('modLoaderType', String(modLoaderType));
    return qs.toString();
  }

  const byPriority = (a, b) => (a.releaseType || 3) - (b.releaseType || 3) || new Date(b.fileDate) - new Date(a.fileDate);

  async function resolveFile({ id, mc, loader, type = 'mod', fileId }) {
    if (fileId) {
      const f = (await get(`/mods/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`)).data;
      return toFile(f, id);
    }
    const passes = type === 'mod' && loader ? loaderTypes(loader) : [null];
    for (const modLoaderType of passes) {
      const files = ((await get(`/mods/${encodeURIComponent(id)}/files?${filesQuery({ mc, modLoaderType })}`)).data || []).filter(
        (f) => f.isAvailable !== false && (!mc || !Array.isArray(f.gameVersions) || !f.gameVersions.length || f.gameVersions.includes(mc))
      );
      files.sort(byPriority);
      if (files[0]) return toFile(files[0], id);
    }
    return null;
  }

  async function listFiles({ id, mc, loader, type = 'mod' }) {
    const passes = type === 'mod' && loader ? loaderTypes(loader) : [null];
    const out = [];
    for (const modLoaderType of passes) {
      const files = ((await get(`/mods/${encodeURIComponent(id)}/files?${filesQuery({ mc, modLoaderType })}`)).data || []).filter(
        (f) => f.isAvailable !== false && (!mc || !Array.isArray(f.gameVersions) || !f.gameVersions.length || f.gameVersions.includes(mc))
      );
      files.sort((a, b) => new Date(b.fileDate) - new Date(a.fileDate));
      for (const f of files) {
        const mcs = (f.gameVersions || []).filter((g) => /^\d+\.\d+/.test(String(g)));
        out.push({
          fileId: String(f.id),
          name: f.displayName || f.fileName,
          versionType: RELEASE_NAMES[f.releaseType] || 'release',
          date: f.fileDate,
          mc: mcs.length ? mcs.join(', ') : null,
        });
      }
      if (out.length) break;
    }
    return out.slice(0, 40);
  }

  /** Данные файлов по id (для импорта модпаков CurseForge). */
  async function filesByIds(fileIds) {
    const out = [];
    for (let i = 0; i < fileIds.length; i += 50) {
      const res = await postJson(`${API}/mods/files`, { fileIds: fileIds.slice(i, i + 50) }, headers);
      out.push(...(res.data || []));
    }
    return out;
  }

  /** Распознаёт файлы по отпечатку (murmur2): { fingerprint: { modId, fileId, displayName, fileName } }. */
  async function byFingerprints(prints) {
    const out = {};
    for (let i = 0; i < prints.length; i += 200) {
      const res = await postJson(`${API}/fingerprints/${GAME_MINECRAFT}`, { fingerprints: prints.slice(i, i + 200) }, headers);
      for (const m of (res.data && res.data.exactMatches) || []) {
        const f = m.file || {};
        if (m.id && f.id) out[String(f.fileFingerprint || (m.file && m.file.fileFingerprint))] = { modId: String(m.id), fileId: String(f.id), displayName: f.displayName, fileName: f.fileName };
      }
    }
    return out;
  }

  return { search, categories, resolveFile, listFiles, getProject, details, filesByIds, byFingerprints };
}

/**
 * Отпечаток файла CurseForge: MurmurHash2 (seed 1) по байтам без пробельных символов (9, 10, 13, 32).
 */
function fingerprint(buf) {
  let len = 0;
  for (let i = 0; i < buf.length; i++) { const b = buf[i]; if (b !== 9 && b !== 10 && b !== 13 && b !== 32) len++; }
  const m = 0x5bd1e995;
  let h = (1 ^ len) >>> 0;
  let k = 0;
  let shift = 0;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 9 || b === 10 || b === 13 || b === 32) continue;
    k |= b << shift;
    shift += 8;
    if (shift === 32) {
      k = Math.imul(k, m) >>> 0;
      k ^= k >>> 24;
      k = Math.imul(k, m) >>> 0;
      h = (Math.imul(h, m) ^ k) >>> 0;
      k = 0;
      shift = 0;
    }
  }
  if (shift > 0) {
    h ^= k;
    h = Math.imul(h, m) >>> 0;
  }
  h ^= h >>> 13;
  h = Math.imul(h, m) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

module.exports = { create, loaderTypes, fingerprint };
