'use strict';
// Чистая логика запуска (без сети и без Electron) — легко тестируется.
const crypto = require('crypto');
const path = require('path');

function currentPlatform() {
  return {
    os: { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform] || 'linux',
    arch: process.arch === 'ia32' ? 'x86' : process.arch, // x64 | arm64 | x86
  };
}

/** Правила Mojang: побеждает последнее подходящее правило; если правил нет — разрешено. */
function ruleAllows(rules, features = {}, plat = currentPlatform()) {
  if (!rules || !rules.length) return true;
  let allowed = false;
  for (const r of rules) {
    let match = true;
    if (r.os) {
      if (r.os.name && r.os.name !== plat.os) match = false;
      if (r.os.arch && r.os.arch !== plat.arch) match = false;
    }
    if (r.features) {
      for (const [k, v] of Object.entries(r.features)) if (!!features[k] !== v) match = false;
    }
    if (match) allowed = r.action === 'allow';
  }
  return allowed;
}

/** "g:a:v[:classifier][@ext]" -> путь внутри папки libraries */
function libraryPath(name) {
  const [coords, ext = 'jar'] = String(name).split('@');
  const [g, a, v, c] = coords.split(':');
  return `${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}${c ? '-' + c : ''}.${ext}`;
}

function libKey(lib) {
  const [g, a, , c] = String(lib.name).split(':');
  return [g, a, c || ''].join(':');
}

/**
 * Разбирает библиотеки версии.
 * classpath: jar-файлы в classpath; natives: архивы с нативами для распаковки (старые версии).
 */
function collectLibraries(meta, plat = currentPlatform()) {
  const classpath = [];
  const natives = [];
  const seen = new Set();
  for (const lib of meta.libraries || []) {
    if (!ruleAllows(lib.rules, {}, plat)) continue;
    const dl = lib.downloads;

    if (lib.natives && lib.natives[plat.os]) {
      const cls = lib.natives[plat.os].replace('${arch}', plat.arch === 'x86' ? '32' : '64');
      const a = dl && dl.classifiers && dl.classifiers[cls];
      if (a) {
        natives.push({
          path: a.path || libraryPath(`${lib.name}:${cls}`),
          url: a.url,
          sha1: a.sha1,
          size: a.size,
          exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'],
        });
      }
    }

    const art = dl && dl.artifact;
    let item = null;
    if (art) {
      item = { path: art.path || libraryPath(lib.name), url: art.url || '', sha1: art.sha1, size: art.size };
    } else if (!lib.natives) {
      // Maven-стиль (Fabric, Quilt, старый Forge): url — корень репозитория
      const p = libraryPath(lib.name);
      let base = lib.url || 'https://libraries.minecraft.net/';
      if (!base.endsWith('/')) base += '/';
      item = { path: p, url: base + p, sha1: lib.sha1, size: lib.size };
    }
    if (item) {
      const key = libKey(lib) + '|' + item.path;
      if (seen.has(key)) continue;
      seen.add(key);
      classpath.push(item);
    }
  }
  return { classpath, natives };
}

function flattenArgs(list, features, plat) {
  const out = [];
  for (const a of list || []) {
    if (typeof a === 'string') {
      out.push(a);
      continue;
    }
    if (!ruleAllows(a.rules, features, plat)) continue;
    if (Array.isArray(a.value)) out.push(...a.value);
    else if (a.value != null) out.push(a.value);
  }
  return out;
}

const subst = (s, vars) => String(s).replace(/\$\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/**
 * Собирает аргументы JVM и игры.
 * ctx: playerName, uuid, accessToken, userType, versionName, versionType, gameDir, assetsRoot,
 *      assetIndexId, gameAssets, nativesDir, classpath[], libraryDir, memoryMb, extraJvm[], logConfigArg
 */
function buildCommand(meta, ctx, plat = currentPlatform()) {
  const features = {};
  const vars = {
    auth_player_name: ctx.playerName,
    version_name: ctx.versionName,
    game_directory: ctx.gameDir,
    assets_root: ctx.assetsRoot,
    assets_index_name: ctx.assetIndexId,
    auth_uuid: ctx.uuid,
    auth_access_token: ctx.accessToken,
    auth_session: ctx.accessToken,
    clientid: '',
    auth_xuid: '',
    user_type: ctx.userType,
    version_type: ctx.versionType || 'release',
    user_properties: '{}',
    game_assets: ctx.gameAssets || ctx.assetsRoot,
    natives_directory: ctx.nativesDir,
    launcher_name: 'KivraLauncher',
    launcher_version: '0.1.0',
    classpath: ctx.classpath.join(path.delimiter),
    classpath_separator: path.delimiter,
    library_directory: ctx.libraryDir,
  };

  let jvm;
  let game;
  if (meta.arguments) {
    jvm = flattenArgs(meta.arguments.jvm, features, plat);
    game = flattenArgs(meta.arguments.game, features, plat);
  } else {
    // старый формат (до 1.13)
    jvm = ['-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-cp', '${classpath}'];
    game = String(meta.minecraftArguments || '').split(/\s+/).filter(Boolean);
  }
  if (!jvm.includes('-cp') && !jvm.includes('-classpath')) jvm.push('-cp', '${classpath}');

  const mem = Math.round(ctx.memoryMb);
  const initMem = Math.min(Math.max(512, Math.floor(mem / 4)), mem);
  const head = [`-Xmx${mem}M`, `-Xms${initMem}M`, '-Dlog4j2.formatMsgNoLookups=true'];
  if (ctx.logConfigArg) head.push(ctx.logConfigArg);

  return {
    mainClass: meta.mainClass,
    jvm: [...head, ...jvm.map((a) => subst(a, vars)), ...(ctx.extraJvm || [])],
    game: game.map((a) => subst(a, vars)),
  };
}

// Оптимизированные параметры сборщика мусора G1 (известный набор «Aikar flags», облегчённый для клиента):
// меньше и короче паузы — меньше подлагиваний. Подходят для Java 8–21.
const TUNED_JVM = [
  '-XX:+UseG1GC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:MaxGCPauseMillis=35',
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+DisableExplicitGC',
  '-XX:G1NewSizePercent=30',
  '-XX:G1MaxNewSizePercent=40',
  '-XX:G1HeapRegionSize=8M',
  '-XX:G1ReservePercent=20',
  '-XX:G1HeapWastePercent=5',
  '-XX:G1MixedGCCountTarget=4',
  '-XX:InitiatingHeapOccupancyPercent=15',
  '-XX:G1MixedGCLiveThresholdPercent=90',
  '-XX:G1RSetUpdatingPauseTimePercent=5',
  '-XX:SurvivorRatio=32',
  '-XX:+PerfDisableSharedMem',
  '-XX:MaxTenuringThreshold=1',
];

module.exports = {
  TUNED_JVM,
  currentPlatform,
  ruleAllows,
  libraryPath,
  collectLibraries,
  flattenArgs,
  buildCommand,
};
