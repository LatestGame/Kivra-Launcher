'use strict';
// Звуки интерфейса. Основной источник — файлы sfx/<имя>.mp3 (генерируются через ElevenLabs:
// `npm run sfx`, см. scripts/gen-sfx.js). Если файла нет — короткий синтезированный звук через Web Audio,
// чтобы лаунчер звучал и без сгенерированных файлов.
(() => {
  const NAMES = ['click', 'hover', 'toggle', 'open', 'close', 'launch', 'success', 'error', 'notify', 'palette', 'scroll',
    'install', 'remove', 'create', 'message', 'crash', 'backup', 'restore', 'ready',
    'mute', 'unmute', 'deafen', 'undeafen', 'join', 'leave', 'ring', 'dial', 'shareon', 'shareoff', 'sent'];
  // Минимальная пауза между одинаковыми звуками, мс — чтобы быстрые клики не превращались в треск
  const GAP = { hover: 90, click: 70, toggle: 90, open: 150, close: 150, palette: 200, notify: 250, error: 300, scroll: 55 };
  // Звуки одного действия не накладываются: клик по кнопке, открывающей окно, звучит один раз.
  // «Мелкие» звуки молчат, если только что прозвучал любой другой; «окна» молчат сразу после клика.
  const MINOR = new Set(['hover', 'scroll']);
  const FOLLOW = new Set(['open', 'close', 'palette']);
  let lastAny = 0;
  let lastClick = 0;
  // Относительная громкость каждого звука
  const GAIN = { scroll: 0.16, hover: 0.25, click: 0.55, toggle: 0.6, open: 0.5, close: 0.4, launch: 0.9, success: 0.8, error: 0.7, notify: 0.7, palette: 0.55,
    install: 0.75, remove: 0.65, create: 0.8, message: 0.7, crash: 0.8, backup: 0.7, restore: 0.75, ready: 0.8,
    mute: 0.8, unmute: 0.8, deafen: 0.8, undeafen: 0.8, join: 0.85, leave: 0.8, ring: 0.9, dial: 0.5, shareon: 0.75, shareoff: 0.7, sent: 0.5 };

  let enabled = true;
  let volume = 0.6;
  let ctx = null;
  const files = {}; // имя -> { ok: bool|null, pool: HTMLAudioElement[] }
  const last = {};

  const hasDom = typeof document !== 'undefined' && typeof Audio !== 'undefined';

  function audioCtx() {
    if (ctx) return ctx;
    const C = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!C) return null;
    try { ctx = new C(); } catch { ctx = null; }
    return ctx;
  }

  function preload() {
    if (!hasDom) return;
    for (const n of NAMES) {
      const a = new Audio();
      const rec = { ok: null, pool: [a] };
      files[n] = rec;
      a.preload = 'auto';
      a.addEventListener('canplaythrough', () => { rec.ok = true; }, { once: true });
      a.addEventListener('error', () => { rec.ok = false; }, { once: true });
      a.src = `sfx/${n}.mp3`;
    }
  }

  function playFile(n, gain) {
    const rec = files[n];
    if (!rec || rec.ok !== true) return false;
    let a = rec.pool.find((x) => x.paused || x.ended);
    if (!a) {
      if (rec.pool.length >= 6) return true; // уже звучит достаточно копий
      a = rec.pool[0].cloneNode();
      rec.pool.push(a);
    }
    a.volume = Math.max(0, Math.min(1, volume * gain));
    // Играем только полезную часть клипа: без тишины в начале и без лишних ударов в конце (sfx/trim.js)
    const cut = (typeof window !== 'undefined' && window.SFX_TRIM && window.SFX_TRIM[n]) || null;
    try { a.currentTime = cut ? cut.start : 0; } catch {}
    clearTimeout(a._stopTimer);
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
    if (cut && cut.end > cut.start) a._stopTimer = setTimeout(() => { try { a.pause(); } catch {} }, (cut.end - cut.start) * 1000 + 15);
    return true;
  }

  // ---- синтез: короткие «деревянно-блочные» звуки без сладких синтов ----
  function env(c, g, t, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone(c, out, { f, f2, type = 'sine', t = 0, a = 0.004, d = 0.08, peak = 0.5 }) {
    const o = c.createOscillator();
    const g = c.createGain();
    const at = c.currentTime + t;
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, at + a + d);
    env(c, g, at, a, d, peak);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + a + d + 0.02);
  }
  function noise(c, out, { t = 0, d = 0.05, peak = 0.4, freq = 2000, q = 1, type = 'bandpass', sweep }) {
    const len = Math.max(1, Math.floor(c.sampleRate * (d + 0.02)));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const flt = c.createBiquadFilter();
    flt.type = type;
    const at = c.currentTime + t;
    flt.frequency.setValueAtTime(freq, at);
    if (sweep) flt.frequency.exponentialRampToValueAtTime(sweep, at + d);
    flt.Q.value = q;
    const g = c.createGain();
    env(c, g, at, 0.003, d, peak);
    src.connect(flt).connect(g).connect(out);
    src.start(at);
    src.stop(at + d + 0.03);
  }

  const SYNTH = {
    click: (c, o) => noise(c, o, { d: 0.022, freq: 2400, q: 2.5, peak: 0.55, sweep: 1400 }),
    hover: (c, o) => noise(c, o, { d: 0.018, freq: 5200, q: 6, peak: 0.18 }),
    scroll: (c, o) => noise(c, o, { d: 0.012, freq: 2600 + Math.random() * 900, q: 9, peak: 0.22 }),
    toggle: (c, o) => { tone(c, o, { f: 660, type: 'square', d: 0.025, peak: 0.08 }); tone(c, o, { f: 990, type: 'square', t: 0.035, d: 0.03, peak: 0.07 }); },
    open: (c, o) => noise(c, o, { d: 0.16, freq: 400, sweep: 2400, q: 0.8, peak: 0.25 }),
    close: (c, o) => noise(c, o, { d: 0.12, freq: 2200, sweep: 380, q: 0.8, peak: 0.2 }),
    palette: (c, o) => { noise(c, o, { d: 0.09, freq: 700, sweep: 3000, q: 1.2, peak: 0.18 }); tone(c, o, { f: 1320, type: 'sine', t: 0.05, d: 0.12, peak: 0.12 }); },
    launch: (c, o) => {
      noise(c, o, { d: 0.45, freq: 180, sweep: 3600, q: 0.7, peak: 0.28, type: 'lowpass' });
      tone(c, o, { f: 110, f2: 220, type: 'sawtooth', d: 0.35, peak: 0.08 });
      [523, 659, 784].forEach((f, i) => tone(c, o, { f, type: 'triangle', t: 0.32 + i * 0.07, d: 0.3, peak: 0.18 }));
    },
    success: (c, o) => { tone(c, o, { f: 784, type: 'triangle', d: 0.12, peak: 0.25 }); tone(c, o, { f: 1175, type: 'triangle', t: 0.09, d: 0.22, peak: 0.22 }); },
    error: (c, o) => { tone(c, o, { f: 180, type: 'square', d: 0.09, peak: 0.12 }); tone(c, o, { f: 140, type: 'square', t: 0.12, d: 0.14, peak: 0.12 }); },
    install: (c, o) => { noise(c, o, { d: 0.05, freq: 900, sweep: 300, q: 1.2, peak: 0.5 }); tone(c, o, { f: 392, f2: 587, type: 'triangle', t: 0.05, d: 0.12, peak: 0.2 }); },
    remove: (c, o) => { for (let i = 0; i < 4; i++) noise(c, o, { t: i * 0.035, d: 0.03, freq: 1500 - i * 250, q: 2, peak: 0.35 }); },
    create: (c, o) => { for (let i = 0; i < 3; i++) noise(c, o, { t: i * 0.09, d: 0.035, freq: 700 + i * 250, q: 3, peak: 0.45 }); tone(c, o, { f: 660, type: 'triangle', t: 0.28, d: 0.2, peak: 0.18 }); },
    message: (c, o) => { tone(c, o, { f: 880, type: 'sine', d: 0.07, peak: 0.2 }); tone(c, o, { f: 1174, type: 'sine', t: 0.07, d: 0.12, peak: 0.18 }); },
    crash: (c, o) => { noise(c, o, { d: 0.3, freq: 900, sweep: 90, q: 0.7, peak: 0.45, type: 'lowpass' }); tone(c, o, { f: 160, f2: 70, type: 'square', d: 0.3, peak: 0.1 }); },
    backup: (c, o) => { noise(c, o, { d: 0.09, freq: 300, sweep: 900, q: 1, peak: 0.35 }); noise(c, o, { t: 0.13, d: 0.03, freq: 1800, q: 4, peak: 0.4 }); },
    restore: (c, o) => { noise(c, o, { d: 0.22, freq: 2400, sweep: 400, q: 1, peak: 0.25 }); tone(c, o, { f: 523, type: 'triangle', t: 0.18, d: 0.2, peak: 0.2 }); },
    ready: (c, o) => [523, 659, 784].forEach((f, i) => tone(c, o, { f, type: 'triangle', t: i * 0.08, d: 0.22, peak: 0.2 })),
    mute: (c, o) => { noise(c, o, { d: 0.03, freq: 900, q: 3, peak: 0.5 }); tone(c, o, { f: 420, f2: 260, type: 'triangle', d: 0.09, peak: 0.25 }); },
    unmute: (c, o) => { noise(c, o, { d: 0.025, freq: 1700, q: 3, peak: 0.45 }); tone(c, o, { f: 380, f2: 640, type: 'triangle', d: 0.09, peak: 0.25 }); },
    deafen: (c, o) => { noise(c, o, { d: 0.12, freq: 1200, sweep: 180, q: 0.8, peak: 0.35 }); tone(c, o, { f: 300, f2: 170, type: 'triangle', d: 0.13, peak: 0.25 }); },
    undeafen: (c, o) => { noise(c, o, { d: 0.12, freq: 200, sweep: 1500, q: 0.8, peak: 0.3 }); tone(c, o, { f: 260, f2: 520, type: 'triangle', d: 0.13, peak: 0.22 }); },
    join: (c, o) => { tone(c, o, { f: 523, type: 'triangle', d: 0.14, peak: 0.28 }); tone(c, o, { f: 784, type: 'triangle', t: 0.11, d: 0.24, peak: 0.26 }); },
    leave: (c, o) => { tone(c, o, { f: 659, type: 'triangle', d: 0.13, peak: 0.26 }); tone(c, o, { f: 392, type: 'triangle', t: 0.11, d: 0.24, peak: 0.24 }); },
    ring: (c, o) => [523, 659, 784, 659, 523, 784].forEach((f, i) => tone(c, o, { f, type: 'triangle', t: i * 0.14, d: 0.16, peak: 0.3 })),
    dial: (c, o) => { tone(c, o, { f: 392, type: 'sine', d: 0.3, peak: 0.25 }); tone(c, o, { f: 392, type: 'sine', t: 0.45, d: 0.3, peak: 0.25 }); },
    shareon: (c, o) => { noise(c, o, { d: 0.18, freq: 350, sweep: 2600, q: 0.9, peak: 0.28 }); tone(c, o, { f: 880, type: 'triangle', t: 0.16, d: 0.12, peak: 0.2 }); },
    shareoff: (c, o) => { noise(c, o, { d: 0.18, freq: 2400, sweep: 300, q: 0.9, peak: 0.26 }); tone(c, o, { f: 330, type: 'triangle', t: 0.15, d: 0.12, peak: 0.2 }); },
    sent: (c, o) => { noise(c, o, { d: 0.03, freq: 1400, q: 3, peak: 0.35 }); tone(c, o, { f: 620, f2: 880, type: 'sine', d: 0.06, peak: 0.18 }); },
    notify: (c, o) => { tone(c, o, { f: 1046, type: 'sine', d: 0.25, peak: 0.22 }); tone(c, o, { f: 1568, type: 'sine', t: 0.06, d: 0.3, peak: 0.12 }); },
  };

  function playSynth(n, gain) {
    const fn = SYNTH[n];
    const c = audioCtx();
    if (!fn || !c) return;
    if (c.state === 'suspended' && c.resume) c.resume().catch(() => {});
    const out = c.createGain();
    out.gain.value = Math.max(0, Math.min(1, volume * gain));
    out.connect(c.destination);
    try { fn(c, out); } catch {}
    setTimeout(() => { try { out.disconnect(); } catch {} }, 1500);
  }

  let minor = true; // звуки наведения и прокрутки
  function play(n) {
    if (!enabled || volume <= 0 || !NAMES.includes(n)) return;
    const now = Date.now();
    if (now - (last[n] || 0) < (GAP[n] || 40)) return;
    if (MINOR.has(n) && (!minor || now - lastAny < 120)) return;
    if (FOLLOW.has(n) && now - lastClick < 160) return;
    if ((n === 'click' || n === 'toggle') && now - lastClick < 70) return;
    last[n] = now;
    if (!MINOR.has(n)) lastAny = now;
    if (n === 'click' || n === 'toggle') lastClick = now;
    const gain = GAIN[n] || 0.6;
    if (!playFile(n, gain)) playSynth(n, gain);
  }

  window.SFX = {
    NAMES,
    play,
    configure({ enabled: e, volume: v, minor: m } = {}) {
      if (typeof e === 'boolean') enabled = e;
      if (typeof m === 'boolean') minor = m;
      if (Number.isFinite(Number(v))) volume = Math.max(0, Math.min(1, Number(v) / 100));
    },
    get enabled() { return enabled; },
  };
  preload();
})();
