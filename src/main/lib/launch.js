'use strict';
// Оркестратор запуска: аккаунт -> Java -> загрузчик -> файлы игры -> процесс.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const P = require('./paths');
const store = require('./store');
const worlds = require('./worlds');
const crash = require('./crash');
const mojang = require('./mojang');
const javaLib = require('./java');
const loaders = require('./loaders');
const auth = require('./auth');
const core = require('./launchcore');
const friends = require('./friends');
const skins = require('./skins');
const { ensureFile, needsDownload, pMap, download } = require('./http');
const { extractZip } = require('./zip');

/**
 * Tunes Sodium & Dynamic FPS configs for OBS/Discord/screen-capture compatibility and low input latency
 * without altering any visual quality settings (render distance, shaders, mipmaps, etc.).
 */
function tuneStreamingCaptureConfigs(gameDir) {
  if (!gameDir) return { sodium: false, dynamicFps: false };
  const cfgDir = path.join(gameDir, 'config');
  const out = { sodium: false, dynamicFps: false };

  const sodiumFile = path.join(cfgDir, 'sodium-options.json');
  try {
    if (fs.existsSync(sodiumFile)) {
      const cfg = JSON.parse(fs.readFileSync(sodiumFile, 'utf8'));
      let changed = false;
      if (cfg && typeof cfg === 'object') {
        if (cfg.performance && cfg.performance.use_no_error_g_l_context === true) {
          cfg.performance.use_no_error_g_l_context = false;
          changed = true;
        }
        if (cfg.advanced && typeof cfg.advanced.cpu_render_ahead_limit === 'number' && cfg.advanced.cpu_render_ahead_limit > 1) {
          cfg.advanced.cpu_render_ahead_limit = 1;
          changed = true;
        }
        if (changed) {
          fs.writeFileSync(sodiumFile, JSON.stringify(cfg, null, 2));
          out.sodium = true;
        }
      }
    }
  } catch {}

  const dynFile = path.join(cfgDir, 'dynamic_fps.json');
  try {
    if (fs.existsSync(dynFile)) {
      const cfg = JSON.parse(fs.readFileSync(dynFile, 'utf8'));
      if (cfg && cfg.states && cfg.states.unfocused && cfg.states.unfocused.run_garbage_collector === true) {
        cfg.states.unfocused.run_garbage_collector = false;
        fs.writeFileSync(dynFile, JSON.stringify(cfg, null, 2));
        out.dynamicFps = true;
      }
    }
  } catch {}

  return out;
}

const running = new Map();

function throttled(send, id) {
  let last = 0;
  return (phase, done, total, force) => {
    const now = Date.now();
    if (!force && now - last < 120) return;
    last = now;
    send('launch:progress', { id, phase, done, total });
  };
}

const objectPath = (hash) => P.safeJoin(P.get().assets, 'objects', hash.slice(0, 2), hash);

async function prepareFiles(meta, emit) {
  const p = P.get();
  const tasks = [];

  const clientJar = P.safeJoin(p.versions, meta.baseId, meta.baseId + '.jar');
  if (meta.downloads && meta.downloads.client) {
    const c = meta.downloads.client;
    tasks.push({ url: c.url, dest: clientJar, sha1: c.sha1, size: c.size, label: 'Minecraft' });
  }

  const libs = core.collectLibraries(meta);
  for (const l of [...libs.classpath, ...libs.natives]) {
    tasks.push({ url: l.url, dest: P.safeJoin(p.libraries, l.path), sha1: l.sha1, size: l.size, label: 'Библиотеки' });
  }

  const idx = meta.assetIndex;
  const idxFile = P.safeJoin(p.assets, 'indexes', idx.id + '.json');
  await ensureFile(idx.url, idxFile, { sha1: idx.sha1, size: idx.size });
  const index = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
  // тысячи файлов ресурсов проверяем не каждый запуск, а раз в неделю (они не меняются)
  const assetsMarker = P.safeJoin(p.assets, 'indexes', idx.id + '.verified');
  let assetsFresh = false;
  try { assetsFresh = Date.now() - fs.statSync(assetsMarker).mtimeMs < 7 * 86400000; } catch {}
  for (const o of assetsFresh ? [] : Object.values(index.objects)) {
    tasks.push({
      url: `https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`,
      dest: objectPath(o.hash),
      sha1: o.hash,
      size: o.size,
      label: 'Ресурсы игры',
    });
  }

  let logArg = null;
  const lc = meta.logging && meta.logging.client;
  if (lc && lc.file) {
    const dest = P.safeJoin(p.assets, 'log_configs', lc.file.id);
    tasks.push({ url: lc.file.url, dest, sha1: lc.file.sha1, size: lc.file.size, label: 'Настройки журнала' });
    logArg = String(lc.argument).replace('${path}', dest);
  }

  const missing = tasks.filter((t) => needsDownload(t.dest, t.size));
  const noUrl = missing.find((t) => !t.url);
  if (noUrl) throw new Error('Не найден файл, который должен создать установщик загрузчика: ' + path.basename(noUrl.dest));

  let done = 0;
  // ресурсы игры — тысячи мелких файлов: больше параллельных загрузок заметно ускоряет первый запуск
  await pMap(missing, store.threads(32), async (t) => {
    await ensureFile(t.url, t.dest, { sha1: t.sha1, size: t.size });
    emit(t.label, ++done, missing.length);
  });
  emit('Файлы готовы', missing.length, missing.length, true);
  if (!assetsFresh) { try { fs.writeFileSync(assetsMarker, String(Date.now())); } catch {} }
  return { libs, clientJar, index, logArg };
}

/** Распаковывает нативные библиотеки, только если их набор изменился с прошлого запуска. */
function extractNativesCached(libs, nativesDir) {
  const sig = JSON.stringify(libs.natives.map((n) => [n.path, n.sha1 || n.size || 0]));
  const marker = path.join(nativesDir, '.natives');
  try {
    if (fs.readFileSync(marker, 'utf8') === sig) return;
  } catch {
    /* первый запуск или папку удалили */
  }
  extractNatives(libs, nativesDir);
  try { fs.writeFileSync(marker, sig); } catch {}
}

// Java 19+ умеет сама сохранять «снимок» загруженных классов (AppCDS) — со второго запуска игра стартует быстрее.
const OLD_JAVA = new Set(['jre-legacy', 'java-runtime-alpha', 'java-runtime-beta', 'java-runtime-gamma', 'java-runtime-gamma-snapshot']);
function cdsArgs(component, customJava, instId) {
  if (customJava || OLD_JAVA.has(component)) return [];
  return ['-XX:+AutoCreateSharedArchive', `-XX:SharedArchiveFile=${path.join(P.instanceDir(instId), 'jvm-cds.jsa')}`, '-Xshare:auto'];
}

// authlib-injector для Ely.by: позволяет видеть скины, плащи и авторизацию Ely.by прямо в игре.
const AUTHLIB_JAR = 'authlib-injector-1.2.8.jar';
const AUTHLIB_URLS = [
  'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.8/authlib-injector-1.2.8.jar',
  'https://authlib-injector.yushi.moe/artifact/56/authlib-injector-1.2.8.jar',
  'https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.5/authlib-injector-1.2.5.jar',
];
const ELY_INJECTOR_SERVER = 'https://authserver.ely.by';

async function ensureAuthlibInjector({ offline = false, deps = { download } } = {}) {
  const jar = path.join(P.get().cache, AUTHLIB_JAR);
  try {
    if (fs.existsSync(jar) && fs.statSync(jar).size > 10000) return jar;
  } catch { /* скачаем заново */ }
  if (offline) return null;
  for (const url of AUTHLIB_URLS) {
    try {
      await deps.download(url, jar, { retries: 2 });
      if (fs.existsSync(jar) && fs.statSync(jar).size > 10000) return jar;
    } catch { /* пробуем зеркало */ }
  }
  if (fs.existsSync(jar) && fs.statSync(jar).size > 10000) return jar;
  throw new Error('Не удалось скачать модуль скинов Ely.by (authlib-injector)');
}

function extractNatives(libs, nativesDir) {
  fs.rmSync(nativesDir, { recursive: true, force: true });
  fs.mkdirSync(nativesDir, { recursive: true });
  for (const n of libs.natives) {
    extractZip(P.safeJoin(P.get().libraries, n.path), nativesDir, {
      filter: (name) => !n.exclude.some((ex) => name.startsWith(ex)),
    });
  }
}

/** Старые версии (до 1.7) ждут ресурсы по обычным именам, а не по хэшам. */
function legacyAssets(index, gameDir) {
  if (!index.virtual && !index.map_to_resources) return P.get().assets;
  const root = index.map_to_resources ? path.join(gameDir, 'resources') : P.safeJoin(P.get().assets, 'virtual', 'legacy');
  for (const [name, o] of Object.entries(index.objects)) {
    const dest = P.safeJoin(root, name);
    if (fs.existsSync(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(objectPath(o.hash), dest);
  }
  return root;
}

/** Ошибка сети при подготовке — понятное объяснение для офлайна. */
function offlineHint(e) {
  if (e && !e.status && /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|network|Отменено|timeout/i.test(String(e.message || e.cause || ''))) {
    return new Error('Нет интернета, а файлы этой версии ещё не скачаны. Запустите сборку один раз с интернетом — потом она будет работать и офлайн.');
  }
  return e;
}

async function start(instId, { send, server = null }) {
  if (running.has(instId)) throw new Error('Эта сборка уже запущена');
  running.set(instId, { child: null });
  const emit = throttled(send, instId);
  const log = (line) => send('launch:log', { id: instId, line });
  send('launch:state', { id: instId, state: 'starting' });

  try {
    const t0 = Date.now();
    let inst = store.getInstance(instId);
    const settings = store.getSecrets();
    // Копии изменившихся миров делаются, пока готовится игра; дождёмся их перед самым запуском
    const prefs = store.getPublicSettings();
    const backupP = prefs.worldBackup ? worlds.backupAll(instId, { keep: prefs.worldBackupKeep }).catch(() => null) : null;
    const cachedLaunchId = inst.loader === 'vanilla'
      ? inst.mcVersion
      : (inst.launchVersionId && fs.existsSync(mojang.versionFile(inst.launchVersionId)) ? inst.launchVersionId : null);

    // Вход, описание версии (если уже закэшировано — сразу с загрузчиком) и настройка Java идут параллельно
    const [account, resolvedFast] = await Promise.all([
      auth.launchAuth(store.selectedAccountRaw()),
      mojang.resolve(cachedLaunchId || inst.mcVersion).catch((e) => { throw offlineHint(e); }),
    ]);
    if (account.offline && account.userType === 'msa') {
      log(settings.offlineMode ? 'Офлайн-режим: игра без интернета (одиночная игра и LAN; лицензионные серверы недоступны)'
        : 'Нет интернета — запускаю в офлайн-режиме (одиночная игра и LAN)');
    }
    const component = (resolvedFast.javaVersion && resolvedFast.javaVersion.component) || 'jre-legacy';
    emit('Java', 0, 1, true);
    const javaP = settings.javaPath ? Promise.resolve(settings.javaPath) : javaLib.ensureRuntime(component, (d, t) => emit('Java', d, t));

    let launchId = cachedLaunchId || inst.mcVersion;
    let meta = cachedLaunchId ? resolvedFast : null;
    if (inst.loader !== 'vanilla' && !cachedLaunchId) {
      emit('Загрузчик модов', 0, 1, true);
      // Fabric/Quilt не нужна Java для установки — ставим одновременно с проверкой Java
      const needsJava = inst.loader === 'forge' || inst.loader === 'neoforge';
      const r = await (needsJava ? javaP.then((javaPath) => loaders.ensureInstalled(inst, { javaPath })) : Promise.all([loaders.ensureInstalled(inst, {}), javaP]).then((x) => x[0]))
        .catch((e) => { throw offlineHint(e); });
      launchId = r.versionId;
      if (inst.launchVersionId !== r.versionId || inst.loaderVersion !== r.loaderVersion) {
        inst = store.saveInstance({ ...inst, launchVersionId: r.versionId, loaderVersion: r.loaderVersion });
      }
    }
    const [javaPath, resolvedMeta] = await Promise.all([
      javaP.catch((e) => { throw offlineHint(e); }),
      meta ? Promise.resolve(meta) : mojang.resolve(launchId).catch((e) => { throw offlineHint(e); }),
    ]);
    meta = resolvedMeta;
    const gameDir = P.ensure(P.gameDir(instId));
    const prep = await prepareFiles(meta, emit).catch((e) => { throw offlineHint(e); });
    const nativesDir = path.join(P.instanceDir(instId), 'natives');
    extractNativesCached(prep.libs, nativesDir);

    const classpath = [...prep.libs.classpath.map((l) => P.safeJoin(P.get().libraries, l.path)), prep.clientJar].filter(
      (v, i, a) => a.indexOf(v) === i
    );
    const rawAcc = store.selectedAccountRaw();
    const useLocalSkinPack = !!(rawAcc && rawAcc.skinId && (rawAcc.type !== 'msa' || account.offline));
    try {
      const rpRes = skins.applyOfflineResourcePack(gameDir, inst.mcVersion, useLocalSkinPack ? rawAcc : null);
      if (rpRes && rpRes.active) log('Применён пользовательский скин (KivraCustomSkin)');
    } catch {}
    let elyJvm = [];
    if (!useLocalSkinPack && (account.ely || (account.offline && fs.existsSync(path.join(P.get().cache, AUTHLIB_JAR))))) {
      const injectorJar = await ensureAuthlibInjector({ offline: !account.ely || !!account.offline });
      if (injectorJar) {
        elyJvm = [`-javaagent:${injectorJar}=${ELY_INJECTOR_SERVER}`];
        log('Подключена система скинов Ely.by (authlib-injector)');
      }
    }
    const baseJvm = settings.javaTuning !== false
      ? [...core.TUNED_JVM, ...(elyJvm.length ? [] : cdsArgs(component, settings.javaPath, instId))]
      : [];

    const cmd = core.buildCommand(meta, {
      playerName: account.name,
      uuid: account.uuid,
      accessToken: account.token,
      userType: account.userType,
      versionName: launchId,
      versionType: (meta.type || 'release'),
      gameDir,
      assetsRoot: P.get().assets,
      assetIndexId: meta.assetIndex.id,
      gameAssets: legacyAssets(prep.index, gameDir),
      nativesDir,
      classpath,
      libraryDir: P.get().libraries,
      memoryMb: inst.memoryMb,
      logConfigArg: prep.logArg,
      extraJvm: [...baseJvm, ...elyJvm],
    });

    // Полный экран и свои аргументы Java из «Настроек»
    const pub = store.getPublicSettings();
    if (pub.extraJvmArgs) {
      const extra = pub.extraJvmArgs.split(' ');
      // Свой сборщик мусора (например -XX:+UseZGC) несовместим со встроенными флагами G1: Java не запустится с двумя
      if (extra.some((a) => /^-XX:\+Use\w*GC$/.test(a))) {
        const tuned = new Set(core.TUNED_JVM);
        cmd.jvm = cmd.jvm.filter((a) => !tuned.has(a));
        log('Свой сборщик мусора из настроек: встроенные параметры G1 отключены');
      }
      cmd.jvm.push(...extra);
    }
    if (pub.gameFullscreen && !cmd.game.includes('--fullscreen')) cmd.game.push('--fullscreen');

    if (server && account.offline) log('Офлайн-режим: лицензионный сервер может не пустить без входа в аккаунт');
    if (server) {
      // сразу зайти на сервер: новые версии понимают --quickPlayMultiplayer, старые — --server/--port
      const a = require('./servers').parseAddress(server);
      if (JSON.stringify(meta.arguments || '').includes('quickPlayMultiplayer')) cmd.game.push('--quickPlayMultiplayer', a.address);
      else cmd.game.push('--server', a.host, '--port', String(a.port));
    }
    let ipcEnv = {};
    try { ipcEnv = friends.gameIpc ? friends.gameIpc.createChannel(instId) : {}; } catch {}
    try { fs.rmSync(path.join(gameDir, 'mods', 'kivra-pulse-hud.jar'), { force: true }); } catch {}
    try { tuneStreamingCaptureConfigs(gameDir); } catch {}
    let boundUuid = account.uuid;
    try { boundUuid = friends.vorxToken ? friends.vorxToken.assertBoundIdentity({ name: account.name, type: account.offline ? 'offline' : 'msa', uuid: account.uuid }).uuid : account.uuid; } catch {}

    const saved = backupP && await Promise.race([backupP, new Promise((r) => setTimeout(r, 400))])
      || (backupP && (emit('Копии миров', 0, 1, true), await backupP));
    if (saved) {
      if (saved.made.length) log('Сохранены копии миров: ' + saved.made.join(', '));
      if (saved.big.length) log('Миры больше 3 ГБ сами не копируются — сделайте копию во вкладке «Миры»: ' + saved.big.join(', '));
      for (const f of saved.failed) log(`Не удалось скопировать мир «${f.world}»: ${f.message}`);
    }

    log(`Подготовка заняла ${((Date.now() - t0) / 1000).toFixed(1)} с`);
    log(`Запуск «${inst.name}»: Minecraft ${inst.mcVersion}, ${inst.loader}, игрок ${account.name}`);
    const child = spawn(javaPath, [...cmd.jvm, cmd.mainClass, ...cmd.game], {
      cwd: gameDir,
      env: { ...process.env, ...ipcEnv, VOXIRA_ACCOUNT_UUID: String(boundUuid || '') },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const session = { child, stopped: false };
    running.set(instId, session);
    const spawnedAt = Date.now();
    const recent = []; // последние строки вывода — по ним разбираем вылет
    try { friends.onLaunchStart(instId, { server }); } catch {}
    send('launch:state', { id: instId, state: 'running' });

    const secret = account.token && account.token.length > 8 ? account.token : null;
    const pipe = (s) => readline.createInterface({ input: s }).on('line', (l) => {
      const clean = secret ? l.split(secret).join('***') : l;
      log(clean);
      recent.push(clean);
      if (recent.length > 3000) recent.splice(0, 1000);
      try { friends.onGameLog(instId, clean); } catch {}
    });
    pipe(child.stdout);
    pipe(child.stderr);

    let finished = false;
    const finish = async (code) => {
      if (finished) return;
      finished = true;
      // Разбор вылета — только если игра упала сама, а не её остановили
      const info = code !== 0 && !session.stopped
        ? await crash.analyze(instId, { lines: recent, since: spawnedAt, code }).catch(() => null)
        : null;
      running.delete(instId);
      try { if (friends.gameIpc) friends.gameIpc.destroyChannel(instId); } catch {}
      try {
        store.saveInstance({ ...store.getInstance(instId), lastPlayed: Date.now() });
      } catch {
        /* сборку могли удалить */
      }
      try { friends.onLaunchStop(instId); } catch {}
      send('launch:state', { id: instId, state: 'stopped', code: session.stopped ? 0 : code, crash: info });
    };
    child.on('error', (e) => {
      log('Не удалось запустить Java: ' + e.message);
      recent.push(String(e.message));
      finish(-1);
    });
    child.on('close', (code) => finish(code));
  } catch (e) {
    running.delete(instId);
    try { if (friends.gameIpc) friends.gameIpc.destroyChannel(instId); } catch {}
    try { friends.onLaunchStop(instId); } catch {}
    log('Ошибка: ' + e.message);
    send('launch:state', { id: instId, state: 'stopped', code: -1 });
    throw e;
  }
}

function stop(instId) {
  const r = running.get(instId);
  if (r && r.child) {
    r.stopped = true;
    r.child.kill();
  }
}

const runningIds = () => [...running.keys()];

module.exports = { start, stop, runningIds, prepareFiles, ensureAuthlibInjector, tuneStreamingCaptureConfigs };
