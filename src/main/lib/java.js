'use strict';
// Автоматическая установка Java из официальных рантаймов Mojang
// (те же, что использует стандартный лаунчер) — ставить Java вручную не нужно.
const fs = require('fs');
const path = require('path');
const P = require('./paths');
const { getJson, ensureFile, pMap } = require('./http');

const ALL_URL =
  'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function platformKey() {
  return {
    'win32-x64': 'windows-x64',
    'win32-ia32': 'windows-x86',
    'win32-arm64': 'windows-arm64',
    'darwin-x64': 'mac-os',
    'darwin-arm64': 'mac-os-arm64',
    'linux-x64': 'linux',
    'linux-ia32': 'linux-i386',
  }[`${process.platform}-${process.arch}`];
}

function javaBin(dir) {
  const candidates =
    process.platform === 'win32'
      ? ['bin/javaw.exe', 'bin/java.exe']
      : process.platform === 'darwin'
      ? ['jre.bundle/Contents/Home/bin/java', 'bin/java']
      : ['bin/java'];
  for (const c of candidates) {
    const f = path.join(dir, c);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

async function ensureRuntime(component, onProgress = () => {}) {
  const key = platformKey();
  if (!key) {
    throw new Error('Для вашей платформы нет встроенной Java от Mojang — укажите путь к Java в настройках.');
  }
  const dir = P.safeJoin(P.get().runtimes, component, key);
  const marker = path.join(dir, '.complete');
  if (fs.existsSync(marker)) {
    const bin = javaBin(dir);
    if (bin) return bin;
  }

  const all = await getJson(ALL_URL);
  const entry = all[key] && all[key][component] && all[key][component][0];
  if (!entry) {
    throw new Error(`Mojang не предоставляет Java «${component}» для ${key}. Укажите путь к Java в настройках.`);
  }
  const mf = await getJson(entry.manifest.url);
  const files = Object.entries(mf.files);

  for (const [rel, f] of files) if (f.type === 'directory') fs.mkdirSync(P.safeJoin(dir, rel), { recursive: true });

  const tasks = files.filter(([, f]) => f.type === 'file');
  let done = 0;
  await pMap(tasks, require('./store').threads(24), async ([rel, f]) => { // много мелких файлов — качаем параллельно
    const dest = P.safeJoin(dir, rel);
    const raw = f.downloads.raw;
    await ensureFile(raw.url, dest, { sha1: raw.sha1, size: raw.size });
    if (f.executable && process.platform !== 'win32') fs.chmodSync(dest, 0o755);
    onProgress(++done, tasks.length);
  });

  for (const [rel, f] of files) {
    if (f.type !== 'link') continue;
    const dest = P.safeJoin(dir, rel);
    try {
      fs.rmSync(dest, { force: true });
      fs.symlinkSync(f.target, dest);
    } catch {
      /* на Windows симлинки не нужны */
    }
  }

  fs.writeFileSync(marker, new Date().toISOString());
  const bin = javaBin(dir);
  if (!bin) throw new Error('Java установлена, но исполняемый файл не найден');
  return bin;
}

module.exports = { ensureRuntime, platformKey, javaBin };
