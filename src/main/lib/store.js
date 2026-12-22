'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const P = require('./paths');
const builtin = require('./builtin');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    try {
      const bak = file + '.bak';
      if (fs.existsSync(bak)) {
        const parsed = JSON.parse(fs.readFileSync(bak, 'utf8'));
        try { writeJson(file, parsed); } catch {}
        return parsed;
      }
    } catch {}
    return fallback;
  }
}

const BACKUP_NAMES = new Set(['instance.json', 'accounts.json', 'friends.json', 'settings.json']);

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const json = JSON.stringify(data, null, 2);
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, json, 0, 'utf8');
    try { fs.fsyncSync(fd); } catch {}
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
  if (BACKUP_NAMES.has(path.basename(file))) {
    try { fs.writeFileSync(file + '.bak', json, { mode: 0o600 }); } catch {}
  }
}

// ---- секреты (ключ CurseForge, токены): шифруем средствами ОС, если доступно ----
function safeStorage() {
  try {
    const e = require('electron');
    const s = e && e.safeStorage;
    return s && s.isEncryptionAvailable() ? s : null;
  } catch {
    return null;
  }
}
function seal(value) {
  if (!value) return '';
  const s = safeStorage();
  return s ? 'enc:' + s.encryptString(value).toString('base64') : 'raw:' + value;
}
function unseal(value) {
  if (!value) return '';
  if (value.startsWith('enc:')) {
    const s = safeStorage();
    if (!s) throw new Error('Не удалось расшифровать сохранённые данные на этом компьютере');
    return s.decryptString(Buffer.from(value.slice(4), 'base64'));
  }
  return value.startsWith('raw:') ? value.slice(4) : value;
}

// ---- настройки ----
// Язык системы (ставится из main.js по app.getLocale()) — используется, пока пользователь не выбрал язык сам.
let systemLanguage = 'ru';
// Язык, выбранный в установщике Windows (код LCID) -> код языка лаунчера
const LCID_PRIMARY = { 0x19: 'ru', 0x09: 'en', 0x3f: 'kk', 0x22: 'uk', 0x23: 'be', 0x43: 'uz', 0x40: 'ky', 0x2c: 'az', 0x1f: 'tr', 0x07: 'de', 0x0c: 'fr', 0x0a: 'es', 0x16: 'pt', 0x10: 'it', 0x15: 'pl', 0x05: 'cs', 0x13: 'nl', 0x21: 'id', 0x2a: 'vi', 0x04: 'zh', 0x11: 'ja', 0x12: 'ko' };
function languageFromLcid(lcid) {
  const n = Number(lcid);
  if (!Number.isInteger(n) || n <= 0) return null;
  return LCID_PRIMARY[n & 0x3ff] || null;
}
function setSystemLocale(locale) {
  const l = String(locale || '').toLowerCase();
  const base = l.split(/[-_]/)[0];
  const code = LANGUAGES.includes(l) ? l : LANGUAGES.includes(base) ? base : null;
  systemLanguage = code || (['ru', 'kk', 'uk', 'be', 'uz', 'ky', 'az'].includes(base) ? 'ru' : 'en');
  return systemLanguage;
}

const DEFAULTS = {
  curseforgeKey: '', // хранится зашифрованным
  geminiKey: '', // ключ ИИ-помощника, хранится зашифрованным
  aiModel: '', // модель Gemini ('' — по умолчанию)
  javaPath: '',
  defaultMemoryMb: 4096,
  theme: 'green', // 'dark' | 'light'
  language: '', // '' — по языку системы при первом запуске
  searchLimit: 20, // сколько результатов показывать в поиске
  javaTuning: true, // оптимизированные параметры Java (G1GC) — меньше подлагиваний
  offlineMode: false, // играть без интернета (только лицензионный аккаунт, без проверки входа)
  onLaunch: 'keep', // что делать с окном лаунчера при запуске игры: 'keep' | 'minimize'
};
const ON_LAUNCH = ['keep', 'minimize'];
const UI_SCALES = [90, 100, 110, 125];
const MOTIONS = ['auto', 'full', 'reduced', 'off'];
const START_PAGES = ['library', 'discover', 'friends', 'last'];
const BACKUP_KEEP = [3, 5, 10, 20]; // сколько автоматических копий каждого мира хранить
const DENSITIES = ['normal', 'compact'];
const SOURCES = ['modrinth', 'curseforge'];
const NEW_LOADERS = ['fabric', 'quilt', 'forge', 'neoforge', 'vanilla'];
const DL_SPEEDS = { low: 0.35, normal: 1, max: 2 };
const clampDim = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 240 ? Math.min(n, 7680) : 0; };
/** Свои аргументы Java: только флаги, начинающиеся с «-», без управления памятью (она задаётся отдельно). */
function cleanJvmArgs(v) {
  return String(v || '').split(/\s+/).filter((a) => /^-[\w.:=+\/,@%-]+$/.test(a) && !/^-Xm[xs]/i.test(a)).slice(0, 40).join(' ').slice(0, 1000);
}
// ИИ-помощник: провайдеры, ключи (по одному на провайдера, зашифрованы), модели, свой адрес
const AI_PROVIDERS = ['gemini', 'openai', 'anthropic', 'openrouter', 'groq', 'deepseek', 'mistral', 'ollama', 'custom'];
const AI_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/@+\-]{0,127}$/;
const BAD_AI_MODEL = /robotics|computer-use|learnlm|aqa|veo|imagen|chirp|lyria|gemma-3n|embed|image|tts|audio|whisper|transcri|speech|moderation|dall-e|realtime|vision-preview|guard|rerank|ocr|search/i;
function cleanBaseUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !local) return null;
    return u.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

const THEMES = ['dark', 'green', 'light', 'custom']; // dark — тёмно-синяя, green — прежняя тёмно-зелёная
const HEX = /^#[0-9a-f]{6}$/i;
const CUSTOM_KEYS = ['accent', 'bg', 'card', 'text'];
const DEFAULT_CUSTOM = { accent: '#a855f7', bg: '#141018', card: '#221b2a', text: '#efe9f5' };
function cleanCustomTheme(t) {
  const out = { ...DEFAULT_CUSTOM };
  if (t && typeof t === 'object') for (const k of CUSTOM_KEYS) if (HEX.test(String(t[k] || ''))) out[k] = String(t[k]).toLowerCase();
  return out;
}
function cleanThemeBg(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'video' ? 'video' : raw.kind === 'image' ? 'image' : null;
  const fp = typeof raw.filePath === 'string' ? raw.filePath.trim() : '';
  if (!kind || !fp || !fs.existsSync(fp)) return null;
  const op = Number(raw.opacity);
  const opacity = Number.isFinite(op) ? Math.min(1, Math.max(0.1, Math.round(op * 100) / 100)) : 0.65;
  return {
    kind,
    filePath: fp,
    name: path.basename(String(raw.name || fp)).slice(0, 120),
    opacity,
    url: pathToFileURL(fp).href,
  };
}
const SEARCH_LIMITS = [10, 20, 50, 100, 200];
const LANGUAGES = ['ru', 'en', 'kk', 'uk', 'be', 'uz', 'ky', 'az', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'pl', 'cs', 'nl', 'id', 'vi', 'zh', 'ja', 'ko'];

function rawSettings() {
  const settings = { ...DEFAULTS, ...readJson(P.get().settings, {}) };
  delete settings.msClientId;
  return settings;
}

function aiKeys(s) {
  const out = {};
  for (const p of AI_PROVIDERS) {
    const v = (s.aiKeys && s.aiKeys[p]) || (p === 'gemini' ? s.geminiKey : '');
    try { out[p] = unseal(v) || ''; } catch { out[p] = ''; }
  }
  return out;
}

function getSecrets() {
  const s = rawSettings();
  return {
    ...s,
    curseforgeKey: unseal(s.curseforgeKey) || builtin.curseforgeKey(),
    geminiKey: unseal(s.geminiKey) || '',
    aiKeys: aiKeys(s),
    msClientId: builtin.msClientId(),
  };
}

/** Версия для интерфейса: сам ключ наружу не отдаём. */
function getPublicSettings() {
  const s = rawSettings();
  return {
    hasCurseforgeKey: !!(s.curseforgeKey || builtin.curseforgeKey()),
    curseforgeBuiltin: !!builtin.curseforgeKey(),
    hasGeminiKey: !!(s.geminiKey || (s.aiKeys && s.aiKeys.gemini)),
    aiProvider: AI_PROVIDERS.includes(s.aiProvider) ? s.aiProvider : 'gemini',
    aiKeysSet: AI_PROVIDERS.filter((p) => (p === 'gemini' ? s.geminiKey || (s.aiKeys && s.aiKeys.gemini) : s.aiKeys && s.aiKeys[p])),
    aiModels: Object.fromEntries(Object.entries(s.aiModels || {}).filter(([p, m]) => AI_PROVIDERS.includes(p) && AI_MODEL_RE.test(String(m)) && !BAD_AI_MODEL.test(String(m)))),
    aiModel: (() => {
      const p = AI_PROVIDERS.includes(s.aiProvider) ? s.aiProvider : 'gemini';
      const m = (s.aiModels || {})[p] || (p === 'gemini' ? s.aiModel : '');
      return AI_MODEL_RE.test(String(m || '')) && !BAD_AI_MODEL.test(String(m || '')) ? m : '';
    })(),
    aiBaseUrl: cleanBaseUrl(s.aiBaseUrl) || '',
    javaPath: s.javaPath,
    defaultMemoryMb: s.defaultMemoryMb,
    theme: THEMES.includes(s.theme) ? s.theme : 'dark',
    customTheme: cleanCustomTheme(s.customTheme),
    themeBg: cleanThemeBg(s.themeBg),
    language: LANGUAGES.includes(s.language) ? s.language : systemLanguage,
    searchLimit: SEARCH_LIMITS.includes(Number(s.searchLimit)) ? Number(s.searchLimit) : 20,
    javaTuning: s.javaTuning !== false,
    offlineMode: s.offlineMode === true,
    notifications: s.notifications !== false,
    onLaunch: ON_LAUNCH.includes(s.onLaunch) ? s.onLaunch : 'keep',
    sfxEnabled: s.sfxEnabled !== false,
    sfxVolume: Number.isFinite(Number(s.sfxVolume)) ? Math.min(100, Math.max(0, Math.round(Number(s.sfxVolume)))) : 60,
    sfxMinor: s.sfxMinor !== false,
    uiScale: UI_SCALES.includes(Number(s.uiScale)) ? Number(s.uiScale) : 100,
    motion: MOTIONS.includes(s.motion) ? s.motion : 'auto',
    startPage: START_PAGES.includes(s.startPage) ? s.startPage : 'library',
    lastPage: START_PAGES.includes(s.lastPage) && s.lastPage !== 'last' ? s.lastPage : 'library',
    showResume: s.showResume !== false,
    gameWidth: clampDim(s.gameWidth),
    gameHeight: clampDim(s.gameHeight),
    gameFullscreen: s.gameFullscreen === true,
    extraJvmArgs: cleanJvmArgs(s.extraJvmArgs),
    density: DENSITIES.includes(s.density) ? s.density : 'normal',
    grain: s.grain !== false,
    bgGrid: s.bgGrid !== false,
    defaultSource: SOURCES.includes(s.defaultSource) ? s.defaultSource : 'modrinth',
    defaultLoader: NEW_LOADERS.includes(s.defaultLoader) ? s.defaultLoader : 'fabric',
    downloadSpeed: DL_SPEEDS[s.downloadSpeed] ? s.downloadSpeed : 'normal',
    autostart: s.autostart === true,
    hwAccel: s.hwAccel !== false,
    worldBackup: s.worldBackup !== false,
    worldBackupKeep: BACKUP_KEEP.includes(Number(s.worldBackupKeep)) ? Number(s.worldBackupKeep) : 5,
    heroShot: s.heroShot === true,
    showStats: s.showStats !== false,
  };
}

function setSettings(patch) {
  const s = rawSettings();
  if (typeof patch.curseforgeKey === 'string') s.curseforgeKey = seal(patch.curseforgeKey.trim());
  if (typeof patch.geminiKey === 'string') s.geminiKey = patch.geminiKey.trim() ? seal(patch.geminiKey.trim().slice(0, 200)) : '';
  if (AI_PROVIDERS.includes(patch.aiProvider)) s.aiProvider = patch.aiProvider;
  const curProv = AI_PROVIDERS.includes(s.aiProvider) ? s.aiProvider : 'gemini';
  if (typeof patch.aiModel === 'string' && (patch.aiModel === '' || (AI_MODEL_RE.test(patch.aiModel) && !BAD_AI_MODEL.test(patch.aiModel)))) {
    s.aiModels = { ...(s.aiModels || {}), [curProv]: patch.aiModel };
    if (curProv === 'gemini') s.aiModel = patch.aiModel;
  }
  if (patch.aiKey && AI_PROVIDERS.includes(patch.aiKey.provider) && typeof patch.aiKey.key === 'string') {
    const k = patch.aiKey.key.trim().slice(0, 400);
    s.aiKeys = { ...(s.aiKeys || {}), [patch.aiKey.provider]: k ? seal(k) : '' };
    if (patch.aiKey.provider === 'gemini') s.geminiKey = k ? seal(k) : '';
  }
  if (typeof patch.aiBaseUrl === 'string') s.aiBaseUrl = patch.aiBaseUrl.trim() ? cleanBaseUrl(patch.aiBaseUrl) || s.aiBaseUrl || '' : '';
  if (typeof patch.geminiKey === 'string') s.aiKeys = { ...(s.aiKeys || {}), gemini: s.geminiKey };
  if (typeof patch.javaPath === 'string') s.javaPath = patch.javaPath.trim();
  if (patch.defaultMemoryMb !== undefined) s.defaultMemoryMb = clampMemory(patch.defaultMemoryMb);
  if (THEMES.includes(patch.theme)) s.theme = patch.theme;
  if (patch.customTheme && typeof patch.customTheme === 'object') s.customTheme = cleanCustomTheme({ ...cleanCustomTheme(s.customTheme), ...patch.customTheme });
  if (patch.themeBg === null) s.themeBg = null;
  else if (patch.themeBg && typeof patch.themeBg === 'object') {
    const base = (s.themeBg && typeof s.themeBg === 'object') ? s.themeBg : {};
    s.themeBg = cleanThemeBg({ ...base, ...patch.themeBg });
  }
  if (LANGUAGES.includes(patch.language)) s.language = patch.language;
  if (SEARCH_LIMITS.includes(Number(patch.searchLimit))) s.searchLimit = Number(patch.searchLimit);
  if (typeof patch.javaTuning === 'boolean') s.javaTuning = patch.javaTuning;
  if (typeof patch.offlineMode === 'boolean') s.offlineMode = patch.offlineMode;
  if (typeof patch.notifications === 'boolean') s.notifications = patch.notifications;
  if (ON_LAUNCH.includes(patch.onLaunch)) s.onLaunch = patch.onLaunch;
  if (typeof patch.sfxEnabled === 'boolean') s.sfxEnabled = patch.sfxEnabled;
  if (patch.sfxVolume !== undefined && Number.isFinite(Number(patch.sfxVolume))) s.sfxVolume = Math.min(100, Math.max(0, Math.round(Number(patch.sfxVolume))));
  if (typeof patch.sfxMinor === 'boolean') s.sfxMinor = patch.sfxMinor;
  if (UI_SCALES.includes(Number(patch.uiScale))) s.uiScale = Number(patch.uiScale);
  if (MOTIONS.includes(patch.motion)) s.motion = patch.motion;
  if (START_PAGES.includes(patch.startPage)) s.startPage = patch.startPage;
  if (START_PAGES.includes(patch.lastPage) && patch.lastPage !== 'last') s.lastPage = patch.lastPage;
  if (typeof patch.showResume === 'boolean') s.showResume = patch.showResume;
  if (patch.gameWidth !== undefined) s.gameWidth = clampDim(patch.gameWidth);
  if (patch.gameHeight !== undefined) s.gameHeight = clampDim(patch.gameHeight);
  if (typeof patch.gameFullscreen === 'boolean') s.gameFullscreen = patch.gameFullscreen;
  if (typeof patch.extraJvmArgs === 'string') s.extraJvmArgs = cleanJvmArgs(patch.extraJvmArgs);
  if (DENSITIES.includes(patch.density)) s.density = patch.density;
  if (BACKUP_KEEP.includes(Number(patch.worldBackupKeep))) s.worldBackupKeep = Number(patch.worldBackupKeep);
  for (const k of ['grain', 'bgGrid', 'autostart', 'hwAccel', 'worldBackup', 'heroShot', 'showStats']) if (typeof patch[k] === 'boolean') s[k] = patch[k];
  if (SOURCES.includes(patch.defaultSource)) s.defaultSource = patch.defaultSource;
  if (NEW_LOADERS.includes(patch.defaultLoader)) s.defaultLoader = patch.defaultLoader;
  if (DL_SPEEDS[patch.downloadSpeed]) s.downloadSpeed = patch.downloadSpeed;
  if (typeof patch.installerLangStamp === 'string') s.installerLangStamp = patch.installerLangStamp.slice(0, 64);
  writeJson(P.get().settings, s);
  return getPublicSettings();
}

function clampMemory(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return DEFAULTS.defaultMemoryMb;
  return Math.min(Math.max(n, 1024), 65536);
}

// ---- сборки ----
const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];

function instanceFile(id) {
  return path.join(P.instanceDir(id), 'instance.json');
}

function slugify(name) {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);
  return s || 'instance';
}

function decorateInstance(inst) {
  if (!inst || !inst.id || !inst.iconFile) return inst;
  try {
    const p = path.join(P.instanceDir(inst.id), path.basename(String(inst.iconFile)));
    if (fs.existsSync(p)) inst.iconUrl = pathToFileURL(p).href;
    else delete inst.iconUrl;
  } catch {
    delete inst.iconUrl;
  }
  return inst;
}

function listInstances() {
  const root = P.get().instances;
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const d of fs.readdirSync(root)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(d)) continue;
    const inst = readJson(path.join(root, d, 'instance.json'), null);
    if (inst && inst.id === d) out.push(decorateInstance(inst));
  }
  return out.sort((a, b) => (b.lastPlayed || b.createdAt || 0) - (a.lastPlayed || a.createdAt || 0));
}

function getInstance(id) {
  const inst = readJson(instanceFile(id), null);
  if (!inst) throw new Error('Сборка не найдена');
  return decorateInstance(inst);
}

function createInstance({ name, mcVersion, loader, loaderVersion, memoryMb }) {
  name = String(name || '').trim().slice(0, 48);
  if (!name) {
    // без названия — «Без названия», «Без названия 2»…
    const taken = new Set(listInstances().map((i) => i.name));
    name = 'Без названия';
    for (let n = 2; taken.has(name); n++) name = 'Без названия ' + n;
  }
  if (!LOADERS.includes(loader)) throw new Error('Неизвестный загрузчик модов');
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(String(mcVersion || ''))) throw new Error('Некорректная версия Minecraft');
  loaderVersion = String(loaderVersion || '').trim();
  if (loader === 'vanilla' || !loaderVersion) loaderVersion = null;
  else if (!/^[0-9A-Za-z._+-]{1,40}$/.test(loaderVersion)) throw new Error('Некорректная версия загрузчика');
  const id = slugify(name) + '-' + crypto.randomBytes(2).toString('hex');
  const inst = {
    id,
    name,
    mcVersion,
    loader,
    loaderVersion,
    launchVersionId: null,
    memoryMb: clampMemory(memoryMb || rawSettings().defaultMemoryMb),
    createdAt: Date.now(),
    lastPlayed: null,
  };
  P.ensure(P.gameDir(id));
  writeJson(instanceFile(id), inst);
  return inst;
}

function saveInstance(inst) {
  writeJson(instanceFile(inst.id), inst);
  return inst;
}

function updateInstance(id, patch) {
  const inst = getInstance(id);
  if (typeof patch.name === 'string' && patch.name.trim()) inst.name = patch.name.trim().slice(0, 48);
  if (patch.memoryMb !== undefined) inst.memoryMb = clampMemory(patch.memoryMb);
  if (typeof patch.group === 'string') inst.group = patch.group.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32) || null;
  if (patch.createdAt !== undefined) {
    const ts = Number(patch.createdAt);
    if (Number.isFinite(ts) && ts > 0) inst.createdAt = Math.round(ts);
  }
  if (patch.mcVersion !== undefined) {
    const mc = String(patch.mcVersion || '').trim();
    if (!/^[0-9A-Za-z._-]{1,32}$/.test(mc)) throw new Error('Некорректная версия Minecraft');
    if (mc !== inst.mcVersion) {
      inst.mcVersion = mc;
      inst.loaderVersion = null;
      inst.launchVersionId = null;
    }
  }
  if (patch.loader !== undefined) {
    const ld = String(patch.loader || '').trim();
    if (!LOADERS.includes(ld)) throw new Error('Неизвестный загрузчик модов');
    if (ld !== inst.loader) {
      inst.loader = ld;
      inst.loaderVersion = null;
      inst.launchVersionId = null;
    }
  }
  if (patch.loaderVersion !== undefined && inst.loader !== 'vanilla') {
    const lv = String(patch.loaderVersion || '').trim();
    if (lv && !/^[0-9A-Za-z._+-]{1,40}$/.test(lv)) throw new Error('Некорректная версия загрузчика');
    if ((lv || null) !== inst.loaderVersion) {
      inst.loaderVersion = lv || null;
      inst.launchVersionId = null; // загрузчик поставится заново при следующем запуске
    }
  }
  if (inst.loader === 'vanilla') inst.loaderVersion = null;
  return saveInstance(inst);
}

function deleteInstance(id) {
  fs.rmSync(P.instanceDir(id), { recursive: true, force: true });
}

function duplicateInstance(id) {
  const src = getInstance(id);
  const taken = new Set(listInstances().map((i) => i.name));
  const base = src.name.slice(0, 38).trim() || src.name;
  let copyName = `${base} (копия)`.slice(0, 48);
  for (let n = 2; taken.has(copyName); n++) copyName = `${base} (копия ${n})`.slice(0, 48);
  const copy = createInstance({
    name: copyName,
    mcVersion: src.mcVersion,
    loader: src.loader,
    loaderVersion: src.loaderVersion,
    memoryMb: src.memoryMb,
  });
  try {
    if (src.group) copy.group = src.group;
    if (src.modpack) copy.modpack = JSON.parse(JSON.stringify(src.modpack));
    if (src.launchVersionId) copy.launchVersionId = src.launchVersionId;
    const srcDir = P.instanceDir(src.id);
    const dstDir = P.instanceDir(copy.id);
    if (src.iconFile) {
      const iconSrc = path.join(srcDir, path.basename(String(src.iconFile)));
      if (fs.existsSync(iconSrc)) {
        fs.copyFileSync(iconSrc, path.join(dstDir, path.basename(String(src.iconFile))));
        copy.iconFile = path.basename(String(src.iconFile));
      }
    }
    const metaSrc = path.join(srcDir, 'mods.json');
    if (fs.existsSync(metaSrc)) fs.copyFileSync(metaSrc, path.join(dstDir, 'mods.json'));
    const skip = new Set(['logs', 'crash-reports', 'duplicates', 'modpack-backup']);
    const srcGame = P.gameDir(src.id);
    const dstGame = P.gameDir(copy.id);
    if (fs.existsSync(srcGame)) {
      for (const entry of fs.readdirSync(srcGame)) {
        if (skip.has(entry)) continue;
        const from = path.join(srcGame, entry);
        if (fs.lstatSync(from).isSymbolicLink()) continue;
        fs.cpSync(from, path.join(dstGame, entry), {
          recursive: true,
          force: true,
          filter: (p) => {
            try { return !fs.lstatSync(p).isSymbolicLink(); } catch { return false; }
          },
        });
      }
    }
    saveInstance(copy);
    return getInstance(copy.id);
  } catch (e) {
    deleteInstance(copy.id);
    throw e;
  }
}

// ---- аккаунты ----
function readAccounts() {
  const a = readJson(P.get().accounts, { selected: null, list: [] });
  if (!Array.isArray(a.list)) a.list = [];
  // аккаунты: Microsoft, Ely.by и офлайн-профили
  a.list = a.list.filter((x) => x && (x.type === 'msa' || x.type === 'offline' || x.type === 'ely'));
  if (a.selected && !a.list.some((x) => x.id === a.selected)) a.selected = a.list[0] ? a.list[0].id : null;
  return a;
}

function publicAccount(a) {
  return { id: a.id, type: a.type, name: a.name, uuid: a.uuid };
}

function listAccounts() {
  const a = readAccounts();
  return { selected: a.selected, list: a.list.map(publicAccount) };
}

/** Полная запись аккаунта (с токенами) — только для основного процесса. */
function getAccountRaw(id) {
  return readAccounts().list.find((x) => x.id === id) || null;
}

function saveAccountRaw(acc) {
  const a = readAccounts();
  const i = a.list.findIndex((x) => x.id === acc.id);
  if (i >= 0) a.list[i] = acc;
  else a.list.push(acc);
  if (!a.selected) a.selected = acc.id;
  writeJson(P.get().accounts, a);
  return publicAccount(acc);
}

function selectAccount(id) {
  const a = readAccounts();
  if (!a.list.some((x) => x.id === id)) throw new Error('Аккаунт не найден');
  a.selected = id;
  writeJson(P.get().accounts, a);
}

function removeAccount(id) {
  const a = readAccounts();
  a.list = a.list.filter((x) => x.id !== id);
  if (a.selected === id) a.selected = a.list[0] ? a.list[0].id : null;
  writeJson(P.get().accounts, a);
}

const OFFLINE_NAME = /^[A-Za-z0-9_]{3,16}$/;
const hasLicense = (a = readAccounts()) => a.list.some((x) => x.type === 'msa');

/** UUID офлайн-игрока — как его считает сама игра (по имени). */
function offlineUuid(name) {
  const h = require('crypto').createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex');
}

/** Офлайн-профиль (игра без входа и лицензии: одиночная игра, LAN и серверы без проверки лицензии). */
function addOfflineAccount(name) {
  const n = String(name || '').trim();
  if (!OFFLINE_NAME.test(n)) throw new Error('Ник: от 3 до 16 символов — латинские буквы, цифры и _');
  const a = readAccounts();
  if (a.list.some((x) => x.type === 'offline' && x.name.toLowerCase() === n.toLowerCase())) throw new Error('Такой офлайн-профиль уже есть');
  const acc = saveAccountRaw({ id: require('crypto').randomBytes(6).toString('hex'), type: 'offline', name: n, uuid: offlineUuid(n) });
  selectAccount(acc.id);
  return acc;
}

function selectedAccountRaw() {
  const a = readAccounts();
  return a.list.find((x) => x.id === a.selected) || null;
}

/** Сколько файлов качать одновременно: базовое число с учётом настройки «Скорость загрузок». */
function threads(base) {
  let k = 1;
  try { k = DL_SPEEDS[rawSettings().downloadSpeed] || 1; } catch {}
  return Math.max(1, Math.round(base * k));
}

module.exports = {
  threads,
  cleanCustomTheme,
  setSystemLocale,
  addOfflineAccount,
  offlineUuid,
  hasLicense,
  languageFromLcid,
  readJson,
  writeJson,
  seal,
  unseal,
  getSecrets,
  getPublicSettings,
  setSettings,
  SEARCH_LIMITS,
  LANGUAGES,
  AI_PROVIDERS,
  cleanBaseUrl,
  LOADERS,
  listInstances,
  getInstance,
  createInstance,
  saveInstance,
  updateInstance,
  duplicateInstance,
  deleteInstance,
  listAccounts,
  getAccountRaw,
  saveAccountRaw,
  selectAccount,
  removeAccount,
  selectedAccountRaw,
};
