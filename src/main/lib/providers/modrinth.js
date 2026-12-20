'use strict';
const { getJson, postJson } = require('../http');

const API = 'https://api.modrinth.com/v2';
// Quilt умеет загружать моды Fabric
const LOADERS = { fabric: ['fabric'], quilt: ['quilt', 'fabric'], forge: ['forge'], neoforge: ['neoforge'] };
const TYPES = { mod: 'mod', resourcepack: 'resourcepack', shader: 'shader', modpack: 'modpack' };
const TYPE_RANK = { release: 0, beta: 1, alpha: 2 };
const enc = encodeURIComponent;

function projectType(type) {
  const t = TYPES[type || 'mod'];
  if (!t) throw new Error('Неизвестный тип контента: ' + type);
  return t;
}

const SORTS = { popular: 'downloads', updated: 'updated', newest: 'newest' };
const CAT_RE = /^[a-z0-9-]{1,32}$/;
let catCache = null;

/** Категории Modrinth для типа контента (с сайта, кэшируются на время работы). */
async function categories(type = 'mod') {
  const pt = projectType(type);
  if (!catCache) catCache = getJson(`${API}/tag/category`).catch((e) => { catCache = null; throw e; });
  const all = await catCache;
  return all.filter((c) => c.project_type === pt).map((c) => ({ id: c.name, name: c.name }));
}

async function search({ query, mc, loader, offset = 0, limit = 20, type = 'mod', sort, category }) {
  const pt = projectType(type);
  const facets = [[`project_type:${pt}`]];
  if (mc && type !== 'modpack') facets.push([`versions:${mc}`]);
  if (type === 'mod' && LOADERS[loader]) facets.push(LOADERS[loader].map((l) => `categories:${l}`));
  if (category && CAT_RE.test(String(category))) facets.push([`categories:${category}`]);
  const qs = new URLSearchParams({
    query: query || '',
    facets: JSON.stringify(facets),
    offset: String(offset),
    limit: String(limit),
    index: SORTS[sort] || (query ? 'relevance' : 'downloads'),
  });
  const data = await getJson(`${API}/search?${qs}`);
  return {
    total: data.total_hits || 0,
    items: (data.hits || []).map((h) => ({
      source: 'modrinth',
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      icon: h.icon_url || null,
      downloads: h.downloads,
      author: h.author,
      url: `https://modrinth.com/${pt}/${h.slug}`,
    })),
  };
}

async function getProject(id) {
  const p = await getJson(`${API}/project/${enc(id)}`);
  return { title: p.title, icon: p.icon_url || null, url: `https://modrinth.com/${p.project_type || 'mod'}/${p.slug}` };
}

/** Полная карточка проекта для страницы мода/сборки: описание, галерея, совместимость, ссылки. */
async function details(id) {
  const [p, members] = await Promise.all([
    getJson(`${API}/project/${enc(id)}`),
    getJson(`${API}/project/${enc(id)}/members`).catch(() => []),
  ]);
  const owner = (members || []).find((m) => /owner/i.test(m.role || '')) || (members || [])[0];
  const http = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
  return {
    source: 'modrinth',
    id: p.id,
    slug: p.slug,
    type: p.project_type,
    title: p.title,
    summary: p.description || '',
    icon: p.icon_url || null,
    downloads: p.downloads || 0,
    followers: p.followers || 0,
    author: owner && owner.user ? owner.user.username : '',
    categories: [...(p.categories || []), ...(p.additional_categories || [])].filter((c) => !['fabric', 'forge', 'quilt', 'neoforge', 'minecraft'].includes(c)),
    gameVersions: p.game_versions || [],
    loaders: p.loaders || [],
    environment: { client: p.client_side || '', server: p.server_side || '' },
    gallery: (p.gallery || []).map((g) => ({ url: g.url, thumb: g.raw_url || g.url, title: g.title || '', featured: !!g.featured })).filter((g) => http(g.url)),
    links: { issues: http(p.issues_url), source: http(p.source_url), wiki: http(p.wiki_url), discord: http(p.discord_url) },
    updated: p.updated || null,
    body: { kind: 'markdown', text: String(p.body || '').slice(0, 200000) },
    url: `https://modrinth.com/${p.project_type || 'mod'}/${p.slug}`,
  };
}

/** Лучшая версия: сначала по приоритету загрузчика, затем release > beta > alpha, затем новее. */
function pickVersion(versions, loaders) {
  const passes = loaders && loaders.length ? loaders : [null];
  for (const l of passes) {
    const candidates = versions
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => l === null || (v.loaders || []).includes(l))
      .sort((a, b) => (TYPE_RANK[a.v.version_type] ?? 3) - (TYPE_RANK[b.v.version_type] ?? 3) || a.i - b.i);
    if (candidates.length) return candidates[0].v;
  }
  return null;
}

function toFile(v) {
  if (!v || !v.files || !v.files.length) return null;
  const file = v.files.find((f) => f.primary) || v.files[0];
  return {
    fileName: file.filename,
    url: file.url,
    sha512: file.hashes && file.hashes.sha512,
    sha1: file.hashes && file.hashes.sha1,
    size: file.size,
    fileId: v.id,
    versionName: v.version_number,
    versionType: v.version_type,
    date: v.date_published,
    deps: (v.dependencies || [])
      .filter((d) => d.dependency_type === 'required' && d.project_id)
      .map((d) => ({ source: 'modrinth', id: d.project_id })),
  };
}

function versionQuery({ mc, loaders }) {
  const qs = new URLSearchParams();
  if (mc) qs.set('game_versions', JSON.stringify([mc]));
  if (loaders) qs.set('loaders', JSON.stringify(loaders));
  return qs.toString();
}

/** Подбирает файл. С fileId берёт именно эту версию; без mc/loader (модпаки) — просто лучшую. */
async function resolveFile({ id, mc, loader, type = 'mod', fileId }) {
  if (fileId) return toFile(await getJson(`${API}/version/${enc(fileId)}`));
  const loaders = type === 'mod' ? LOADERS[loader] : null;
  if (type === 'mod' && !loaders) return null;
  const versions = await getJson(`${API}/project/${enc(id)}/version?${versionQuery({ mc, loaders })}`);
  return toFile(pickVersion(versions, loaders));
}

/** Список доступных версий для ручного выбора. */
async function listFiles({ id, mc, loader, type = 'mod' }) {
  const loaders = type === 'mod' ? LOADERS[loader] : null;
  const versions = await getJson(`${API}/project/${enc(id)}/version?${versionQuery({ mc, loaders })}`);
  return versions.slice(0, type === 'modpack' ? 100 : 40).map((v) => ({
    fileId: v.id,
    name: v.version_number || v.name,
    versionType: v.version_type,
    date: v.date_published,
    mc: Array.isArray(v.game_versions) && v.game_versions.length ? v.game_versions.join(', ') : null,
  }));
}

/** Версии по SHA-1 файлов: { [sha1]: version } (только найденные на Modrinth). */
async function byHashes(hashes) {
  const out = {};
  for (let i = 0; i < hashes.length; i += 500) {
    Object.assign(out, await postJson(`${API}/version_files`, { hashes: hashes.slice(i, i + 500), algorithm: 'sha1' }));
  }
  return out;
}

/** Названия проектов по id. */
async function projectsByIds(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 200) {
    out.push(...(await getJson(`${API}/projects?ids=${enc(JSON.stringify(ids.slice(i, i + 200)))}`)));
  }
  return out;
}

module.exports = { categories, search, resolveFile, listFiles, getProject, details, pickVersion, byHashes, projectsByIds };
