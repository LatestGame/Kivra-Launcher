'use strict';
// Импорт сборок из других лаунчеров: Prism Launcher / MultiMC, Modrinth App, CurseForge,
// ATLauncher, GDLauncher, официальный лаунчер / TLauncher (.minecraft) и любая папка вручную.
// Находим сборки, определяем версию игры и загрузчик, затем копируем файлы игры
// (моды, конфиги, миры, ресурспаки, шейдеры, скриншоты, настройки) в новую сборку CubicLauncher.
// Загрузчик и сама игра докачиваются при первом запуске, как у обычной сборки.
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./paths');
const store = require('./store');
const zip = require('./zip');

const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];

// Папки и файлы, которые не нужны в новой сборке: их скачает сам лаунчер или это мусор/журналы.
const SKIP = new Set([
  'logs', 'crash-reports', '.fabric', '.mixin.out', 'natives', 'versions', 'libraries', 'assets', 'runtime',
  '.cache', 'cache', 'webcache', 'webcache2', 'debug', 'bin', 'launcher_accounts.json', 'launcher_profiles.json',
  'launcher_log.txt', 'launcher_msa_credentials.bin', 'launcher_accounts_microsoft_store.json', 'treatment_tags.json',
  'usercache.json', 'usernamecache.json', '.tlauncher', 'TlauncherProfiles.json', 'tlauncher_profiles.json',
]);
const SKIP_EXT = /\.(log|log\.gz|tmp|lock)$/i;

const MC_RE = /^[0-9A-Za-z._-]{1,32}$/;
const LV_RE = /^[0-9A-Za-z._+-]{1,40}$/;

function env(name, fallback) {
  return process.env[name] || fallback;
}
function appData() {
  return env('APPDATA', path.join(os.homedir(), 'AppData', 'Roaming'));
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
function readCfg(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return out;
}
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const exists = (p) => fs.existsSync(p);
const cleanMc = (v) => (MC_RE.test(String(v || '')) ? String(v) : null);
const cleanLv = (v) => (LV_RE.test(String(v || '')) ? String(v) : null);

function normLoader(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('neoforge') || n.includes('neoforged')) return 'neoforge';
  if (n.includes('quilt')) return 'quilt';
  if (n.includes('fabric')) return 'fabric';
  if (n.includes('forge')) return 'forge';
  return null;
}

const MODRINTH_ROOTS = ['ModrinthApp', 'com.modrinth.theseus'];

/** Разбирает определения колонок из SQL CREATE TABLE, сохраняя порядок полей и признак INTEGER PRIMARY KEY. */
function sqlColumns(sql) {
  const start = sql.indexOf('(');
  const end = sql.lastIndexOf(')');
  if (start < 0 || end <= start) return [];
  const body = sql.slice(start + 1, end);
  const defs = [];
  let cur = '';
  let depth = 0;
  let quote = null;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      if (ch === quote && body[i - 1] !== '\\') quote = null;
      else if (ch === quote && body[i + 1] === quote) { cur += body[++i]; }
      continue;
    }
    if (ch === '-' && body[i + 1] === '-') {
      while (i < body.length && body[i] !== '\n') i++;
      cur += ' ';
      continue;
    }
    if (ch === '/' && body[i + 1] === '*') {
      i += 2;
      while (i < body.length && !(body[i] === '*' && body[i + 1] === '/')) i++;
      i++;
      cur += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) { defs.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) defs.push(cur.trim());
  const cols = [];
  for (const d of defs) {
    if (/^(primary\s+key|unique|check|foreign\s+key|constraint)\b/i.test(d)) continue;
    const m = /^["`\[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s+([\s\S]*)$/.exec(d);
    if (!m) continue;
    const isRowidAlias = /\binteger\b[\s\S]*\bprimary\s+key\b/i.test(m[2]);
    cols.push({ name: m[1].toLowerCase(), isRowidAlias });
  }
  return cols;
}

const tableRows = (sq, db, tab, limit = 2000) => {
  if (!tab) return [];
  const cols = sqlColumns(tab.sql || '');
  return sq.rows(db, tab.root, limit).map(({ values, rowid }) => {
    const o = {};
    cols.forEach((c, idx) => { o[c.name] = c.isRowidAlias && values[idx] == null ? rowid : values[idx]; });
    return o;
  });
};

const modrinthDbCache = new Map();

/** Читает сборки из SQLite-базы Modrinth App (app.db): новая схема (instances + instance_content_sets) и старая (profiles). */
function modrinthDbProfiles(rootDir) {
  const dbFile = path.join(rootDir, 'app.db');
  if (!exists(dbFile)) return null;
  try {
    const m1 = fs.statSync(dbFile).mtimeMs;
    const m2 = exists(dbFile + '-wal') ? fs.statSync(dbFile + '-wal').mtimeMs : 0;
    const key = path.resolve(dbFile);
    const cached = modrinthDbCache.get(key);
    if (cached && cached.m1 === m1 && cached.m2 === m2) return cached.data;

    const sq = require('./sqlite-read');
    const db = sq.open(dbFile);
    const tabs = sq.tables(db).filter((t) => t.type === 'table');
    const tab = (n) => tabs.find((t) => t.name === n);
    const setRow = tableRows(sq, db, tab('settings'), 5)[0];
    const customDir = setRow && typeof setRow.custom_dir === 'string' && setRow.custom_dir.trim() ? setRow.custom_dir.trim() : null;
    const profileDirs = [...new Set([path.join(rootDir, 'profiles'), customDir ? path.join(customDir, 'profiles') : null].filter(Boolean))];
    const profiles = [];

    if (tab('instances')) {
      const sets = tableRows(sq, db, tab('instance_content_sets'));
      const bySetId = new Map(sets.map((s) => [s.id, s]));
      const byInstId = new Map();
      for (const s of sets) if (s.instance_id && !byInstId.has(s.instance_id)) byInstId.set(s.instance_id, s);
      for (const inst of tableRows(sq, db, tab('instances'))) {
        if (!inst.path) continue;
        const cs = bySetId.get(inst.applied_content_set_id) || byInstId.get(inst.id) || {};
        profiles.push({
          relPath: String(inst.path),
          name: inst.name || String(inst.path),
          mcVersion: cs.game_version || null,
          loader: normLoader(cs.loader) || 'vanilla',
          loaderVersion: cs.loader_version || null,
        });
      }
    } else if (tab('profiles')) {
      for (const p of tableRows(sq, db, tab('profiles'))) {
        if (!p.path) continue;
        const lRaw = p.mod_loader || p.loader;
        profiles.push({
          relPath: String(p.path),
          name: p.name || String(p.path),
          mcVersion: p.game_version || null,
          loader: normLoader(lRaw) || 'vanilla',
          loaderVersion: p.mod_loader_version || p.loader_version || null,
        });
      }
    }

    const byFullPath = new Map();
    const byRel = new Map();
    for (const p of profiles) {
      byRel.set(p.relPath.toLowerCase(), p);
      for (const pd of profileDirs) byFullPath.set(path.resolve(pd, p.relPath).toLowerCase(), p);
    }
    const data = { customDir, byFullPath, byRel };
    modrinthDbCache.set(key, { m1, m2, data });
    return data;
  } catch {
    return null;
  }
}

function findModrinthProfile(dir) {
  const abs = path.resolve(dir).toLowerCase();
  const base = path.basename(dir).toLowerCase();
  const parent = path.dirname(dir);
  if (path.basename(parent).toLowerCase() === 'profiles') {
    const localDb = modrinthDbProfiles(path.dirname(parent));
    if (localDb) return localDb.byFullPath.get(abs) || localDb.byRel.get(base) || null;
  }
  const ad = appData();
  for (const r of MODRINTH_ROOTS) {
    const info = modrinthDbProfiles(path.join(ad, r));
    if (info && info.byFullPath.has(abs)) return info.byFullPath.get(abs);
  }
  return null;
}

// ---------- где искать ----------

/** Папка сборок Prism Launcher (учитываем InstanceDir из настроек Prism). */
function prismDirs(rootName) {
  const root = path.join(appData(), rootName);
  const cfg = readCfg(path.join(root, rootName.toLowerCase() + '.cfg'));
  const custom = cfg.InstanceDir ? (path.isAbsolute(cfg.InstanceDir) ? cfg.InstanceDir : path.join(root, cfg.InstanceDir)) : null;
  return [custom, path.join(root, 'instances')].filter(Boolean);
}

function modrinthDirs() {
  const ad = appData();
  const dirs = [];
  for (const r of MODRINTH_ROOTS) {
    const root = path.join(ad, r);
    dirs.push(path.join(root, 'profiles'));
    const info = modrinthDbProfiles(root);
    if (info && info.customDir) dirs.push(path.join(info.customDir, 'profiles'));
  }
  return [...new Set(dirs.map((d) => path.resolve(d)))];
}

function sources() {
  const home = os.homedir();
  const ad = appData();
  return [
    { id: 'prism', name: 'Prism Launcher', dirs: [...prismDirs('PrismLauncher'), path.join(home, 'scoop', 'persist', 'prismlauncher', 'instances')] },
    { id: 'multimc', name: 'MultiMC', dirs: [path.join(home, 'MultiMC', 'instances'), path.join(home, 'Desktop', 'MultiMC', 'instances'), path.join(home, 'Downloads', 'MultiMC', 'instances'), 'C:\\MultiMC\\instances'] },
    { id: 'modrinth', name: 'Modrinth App', dirs: modrinthDirs() },
    { id: 'curseforge', name: 'CurseForge', dirs: [path.join(home, 'curseforge', 'minecraft', 'Instances'), path.join(home, 'Documents', 'Curse', 'Minecraft', 'Instances')] },
    { id: 'atlauncher', name: 'ATLauncher', dirs: [path.join(ad, 'ATLauncher', 'instances'), path.join(home, 'ATLauncher', 'instances')] },
    { id: 'gdlauncher', name: 'GDLauncher', dirs: [path.join(ad, 'gdlauncher_carbon', 'data', 'instances'), path.join(ad, 'gdlauncher_next', 'instances')] },
    { id: 'official', name: 'Minecraft Launcher / TLauncher', single: path.join(ad, '.minecraft') },
  ];
}

// ---------- разбор одной сборки ----------

const PLAIN_MC_RE = /^(1\.\d+(?:\.\d+)?|\d{2}\.\d+(?:\.\d+)?(?:-snapshot-\d+)?)$/;

function parseVerTuple(v) {
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:(-.*))?$/.exec(String(v || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0), m[4] ? -1 : 0];
}

function cmpTuple(a, b) {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Разбирает одно условие Semver/Fabric (e.g. ">=1.21.11 <26.1", "~1.21.11", "1.21.x"). */
function parseSemverConstraint(expr, vote) {
  const s = String(expr || '').trim();
  if (!s || s === '*') return null;
  const xM = /^(\d+\.\d+)\.[xX*]$/i.exec(s);
  if (xM) {
    vote(xM[1], 1);
    const low = parseVerTuple(xM[1] + '.0');
    const [maj, min] = xM[1].split('.').map(Number);
    const high = [maj, min + 1, 0, -1];
    return (t) => cmpTuple(t, low) >= 0 && cmpTuple(t, high) < 0;
  }
  const toks = [...s.matchAll(/(>=|<=|>|<|~|\^|=)?\s*(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]*)?)/g)];
  if (!toks.length) return null;
  const checks = [];
  const hasUpper = toks.some((m) => m[1] === '<' || m[1] === '<=');
  for (const [, opRaw, verRaw] of toks) {
    const op = opRaw || '=';
    const baseVer = verRaw.replace(/-.*$/, '');
    const bound = parseVerTuple(verRaw);
    if (!bound) continue;
    if (op === '=') {
      vote(baseVer, 2);
      checks.push((t) => cmpTuple(t, [bound[0], bound[1], bound[2], 0]) === 0);
    } else if (op === '~' || op === '^') {
      vote(baseVer, 2);
      const parts = baseVer.split('.').map(Number);
      const high = op === '~' && parts.length >= 3
        ? [parts[0], parts[1] + 1, 0, -1]
        : [parts[0] + 1, 0, 0, -1];
      checks.push((t) => cmpTuple(t, bound) >= 0 && cmpTuple(t, high) < 0);
    } else if (op === '>=') {
      vote(baseVer, hasUpper ? 2 : 1);
      checks.push((t) => cmpTuple(t, bound) >= 0);
    } else if (op === '>') {
      checks.push((t) => cmpTuple(t, bound) > 0);
    } else if (op === '<=') {
      vote(baseVer, 2);
      checks.push((t) => cmpTuple(t, [bound[0], bound[1], bound[2], 0]) <= 0);
    } else if (op === '<') {
      checks.push((t) => cmpTuple(t, bound) < 0);
    }
  }
  return checks.length ? (t) => checks.every((fn) => fn(t)) : null;
}

/** Разбирает Maven range из mods.toml / neoforge.mods.toml (e.g. "[1.20.1]", "[1.20, 1.20.1]", "[1.20,1.21)"). */
function parseMavenRange(str, vote) {
  const parts = String(str || '').split(/(?<=[\]\)])\s*,\s*(?=[\[\(])/);
  const alts = [];
  for (const part of parts) {
    const m = /^([\[\(])\s*([^,\s\]\)]*)\s*(?:,\s*([^,\s\]\)]*))?\s*([\]\)])$/.exec(part.trim());
    if (!m) continue;
    const [, lb, lo, hiRaw, rb] = m;
    const exact = hiRaw === undefined && lb === '[' && rb === ']';
    const hi = exact ? lo : hiRaw;
    const checks = [];
    if (lo) {
      const bt = parseVerTuple(lo);
      if (bt) {
        if (exact) vote(lo, 2);
        else if (hi) vote(lo, 1);
        checks.push((t) => (lb === '[' ? cmpTuple(t, bt) >= 0 : cmpTuple(t, bt) > 0));
      }
    }
    if (hi) {
      const bt = parseVerTuple(hi);
      if (bt) {
        if (!exact && rb === ']') vote(hi, 2);
        checks.push((t) => (rb === ']' ? cmpTuple(t, bt) <= 0 : cmpTuple(t, bt) < 0));
      }
    }
    if (checks.length) alts.push((t) => checks.every((fn) => fn(t)));
  }
  return alts.length ? (t) => alts.some((fn) => fn(t)) : null;
}

function buildConstraint(raw, isMaven, vote) {
  if (raw == null) return null;
  const list = Array.isArray(raw) ? raw : String(raw).split('||');
  const alts = [];
  for (const item of list) {
    if (Array.isArray(item)) {
      const sub = buildConstraint(item, isMaven, vote);
      if (sub) alts.push(sub);
    } else {
      const fn = isMaven ? parseMavenRange(item, vote) : parseSemverConstraint(item, vote);
      if (fn) alts.push(fn);
    }
  }
  return alts.length ? (t) => alts.some((fn) => fn(t)) : null;
}

/** Читает точные следы последнего запуска игры (.fabric/remappedJars и logs/latest.log). */
function guessFromRuntime(gameDir) {
  const out = {};
  try {
    const remapped = path.join(gameDir, '.fabric', 'remappedJars');
    if (isDir(remapped)) {
      for (const n of fs.readdirSync(remapped)) {
        const m = /^minecraft-(.+?)-(\d+\.\d+(?:\.\d+)?(?:\+[0-9A-Za-z._-]+)?)$/.exec(n);
        if (m && cleanMc(m[1])) {
          out.mcVersion = m[1];
          out.loader = 'fabric';
          out.loaderVersion = m[2];
          break;
        }
      }
    }
  } catch {}

  try {
    const logFile = path.join(gameDir, 'logs', 'latest.log');
    if (exists(logFile)) {
      const fd = fs.openSync(logFile, 'r');
      const buf = Buffer.alloc(40960);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      const head = buf.toString('utf8', 0, n);
      const fab = /Loading Minecraft ([^\s]+) with (Fabric|Quilt) Loader ([^\s]+)/.exec(head);
      if (fab) {
        if (cleanMc(fab[1])) out.mcVersion = fab[1];
        out.loader = fab[2].toLowerCase();
        out.loaderVersion = fab[3];
      } else {
        const fmlMc = /--fml\.mcVersion,\s*([^\s,\]]+)/.exec(head);
        const fmlNeo = /--fml\.neoForgeVersion,\s*([^\s,\]]+)/.exec(head);
        const fmlForge = /--fml\.forgeVersion,\s*([^\s,\]]+)/.exec(head);
        if (fmlMc && cleanMc(fmlMc[1])) out.mcVersion = fmlMc[1];
        if (fmlNeo) { out.loader = 'neoforge'; out.loaderVersion = fmlNeo[1]; }
        else if (fmlForge) { out.loader = 'forge'; out.loaderVersion = fmlForge[1]; }
        else if (!out.mcVersion) {
          const argVer = /--version,\s*([^\s,\]]+)/.exec(head);
          if (argVer && PLAIN_MC_RE.test(argVer[1])) out.mcVersion = argVer[1];
        }
      }
    }
  } catch {}
  return out;
}

/** Разбирает папку с .jar-модами и возвращает loader, mcVersion и проверку совместимости. */
function inspectModsDir(modsDir) {
  let files = [];
  try {
    files = fs.readdirSync(modsDir).filter((f) => /\.jar(\.disabled)?$/i.test(f));
  } catch {
    return { compatibleWith: () => null };
  }
  // Голосование: версия игры, которая чаще всего встречается в именах файлов и описаниях модов,
  // с учётом ограничений совместимости (>= min, < max / <= max) из метаданных модов.
  const votes = new Map();
  const vote = (v, w) => { if (cleanMc(v)) votes.set(v, (votes.get(v) || 0) + w); };
  const loaders = new Map();
  const constraints = [];
  const NAME_RE = /(?:^|[^0-9.])(1\.\d{1,2}(?:\.\d{1,2})?)(?![0-9])/g;
  const EXPLICIT_MC_RE = /(?:\+|(?:^|[^a-z])(?:mc|minecraft|fabric|quilt|neoforge|forge)[-_.]?)(1[-.]\d{1,2}(?:[-.]\d{1,2})?)(?![0-9])/gi;
  const NEW_MC_RE = /mc[-_.]?(\d{2}\.\d{1,2}(?:\.\d{1,2})?)(?![0-9])/gi; // новые номера вида 26.1 (mc26.1)
  for (const f of files) {
    const name = f.replace(/\.jar(\.disabled)?$/i, '');
    const explicit = new Set();
    for (const m of name.matchAll(EXPLICIT_MC_RE)) explicit.add(m[1].replace(/-/g, '.'));
    for (const m of name.matchAll(NEW_MC_RE)) if (Number(m[1].split('.')[0]) >= 25) explicit.add(m[1]);
    if (explicit.size) {
      const top = [...explicit].sort((x, y) => y.localeCompare(x, undefined, { numeric: true }))[0];
      vote(top, 3);
      continue;
    }
    const fromName = new Set();
    for (const m of name.matchAll(NAME_RE)) fromName.add(m[1]);
    if (fromName.size) {
      const top = [...fromName].sort((x, y) => y.localeCompare(x, undefined, { numeric: true }))[0];
      // Несколько чисел версии в одном имени («...1.20.1-1.0.23» или диапазон) чаще содержат версию игры.
      const multi = (name.match(/\d+\.\d+(?:\.\d+)?/g) || []).length >= 2;
      vote(top, multi ? 3 : 1);
    }
  }
  for (const f of files.filter((x) => /\.jar$/i.test(x)).slice(0, 60)) {
    const full = path.join(modsDir, f);
    try {
      if (fs.statSync(full).size > 30 * 1024 * 1024) continue;
      const fab = zip.readEntry(full, 'fabric.mod.json', 1024 * 1024);
      const qu = !fab && zip.readEntry(full, 'quilt.mod.json', 1024 * 1024);
      if (fab || qu) {
        const l = qu ? 'quilt' : 'fabric';
        loaders.set(l, (loaders.get(l) || 0) + 1);
        const j = JSON.parse((fab || qu).toString('utf8').replace(/[\x00-\x1f]/g, ' '));
        let mcDep = fab && j.depends && j.depends.minecraft;
        if (!mcDep && j.quilt_loader && Array.isArray(j.quilt_loader.depends)) {
          const found = j.quilt_loader.depends.find((d) => d && d.id === 'minecraft');
          mcDep = found && found.versions;
        }
        const c = buildConstraint(mcDep, false, vote);
        if (c) constraints.push(c);
        continue;
      }
      const neo = zip.readEntry(full, 'META-INF/neoforge.mods.toml', 1024 * 1024);
      const forge = !neo && zip.readEntry(full, 'META-INF/mods.toml', 1024 * 1024);
      if (neo || forge) {
        const l = neo ? 'neoforge' : 'forge';
        loaders.set(l, (loaders.get(l) || 0) + 1);
        const m = /modId\s*=\s*"minecraft"[\s\S]*?versionRange\s*=\s*"([^"]+)"/.exec((neo || forge).toString('utf8'));
        if (m) {
          const c = buildConstraint(m[1], true, vote);
          if (c) constraints.push(c);
        }
      }
    } catch {}
  }
  const loader = loaders.size ? [...loaders.entries()].sort((x, y) => y[1] - x[1])[0][0] : undefined;
  let mcVersion;
  if (votes.size) {
    let entries = [...votes.entries()].map(([v, w]) => {
      const t = parseVerTuple(v);
      const viol = t ? constraints.reduce((n, fn) => n + (fn(t) ? 0 : 1), 0) : constraints.length;
      return { v, w, viol };
    });
    if (constraints.length) {
      const passHalf = entries.filter((e) => e.viol <= constraints.length / 2);
      if (passHalf.length) entries = passHalf;
    }
    entries.sort((a, b) => a.viol - b.viol || b.w - a.w || b.v.localeCompare(a.v, undefined, { numeric: true }));
    mcVersion = entries[0].v;
  }
  const compatibleWith = (mc) => {
    if (!constraints.length) return null;
    const t = parseVerTuple(mc);
    if (!t) return false;
    const viol = constraints.reduce((n, fn) => n + (fn(t) ? 0 : 1), 0);
    return viol <= constraints.length / 2;
  };
  return { loader, mcVersion, compatibleWith };
}

/** Определяет версию по модам: fabric.mod.json / quilt.mod.json / mods.toml. Только подсказка — пользователь подтверждает. */
function guessFromMods(gameDir) {
  const { loader, mcVersion } = inspectModsDir(path.join(gameDir, 'mods'));
  const out = {};
  if (loader) out.loader = loader;
  if (mcVersion) out.mcVersion = mcVersion;
  return out;
}

const pickGameDir = (dir) => [path.join(dir, '.minecraft'), path.join(dir, 'minecraft')].find(isDir) || dir;

function parseVersionMeta(versionsDir, id) {
  const j = readJson(path.join(versionsDir, id, id + '.json'));
  const mId = /^(.+?)-(forge|neoforge|fabric|quilt|optifine)-(.+)$/i.exec(id)
    || /^(fabric|quilt)-loader-([0-9A-Za-z.+-]+)-(.+)$/i.exec(id);
  const spaceId = /^(forge|neoforge|fabric|quilt)[\s_-]*(?:optifine[\s_-]*)?(1\.\d+(?:\.\d+)?|\d{2}\.\d+(?:\.\d+)?(?:-snapshot-\d+)?)$/i.exec(id);
  let mc = j && (j.inheritsFrom || j.jar || (PLAIN_MC_RE.test(j.id) ? j.id : null));
  let loader = 'vanilla';
  let lv = null;
  if (j && Array.isArray(j.libraries)) {
    for (const lib of j.libraries) {
      const name = String((lib && lib.name) || '');
      if (name.startsWith('net.fabricmc:fabric-loader:')) { loader = 'fabric'; lv = name.split(':')[2]; }
      else if (name.startsWith('org.quiltmc:quilt-loader:')) { loader = 'quilt'; lv = name.split(':')[2]; }
      else if (name.startsWith('net.neoforged:neoforge:')) { loader = 'neoforge'; lv = name.split(':')[2]; }
      else if (name.startsWith('net.minecraftforge:forge:')) {
        loader = 'forge';
        const v = name.split(':')[2] || '';
        lv = v.includes('-') ? v.slice(v.indexOf('-') + 1) : v;
      }
    }
  }
  if (!mc && PLAIN_MC_RE.test(id)) mc = id;
  if (mId && loader === 'vanilla') {
    if (normLoader(mId[1])) { loader = normLoader(mId[1]); lv = mId[2]; mc = mc || mId[3]; }
    else if (normLoader(mId[2])) { loader = normLoader(mId[2]); lv = mId[3]; mc = mc || mId[1]; }
  }
  if (spaceId) {
    mc = mc || spaceId[2];
    if (loader === 'vanilla') loader = normLoader(spaceId[1]) || 'vanilla';
  }
  const hasJar = exists(path.join(versionsDir, id, id + '.jar')) || (mc ? exists(path.join(versionsDir, mc, mc + '.jar')) : false);
  return { id, mcVersion: cleanMc(mc), loader, loaderVersion: cleanLv(lv), hasJar, hasJson: !!j, isPlain: PLAIN_MC_RE.test(id) };
}

function pickProfileVersion(dir) {
  for (const pf of ['tlauncher_profiles.json', 'TlauncherProfiles.json', 'launcher_profiles_microsoft_store.json', 'launcher_profiles.json']) {
    const j = readJson(path.join(dir, pf));
    if (!j || !j.profiles || typeof j.profiles !== 'object') continue;
    const versionsDir = path.join(dir, 'versions');
    const valid = (p) => p && typeof p.lastVersionId === 'string' && !/^latest-(release|snapshot)$/i.test(p.lastVersionId) && isDir(path.join(versionsDir, p.lastVersionId));
    if (j.selectedProfile && valid(j.profiles[j.selectedProfile])) {
      return parseVersionMeta(versionsDir, j.profiles[j.selectedProfile].lastVersionId);
    }
    const profs = Object.values(j.profiles)
      .filter(valid)
      .sort((a, b) => String(b.lastUsed || '').localeCompare(String(a.lastUsed || '')));
    if (profs[0]) return parseVersionMeta(versionsDir, profs[0].lastVersionId);
  }
  return null;
}

/** Разбирает папку сборки любого поддерживаемого лаунчера. Возвращает null, если это не похоже на сборку. */
function detect(dir) {
  if (!isDir(dir)) return null;
  const base = path.basename(dir);
  const parent = path.dirname(dir);
  if (base.toLowerCase() === 'mods') {
    const parentLooks = ['mmc-pack.json', 'minecraftinstance.json', 'profile.json', 'instance.json', 'config.json', 'launcher_profiles.json', 'launcher_profiles_microsoft_store.json', 'tlauncher_profiles.json', 'TlauncherProfiles.json', 'saves', 'config', 'options.txt', 'resourcepacks', 'shaderpacks'].some((f) => exists(path.join(parent, f)))
      || !!findModrinthProfile(parent)
      || path.basename(parent) === '.minecraft'
      || path.basename(parent) === 'minecraft';
    if (parentLooks) return detect(parent);
  }
  let r = null;

  // Prism Launcher / MultiMC (поддержка также выбора внутренней .minecraft/minecraft)
  const mmcDir = exists(path.join(dir, 'mmc-pack.json')) ? dir
    : ((base === '.minecraft' || base === 'minecraft') && exists(path.join(parent, 'mmc-pack.json')) ? parent : null);
  const gdParent = base === 'instance' && exists(path.join(parent, 'instance.json')) ? parent : null;
  const mrProfile = findModrinthProfile(dir);

  if (mmcDir) {
    const cfg = readCfg(path.join(mmcDir, 'instance.cfg'));
    const comps = (readJson(path.join(mmcDir, 'mmc-pack.json')) || {}).components || [];
    const ver = (uid) => { const c = comps.find((x) => x.uid === uid); return c && (c.version || c.cachedVersion); };
    const loaders = [['net.neoforged', 'neoforge'], ['net.minecraftforge', 'forge'], ['org.quiltmc.quilt-loader', 'quilt'], ['net.fabricmc.fabric-loader', 'fabric']];
    const l = loaders.find(([uid]) => ver(uid));
    r = { kind: 'prism', name: cfg.name || path.basename(mmcDir), mcVersion: ver('net.minecraft'), loader: l ? l[1] : 'vanilla', loaderVersion: l ? ver(l[0]) : null, gameDir: pickGameDir(mmcDir) };
  }
  // Modrinth App (новая схема в app.db)
  else if (mrProfile) {
    r = { kind: 'modrinth', name: mrProfile.name || base, mcVersion: mrProfile.mcVersion, loader: mrProfile.loader || 'vanilla', loaderVersion: mrProfile.loaderVersion || null, gameDir: dir };
  }
  // CurseForge
  else if (exists(path.join(dir, 'minecraftinstance.json'))) {
    const j = readJson(path.join(dir, 'minecraftinstance.json')) || {};
    const ml = (j.baseModLoader && j.baseModLoader.name) || '';
    const mcVer = j.gameVersion || (j.baseModLoader && j.baseModLoader.minecraftVersion) || null;
    const loader = normLoader(ml) || 'vanilla';
    let lv = null;
    if (loader !== 'vanilla') {
      lv = ml.includes('-') ? ml.slice(ml.indexOf('-') + 1) : (j.baseModLoader && j.baseModLoader.forgeVersion) || null;
      if (lv && mcVer && lv.endsWith('-' + mcVer)) lv = lv.slice(0, -(mcVer.length + 1));
    }
    r = { kind: 'curseforge', name: j.name || base, mcVersion: mcVer, loader, loaderVersion: lv, gameDir: dir };
  }
  // Modrinth App (старые версии хранят profile.json)
  else if (exists(path.join(dir, 'profile.json'))) {
    const j = readJson(path.join(dir, 'profile.json')) || {};
    const m = j.metadata || j;
    const lv = m.loader_version && (m.loader_version.id || m.loader_version);
    r = { kind: 'modrinth', name: m.name || base, mcVersion: m.game_version || m.gameVersion, loader: normLoader(m.loader) || 'vanilla', loaderVersion: typeof lv === 'string' ? lv : null, gameDir: dir };
  }
  // ATLauncher или GDLauncher (новый)
  else if (exists(path.join(dir, 'instance.json')) || gdParent) {
    const gdir = gdParent || dir;
    const j = readJson(path.join(gdir, 'instance.json')) || {};
    if (j.game_configuration) {
      const v = (j.game_configuration && j.game_configuration.version) || {};
      const ml = (v.modloaders || [])[0] || {};
      r = { kind: 'gdlauncher', name: j.name || path.basename(gdir), mcVersion: v.release, loader: normLoader(ml.type_ || ml.type) || 'vanilla', loaderVersion: ml.version || null, gameDir: isDir(path.join(gdir, 'instance')) ? path.join(gdir, 'instance') : gdir };
    } else {
      const lvObj = (j.launcher && j.launcher.loaderVersion) || {};
      r = { kind: 'atlauncher', name: (j.launcher && j.launcher.name) || path.basename(gdir), mcVersion: j.id || j.minecraftVersion, loader: normLoader(lvObj.type) || 'vanilla', loaderVersion: lvObj.version || null, gameDir: gdir };
    }
  }
  // GDLauncher (старый)
  else if (exists(path.join(dir, 'config.json')) && (readJson(path.join(dir, 'config.json')) || {}).loader) {
    const l = readJson(path.join(dir, 'config.json')).loader;
    r = { kind: 'gdlauncher', name: base, mcVersion: l.mcVersion, loader: normLoader(l.loaderType) || 'vanilla', loaderVersion: l.loaderVersion || null, gameDir: dir };
  }
  // Официальный лаунчер / TLauncher (.minecraft)
  else if (exists(path.join(dir, 'launcher_profiles.json')) || exists(path.join(dir, 'launcher_profiles_microsoft_store.json')) || exists(path.join(dir, 'tlauncher_profiles.json')) || exists(path.join(dir, 'TlauncherProfiles.json'))) {
    const rt = guessFromRuntime(dir);
    const gm = guessFromMods(dir);
    const versionsDir = path.join(dir, 'versions');
    let metas = [];
    try {
      metas = fs.readdirSync(versionsDir).filter((v) => isDir(path.join(versionsDir, v))).map((v) => parseVersionMeta(versionsDir, v)).filter((m) => m.mcVersion);
    } catch {}
    const verPick = (() => {
      // Если в .minecraft есть моды или следы запуска — они точнее предзагруженного манифеста последней версии (26.3.json).
      if (rt.mcVersion || gm.mcVersion) {
        const mc = rt.mcVersion || gm.mcVersion;
        const ld = rt.loader || gm.loader || 'vanilla';
        const match = metas.find((m) => m.mcVersion === mc && m.loader === ld && m.loaderVersion);
        return { mcVersion: mc, loader: ld, loaderVersion: rt.loaderVersion || (match && match.loaderVersion) || null };
      }
      const prof = pickProfileVersion(dir);
      if (prof && prof.mcVersion) return prof;
      const installed = metas.filter((m) => m.hasJar || (m.loader !== 'vanilla' && m.hasJson));
      const pool = installed.length ? installed : metas.filter((m) => m.isPlain);
      const list = pool.length ? pool : metas;
      const isSnap = (v) => /-(snapshot|pre|rc)|^\d{2}w\d{2}[a-z]$/i.test(String(v || ''));
      list.sort((a, b) => isSnap(a.mcVersion) - isSnap(b.mcVersion) || (b.loader !== 'vanilla') - (a.loader !== 'vanilla') || b.mcVersion.localeCompare(a.mcVersion, undefined, { numeric: true }));
      return list[0] || {};
    })();
    r = { kind: 'official', name: 'Minecraft (.minecraft)', mcVersion: verPick.mcVersion || null, loader: verPick.loader || 'vanilla', loaderVersion: verPick.loaderVersion || null, gameDir: dir };
  }
  // Изолированная сборка внутри .minecraft/versions/<name> (TLauncher «версии в отдельных папках») или любая папка игры
  else {
    const gd = pickGameDir(dir);
    const looks = ['mods', 'saves', 'config', 'resourcepacks', 'options.txt'].some((f) => exists(path.join(gd, f)));
    if (looks) {
      if (path.basename(parent).toLowerCase() === 'versions' && exists(path.join(dir, base + '.json'))) {
        const meta = parseVersionMeta(parent, base);
        r = { kind: 'official', name: base, mcVersion: meta.mcVersion, loader: meta.loader, loaderVersion: meta.loaderVersion, gameDir: gd };
      } else {
        r = { kind: 'folder', name: base, mcVersion: null, loader: 'vanilla', loaderVersion: null, gameDir: gd };
      }
    } else if (countDir(dir, /\.jar(\.disabled)?$/i) > 0) {
      const gm = inspectModsDir(dir);
      const fname = base.toLowerCase() === 'mods' ? (path.basename(parent) || base) : base;
      r = { kind: 'folder', name: fname, mcVersion: gm.mcVersion || null, loader: gm.loader || 'vanilla', loaderVersion: null, gameDir: dir, modsOnly: true };
    } else {
      return null;
    }
  }

  // Неполные данные дополняем следами запуска и подсказкой по модам
  if (!cleanMc(r.mcVersion) || r.loader === 'vanilla' || (!r.loaderVersion && r.loader !== 'vanilla')) {
    const rt = guessFromRuntime(r.gameDir);
    if (!cleanMc(r.mcVersion) && rt.mcVersion) r.mcVersion = rt.mcVersion;
    if (r.loader === 'vanilla' && rt.loader) r.loader = rt.loader;
    if (!r.loaderVersion && rt.loaderVersion && (!rt.loader || rt.loader === r.loader)) r.loaderVersion = rt.loaderVersion;
  }
  if (!cleanMc(r.mcVersion) || (r.loader === 'vanilla' && exists(path.join(r.gameDir, 'mods')))) {
    const g = guessFromMods(r.gameDir);
    if (!cleanMc(r.mcVersion) && g.mcVersion) r.mcVersion = g.mcVersion;
    if (r.loader === 'vanilla' && g.loader) r.loader = g.loader;
  }
  return {
    path: dir,
    kind: r.kind,
    name: String(r.name || base).slice(0, 48),
    mcVersion: cleanMc(r.mcVersion),
    loader: LOADERS.includes(r.loader) ? r.loader : 'vanilla',
    loaderVersion: cleanLv(r.loaderVersion),
    gameDir: r.gameDir,
    stats: stats(r.gameDir, r.modsOnly),
    ...(r.modsOnly ? { modsOnly: true } : {}),
  };
}

function countDir(d, re) {
  try {
    return fs.readdirSync(d).filter((f) => !re || re.test(f)).length;
  } catch {
    return 0;
  }
}
function stats(gameDir, modsOnly = false) {
  if (modsOnly) {
    return { mods: countDir(gameDir, /\.jar$/i), saves: 0, resourcepacks: 0, shaderpacks: 0 };
  }
  return {
    mods: countDir(path.join(gameDir, 'mods'), /\.jar$/i),
    saves: countDir(path.join(gameDir, 'saves')),
    resourcepacks: countDir(path.join(gameDir, 'resourcepacks')),
    shaderpacks: countDir(path.join(gameDir, 'shaderpacks')),
  };
}

// Пути, которые разрешено импортировать (найденные сканированием или выбранные пользователем в диалоге).
const allowed = new Set();
function allow(p) {
  allowed.add(path.resolve(p));
}

/** Пути сборок, которые уже импортированы (чтобы не делать дубликаты). */
function importedPaths() {
  return new Set(store.listInstances().map((i) => i.importedFrom).filter(Boolean).map((p) => path.resolve(p)));
}

/** Сканирует все известные лаунчеры. */
function scan() {
  return sources().map((s) => {
    const found = [];
    if (s.single) {
      const d = detect(s.single);
      if (d) found.push(d);
      const versDir = path.join(s.single, 'versions');
      let vNames = [];
      try { vNames = fs.readdirSync(versDir); } catch {}
      for (const n of vNames.slice(0, 300)) {
        const sub = path.join(versDir, n);
        if (exists(path.join(sub, 'mods')) || exists(path.join(sub, 'minecraftinstance.json'))) {
          const sd = detect(sub);
          if (sd) found.push(sd);
        }
      }
    } else {
      const seen = new Set();
      for (const root of s.dirs) {
        let names = [];
        try {
          names = fs.readdirSync(root);
        } catch {
          continue;
        }
        for (const n of names.slice(0, 300)) {
          const full = path.join(root, n);
          if (seen.has(path.resolve(full)) || n.startsWith('.') || n.startsWith('_')) continue;
          seen.add(path.resolve(full));
          const d = detect(full);
          if (d) found.push(d);
        }
      }
    }
    const done = importedPaths();
    for (const f of found) {
      allow(f.path);
      f.imported = done.has(path.resolve(f.path));
    }
    const singleAbs = s.single ? path.resolve(s.single) : null;
    found.sort((a, b) => (singleAbs && path.resolve(a.path) === singleAbs ? -1 : singleAbs && path.resolve(b.path) === singleAbs ? 1 : a.name.localeCompare(b.name)));
    return { id: s.id, name: s.name, found };
  });
}

/** Папка, выбранная пользователем вручную. */
function inspect(dir) {
  const d = detect(dir);
  if (!d) throw new Error('В этой папке не найдено сборки Minecraft (нет mods, saves, config или файлов лаунчера).');
  allow(d.path);
  return d;
}

/** Копирует файлы игры из сборки другого лаунчера в новую сборку. opts — подтверждённые пользователем данные. */
async function importInstance(dir, opts = {}, onProgress = () => {}) {
  const abs = path.resolve(String(dir || ''));
  if (!allowed.has(abs)) throw new Error('Сначала выберите сборку в списке или папку через «Выбрать папку вручную».');
  const d = detect(abs);
  if (!d) throw new Error('Сборка не найдена — возможно, её удалили.');
  const mcVersion = cleanMc(opts.mcVersion || d.mcVersion);
  if (!mcVersion) throw new Error('Укажите версию Minecraft');
  const loader = LOADERS.includes(opts.loader) ? opts.loader : d.loader;
  const inst = store.createInstance({
    name: String(opts.name || d.name).trim() || d.name,
    mcVersion,
    loader,
    loaderVersion: loader === 'vanilla' ? null : cleanLv(opts.loaderVersion !== undefined ? opts.loaderVersion : d.loaderVersion),
  });
  const dest = P.gameDir(inst.id);
  try {
    if (d.modsOnly) {
      const modFiles = fs.readdirSync(d.gameDir).filter((n) => /\.jar(\.disabled)?$/i.test(n) && !SKIP_EXT.test(n));
      const modsDest = P.ensure(P.safeJoin(dest, 'mods'));
      for (let idx = 0; idx < modFiles.length; idx++) {
        const n = modFiles[idx];
        onProgress({ phase: 'Копирую: ' + n, done: idx, total: modFiles.length });
        const src = path.join(d.gameDir, n);
        if (fs.lstatSync(src).isSymbolicLink()) continue;
        await fs.promises.cp(src, P.safeJoin(modsDest, n), { force: true });
      }
      onProgress({ phase: 'Готово', done: modFiles.length, total: modFiles.length });
    } else {
      const entries = fs.readdirSync(d.gameDir).filter((n) => !SKIP.has(n) && !SKIP_EXT.test(n));
      let done = 0;
      for (const n of entries) {
        onProgress({ phase: 'Копирую: ' + n, done, total: entries.length });
        const src = path.join(d.gameDir, n);
        const st = fs.lstatSync(src);
        if (st.isSymbolicLink()) continue; // ссылки за пределы сборки не копируем
        await fs.promises.cp(src, P.safeJoin(dest, n), {
          recursive: true,
          force: true,
          errorOnExist: false,
          filter: (s) => {
            try {
              return !fs.lstatSync(s).isSymbolicLink() && !SKIP_EXT.test(s);
            } catch {
              return false;
            }
          },
        });
        done++;
      }
      onProgress({ phase: 'Готово', done: entries.length, total: entries.length });
    }
    if (d.kind === 'curseforge') {
      try {
        const cfInst = readJson(path.join(abs, 'minecraftinstance.json'));
        const addons = (cfInst && Array.isArray(cfInst.installedAddons) && cfInst.installedAddons) || [];
        if (addons.length) {
          const metaFile = path.join(P.instanceDir(inst.id), 'mods.json');
          const meta = store.readJson(metaFile, {});
          for (const a of addons) {
            const f = a && a.installedFile;
            const fn = f && (f.fileNameOnDisk || f.fileName);
            if (!fn || !a.addonID) continue;
            meta[path.basename(String(fn))] = {
              source: 'curseforge',
              id: String(a.addonID),
              fileId: f.id ? String(f.id) : undefined,
              title: a.name || fn,
              icon: typeof a.thumbnailUrl === 'string' ? a.thumbnailUrl : undefined,
              version: f.displayName || undefined,
            };
          }
          fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
        }
      } catch {}
    }
    store.saveInstance({ ...store.getInstance(inst.id), importedFrom: abs });
  } catch (e) {
    store.deleteInstance(inst.id); // не оставляем недоделанную сборку
    throw e;
  }
  return { instance: store.getInstance(inst.id), stats: stats(dest) };
}

/** Восстанавливает сборку с отсутствующим или повреждённым (обнулённым после сбоя ПК) instance.json. */
function recoverCorruptedInstances() {
  const root = P.get().instances;
  if (!isDir(root)) return [];
  const recovered = [];
  for (const id of fs.readdirSync(root)) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) continue;
    const instDir = path.join(root, id);
    if (!isDir(instDir)) continue;
    const jf = path.join(instDir, 'instance.json');
    const existing = store.readJson(jf, null);
    if (existing && existing.id === id) continue;

    const gd = path.join(instDir, 'minecraft');
    const hasData = isDir(path.join(gd, 'mods')) || isDir(path.join(gd, 'saves')) || isDir(path.join(gd, 'logs')) || exists(path.join(instDir, 'mods.json'));
    if (!hasData) continue;

    const rt = guessFromRuntime(gd);
    const gm = inspectModsDir(path.join(gd, 'mods'));
    const loader = rt.loader || gm.loader || 'vanilla';
    const mcVersion = rt.mcVersion || gm.mcVersion || '1.21.4';
    const loaderVersion = loader === 'vanilla' ? null : (rt.loaderVersion || null);
    let createdAt = Date.now();
    let lastPlayed = null;
    try { createdAt = Math.floor(fs.statSync(instDir).birthtimeMs) || createdAt; } catch {}
    try {
      const logFile = path.join(gd, 'logs', 'latest.log');
      if (exists(logFile)) lastPlayed = Math.floor(fs.statSync(logFile).mtimeMs);
    } catch {}
    const prettyName = id.replace(/-[a-f0-9]{4}$/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) || 'Восстановленная сборка';
    const inst = {
      id,
      name: prettyName,
      mcVersion,
      loader,
      loaderVersion,
      launchVersionId: (loader === 'fabric' || loader === 'quilt') && loaderVersion && mcVersion ? `${loader}-loader-${loaderVersion}-${mcVersion}` : null,
      memoryMb: store.getPublicSettings().defaultMemoryMb || 4096,
      createdAt,
      lastPlayed,
    };
    store.writeJson(jf, inst);
    recovered.push(id);
  }
  return recovered;
}

/**
 * Исправляет существующие сборки, которым по ошибке поставилась 26.3 или vanilla,
 * хотя по модам, следам запуска или исходной папке однозначно определяется другая версия/загрузчик.
 */
function repairInstances() {
  const recovered = recoverCorruptedInstances();
  const repaired = [...recovered];
  for (const inst of store.listInstances()) {
    if (inst.mcVersion !== '26.3' && inst.loader !== 'vanilla') continue;
    const gd = P.gameDir(inst.id);
    const rt = guessFromRuntime(gd);
    const gm = inspectModsDir(path.join(gd, 'mods'));
    let src = null;
    if (!rt.mcVersion && !gm.mcVersion && (!gm.loader || gm.loader === 'vanilla') && inst.importedFrom && isDir(inst.importedFrom)) {
      src = detect(inst.importedFrom);
    }
    let nextMc = inst.mcVersion;
    let nextLoader = inst.loader;
    let nextLv = inst.loaderVersion;
    const detLoader = rt.loader || gm.loader || (src && src.loader);
    const detMc = rt.mcVersion || gm.mcVersion || (src && src.mcVersion);
    if (inst.loader === 'vanilla' && detLoader && detLoader !== 'vanilla') {
      nextLoader = detLoader;
    }
    if (detMc && detMc !== inst.mcVersion) {
      const fits = rt.mcVersion ? false : gm.compatibleWith(inst.mcVersion);
      if (inst.mcVersion === '26.3' || (inst.loader === 'vanilla' && !inst.lastPlayed && fits !== true)) {
        nextMc = detMc;
      }
    }
    if (nextMc !== inst.mcVersion || nextLoader !== inst.loader) {
      if (nextLoader === 'vanilla') nextLv = null;
      else if (rt.loader === nextLoader && rt.mcVersion === nextMc && rt.loaderVersion) nextLv = rt.loaderVersion;
      else if (src && src.loader === nextLoader && src.mcVersion === nextMc && src.loaderVersion) nextLv = src.loaderVersion;
      else nextLv = null;
      store.saveInstance({ ...inst, mcVersion: nextMc, loader: nextLoader, loaderVersion: nextLv, launchVersionId: null });
      repaired.push(inst.id);
    }
  }
  return repaired;
}

module.exports = { scan, inspect, detect, importInstance, guessFromMods, inspectModsDir, guessFromRuntime, repairInstances, sources, allow, SKIP };
