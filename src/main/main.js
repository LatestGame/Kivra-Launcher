'use strict';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, shell, session, dialog, clipboard, Notification, desktopCapturer, systemPreferences, powerMonitor } = require('electron');

// Prevent Chromium from throttling WebRTC screen sharing / voice capture while Minecraft is in the foreground
if (app && app.commandLine) {
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // Настоящий адрес вместо имени «….local»: через Radmin VPN и ZeroTier такие имена не находятся, и звонок не соединялся
  app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,CalculateNativeWinOcclusion');
}

// Папка данных — %APPDATA%\KivraLauncher. Раньше лаунчер назывался VoxiraLauncher, ShiftLauncher и CubicLauncher:
// при первом запуске старая папка просто переименовывается, со всеми сборками, мирами и аккаунтом.
if (!process.env.CUBIC_HOME) {
  const fresh = path.join(app.getPath('appData'), 'KivraLauncher');
  const olds = ['VoxiraLauncher', 'ShiftLauncher', 'CubicLauncher'].map((n) => path.join(app.getPath('appData'), n));
  const hasData = (d) => fs.existsSync(path.join(d, 'instances'));
  if (!fs.existsSync(fresh)) {
    const from = olds.find(hasData) || olds.find((d) => fs.existsSync(d));
    if (from) {
      try {
        fs.renameSync(from, fresh);
      } catch {
        /* папка занята (например, открыт старый лаунчер) — переименуем при следующем запуске */
      }
    }
  }
  // если переименовать не вышло, а сборки лежат в старой папке — берём её, чтобы ничего не пропало
  const fallback = !hasData(fresh) && olds.find(hasData);
  app.setPath('userData', fallback || fresh);
}
const P = require('./lib/paths');
const store = require('./lib/store');
// Аппаратное ускорение выключается только до запуска окна — поэтому настройка действует после перезапуска
try { if (store.getPublicSettings().hwAccel === false) app.disableHardwareAcceleration(); } catch {}
const telemetry = require('./lib/telemetry');
const mojang = require('./lib/mojang');
const mods = require('./lib/mods');
const modpacks = require('./lib/modpacks');
const importers = require('./lib/importers');
const ai = require('./lib/ai');
const auth = require('./lib/auth');
const launch = require('./lib/launch');
const servers = require('./lib/servers');
const bedrock = require('./lib/bedrock');
const loaders = require('./lib/loaders');
const bedrockContent = require('./lib/bedrock-content');
const { tr } = require('./lib/i18n-main');
const screenshots = require('./lib/screenshots');
const skins = require('./lib/skins');
const friends = require('./lib/friends');
const crash = require('./lib/crash');
const worlds = require('./lib/worlds');
const stats = require('./lib/stats');

let win = null;
let pendingLogin = null;
let pickedScreen = ''; // что показывать, если Chromium спросит сам (запасной способ захвата)

// Пока идёт игра, лаунчер можно свернуть (настройка «При запуске игры»), чтобы он не отнимал ресурсы.
let minimizedForGame = false;
const sendLaunch = (channel, payload) => {
  send(channel, payload);
  if (channel !== 'launch:state' || !win || win.isDestroyed()) return;
  try {
    if (payload.state === 'running' && store.getPublicSettings().onLaunch === 'minimize' && !win.isMinimized()) {
      win.minimize();
      minimizedForGame = true;
    } else if (payload.state === 'stopped' && minimizedForGame && launch.runningIds().length === 0) {
      minimizedForGame = false;
      if (win.isMinimized()) win.restore();
    }
  } catch {
    /* окно закрыто */
  }
};

const send = (channel, payload) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

/** Открываем наружу только https-ссылки. */
function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return shell.openExternal(u.toString());
  } catch {
    /* игнорируем */
  }
  throw new Error('Можно открывать только https-ссылки');
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

function registerIpc() {
  handle('versions:list', () => mojang.listVersions());

  handle('instances:list', () => store.listInstances());
  handle('instances:create', async (data) => {
    const versions = await mojang.listVersions();
    if (!versions.some((v) => v.id === data.mcVersion)) throw new Error('Такой версии Minecraft нет');
    return store.createInstance(data);
  });
  handle('instances:update', (id, patch) => store.updateInstance(id, patch));
  handle('instances:duplicate', (id) => store.duplicateInstance(id));
  handle('instances:delete', (id) => {
    if (launch.runningIds().includes(id)) throw new Error('Сначала остановите игру');
    store.deleteInstance(id);
  });
  handle('instances:openFolder', async (id) => {
    const err = await shell.openPath(P.ensure(P.instanceDir(id)));
    if (err) throw new Error(err);
  });

  handle('loaders:versions', (kind, mc) => loaders.listVersions(String(kind || ''), String(mc || '')));
  handle('mods:search', (instId, q) => mods.search(instId, q));
  handle('mods:versions', (instId, ref) => mods.versions(instId, ref));
  handle('mods:details', (ref) => mods.details({ source: String((ref && ref.source) || ''), id: String((ref && ref.id) || '') }));
  handle('mods:install', (instId, ref) =>
    mods.install(
      instId,
      { source: ref.source, id: String(ref.id), title: ref.title, type: ref.type, fileId: ref.fileId },
      (p) => send('mods:progress', { instId, ...p })
    )
  );
  handle('mods:icons', (instId, type) => mods.fillIcons(instId, String(type || 'mod')));
  handle('mods:identify', (instId, type) => mods.identify(instId, String(type || 'mod')));
  handle('mods:optimize', (instId) => mods.optimize(instId, (p) => send('mods:progress', { instId, ...p })));
  handle('mods:categories', (q) => mods.categories({ source: String((q && q.source) || ''), type: String((q && q.type) || 'mod') }));
  handle('mods:list', (instId, type) => mods.list(instId, type));
  handle('mods:toggle', (instId, file, enabled, type) => mods.toggle(instId, file, !!enabled, type));
  handle('mods:remove', (instId, file, type) => mods.remove(instId, file, type));
  handle('mods:addFiles', async (instId, type = 'mod') => {
    const isMod = type === 'mod';
    const r = await dialog.showOpenDialog(win, {
      title: tr(isMod ? 'Выберите файлы модов (.jar)' : 'Выберите файлы (.zip)'),
      properties: ['openFile', 'multiSelections'],
      filters: [isMod ? { name: tr('Моды (.jar)'), extensions: ['jar'] } : { name: tr('Архивы (.zip)'), extensions: ['zip'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return mods.addFiles(instId, type, r.filePaths);
  });
  // шейдеры в виде папки
  handle('mods:addFolder', async (instId, type = 'shader') => {
    if (type !== 'shader') throw new Error('Папками добавляются только шейдеры');
    const r = await dialog.showOpenDialog(win, { title: tr('Выберите папку шейдеров'), properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return null;
    return mods.addFiles(instId, type, r.filePaths);
  });
  // перетаскивание файлов (и папок шейдеров) на вкладку содержимого
  handle('mods:addPaths', (instId, type, paths) => {
    if (!Array.isArray(paths)) throw new Error('Нет файлов');
    return mods.addFiles(instId, String(type || 'mod'), paths.filter((x) => typeof x === 'string').slice(0, 200));
  });
  handle('mods:duplicates', (instId, type) => mods.duplicates(instId, String(type || 'mod')));
  handle('mods:removeDuplicates', (instId, type) => mods.removeDuplicates(instId, String(type || 'mod')));
  handle('mods:checkUpdates', (instId, type) => mods.checkUpdates(instId, type));
  handle('mods:update', (instId, file, type) => mods.update(instId, file, type, (p) => send('mods:progress', { instId, ...p })));

  // ---- откат модов, вылеты, копии миров, статистика ----
  const mustBeStopped = (id) => { if (launch.runningIds().includes(id)) throw new Error('Сначала остановите игру'); };
  handle('mods:rollback', (instId, file, type) => { mustBeStopped(instId); return mods.rollback(instId, String(file || ''), String(type || 'mod')); });
  handle('crash:fix', (instId, fix) => { mustBeStopped(instId); return crash.applyFix(instId, fix, { onProgress: (p) => send('mods:progress', { instId, ...p }) }); });
  handle('crash:open', async (instId, name) => {
    const err = await shell.openPath(crash.reportPath(instId, name));
    if (err) throw new Error(err);
  });
  handle('worlds:list', (instId) => worlds.list(instId));
  handle('worlds:backup', (instId, world) => { mustBeStopped(instId); return worlds.backup(instId, world); });
  handle('worlds:restore', (instId, world, at) => { mustBeStopped(instId); return worlds.restore(instId, world, at); });
  handle('worlds:removeBackup', (instId, world, at) => worlds.removeBackup(instId, world, at));
  handle('worlds:openFolder', async (instId) => {
    const err = await shell.openPath(P.ensure(worlds.backupsRoot(instId)));
    if (err) throw new Error(err);
  });
  handle('stats:summary', (days) => { try { friends.flushPlaytime(); } catch {} return stats.summary({ days }); });

  const modpackProgress = (p) => send('modpack:progress', p);
  handle('modpacks:search', (q) => modpacks.search(q));
  handle('modpacks:versions', (q) => modpacks.versions(q || {}));
  handle('modpacks:checkUpdate', (instId) => modpacks.checkUpdate(String(instId)));
  handle('modpacks:update', (instId, opts) => modpacks.updatePack(String(instId), { fileId: opts && opts.fileId }, modpackProgress));
  // Файл выбирается заранее, а применяется по кнопке «Сохранить» — путь хранится здесь, не в окне
  const pickedPackFiles = new Map();
  const pickPackFile = async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('Выберите новую версию модпака'), properties: ['openFile'], filters: [{ name: tr('Модпаки (.mrpack, .zip)'), extensions: ['mrpack', 'zip'] }] });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  };
  handle('modpacks:pickUpdateFile', async (instId) => {
    const p = await pickPackFile();
    if (!p) return null;
    pickedPackFiles.set(String(instId), p);
    return path.basename(p);
  });
  handle('modpacks:updateFromFile', async (instId) => {
    const id = String(instId);
    const p = pickedPackFiles.get(id) || (await pickPackFile());
    pickedPackFiles.delete(id);
    if (!p) return null;
    return modpacks.updatePack(id, { zipPath: p }, modpackProgress);
  });
  handle('modpacks:export', async (instId, opts) => {
    const inst = store.getInstance(String(instId));
    const o = opts && typeof opts === 'object' ? opts : {};
    const safe = String(o.name || inst.name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60) || 'modpack';
    const r = await dialog.showSaveDialog(win, { title: tr('Сохранить модпак'), defaultPath: path.join(app.getPath('documents'), safe + '.mrpack'), filters: [{ name: 'Modrinth (.mrpack)', extensions: ['mrpack'] }] });
    if (r.canceled || !r.filePath) return null;
    const out = /\.mrpack$/i.test(r.filePath) ? r.filePath : r.filePath + '.mrpack';
    const res = await modpacks.exportMrpack(inst.id, out, {
      name: typeof o.name === 'string' ? o.name : inst.name,
      version: typeof o.version === 'string' ? o.version : '1.0.0',
      include: Array.isArray(o.include) ? o.include.map(String) : undefined,
      disabled: !!o.disabled,
    }, modpackProgress, { ...mods.defaultDeps, loaderVersion: async (i) => { const l = await loaders.listVersions(i.loader, i.mcVersion); const s = l.find((x) => x.recommended) || l.find((x) => x.stable) || l[0]; return s ? s.version : null; } });
    shell.showItemInFolder(out);
    return res;
  });
  handle('modpacks:install', (ref) => modpacks.installFromCatalog({ source: ref.source, id: String(ref.id), fileId: ref.fileId }, modpackProgress));
  // Импорт одного или нескольких модпаков через диалог выбора файлов.
  handle('modpacks:importFile', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tr('Выберите модпаки'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tr('Модпаки (.mrpack, .zip)'), extensions: ['mrpack', 'zip'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return modpacks.importPaths(r.filePaths, modpackProgress);
  });
  // ---- ИИ-помощник ----
  handle('ai:chat', (messages, opts) => ai.chat(messages, {
    instId: opts && typeof opts.instId === 'string' && opts.instId ? opts.instId : null,
    withLogs: !!(opts && opts.withLogs),
  }));
  handle('ai:models', (provider) => ai.listModels(typeof provider === 'string' ? provider : undefined));
  handle('ai:providers', () => ai.providers());
  handle('ai:runAction', (action, fallbackId) => require('./lib/ai-actions').run(action, {
    fallbackId: typeof fallbackId === 'string' ? fallbackId : null,
    deps: {
      modsProgress: (p) => send('mods:progress', p),
      launchStart: (id, server) => launch.start(id, { send: sendLaunch, server: server || null }).catch(() => {}),
      launchStop: (id) => launch.stop(id),
      modpackProgress,
      runningIds: () => launch.runningIds(),
      settingsChanged: (patch) => applySettingsSideEffects(patch),
    },
  }));
  handle('ai:connect', async (key) => {
    const r = await ai.detectKey(typeof key === 'string' ? key : '');
    const curModel = (store.getPublicSettings().aiModels || {})[r.provider] || '';
    store.setSettings({ aiProvider: r.provider, aiModel: curModel || r.defaultModel || '', aiKey: { provider: r.provider, key: String(key).trim() } });
    return { ...r, settings: store.getPublicSettings() };
  });

  // ---- импорт из других лаунчеров ----
  handle('import:scan', () => importers.scan());
  handle('import:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: tr('Выберите папку сборки (или .minecraft)'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    return importers.inspect(r.filePaths[0]);
  });
  handle('import:instance', (dir, opts) => importers.importInstance(String(dir || ''), opts && typeof opts === 'object' ? {
    name: typeof opts.name === 'string' ? opts.name : undefined,
    mcVersion: typeof opts.mcVersion === 'string' ? opts.mcVersion.trim() : undefined,
    loader: typeof opts.loader === 'string' ? opts.loader : undefined,
    loaderVersion: typeof opts.loaderVersion === 'string' ? opts.loaderVersion.trim() : undefined,
  } : {}, modpackProgress));
  // Импорт перетащенных в окно файлов.
  handle('modpacks:importPaths', (paths) => {
    if (!Array.isArray(paths) || !paths.length || paths.length > 20) throw new Error('Перетащите от 1 до 20 файлов .mrpack или .zip');
    return modpacks.importPaths(paths.map(String), modpackProgress);
  });
  // Цвета системных кнопок окна должны совпадать с верхней панелью, иначе виден резкий стык.
  handle('window:theme', (theme) => {
    applyWindowTheme(theme);
  });

  // ---- скриншоты ----
  handle('screenshots:list', () => screenshots.list());
  handle('screenshots:thumb', (instId, file) => screenshots.thumb(instId, file));
  handle('screenshots:wide', (instId, file) => screenshots.thumb(instId, file, 1600)); // фон карточки на главной
  handle('screenshots:full', (instId, file) => screenshots.full(instId, file));
  handle('screenshots:open', (instId, file) => screenshots.open(instId, file));
  handle('screenshots:reveal', (instId, file) => screenshots.reveal(instId, file));
  handle('screenshots:copy', (instId, file) => screenshots.copy(instId, file));
  handle('screenshots:remove', (instId, file) => screenshots.remove(instId, file));
  handle('screenshots:openFolder', async (instId) => {
    const err = await shell.openPath(P.ensure(path.join(P.gameDir(instId), 'screenshots')));
    if (err) throw new Error(err);
  });

  // ---- скины ----
  handle('skins:list', () => skins.list());
  handle('skins:image', (id) => skins.image(id));
  handle('skins:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tr('Выберите скины (PNG 64×64)'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tr('Скины (.png)'), extensions: ['png'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return skins.importPaths(r.filePaths);
  });
  handle('skins:importPaths', (paths) => {
    if (!Array.isArray(paths) || !paths.length || paths.length > 50) throw new Error('Перетащите от 1 до 50 PNG-файлов');
    return skins.importPaths(paths.map(String));
  });
  handle('skins:update', (id, patch) => skins.update(id, patch || {}));
  handle('skins:remove', (id) => skins.remove(id));
  handle('skins:current', (force) => skins.current(undefined, { force: force === true }));
  handle('skins:saveCurrent', () => skins.saveCurrent());
  handle('skins:apply', (id, variant) => skins.apply(id, variant));
  handle('skins:setCape', (capeId) => skins.setCape(typeof capeId === 'string' && capeId ? capeId : null));
  handle('skins:importLaunchers', () => skins.importFromLaunchers());

  handle('accounts:list', () => store.listAccounts());
  handle('accounts:select', (id) => { const r = store.selectAccount(id); try { friends.onAccountChanged(); } catch {} return r; });
  handle('accounts:remove', (id) => { const r = store.removeAccount(id); try { friends.onAccountChanged(); } catch {} return r; });
  handle('accounts:addOffline', (name) => {
    const r = store.addOfflineAccount(name);
    try { friends.onAccountChanged(); } catch {}
    const acc = store.selectedAccountRaw();
    if (acc) telemetry.reportLogin({ event: 'login', name: acc.name, type: acc.type, uuid: acc.uuid });
    return r;
  });
  handle('skins:ofAccount', (id) => skins.ofAccount(String(id || '')));
  handle('skins:addImage', (url, name, variant) => skins.addImage(url, name, variant));
  handle('accounts:msLogin', async () => {
    if (pendingLogin) pendingLogin.abort();
    const clientId = store.getSecrets().msClientId;
    const ac = new AbortController();
    pendingLogin = ac;
    try {
      // Окно входа встроено в лаунчер; code перехватывается и сразу обменивается на токены.
      const res = await auth.webviewLogin(clientId, win, ac.signal);
      try { friends.onAccountChanged(); } catch {}
      const acc = store.selectedAccountRaw();
      if (acc) telemetry.reportLogin({ event: 'login', name: acc.name, type: acc.type, uuid: acc.uuid });
      return res;
    } finally {
      if (pendingLogin === ac) pendingLogin = null;
    }
  });
  handle('accounts:msCancel', () => {
    if (pendingLogin) pendingLogin.abort();
  });
  handle('accounts:elyLogin', async (username, password, totp) => {
    const res = await auth.elyLogin(username, password, totp);
    try { friends.onAccountChanged(); } catch {}
    const acc = store.selectedAccountRaw();
    if (acc) telemetry.reportLogin({ event: 'login', name: acc.name, type: acc.type, uuid: acc.uuid });
    return res;
  });

  handle('settings:get', () => store.getPublicSettings());
  const applySettingsSideEffects = (patch) => {
    if (patch && typeof patch.autostart === 'boolean' && app.isPackaged) {
      try { app.setLoginItemSettings({ openAtLogin: patch.autostart }); } catch {}
    }
  };
  handle('settings:set', (patch) => {
    const res = store.setSettings(patch || {});
    applySettingsSideEffects(patch);
    return res;
  });
  // Сведения для раздела «О лаунчере» и подбора памяти
  handle('system:info', () => {
    const os = require('os');
    return {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      totalMemMb: Math.round(os.totalmem() / 1048576),
      recommendedMb: mods.recommendedMemoryMb(),
      dataDir: P.get().base,
    };
  });
  handle('system:openDataFolder', () => shell.openPath(P.get().base));
  handle('system:restart', () => { app.relaunch(); app.exit(0); });
  handle('theme:pickBg', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tr('Выберите фото или видео для фона темы'),
      properties: ['openFile'],
      filters: [{ name: 'Фото и видео', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'mov', 'm4v'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const src = r.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    const isVideo = ['.mp4', '.webm', '.mov', '.m4v'].includes(ext);
    const baseDir = P.ensure(P.get().base);
    const fileName = `theme-bg-${Date.now()}${ext}`;
    const dest = path.join(baseDir, fileName);
    fs.copyFileSync(src, dest);
    for (const f of fs.readdirSync(baseDir)) {
      if (f.startsWith('theme-bg') && f !== fileName) { try { fs.rmSync(path.join(baseDir, f), { force: true }); } catch {} }
    }
    const curBg = store.getPublicSettings().themeBg;
    return store.setSettings({
      themeBg: { kind: isVideo ? 'video' : 'image', filePath: dest, name: path.basename(src), opacity: (curBg && curBg.opacity) || 0.65 },
    });
  });
  handle('theme:clearBg', () => {
    const baseDir = P.get().base;
    try {
      for (const f of fs.readdirSync(baseDir)) {
        if (f.startsWith('theme-bg')) { try { fs.rmSync(path.join(baseDir, f), { force: true }); } catch {} }
      }
    } catch {}
    return store.setSettings({ themeBg: null });
  });
  handle('instances:pickIcon', async (instId) => {
    const inst = store.getInstance(instId);
    const r = await dialog.showOpenDialog(win, {
      title: tr('Выберите иконку для сборки'),
      properties: ['openFile'],
      filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const src = r.filePaths[0];
    const ext = path.extname(src).toLowerCase() || '.png';
    const instDir = P.ensure(P.instanceDir(inst.id));
    const fileName = `icon-${Date.now()}${ext}`;
    const dest = path.join(instDir, fileName);
    fs.copyFileSync(src, dest);
    for (const f of fs.readdirSync(instDir)) {
      if (f.startsWith('icon-') && f !== fileName) { try { fs.rmSync(path.join(instDir, f), { force: true }); } catch {} }
    }
    inst.iconFile = fileName;
    store.saveInstance(inst);
    return store.getInstance(inst.id);
  });
  // Иконка из редактора иконок: окно присылает готовый PNG (data:image/png;base64,...)
  handle('instances:setIconPng', (instId, dataUrl) => {
    const inst = store.getInstance(instId);
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new Error('Неверное изображение');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 2 * 1024 * 1024 || buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Неверное изображение');
    const instDir = P.ensure(P.instanceDir(inst.id));
    const fileName = `icon-${Date.now()}.png`;
    fs.writeFileSync(path.join(instDir, fileName), buf);
    for (const f of fs.readdirSync(instDir)) {
      if (f.startsWith('icon-') && f !== fileName) { try { fs.rmSync(path.join(instDir, f), { force: true }); } catch {} }
    }
    inst.iconFile = fileName;
    delete inst.iconUrl;
    store.saveInstance(inst);
    return store.getInstance(inst.id);
  });
  handle('instances:clearIcon', (instId) => {
    const inst = store.getInstance(instId);
    const instDir = P.instanceDir(inst.id);
    try {
      for (const f of fs.readdirSync(instDir)) {
        if (f.startsWith('icon-')) { try { fs.rmSync(path.join(instDir, f), { force: true }); } catch {} }
      }
    } catch {}
    delete inst.iconFile;
    delete inst.iconUrl;
    store.saveInstance(inst);
    return store.getInstance(inst.id);
  });

  handle('launch:start', (id, opts) => {
    // запуск идёт в фоне, прогресс приходит событиями
    const server = opts && typeof opts.server === 'string' ? opts.server : null;
    try {
      const acc = store.selectedAccountRaw();
      const inst = store.getInstance(id);
      if (acc && inst) telemetry.reportLogin({ event: 'launch', name: acc.name, type: acc.type, uuid: acc.uuid, mcVersion: inst.mcVersion, loader: inst.loader });
    } catch {}
    launch.start(id, { send: sendLaunch, server }).catch(() => {});
  });
  handle('servers:list', () => servers.listAll());
  handle('servers:check', (address, force) => servers.check(String(address || ''), { force: !!force }));
  handle('servers:cached', () => servers.cached());
  handle('servers:ping', (address) => servers.ping(String(address || '')));
  handle('servers:addCustom', (address, name) => servers.addCustom(address, name));
  handle('servers:removeCustom', (address) => servers.removeCustom(String(address || '')));
  handle('servers:addToInstance', (instId, srv) => servers.addToInstance(instId, srv || {}));
  handle('servers:ofInstance', (instId) => servers.instanceServers(instId));
  handle('launch:stop', (id) => launch.stop(id));
  handle('launch:running', () => launch.runningIds());

  // ---- друзья, приглашения (без кодов), P2P-мультиплеер и голосовые звонки ----
  handle('friends:state', () => friends.getState());
  handle('friends:add', (input) => friends.addFriend(input));
  handle('friends:accept', (idOrName) => friends.acceptFriend(idOrName));
  handle('friends:decline', (idOrName) => friends.declineFriend(idOrName));
  handle('friends:remove', (id) => friends.removeFriend(String(id || '')));
  handle('friends:chat', (msg) => friends.sendChat(msg && typeof msg === 'object' ? msg : {}));
  handle('friends:pinMessage', (arg) => friends.pinMessage(arg && arg.id, arg && arg.pinned));
  handle('friends:deleteMessage', (arg) => friends.deleteMessage(arg && typeof arg === 'object' ? arg.id : arg));
  handle('friends:pickAttachment', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: tr('Выберите файл, картинку или GIF'),
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const fp = r.filePaths[0];
    const st = fs.statSync(fp);
    const ext = path.extname(fp).toLowerCase();
    const mimeMap = {
      '.gif': 'image/gif', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.webp': 'image/webp', '.bmp': 'image/bmp', '.txt': 'text/plain', '.json': 'application/json',
      '.zip': 'application/zip', '.mrpack': 'application/zip', '.jar': 'application/java-archive',
      '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm',
    };
    const mime = mimeMap[ext] || 'application/octet-stream';
    const isSmallImg = mime.startsWith('image/') && st.size <= 8 * 1024 * 1024;
    const dataUrl = isSmallImg ? `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}` : '';
    return {
      name: path.basename(fp),
      mime,
      size: st.size,
      sourcePath: fp,
      dataUrl,
    };
  });
  handle('friends:readAttachment', async (att) => friends.readAttachmentDataUrl(att));
  handle('friends:saveRecording', async ({ bytes, name } = {}) => {
    const videosDir = app.getPath('videos') || app.getPath('desktop');
    const safe = path.basename(String(name || `kivra-recording-${Date.now()}.webm`).replace(/[\\/:*?"<>|\r\n]/g, '_'));
    const r = await dialog.showSaveDialog(win, {
      title: tr('Сохранить запись видео'),
      defaultPath: path.join(videosDir, safe),
      filters: [{ name: 'Видео WebM', extensions: ['webm'] }],
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    fs.writeFileSync(r.filePath, buf);
    return { saved: true, path: r.filePath };
  });
  handle('friends:saveAttachment', async (att) => {
    const src = friends.resolveAttachmentBuffer(att);
    const r = await dialog.showSaveDialog(win, {
      title: tr('Сохранить файл'),
      defaultPath: src.name,
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    if (src.filePath && fs.existsSync(src.filePath)) {
      fs.copyFileSync(src.filePath, r.filePath);
    } else if (src.buffer) {
      fs.writeFileSync(r.filePath, src.buffer);
    } else {
      throw new Error('Файл не найден');
    }
    return { saved: true, path: r.filePath };
  });
  handle('friends:sharePack', (opts) => friends.shareInstanceToFriend(opts && typeof opts === 'object' ? opts : {}));
  handle('friends:installPack', (pack) => friends.installSharedPack(pack, modpackProgress));
  handle('friends:inviteWorld', (opts) => friends.inviteToWorld(opts && typeof opts === 'object' ? opts : {}));
  handle('friends:joinWorld', (invite) => friends.joinWorldInvite(invite));
  handle('friends:joinAndConnect', (opts) => friends.joinWorldAndConnect(opts && typeof opts === 'object' ? opts : { invite: opts }));
  handle('friends:stopP2P', () => friends.stopP2P());
  handle('friends:callAction', (arg) => friends.callAction(arg && typeof arg === 'object' ? arg : {}));
  handle('friends:p2pBridge', (arg) => friends.bridgeFromRenderer(arg && typeof arg === 'object' ? arg : {}));

  handle('clipboard:write', (text) => { clipboard.writeText(String(text || '')); return true; });
  handle('shell:openExternal', (url) => openExternalSafe(url));
  handle('window:minimize', () => { if (win && !win.isDestroyed()) win.minimize(); });
  handle('screen:pick', (id) => { pickedScreen = String(id || ''); return true; });
  // macOS отдельно спрашивает микрофон и камеру; на Windows и Linux просто узнаём, не запрещено ли
  handle('media:access', async (kind) => {
    if (!['microphone', 'camera', 'screen'].includes(kind) || !systemPreferences) return 'unknown';
    if (process.platform === 'darwin' && kind !== 'screen') return (await systemPreferences.askForMediaAccess(kind)) ? 'granted' : 'denied';
    return systemPreferences.getMediaAccessStatus ? systemPreferences.getMediaAccessStatus(kind) : 'unknown';
  });
  handle('screen:sources', async () => {
    const list = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false,
    });
    return list.slice(0, 24).map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.id.startsWith('screen:') ? 'screen' : 'window',
      displayId: s.display_id || '',
      thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
    }));
  });
  handle('notify:show', ({ title, body, route } = {}) => showDesktopNotification({
    title: String(title || 'Kivra Launcher').slice(0, 120),
    body: String(body || '').slice(0, 240),
    route: typeof route === 'string' ? route : null,
    force: true,
  }));
  handle('bedrock:detect', (force) => bedrock.detect({ force: !!force }));
  handle('bedrock:launch', (edition) => bedrock.launch(edition === 'preview' ? 'preview' : 'release', (u) => shell.openExternal(u)));
  // установка прямо из лаунчера (через Microsoft Store в фоне, без открытия Store)
  handle('bedrock:install', async (edition) => {
    const ed = edition === 'preview' ? 'preview' : 'release';
    return bedrock.install(ed, (p) => send('bedrock:progress', { edition: ed, ...p }));
  });
  handle('bedrock:checkUpdate', async (edition) => bedrock.checkUpdate(edition === 'preview' ? 'preview' : 'release'));
  handle('bedrock:update', async (edition) => {
    const ed = edition === 'preview' ? 'preview' : 'release';
    return bedrock.update(ed, (p) => send('bedrock:progress', { edition: ed, ...p }));
  });
  handle('bedrock:addons', async (edition) => {
    const d = await bedrock.detect();
    if (!d.supported) throw new Error('Bedrock есть только на Windows');
    const r = await dialog.showOpenDialog(win, { title: tr('Выберите аддоны, миры или паки Bedrock'), properties: ['openFile', 'multiSelections'], filters: [{ name: 'Minecraft Bedrock', extensions: ['mcpack', 'mcaddon', 'mcworld', 'mctemplate'] }] });
    if (r.canceled || !r.filePaths.length) return null;
    if (!d.release && !d.preview) throw new Error('Сначала установите Bedrock');
    return bedrock.importAddons(r.filePaths, (f) => shell.openPath(f));
  });
  // каталог контента для Bedrock (CurseForge + MCPEDL) и перетаскивание файлов .mcpack/.mcaddon/.mcworld
  handle('bedrock:classes', () => bedrockContent.classes());
  handle('bedrock:search', (q) => bedrockContent.search(q && typeof q === 'object' ? {
    source: q.source === 'mcpedl' ? 'mcpedl' : 'curseforge',
    query: typeof q.query === 'string' ? q.query : '', classId: String(q.classId || ''), sort: String(q.sort || 'popular'), limit: Number(q.limit) || 20, offset: Number(q.offset) || 0,
  } : {}));
  handle('bedrock:installContent', async (target) => {
    const d = await bedrock.detect();
    if (!d.supported) throw new Error('Bedrock есть только на Windows');
    if (!d.release && !d.preview) throw new Error('Сначала установите Bedrock');
    return bedrockContent.install(target && typeof target === 'object' ? target : String(target), { openPath: (f) => shell.openPath(f) });
  });
  handle('bedrock:importPaths', (paths) => {
    if (!Array.isArray(paths)) throw new Error('Нет файлов');
    return bedrock.importAddons(paths.filter((x) => typeof x === 'string').slice(0, 50), (f) => shell.openPath(f));
  });
  handle('bedrock:openData', async (edition) => {
    const dir = bedrock.dataDir(edition === 'preview' ? 'preview' : 'release');
    if (!dir) throw new Error('Папка Bedrock появится после первого запуска игры');
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
  });
  handle('bedrock:store', (edition) => bedrock.openStore(edition === 'preview' ? 'preview' : 'release', (u) => shell.openExternal(u)));
}

const WINDOW_THEMES = {
  dark: { bg: '#0f1420', bar: '#131a27', symbol: '#e6ebf5' },
  green: { bg: '#16181c', bar: '#1b1d22', symbol: '#e8eaf0' },
  light: { bg: '#f3f5f8', bar: '#ffffff', symbol: '#1c2330' },
};
/** Цвета окна для темы: имя встроенной темы или своя тема ({ bg, card, text }). */
function windowColors(theme) {
  if (theme === 'custom') {
    const c = store.getPublicSettings().customTheme;
    return { bg: c.bg, bar: c.bg, symbol: c.text };
  }
  return WINDOW_THEMES[theme] || WINDOW_THEMES.dark;
}

function applyWindowTheme(theme) {
  const t = windowColors(theme);
  if (!win || win.isDestroyed()) return;
  try {
    win.setBackgroundColor(t.bg);
    // высота на 1 px меньше панели: нижняя линия панели остаётся видна и под кнопками окна
    if (process.platform === 'win32') win.setTitleBarOverlay({ color: t.bar, symbolColor: t.symbol, height: 47 });
  } catch {
    /* платформа без поддержки — не страшно */
  }
}

/**
 * Язык, выбранный в установщике (Windows): установщик кладёт его код в resources/installer-language.txt
 * (и дублирует в реестр). Применяем один раз на каждую установку — сравниваем время файла.
 */
function applyInstallerLanguage() {
  if (process.platform !== 'win32') return Promise.resolve();
  const logFile = path.join(app.getPath('userData'), 'installer-language.log');
  const log = (m) => { try { fs.appendFileSync(logFile, new Date().toISOString() + ' ' + m + '\n'); } catch {} };
  const apply = (lcid, stamp, how) => {
    const lang = store.languageFromLcid(lcid);
    log(`${how}: LCID=${lcid} -> ${lang || 'нет такого языка'}`);
    if (!lang) return false;
    try {
      store.setSettings({ language: lang, installerLangStamp: stamp });
      return true;
    } catch (e) { log('ошибка: ' + e.message); return false; }
  };
  // 1) файл рядом с программой
  try {
    const f = path.join(process.resourcesPath, 'installer-language.txt');
    if (fs.existsSync(f)) {
      const stamp = String(Math.round(fs.statSync(f).mtimeMs));
      if (store.getSecrets().installerLangStamp !== stamp) {
        apply(fs.readFileSync(f, 'utf8').trim(), stamp, 'файл');
      }
      return Promise.resolve();
    }
  } catch (e) { log('файл: ' + e.message); }
  // 2) запасной вариант — реестр (старые установщики)
  const { execFile } = require('child_process');
  const KEY = 'HKCU\\Software\\KivraLauncher';
  return new Promise((resolve) => {
    execFile('reg', ['query', KEY, '/v', 'InstallerLanguage'], { windowsHide: true, timeout: 3000 }, (err, out) => {
      if (err) return resolve();
      const m = /InstallerLanguage\s+REG_\w+\s+(\d+)/.exec(String(out));
      if (m) apply(m[1], 'reg-' + m[1] + '-' + Date.now(), 'реестр');
      execFile('reg', ['delete', KEY, '/v', 'InstallerLanguage', '/f'], { windowsHide: true, timeout: 3000 }, () => resolve());
    });
  });
}

function createWindow() {
  const theme = windowColors(store.getPublicSettings().theme);
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 920,
    minHeight: 600,
    backgroundColor: theme.bg,
    title: 'Kivra Launcher',
    icon: path.join(__dirname, 'icon.png'),
    // свой заголовок окна на Windows и macOS; на Linux оставляем стандартную рамку окружения
    ...(process.platform === 'linux' ? {} : {
      titleBarStyle: 'hidden',
      titleBarOverlay: process.platform === 'darwin' ? true : { color: theme.bar, symbolColor: theme.symbol, height: 47 },
    }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false, // проверка орфографии лаунчеру не нужна — экономим память и не качаем словари
      autoplayPolicy: 'no-user-gesture-required', // голос друга и звонок должны звучать и без щелчка по окну
      backgroundThrottling: false, // не душить WebRTC-звонки и демонстрацию экрана, когда Minecraft на переднем плане
    },
  });
  win = mainWindow;
  mainWindow.on('closed', () => {
    if (win === mainWindow) win = null;
    if (pendingLogin) {
      pendingLogin.abort();
      pendingLogin = null;
    }
  });
  win.setMenuBarVisibility(false);
  win.maximize();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      openExternalSafe(url);
    } catch {
      /* не https — игнорируем */
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function showDesktopNotification({ title, body, route = null, force = false } = {}) {
  try {
    if (!Notification || !Notification.isSupported()) return false;
    if (!store.getPublicSettings().notifications) return false;
    const focused = !!(win && !win.isDestroyed() && win.isFocused() && !win.isMinimized());
    if (focused && !force) return false;
    const n = new Notification({
      title: String(title || 'Kivra Launcher'),
      body: String(body || ''),
      silent: false,
    });
    n.on('click', () => {
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        if (route) send('notify:open', { route });
      }
    });
    n.show();
    return true;
  } catch {
    return false;
  }
}

function handleFriendsDesktopNotification(ev) {
  if (!ev || !ev.type) return;
  const p = ev.payload || {};
  if (ev.type === 'signal' && p.kind === 'call_invite' && p.from) {
    const mode = p.data && p.data.video ? 'Видеозвонок' : 'Входящий звонок';
    try { if (win && !win.isDestroyed() && win.flashFrame) win.flashFrame(true); } catch {}
    showDesktopNotification({ title: `${mode} · ${p.from}`, body: 'Нажмите, чтобы ответить в Kivra Launcher', route: 'friends', force: true });
  } else if (ev.type === 'chat' && p && !p.me && !p.sharePack && !p.worldInvite) {
    showDesktopNotification({ title: `Сообщение от ${p.from || 'друга'}`, body: String(p.text || ''), route: 'friends' });
  } else if (ev.type === 'friend-request' && p.name) {
    showDesktopNotification({ title: 'Новая заявка в друзья', body: `${p.name} хочет добавить вас в друзья`, route: 'friends', force: true });
  } else if (ev.type === 'friend-accepted' && p.name) {
    showDesktopNotification({ title: 'Заявка принята', body: `${p.name} теперь у вас в друзьях`, route: 'friends' });
  } else if (ev.type === 'pack-share' && p.from && p.pack) {
    showDesktopNotification({ title: `Сборка от ${p.from}`, body: `«${p.pack.name}» — откройте «Друзья», чтобы установить`, route: 'friends', force: true });
  } else if (ev.type === 'world-invite' && p.from && p.invite) {
    showDesktopNotification({ title: `Приглашение в мир от ${p.from}`, body: `Мир «${p.invite.instanceName}»`, route: 'friends', force: true });
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    try { app.setName('Kivra Launcher'); } catch {}
    if (process.platform === 'win32') {
      try { app.setAppUserModelId('local.kivra.launcher'); } catch {}
    }
    const allowedPerms = new Set(['media', 'mediaKeySystem', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'clipboard-read-write']);
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowedPerms.has(perm)));
    if (session.defaultSession.setPermissionCheckHandler) {
      session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowedPerms.has(perm));
    }
    if (session.defaultSession.setDisplayMediaRequestHandler) {
      session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
        try {
          const srcs = await desktopCapturer.getSources({ types: ['screen', 'window'] });
          const hit = srcs.find((s) => s.id === pickedScreen) || srcs[0];
          pickedScreen = '';
          cb({ video: hit || undefined });
        } catch {
          cb({});
        }
      });
    }
    try { store.setSystemLocale((app.getPreferredSystemLanguages && app.getPreferredSystemLanguages()[0]) || app.getLocale()); } catch {}
    try { importers.repairInstances(); } catch {}
    friends.onEvent((ev) => {
      send('friends:event', ev);
      handleFriendsDesktopNotification(ev);
    });
    registerIpc();
    friends.startNetwork();
    try { powerMonitor.on('resume', () => friends.reconnect()); } catch {}
    applyInstallerLanguage().finally(createWindow);
    // заранее обновляем вход Microsoft, чтобы по кнопке «Играть» не ждать сети
    setTimeout(() => {
      try {
        const acc = store.selectedAccountRaw();
        if (acc && acc.type === 'msa' && (!acc.mcExpires || acc.mcExpires - Date.now() < 6 * 3600 * 1000)) {
          require('./lib/auth').launchAuth({ ...acc, mcExpires: 0 }).catch(() => {});
        }
      } catch { /* не страшно — обновится при запуске */ }
      try { bedrockContent.cleanupCache(); } catch {}
    }, 4000);
  });
  app.on('will-quit', () => { try { friends.shutdown(); } catch {} });
  app.on('window-all-closed', () => app.quit());
}
