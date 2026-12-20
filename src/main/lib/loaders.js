'use strict';
// Установка загрузчиков модов: Fabric, Quilt (профиль JSON) и Forge, NeoForge (официальный установщик).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const P = require('./paths');
const { getJson, download } = require('./http');

const enc = encodeURIComponent;

// ---------- Fabric / Quilt ----------
const META = {
  fabric: 'https://meta.fabricmc.net/v2',
  quilt: 'https://meta.quiltmc.org/v3',
};

async function latestFabricLike(kind, mc) {
  const list = await getJson(`${META[kind]}/versions/loader/${enc(mc)}`);
  const pick =
    kind === 'fabric'
      ? list.find((x) => x.loader && x.loader.stable) || list[0]
      : list.find((x) => x.loader && !/alpha|beta|pre/i.test(x.loader.version)) || list[0];
  if (!pick) throw new Error(`${kind === 'fabric' ? 'Fabric' : 'Quilt'} не поддерживает Minecraft ${mc}`);
  return pick.loader.version;
}

async function installFabricLike(kind, mc, loaderVersion) {
  const ver = loaderVersion || (await latestFabricLike(kind, mc));
  const profile = await getJson(`${META[kind]}/versions/loader/${enc(mc)}/${enc(ver)}/profile/json`);
  if (!profile.id) throw new Error('Неожиданный ответ сервера загрузчика');
  const file = P.safeJoin(P.get().versions, profile.id, profile.id + '.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(profile));
  return { versionId: profile.id, loaderVersion: ver };
}

// ---------- Forge / NeoForge ----------
function cmpVersion(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function latestForge(mc) {
  const promos = (await getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos || {};
  const v = promos[`${mc}-recommended`] || promos[`${mc}-latest`];
  if (!v) throw new Error(`Для Minecraft ${mc} нет сборки Forge`);
  return v;
}

/** NeoForge: для 1.A.B версия начинается с "A.B." (1.21 -> "21.0."). */
function neoForgePrefix(mc) {
  const parts = String(mc).split('.');
  if (parts[0] === '1') return `${parts[1]}.${parts[2] || '0'}.`;
  return parts.join('.') + '.';
}

async function latestNeoForge(mc) {
  const data = await getJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
  const prefix = neoForgePrefix(mc);
  const matching = (data.versions || []).filter((v) => v.startsWith(prefix));
  if (!matching.length) {
    throw new Error(`Для Minecraft ${mc} нет сборки NeoForge (для 1.20.1 используйте Forge)`);
  }
  const stable = matching.filter((v) => !/alpha|beta/i.test(v));
  return (stable.length ? stable : matching).sort(cmpVersion).pop();
}

// ---------- список версий загрузчика (для выбора из списка) ----------
const lvCache = new Map(); // kind:mc -> { at, list }

/**
 * Версии загрузчика для версии игры, новые сверху: [{ version, stable, recommended }].
 * deps.getJson подменяется в тестах.
 */
async function listVersions(kind, mc, deps = { getJson }) {
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(String(mc || ''))) throw new Error('Некорректная версия Minecraft');
  const key = kind + ':' + mc;
  const hit = lvCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.list;
  let list = [];
  if (kind === 'fabric' || kind === 'quilt') {
    const raw = await deps.getJson(`${META[kind]}/versions/loader/${enc(mc)}`);
    list = (raw || []).filter((x) => x && x.loader && x.loader.version).map((x) => ({
      version: x.loader.version,
      stable: kind === 'fabric' ? !!x.loader.stable : !/alpha|beta|pre|rc/i.test(x.loader.version),
    }));
  } else if (kind === 'forge') {
    const [meta, promos] = await Promise.all([
      deps.getJson('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json'),
      deps.getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json').catch(() => ({})),
    ]);
    const p = (promos && promos.promos) || {};
    const rec = p[`${mc}-recommended`];
    const latest = p[`${mc}-latest`];
    list = ((meta && meta[mc]) || [])
      .map((full) => String(full).startsWith(mc + '-') ? String(full).slice(mc.length + 1) : String(full))
      .map((v) => v.replace(new RegExp('-' + mc.replace(/\./g, '\\.') + '$'), '')) // старые: 1.7.10-10.13.4.1614-1.7.10
      .sort((a, b) => cmpVersion(b, a))
      .map((v) => ({ version: v, stable: true, recommended: v === rec || undefined, latest: v === latest || undefined }));
  } else if (kind === 'neoforge') {
    const data = await deps.getJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
    const prefix = neoForgePrefix(mc);
    list = (data.versions || []).filter((v) => v.startsWith(prefix)).sort((a, b) => cmpVersion(b, a))
      .map((v) => ({ version: v, stable: !/alpha|beta/i.test(v) }));
  } else {
    return [];
  }
  list = list.filter((x) => /^[0-9A-Za-z._+-]{1,40}$/.test(x.version)).slice(0, 300);
  lvCache.set(key, { at: Date.now(), list });
  return list;
}

function runJava(javaPath, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(javaPath, args, { cwd, windowsHide: true });
    let out = '';
    const keep = (d) => {
      out = (out + d.toString()).slice(-4000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(Object.assign(new Error('Установщик завершился с кодом ' + code), { output: out }));
    });
  });
}

function findInstalledVersionDir(kind, ver) {
  const dir = P.get().versions;
  if (!fs.existsSync(dir)) return null;
  const want = kind === 'neoforge' ? 'neoforge' : 'forge';
  return (
    fs
      .readdirSync(dir)
      .find((d) => d.includes(ver) && d.toLowerCase().includes(want) && (kind === 'neoforge' || !/neoforge/i.test(d))) || null
  );
}

async function installForgeLike(kind, mc, version, javaPath) {
  const ver = version || (kind === 'forge' ? await latestForge(mc) : await latestNeoForge(mc));
  const existing = findInstalledVersionDir(kind, ver);
  if (existing) return { versionId: existing, loaderVersion: ver };

  const url =
    kind === 'forge'
      ? `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${ver}/forge-${mc}-${ver}-installer.jar`
      : `https://maven.neoforged.net/releases/net/neoforged/neoforge/${ver}/neoforge-${ver}-installer.jar`;
  const jar = P.safeJoin(P.get().cache, `${kind}-${ver}-installer.jar`);
  await download(url, jar);

  // установщику нужен каталог в формате обычного лаунчера
  const root = P.ensure(P.get().shared);
  const profiles = path.join(root, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) fs.writeFileSync(profiles, JSON.stringify({ profiles: {}, version: 3 }));

  const flags = kind === 'neoforge' ? ['--install-client', '--installClient'] : ['--installClient'];
  let lastErr;
  for (const flag of flags) {
    try {
      await runJava(javaPath, ['-jar', jar, flag, root], root);
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) {
    const tail = lastErr.output ? '\n' + lastErr.output.split('\n').slice(-6).join('\n') : '';
    throw new Error(`Не удалось установить ${kind === 'forge' ? 'Forge' : 'NeoForge'}: ${lastErr.message}${tail}`);
  }
  const id = findInstalledVersionDir(kind, ver);
  if (!id) throw new Error('Установщик отработал, но версия загрузчика не найдена');
  return { versionId: id, loaderVersion: ver };
}

/**
 * Гарантирует, что загрузчик установлен. Возвращает id версии для запуска.
 * Результат запоминается в сборке, чтобы версия загрузчика не менялась сама.
 */
async function ensureInstalled(inst, { javaPath }) {
  const have = inst.launchVersionId && fs.existsSync(P.safeJoin(P.get().versions, inst.launchVersionId, inst.launchVersionId + '.json'));
  if (have) return { versionId: inst.launchVersionId, loaderVersion: inst.loaderVersion };
  if (inst.loader === 'fabric' || inst.loader === 'quilt') {
    return installFabricLike(inst.loader, inst.mcVersion, inst.loaderVersion);
  }
  if (inst.loader === 'forge' || inst.loader === 'neoforge') {
    return installForgeLike(inst.loader, inst.mcVersion, inst.loaderVersion, javaPath);
  }
  throw new Error('Неизвестный загрузчик: ' + inst.loader);
}

module.exports = { ensureInstalled, installFabricLike, neoForgePrefix, cmpVersion, findInstalledVersionDir, listVersions };
