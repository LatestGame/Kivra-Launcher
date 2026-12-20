'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./paths');
const { getJson } = require('./http');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
let manifestCache = null;
let manifestAt = 0;

async function manifest() {
  if (manifestCache && Date.now() - manifestAt < 10 * 60 * 1000) return manifestCache;
  const cacheFile = path.join(P.get().cache, 'version_manifest.json');
  try {
    manifestCache = await getJson(MANIFEST_URL);
    manifestAt = Date.now();
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(manifestCache));
  } catch (e) {
    // нет сети — пробуем последний сохранённый список
    try {
      manifestCache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      manifestAt = Date.now();
    } catch {
      throw e;
    }
  }
  return manifestCache;
}

async function listVersions() {
  const m = await manifest();
  return m.versions.map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }));
}

function versionFile(id) {
  return P.safeJoin(P.get().versions, id, id + '.json');
}

const rawVersionCache = new Map();

/** JSON версии как есть: с диска (с кэшем в памяти), иначе скачиваем и кладём в кэш. */
async function loadRaw(id) {
  const hit = rawVersionCache.get(id);
  if (hit) return hit;
  const file = versionFile(id);
  if (fs.existsSync(file)) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    rawVersionCache.set(id, parsed);
    return parsed;
  }
  const entry = (await manifest()).versions.find((v) => v.id === id);
  if (!entry) throw new Error('Неизвестная версия Minecraft: ' + id);
  const json = await getJson(entry.url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json));
  rawVersionCache.set(id, json);
  return json;
}

const libKey = (lib) => {
  const [g, a, , c] = String(lib.name).split(':');
  return [g, a, c || ''].join(':');
};

function mergeLibraries(childLibs, parentLibs) {
  const seen = new Set();
  const out = [];
  for (const lib of [...(childLibs || []), ...(parentLibs || [])]) {
    const k = libKey(lib);
    if (seen.has(k)) continue; // побеждает библиотека дочерней версии
    seen.add(k);
    out.push(lib);
  }
  return out;
}

function merge(parent, child) {
  const out = { ...parent, ...child };
  out.libraries = mergeLibraries(child.libraries, parent.libraries);
  if (parent.arguments || child.arguments) {
    out.arguments = {
      game: [...((parent.arguments && parent.arguments.game) || []), ...((child.arguments && child.arguments.game) || [])],
      jvm: [...((parent.arguments && parent.arguments.jvm) || []), ...((child.arguments && child.arguments.jvm) || [])],
    };
  }
  out.baseId = parent.baseId;
  out.id = child.id || parent.id;
  return out;
}

/** Полное описание версии с учётом inheritsFrom (Fabric/Quilt/Forge наследуют ванильную). */
async function resolve(id, depth = 0) {
  if (depth > 5) throw new Error('Слишком глубокая цепочка inheritsFrom');
  const raw = await loadRaw(id);
  if (!raw.inheritsFrom) return { ...raw, baseId: raw.id || id };
  const parent = await resolve(raw.inheritsFrom, depth + 1);
  return merge(parent, raw);
}

module.exports = { listVersions, loadRaw, resolve, versionFile, merge };
