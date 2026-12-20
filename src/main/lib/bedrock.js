'use strict';
// Minecraft: Bedrock Edition на Windows. Игра ставится из Microsoft Store (лицензия на аккаунте Microsoft);
// лаунчер только находит её и запускает напрямую через протокол minecraft: — без посредников, это самый быстрый способ.
const { execFile, spawn } = require('child_process');

const EDITIONS = {
  release: { pkg: 'Microsoft.MinecraftUWP', uri: 'minecraft:', id: '9NBLGGH2JHXJ', store: 'ms-windows-store://pdp/?ProductId=9NBLGGH2JHXJ' },
  preview: { pkg: 'Microsoft.MinecraftWindowsBeta', uri: 'minecraft-preview:', id: '9P5X4QVLC2XR', store: 'ms-windows-store://pdp/?ProductId=9P5X4QVLC2XR' },
};

let cache = null; // { at, value }

/** Установлен ли Bedrock (и Preview), какие версии. Результат кэшируется на минуту. */
function detect({ force = false } = {}, exec = execFile) {
  if (process.platform !== 'win32') return Promise.resolve({ supported: false, release: null, preview: null });
  if (!force && cache && Date.now() - cache.at < 60000) return Promise.resolve(cache.value);
  const script = `$ErrorActionPreference='SilentlyContinue'; foreach($n in '${EDITIONS.release.pkg}','${EDITIONS.preview.pkg}'){ $p = Get-AppxPackage -Name $n | Select-Object -First 1; if($p){ "$n=$($p.Version)" } }`;
  return new Promise((resolve) => {
    exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: 8000 }, (err, out) => {
      const value = { supported: true, release: null, preview: null };
      for (const line of String(out || '').split(/\r?\n/)) {
        const m = /^([\w.]+)=([\d.]+)$/.exec(line.trim());
        if (!m) continue;
        if (m[1] === EDITIONS.release.pkg) value.release = m[2];
        if (m[1] === EDITIONS.preview.pkg) value.preview = m[2];
      }
      cache = { at: Date.now(), value };
      resolve(value);
    });
  });
}

/** Запускает Bedrock (или открывает его страницу в Microsoft Store, если не установлен). */
async function launch(edition, openExternal) {
  if (process.platform !== 'win32') throw new Error('Bedrock есть только на Windows');
  const e = EDITIONS[edition] || EDITIONS.release;
  await openExternal(e.uri);
  return true;
}

function openStore(edition, openExternal) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Bedrock есть только на Windows'));
  const e = EDITIONS[edition] || EDITIONS.release;
  return openExternal(e.store);
}

let installing = null; // текущая установка/обновление (одна за раз)

function runWingetPackageAction(mode, edition, onProgress = () => {}, exec = spawn) {
  const e = EDITIONS[edition] || EDITIONS.release;
  if (process.platform !== 'win32') return Promise.reject(new Error('Bedrock есть только на Windows'));
  if (installing) return installing;
  onProgress({ percent: 0, stage: 'Подключаюсь к Microsoft Store…' });
  const cmd = mode === 'upgrade' ? 'upgrade' : 'install';
  const run = (extra) => new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = exec('winget', [cmd, '--id', e.id, '--source', 'msstore', '--exact', '--silent',
        '--accept-package-agreements', '--accept-source-agreements', ...extra], { windowsHide: true });
    } catch {
      resolve({ ok: false, reason: 'nowinget', store: true });
      return;
    }
    const feed = (buf) => {
      const t = buf.toString('utf8');
      out += t;
      if (out.length > 20000) out = out.slice(-10000);
      const all = [...t.matchAll(/(\d{1,3})\s*%/g)];
      if (all.length) {
        const pct = Math.min(100, Number(all[all.length - 1][1]));
        onProgress({ percent: pct, stage: /install|upgrade/i.test(t) && !/download/i.test(t) ? 'Устанавливаю…' : 'Скачиваю…' });
      } else if (/Starting package install|Установка пакета/i.test(t)) onProgress({ percent: 100, stage: 'Устанавливаю…' });
    };
    child.stdout && child.stdout.on('data', feed);
    child.stderr && child.stderr.on('data', feed);
    child.on('error', () => resolve({ ok: false, reason: 'nowinget', store: true }));
    child.on('close', (code) => {
      cache = null;
      if (code === 0 || /already installed|уже установлен|no available upgrade/i.test(out)) resolve({ ok: true });
      else if (/0x8a150049|not.*(own|licen|entitle)|лиценз|приобрет/i.test(out)) resolve({ ok: false, reason: 'license', store: true });
      else if (/argument.*not recognized|unrecognized|неизвестн.*аргумент/i.test(out)) resolve({ ok: false, reason: 'oldwinget' });
      else if (/sign in|войдите|0x8a15005e|0x803fb005/i.test(out)) resolve({ ok: false, reason: 'signin', store: true });
      else resolve({ ok: false, reason: 'failed', store: true, code });
    });
  });
  // старые версии winget не знают --disable-interactivity — повторяем без него
  installing = run(['--disable-interactivity']).then((r) => (r.reason === 'oldwinget' ? run([]) : r)).then(async (r) => {
    if (r.ok) {
      const d = await detect({ force: true });
      r.version = edition === 'preview' ? d.preview : d.release;
    }
    return r;
  }).finally(() => { installing = null; });
  return installing;
}

function install(edition, onProgress = () => {}, exec = spawn) {
  return runWingetPackageAction('install', edition, onProgress, exec);
}

function update(edition, onProgress = () => {}, exec = spawn) {
  return runWingetPackageAction('upgrade', edition, onProgress, exec);
}

/** Проверяет наличие обновлений Bedrock в Microsoft Store через winget upgrade. */
async function checkUpdate(edition = 'release', deps = {}) {
  const e = EDITIONS[edition] || EDITIONS.release;
  if (process.platform !== 'win32') return { supported: false, installed: false, available: false };
  const detectFn = deps.detect || ((opts) => detect(opts));
  const execFn = deps.execFile || execFile;
  const d = await detectFn({ force: true });
  const current = edition === 'preview' ? d.preview : d.release;
  if (!current) return { supported: true, installed: false, available: false, current: null, latest: null };

  return new Promise((resolve) => {
    let child;
    try {
      child = execFn('winget', ['upgrade', '--id', e.id, '--source', 'msstore', '--exact', '--accept-source-agreements'], { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) => {
        const text = `${stdout || ''}\n${stderr || ''}`;
        if (err && err.code === 'ENOENT') {
          return resolve({ supported: true, installed: true, available: false, reason: 'nowinget', current, latest: null });
        }
        const rowRe = new RegExp(`${e.id}\\s+([0-9][0-9.]+)\\s+([0-9][0-9.]+)`, 'i');
        const m = rowRe.exec(text);
        if (m) {
          const latest = m[2];
          return resolve({ supported: true, installed: true, available: latest !== current, current, latest });
        }
        resolve({ supported: true, installed: true, available: false, current, latest: current });
      });
    } catch {
      resolve({ supported: true, installed: true, available: false, reason: 'nowinget', current, latest: null });
    }
    if (child && child.on) {
      child.on('error', () => resolve({ supported: true, installed: true, available: false, reason: 'nowinget', current, latest: null }));
    }
  });
}

/** Аддоны, миры и паки Bedrock: игра сама импортирует их, если открыть файл (так задумано Mojang). */
const ADDON_RE = /\.(mcpack|mcaddon|mcworld|mctemplate)$/i;
async function importAddons(files, openPath) {
  if (process.platform !== 'win32') throw new Error('Bedrock есть только на Windows');
  const done = [];
  const skipped = [];
  for (const f of (files || []).slice(0, 50)) {
    const name = require('path').basename(String(f));
    if (!ADDON_RE.test(name)) { skipped.push({ name, reason: 'Нужен файл .mcpack, .mcaddon, .mcworld или .mctemplate' }); continue; }
    const err = await openPath(String(f));
    if (err) skipped.push({ name, reason: err });
    else done.push(name);
  }
  return { done, skipped };
}

/** Папка миров и настроек Bedrock (новая версия игры — %APPDATA%\\Minecraft Bedrock, старая — папка пакета UWP). */
function dataDir(edition = 'release', env = process.env, platform = process.platform) {
  if (platform !== 'win32') return null;
  const fs = require('fs');
  const path = require('path');
  const appdata = env.APPDATA || '';
  const local = env.LOCALAPPDATA || '';
  const gdk = path.join(appdata, edition === 'preview' ? 'Minecraft Bedrock Preview' : 'Minecraft Bedrock');
  const uwp = path.join(local, 'Packages', (edition === 'preview' ? EDITIONS.preview.pkg : EDITIONS.release.pkg) + '_8wekyb3d8bbwe', 'LocalState', 'games', 'com.mojang');
  if (appdata && fs.existsSync(gdk)) return gdk;
  if (local && fs.existsSync(uwp)) return uwp;
  return null;
}

module.exports = { detect, launch, openStore, install, update, checkUpdate, importAddons, dataDir, ADDON_RE, EDITIONS };
