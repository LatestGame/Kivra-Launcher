'use strict';
// «Почему вылетела игра»: разбирает вывод игры и отчёт о вылете, находит причину и предлагает исправление.
// Наружу уходит только { kind, vars, fixes } — слова подбирает интерфейс (так они переводятся на все языки).
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./paths');
const store = require('./store');
const zip = require('./zip');

const MAX_TEXT = 1024 * 1024;

// id мода (как его называет сама игра) → проект на Modrinth. Чего здесь нет — ищет сам пользователь:
// устанавливать наугад по совпавшему имени нельзя.
const KNOWN = {
  fabric: 'fabric-api', 'fabric-api': 'fabric-api', fabric_api: 'fabric-api', 'fabric-api-base': 'fabric-api',
  'fabric-language-kotlin': 'fabric-language-kotlin', kotlinforforge: 'kotlin-for-forge',
  architectury: 'architectury-api', 'cloth-config': 'cloth-config', 'cloth-config2': 'cloth-config', cloth_config: 'cloth-config',
  geckolib: 'geckolib', geckolib3: 'geckolib', yet_another_config_lib_v3: 'yacl', yet_another_config_lib: 'yacl',
  modmenu: 'modmenu', sodium: 'sodium', iris: 'iris', indium: 'indium', embeddium: 'embeddium',
  balm: 'balm', 'balm-fabric': 'balm', owo: 'owo-lib', 'owo-lib': 'owo-lib', trinkets: 'trinkets', curios: 'curios',
  patchouli: 'patchouli', puzzleslib: 'puzzles-lib', forgeconfigapiport: 'forge-config-api-port',
  malilib: 'malilib', moonlight: 'moonlight', collective: 'collective', creativecore: 'creativecore',
  placebo: 'placebo', citadel: 'citadel', lithostitched: 'lithostitched', terrablender: 'terrablender',
  create: 'create', jei: 'jei', 'placeholder-api': 'placeholder-api', polymer: 'polymer', midnightlib: 'midnightlib',
};
// Не моды: сама игра, загрузчики и Java
const NOT_MODS = new Set(['minecraft', 'java', 'fabricloader', 'quilt_loader', 'forge', 'neoforge', 'mixinextras', 'fabric-loader', 'mcp', 'fml', 'unknown']);

/** Последнее совпадение: в журнале настоящая причина обычно ниже предупреждений. */
const last = (text, re) => { const all = [...text.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))]; return all[all.length - 1] || null; };
const cleanId = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');

/**
 * Чистый разбор текста (без файлов) — его и проверяют тесты.
 * Возвращает { kind, modId?, needId?, vars } — самую вероятную причину.
 */
function diagnose(text) {
  const t = String(text || '').replace(/§[0-9a-fk-orx]/gi, '');
  let m;

  // --- Java и память ---
  if (/Could not reserve enough space|insufficient memory for the Java Runtime|Native memory allocation \((?:mmap|malloc)\) failed|Invalid maximum heap size/i.test(t)) return { kind: 'memory-high', vars: {} };
  if ((m = /(?:Unrecognized VM option|Unrecognized option:?|Conflicting collector combinations)[^\n]{0,120}/i.exec(t))) return { kind: 'jvm-args', vars: { detail: m[0].trim() } };
  if (/java\.lang\.OutOfMemoryError(?!: unable to create)/.test(t)) return { kind: 'memory-low', vars: {} };
  if ((m = /UnsupportedClassVersionError:[^\n]{0,300}?class file version (\d+)/.exec(t))) return { kind: 'java-old', vars: { java: String(Number(m[1]) - 44) } };
  if (/No space left on device|There is not enough space on the disk|Недостаточно места на диске/i.test(t)) return { kind: 'disk-full', vars: {} };

  // --- одинаковые моды ---
  if (/Found duplicate mods|duplicate mods? (?:were )?found|DuplicateModsFoundException/i.test(t)) return { kind: 'duplicates', vars: {} };

  // --- не хватает другого мода / не та версия (Fabric, Quilt) ---
  // «Mod 'Foo' (foo) 1.0 requires version 0.90 or later of fabric-api, which is missing!»
  // «Mod 'Foo' (foo) 1.0 requires any version of mod 'Bar' (bar), which is missing!»
  const dep = /Mod '([^'\n]{1,80})' \(([^)\n]{1,64})\) \S+ requires ([^\n]{0,100}?) of (?:mod )?(?:'([^'\n]{1,80})' \(([^)\n]{1,64})\)|([a-z0-9_.-]{1,64})),? (which is missing|but only the wrong versions? (?:is|are) present: ?([^\s!,]*))/ig;
  const deps = [];
  while ((m = dep.exec(t))) {
    deps.push({ mod: m[1], modId: cleanId(m[2]), range: m[3], need: m[4] || m[6], needId: cleanId(m[5] || m[6]), missing: /missing/i.test(m[7]), have: (m[8] || '').replace(/[!.]+$/, '') });
  }
  // --- то же в Forge / NeoForge ---
  // «Mod ID: 'geckolib', Requested by: 'foo', Expected range: '[4,)', Actual version: '[MISSING]'»
  const fdep = /Mod ID: '([^'\n]{1,64})', Requested by: '([^'\n]{1,64})', Expected range: '([^'\n]*)', Actual version: '([^'\n]*)'/g;
  while ((m = fdep.exec(t))) deps.push({ mod: m[2], modId: cleanId(m[2]), range: m[3], need: m[1], needId: cleanId(m[1]), missing: /MISSING/i.test(m[4]), have: m[4] });
  // «Mod foo requires bar 4.0 or above. Currently, bar is not installed»
  const ndep = /Mod (\S{1,64}) (?:only supports|requires) (\S{1,64}) ([^\n]{0,80})\n?\s*Currently, \S+ is (not installed|\S+)/gi;
  while ((m = ndep.exec(t))) deps.push({ mod: m[1], modId: cleanId(m[1]), range: m[3], need: m[2], needId: cleanId(m[2]), missing: /not installed/i.test(m[4]), have: m[4] });

  const about = (...ids) => deps.find((d) => ids.includes(d.needId));
  if ((m = about('minecraft'))) return { kind: 'mc-version', modId: m.modId, vars: { mod: m.mod } };
  if ((m = about('java'))) return { kind: 'java-old', vars: { java: (/\d+/.exec(m.range) || [''])[0] } };
  if ((m = about('fabricloader', 'fabric-loader', 'quilt_loader', 'forge', 'neoforge'))) return { kind: 'loader-old', modId: m.modId, vars: { mod: m.mod } };
  if ((m = deps.find((d) => d.missing) || deps[0])) return { kind: m.missing ? 'missing-dep' : 'dep-version', modId: m.modId, needId: m.needId, vars: { mod: m.mod, need: m.need } };

  // --- моды не дружат ---
  if ((m = /Mod '([^'\n]{1,80})' \(([^)\n]{1,64})\) \S+ (?:is incompatible with|breaks|conflicts with) [^\n]{0,80}?(?:mod )?'([^'\n]{1,80})' \(([^)\n]{1,64})\)/i.exec(t))) {
    return { kind: 'incompatible', modId: cleanId(m[2]), needId: cleanId(m[4]), vars: { mod: m[1], other: m[3] } };
  }

  // --- битый файл мода ---
  if ((m = /zip END header not found|ZipException|invalid LOC header|invalid CEN header|error in opening zip file/i.exec(t))) {
    const jar = last(t.slice(Math.max(0, m.index - 600), m.index + 600), /([^\\/\n'"<>|:*?]{1,120}\.jar)/);
    if (jar) return { kind: 'broken-jar', file: jar[1].trim(), vars: { mod: jar[1].trim() } };
  }

  // --- видеодрайвер ---
  if ((/EXCEPTION_ACCESS_VIOLATION/.test(t) && /atio6axx|atig6pxx|nvoglv64|ig\w{3,12}icd64|igxelpicd/i.test(t))
    || /GLFW error 6554[23]|does not appear to support OpenGL|Pixel format not accelerated|No OpenGL context/i.test(t)) return { kind: 'gpu', vars: {} };

  // --- виноват конкретный мод ---
  for (const re of [
    /Could not execute entrypoint stage '[^'\n]+' due to errors, provided by '([^'\n]{1,64})'/,
    /Mixin apply for mod (\S{1,64}) failed/,
    /Mixin apply failed \S+ from mod (\S{1,64})/,
    /\(([a-z][a-z0-9_]{1,63})\) (?:has failed to load correctly|encountered an error during)/,
    /-- MOD ([a-z][a-z0-9_]{1,63}) --/,
  ]) {
    const x = last(t, re);
    const id = x && cleanId(x[1]);
    if (id && !NOT_MODS.has(id)) return { kind: 'mod-error', modId: id, vars: { mod: id } };
  }

  // --- мир не читается ---
  if (/Failed to (?:load|read) level|Exception reading .*level\.dat|Couldn't load world|Failed to load world/i.test(t)) return { kind: 'world', vars: {} };

  // --- вероятный виновник по стеку (Forge и NeoForge пишут мод прямо в строке стека) ---
  for (const x of t.matchAll(/at (?:TRANSFORMER|SECURE-BOOTSTRAP)\/([a-z][a-z0-9_]{1,63})@/g)) if (!NOT_MODS.has(x[1])) return { kind: 'suspect', modId: x[1], vars: { mod: x[1] } };

  return { kind: 'unknown', vars: {} };
}

// ---------- чтение отчётов ----------
/** Начало файла отчёта (причина вверху, не больше max байт); '' — если файла нет. */
function head(file, max = MAX_TEXT) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const len = Math.min(fs.fstatSync(fd).size, max);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

/** Самый свежий отчёт этого запуска: crash-reports/*.txt или hs_err_pid*.log. */
function findReport(gameDir, since) {
  let best = null;
  const look = (dir, re) => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      if (!re.test(n)) continue;
      const file = path.join(dir, n);
      try {
        const st = fs.statSync(file);
        if (st.isFile() && st.mtimeMs >= since - 2000 && (!best || st.mtimeMs > best.at)) best = { file, at: st.mtimeMs };
      } catch {}
    }
  };
  look(path.join(gameDir, 'crash-reports'), /\.txt$/i);
  look(gameDir, /^hs_err_pid\d+\.log$/i);
  return best && best.file;
}

// ---------- какой файл — этот мод ----------
/** id модов из jar: fabric.mod.json, quilt.mod.json, mods.toml. */
function jarModIds(file) {
  const ids = [];
  try {
    const names = new Set(zip.listEntries(file));
    for (const json of ['fabric.mod.json', 'quilt.mod.json']) {
      if (!names.has(json)) continue;
      const m = /"id"\s*:\s*"([^"]+)"/.exec(zip.readEntry(file, json).toString('utf8'));
      if (m) ids.push(cleanId(m[1]));
    }
    for (const toml of ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']) {
      if (!names.has(toml)) continue;
      // только свои [[mods]], а не [[dependencies]]
      const text = zip.readEntry(file, toml).toString('utf8').split(/^\s*\[\[dependencies/m)[0];
      for (const m of text.matchAll(/^\s*modId\s*=\s*["']([^"']+)["']/gm)) ids.push(cleanId(m[1]));
    }
  } catch {
    /* битый или не jar */
  }
  return ids;
}

/** Файл в папке mods по id мода: сначала по похожему имени, потом по всем. */
async function findModFile(instId, modId) {
  if (!modId) return null;
  const dir = path.join(P.gameDir(instId), 'mods');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.jar$/i.test(f)); } catch { return null; }
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const key = norm(modId);
  files.sort((a, b) => norm(b).includes(key) - norm(a).includes(key));
  for (const f of files) {
    const full = path.join(dir, f);
    try { if (fs.statSync(full).size > 200 * 1024 * 1024) continue; } catch { continue; }
    if (jarModIds(full).includes(modId)) return f;
    await new Promise((r) => setImmediate(r)); // не подвешиваем окно на больших сборках
  }
  return null;
}

/** Сколько памяти предложить вместо текущей; null — менять некуда. */
function memoryFix(inst, dir, totalMb = Math.floor(os.totalmem() / 1048576)) {
  const cur = inst.memoryMb || 4096;
  if (dir === 'up') {
    const next = Math.min(cur + 2048, Math.floor((totalMb * 0.7) / 512) * 512);
    return next > cur ? next : null;
  }
  const next = Math.max(2048, Math.min(cur - 1024, Math.floor((totalMb * 0.5) / 512) * 512));
  return next < cur ? next : null;
}

/**
 * Полный разбор: вывод игры + отчёт. Возвращает
 * { kind, vars, fixes: [{ type, ... }], report: имя файла|null, code, at }.
 */
async function analyze(instId, { lines = [], since = 0, code = null } = {}) {
  const gameDir = P.gameDir(instId);
  const inst = store.getInstance(instId);
  const report = findReport(gameDir, since);
  let text = lines.join('\n');
  if (report) text += '\n' + head(report);
  const d = diagnose(text);
  const mods = require('./mods');
  const fixes = [];
  const meta = store.readJson(path.join(P.instanceDir(instId), 'mods.json'), {});

  let file = null;
  if (d.file && fs.existsSync(path.join(gameDir, 'mods', path.basename(d.file)))) file = path.basename(d.file);
  if (!file && d.modId) file = await findModFile(instId, d.modId);
  const vars = { ...d.vars };
  const nice = file && meta[file] && meta[file].title;
  if (nice && cleanId(vars.mod) === (d.modId || cleanId(d.file))) vars.mod = nice; // «create» → «Create»

  const offDisable = () => { if (file) fixes.push({ type: 'disable', file, title: vars.mod || file }); };
  const offRollback = () => {
    const prev = file && mods.previousOf(instId, file, 'mod');
    if (prev) fixes.push({ type: 'rollback', file, title: vars.mod || file, version: prev.version || '' });
  };
  switch (d.kind) {
    case 'memory-low': case 'memory-high': {
      const to = memoryFix(inst, d.kind === 'memory-low' ? 'up' : 'down');
      if (to) fixes.push({ type: 'memory', to });
      break;
    }
    case 'jvm-args': if (store.getPublicSettings().extraJvmArgs) fixes.push({ type: 'jvm' }); break;
    case 'java-old': if (store.getPublicSettings().javaPath) fixes.push({ type: 'java' }); break;
    case 'duplicates': fixes.push({ type: 'duplicates' }); break;
    case 'missing-dep':
      fixes.push(KNOWN[d.needId] ? { type: 'install', id: KNOWN[d.needId], title: vars.need } : { type: 'find', query: vars.need, title: vars.need });
      offDisable();
      break;
    case 'dep-version': {
      const needFile = await findModFile(instId, d.needId);
      if (needFile && meta[needFile] && meta[needFile].source) fixes.push({ type: 'update', file: needFile, title: meta[needFile].title || vars.need });
      offRollback();
      offDisable();
      break;
    }
    case 'loader-old': if (inst.loaderVersion) fixes.push({ type: 'loader' }); offDisable(); break;
    case 'world': fixes.push({ type: 'worlds' }); break;
    case 'mc-version': case 'incompatible': case 'broken-jar': case 'mod-error': case 'suspect':
      offRollback();
      offDisable();
      break;
    default:
  }
  return { kind: d.kind, vars, fixes, report: report ? path.basename(report) : null, code, at: Date.now() };
}

/** Применяет исправление, которое предложил analyze(). */
async function applyFix(instId, fix, { onProgress = () => {}, deps } = {}) {
  const f = fix && typeof fix === 'object' ? fix : {};
  const mods = require('./mods');
  store.getInstance(instId);
  switch (f.type) {
    case 'memory': store.updateInstance(instId, { memoryMb: f.to }); break;
    case 'jvm': store.setSettings({ extraJvmArgs: '' }); break;
    case 'java': store.setSettings({ javaPath: '' }); break;
    case 'loader': store.updateInstance(instId, { loaderVersion: '' }); break;
    case 'duplicates': await mods.removeDuplicates(instId, 'mod'); break;
    case 'disable': mods.toggle(instId, String(f.file || ''), false, 'mod'); break;
    case 'rollback': mods.rollback(instId, String(f.file || ''), 'mod'); break;
    case 'update': await mods.update(instId, String(f.file || ''), 'mod', onProgress, deps); break;
    case 'install': {
      if (!Object.values(KNOWN).includes(f.id)) throw new Error('Неизвестное исправление');
      await mods.install(instId, { source: 'modrinth', id: f.id, type: 'mod' }, onProgress, deps);
      break;
    }
    default: throw new Error('Неизвестное исправление');
  }
  return true;
}

/** Путь к отчёту по имени файла (только из этой сборки). */
function reportPath(instId, name) {
  const n = String(name || '');
  if (n !== path.basename(n) || !/^[\w.-]+\.(?:txt|log)$/i.test(n)) throw new Error('Некорректное имя файла');
  const dir = P.gameDir(instId);
  return /^hs_err/i.test(n) ? P.safeJoin(dir, n) : P.safeJoin(path.join(dir, 'crash-reports'), n);
}

module.exports = { diagnose, analyze, applyFix, findModFile, jarModIds, memoryFix, reportPath, KNOWN };
