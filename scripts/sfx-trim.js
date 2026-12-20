'use strict';
// Запускается Electron'ом (npm run sfx:trim): декодирует src/renderer/sfx/*.mp3 встроенным декодером Chromium
// и пишет src/renderer/sfx/trim.js — где в каждом клипе начинается звук и где его обрезать.
// У клипов ElevenLabs минимум 0,5 с: в начале бывает тишина (клик опаздывает), а в коротких звуках
// иногда слышен второй удар — для них берём только первый.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'src', 'renderer', 'sfx');
// Короткие звуки: только первый удар и не длиннее max секунд
const SHORT = { click: 0.16, hover: 0.12, scroll: 0.08, toggle: 0.2, close: 0.35, open: 0.45, palette: 0.5 };

const ANALYZE = `async (b64, short, max) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const ctx = new OfflineAudioContext(1, 44100, 44100);
  const buf = await ctx.decodeAudioData(bytes.buffer);
  const sr = buf.sampleRate;
  const ch = buf.getChannelData(0);
  const win = Math.round(sr * 0.005);
  const env = [];
  for (let i = 0; i < ch.length; i += win) {
    let s = 0;
    for (let j = i; j < Math.min(ch.length, i + win); j++) s += ch[j] * ch[j];
    env.push(Math.sqrt(s / win));
  }
  const peak = Math.max(...env);
  let a = env.findIndex((v) => v > peak * 0.08);
  if (a < 0) a = 0;
  let b = env.length;
  if (short) {
    const pk = env.indexOf(peak);
    for (let i = Math.max(a, pk); i < env.length - 6; i++) {
      if (env.slice(i, i + 6).every((v) => v < peak * 0.06)) { b = i + 2; break; }
    }
    b = Math.min(b, a + Math.round(max / 0.005));
  } else {
    for (let i = env.length - 1; i > a; i--) { if (env[i] > peak * 0.02) { b = i + 4; break; } }
  }
  const t = (k) => Math.round(Math.min(k * 0.005, buf.duration) * 1000) / 1000;
  return { start: Math.max(0, Math.round(t(a) * 1000 - 4) / 1000), end: t(b), dur: Math.round(buf.duration * 1000) / 1000 };
}`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('about:blank');
  const out = {};
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.mp3')).sort()) {
    const name = f.slice(0, -4);
    const b64 = fs.readFileSync(path.join(DIR, f)).toString('base64');
    try {
      const r = await win.webContents.executeJavaScript(`(${ANALYZE})(${JSON.stringify(b64)}, ${name in SHORT}, ${SHORT[name] || 0})`);
      out[name] = { start: r.start, end: r.end };
      console.log(`${name}: ${r.start}s → ${r.end}s (клип ${r.dur}s)`);
    } catch (e) {
      console.error(`✗ ${name}: ${e.message}`);
    }
  }
  fs.writeFileSync(path.join(DIR, 'trim.js'),
    "'use strict';\n// Сгенерировано scripts/sfx-trim.js: начало и конец полезной части каждого звука, секунды.\nwindow.SFX_TRIM = " + JSON.stringify(out, null, 2) + ';\n');
  app.quit();
});
