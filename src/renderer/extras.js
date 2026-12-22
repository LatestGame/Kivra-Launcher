'use strict';
// Kivra 1.6: главная с пиксельной сценой, разбор вылетов, копии миров, статистика, анимации «из блоков».
// Загружается до app.js и пользуется его помощниками (h, tr, icon, call…) — они нужны только во время вызова.

// ---------- мелочи ----------
/** Перевод шаблона с подстановками: tpl('Не хватает {need}', { need: 'Sodium' }). */
function tpl(s, vars) {
  return tr(s).replace(/\{(\w+)\}/g, (all, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
}
function fmtBytes(n) {
  const mb = (Number(n) || 0) / 1048576;
  return mb >= 1024 ? (mb / 1024).toFixed(1) + ' ' + tr('ГБ') : (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' ' + tr('МБ');
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Меню действий под кнопкой. items: [подпись, иконка, действие, класс?] */
function closeMenu() {
  const old = $('#chat-ctx-menu');
  if (old) old.remove();
}
function openMenu(btn, items) {
  closeMenu();
  const menu = h('div', { id: 'chat-ctx-menu', class: 'chat-ctx-menu', role: 'menu' }, ...items.filter(Boolean).map(([label, ic, fn, cls]) =>
    h('button', { class: 'chat-ctx-item' + (cls ? ' ' + cls : ''), role: 'menuitem', onclick: () => { closeMenu(); fn(); } }, icon(ic), label)));
  document.body.append(menu);
  if (btn && btn.getBoundingClientRect && menu.getBoundingClientRect) {
    const z = pageZoom();
    const r = btn.getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right - m.width, window.innerWidth - m.width - 8)) / z + 'px';
    menu.style.top = Math.min(r.bottom + 6, window.innerHeight - m.height - 8) / z + 'px';
  }
  if (!window.addEventListener || !window.removeEventListener) return;
  const off = (e) => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    if (e.type === 'blur' && e.target !== window) return; // уход фокуса с самой кнопки меню не закрывает
    if (e.type === 'pointerdown' && e.target && e.target.closest && e.target.closest('#chat-ctx-menu')) return;
    closeMenu();
    for (const t of ['pointerdown', 'keydown', 'blur']) window.removeEventListener(t, off, true);
  };
  for (const t of ['pointerdown', 'keydown', 'blur']) window.addEventListener(t, off, true);
  const first = menu.querySelector && menu.querySelector('.chat-ctx-item');
  if (first && first.focus) first.focus();
}

// ---------- анимации ----------
/** Полёты и осколки: при «Все» — всегда, при «Как в системе» — если Windows не просит меньше движения. */
function motionOK() {
  const s = state.settings || {};
  if (s.motion === 'off' || s.motion === 'reduced') return false;
  if (typeof document === 'undefined' || !document.body || typeof document.body.animate !== 'function') return false;
  return s.motion === 'full' || !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
const pageZoom = () => Number((document.documentElement.style || {}).zoom) || 1;

// Откуда началось действие: иконка строки или карточки, на которой нажали кнопку
let lastPress = null;
function trackPress() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  document.addEventListener('pointerdown', (e) => {
    const row = e.target && e.target.closest && e.target.closest('.item, .phead, .icard');
    const img = row && row.querySelector('img');
    lastPress = img ? { rect: img.getBoundingClientRect(), src: img.currentSrc || img.src, at: Date.now() } : null;
  }, true);
}

/** Иконка мода летит в плитку сборки слева, плитка подпрыгивает. */
function flyToInstance(instId) {
  const from = lastPress;
  if (!from || !motionOK() || Date.now() - from.at > 120000) return;
  const target = () => document.querySelector(`#rail [data-inst="${instId}"]`);
  const t = target();
  if (!t || !from.rect.width) return;
  const z = pageZoom();
  const to = t.getBoundingClientRect();
  const fly = h('img', { class: 'fly', src: from.src, alt: '', loading: 'eager' });
  Object.assign(fly.style, { left: from.rect.left / z + 'px', top: from.rect.top / z + 'px', width: from.rect.width / z + 'px', height: from.rect.height / z + 'px' });
  document.body.append(fly);
  const dx = (to.left + to.width / 2 - from.rect.left - from.rect.width / 2) / z;
  const dy = (to.top + to.height / 2 - from.rect.top - from.rect.height / 2) / z;
  const a = fly.animate([
    { transform: 'none', opacity: 1, easing: 'cubic-bezier(.3,0,.7,1)' },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 70}px) scale(.8) rotate(-8deg)`, opacity: 1, offset: 0.5, easing: 'cubic-bezier(.4,0,.9,.6)' },
    { transform: `translate(${dx}px, ${dy}px) scale(.35) rotate(4deg)`, opacity: 0.9 },
  ], { duration: 640 });
  a.onfinish = () => {
    fly.remove();
    const now = target();
    if (now) now.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18, .86)' }, { transform: 'scale(.94, 1.1)' }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
  };
}

/** Элемент рассыпается на блоки, как сломанный блок в игре. */
function crumble(el) {
  if (!el || !motionOK() || !el.getBoundingClientRect) return;
  const r = el.getBoundingClientRect();
  if (!r.width || r.bottom < 0 || r.top > window.innerHeight) return;
  const z = pageZoom();
  const layer = h('div', { class: 'crumbs' });
  document.body.append(layer);
  const n = 22;
  for (let i = 0; i < n; i++) {
    const p = h('i', { class: 'c' + (i % 4) });
    const x = r.left + Math.random() * Math.min(r.width, 420);
    const y = r.top + Math.random() * r.height;
    p.style.left = x / z + 'px';
    p.style.top = y / z + 'px';
    layer.append(p);
    const dx = (Math.random() - 0.5) * 90;
    p.animate([
      { transform: 'none', opacity: 1, easing: 'cubic-bezier(.2,.7,.4,1)' },
      { transform: `translate(${dx * 0.5}px, ${-18 - Math.random() * 26}px)`, opacity: 1, offset: 0.35, easing: 'cubic-bezier(.6,0,.9,.6)' },
      { transform: `translate(${dx}px, ${70 + Math.random() * 60}px)`, opacity: 0 },
    ], { duration: 520 + Math.random() * 240, fill: 'forwards' });
  }
  setTimeout(() => layer.remove(), 800);
}

/** Куб 3×3×3 из блоков: чем больше сделано, тем больше блоков на месте. */
function voxelCube() {
  const N = 3;
  const s = svg('svg', { viewBox: '-42 -44 84 92', class: 'voxcube', 'aria-hidden': 'true' });
  const blocks = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let k = 0; k < N; k++) {
    const cx = (x - k) * 13;
    const cy = (x + k) * 7.5 - y * 15 + 2;
    const g = svg('g', { class: 'vx' },
      svg('polygon', { class: 'vt', points: `${cx},${cy - 15} ${cx + 13},${cy - 7.5} ${cx},${cy} ${cx - 13},${cy - 7.5}` }),
      svg('polygon', { class: 'vl', points: `${cx - 13},${cy - 7.5} ${cx},${cy} ${cx},${cy + 15} ${cx - 13},${cy + 7.5}` }),
      svg('polygon', { class: 'vr', points: `${cx + 13},${cy - 7.5} ${cx},${cy} ${cx},${cy + 15} ${cx + 13},${cy + 7.5}` }));
    s.append(g);
    blocks.push(g);
  }
  s.setPart = (p) => { const n = Math.round(Math.max(0, Math.min(1, p)) * blocks.length); blocks.forEach((b, i) => b.setAttribute('class', i < n ? 'vx on' : 'vx')); };
  return s;
}
// У запуска несколько этапов, и у каждого свой счётчик от 0 до 100 — куб же только растёт
const build = { cube: null, base: 0, part: 0, phase: '' };
function buildProgress(phase, pct) {
  const box = $('#status-cube');
  if (!box) return;
  if (!build.cube) { build.cube = voxelCube(); box.replaceChildren(build.cube); }
  if (phase !== build.phase) { build.phase = phase; build.base = build.part; }
  build.part = Math.max(build.part, build.base + (1 - build.base) * 0.45 * Math.min(1, pct / 100));
  build.cube.setPart(build.part);
}
function buildReset() { build.base = 0; build.part = 0; build.phase = ''; if (build.cube) build.cube.setPart(0); }
function buildDone() { if (build.cube) build.cube.setPart(1); }

// ---------- пиксельная сцена ----------
// Рисуется кодом для сборок без скриншотов: у каждой сборки свой пейзаж, всегда один и тот же.
const SCENES = [
  { sky: ['#2b3a67', '#4a4f80', '#7d6391', '#b87b8d', '#e09a7d'], orb: '#ffd9a0', far: '#4b4a72', mid: '#38425c', top: '#4d7a3f', soil: '#5f4532', rock: '#4c4f57', leaf: '#2f5a37', log: '#4a3626', stars: 0 },
  { sky: ['#0d1326', '#121b35', '#182445', '#1f2f56', '#294069'], orb: '#e8eefc', far: '#1c2a4a', mid: '#16213b', top: '#2f5a48', soil: '#3b3034', rock: '#32363f', leaf: '#1d3f36', log: '#2e2527', stars: 60 },
  { sky: ['#1b2745', '#2a3b61', '#41587f', '#66809f', '#93a9bb'], orb: '#f3f6ff', far: '#546a86', mid: '#40536d', top: '#dfe8ef', soil: '#6b5545', rock: '#555b66', leaf: '#2c4f4a', log: '#3d3029', stars: 24 },
  { sky: ['#5a3f6b', '#8a4f72', '#c06a6c', '#e39465', '#f2bf7c'], orb: '#fff0c2', far: '#9a5a5c', mid: '#7d4a4c', top: '#d9b478', soil: '#c09a62', rock: '#8f6b4d', leaf: '#5f7a3a', log: '#5f7a3a', stars: 0, cactus: true },
  { sky: ['#3f5f8c', '#6284ab', '#8fa9c4', '#c3b8cc', '#ebc6cf'], orb: '#fff6e0', far: '#7f86a8', mid: '#64708f', top: '#6b9a55', soil: '#6d5140', rock: '#5c6069', leaf: '#d98fae', log: '#4a3230', stars: 0 },
];
function drawScene(canvas, seed) {
  const W = 480, H = 96, B = 8;
  canvas.width = W;
  canvas.height = H;
  const c = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!c) return;
  const rnd = mulberry(seed);
  const S = SCENES[seed % SCENES.length];
  const px = (x, y, w, hh, col) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, hh); };
  // небо ступенями; на стыке ступеней — шахматный переход, как в старых играх
  const step = 14;
  S.sky.forEach((col, i) => px(0, i * step, W, i === S.sky.length - 1 ? H : step, col));
  for (let i = 1; i < S.sky.length; i++) for (let x = 0; x < W; x += 4) { px(x, i * step - 2, 2, 2, S.sky[i]); px(x, i * step, 2, 2, S.sky[i - 1]); }
  for (let i = 0; i < S.stars; i++) px(rnd() * W, rnd() * 46, 1, 1, i % 4 ? '#8fa3d1' : '#ffffff');
  const ox = 300 + Math.floor(rnd() * 120);
  px(ox, 10, 14, 14, S.orb);
  // облака
  for (let i = 0; i < 4; i++) {
    const x = Math.floor(rnd() * W), y = 8 + Math.floor(rnd() * 22), w = 20 + Math.floor(rnd() * 26);
    c.globalAlpha = 0.16; px(x, y, w, 4, '#ffffff'); px(x + 6, y - 4, w - 14, 4, '#ffffff'); c.globalAlpha = 1;
  }
  // дальние хребты
  const ridge = (base, amp, stepW, col) => {
    let y = base;
    for (let x = 0; x < W; x += stepW) { y += (Math.floor(rnd() * 3) - 1) * 4; y = Math.max(base - amp, Math.min(base + amp, y)); px(x, y, stepW, H - y, col); }
  };
  ridge(48, 14, 8, S.far);
  ridge(60, 10, 12, S.mid);
  // земля из блоков: травы, почва, камень; у каждого блока — крапинки, как у текстуры
  const tone = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const block = (x, y, col) => {
    px(x, y, B, B, col);
    for (let i = 0; i < 9; i++) px(x + Math.floor(rnd() * 8), y + Math.floor(rnd() * 8), 1, 1, tone(col, rnd() < 0.5 ? 0.84 : 1.14));
  };
  const heights = [];
  let g = 8;
  for (let i = 0; i < W / B; i++) { if (rnd() < 0.34) g += rnd() < 0.5 ? -1 : 1; g = Math.max(7, Math.min(9, g)); heights.push(g); }
  heights.forEach((top, i) => {
    const x = i * B;
    for (let r = top; r < H / B; r++) {
      if (r === top) { block(x, r * B, S.soil); px(x, r * B, B, 3, S.top); for (let j = 0; j < B; j++) if (rnd() < 0.5) px(x + j, r * B + 3, 1, 1, S.top); } else block(x, r * B, r - top > 1 ? S.rock : S.soil);
    }
  });
  // деревья (в пустыне — кактусы)
  for (let i = 2; i < heights.length - 2; i++) {
    if (rnd() > 0.17) continue;
    const x = i * B, y = heights[i] * B;
    if (S.cactus) {
      const tall = 2 + Math.floor(rnd() * 2);
      for (let k = 1; k <= tall; k++) { px(x + 1, y - k * B, 6, B, S.leaf); px(x + 3, y - k * B, 1, B, tone(S.leaf, 1.3)); }
    } else {
      const tall = 2 + Math.floor(rnd() * 2);
      for (let k = 1; k <= tall; k++) px(x + 2, y - k * B, 4, B, S.log);
      for (const [a, b] of [[-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) block(x + a * B, y - (tall + b) * B, S.leaf);
    }
    i += 3;
  }
}

// ---------- главная: последняя сборка крупно и неделя ----------

/** Список скриншотов последней сборки; картинка грузится уменьшенной до ширины экрана. */
async function loadHeroShots() {
  const hs = state.hero;
  if (hs.loading || hs.shots) return;
  hs.loading = true;
  try { hs.shots = (await window.api.call('screenshots:list')) || []; } catch { hs.shots = []; }
  hs.loading = false;
}
/** На снимке открыто меню игры? Кнопки Minecraft — чисто серые, их видно по доле таких точек. */
async function isMenuShot(s) {
  const key = s.instId + '/' + s.file;
  const memo = state.hero.menu;
  if (key in memo) return memo[key];
  try {
    const src = await window.api.call('screenshots:thumb', s.instId, s.file);
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 54;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 96, 54);
    const d = g.getImageData(0, 0, 96, 54).data;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      const hi = Math.max(d[i], d[i + 1], d[i + 2]);
      if (hi - Math.min(d[i], d[i + 1], d[i + 2]) < 9 && hi > 55 && hi < 200) grey++;
    }
    memo[key] = grey / (d.length / 4) > 0.1;
  } catch { memo[key] = false; }
  return memo[key];
}
async function loadWeek() {
  try { state.week = await window.api.call('stats:summary', 7); } catch { state.week = null; }
}

function homeTop() {
  const s = state.settings || {};
  const inst = lastPlayedInst();
  if (!inst || state.lib.q) return null;
  const hero = s.showResume !== false ? homeHero(inst) : null;
  let week = null;
  if (s.showStats !== false) {
    week = h('div', { class: 'week' });
    drawWeek(week);
    loadWeek().then(() => drawWeek(week)).catch(() => {});
  }
  if (!hero && !week) return null;
  return h('div', { class: 'home-top' + (hero && week ? '' : ' single') }, hero, week);
}

function homeHero(inst) {
  const starting = state.starting.has(inst.id);
  const busy = starting || state.running.has(inst.id);
  const canvas = h('canvas', { class: 'hh-scene' });
  drawScene(canvas, hashStr(inst.id || inst.name));
  const art = h('div', { class: 'hh-art' }, canvas);
  async function showShot() {
    if (!(state.settings || {}).heroShot) return; // по умолчанию — нарисованный пейзаж
    await loadHeroShots();
    const mine = (state.hero.shots || []).filter((s) => s.instId === inst.id).slice(0, 8);
    let s = null;
    // берём свежий снимок без открытого меню; нет такого — остаётся пейзаж
    for (const c of mine) if (!(await isMenuShot(c))) { s = c; break; }
    if (!s) return;
    const key = s.instId + '/' + s.file;
    try {
      const url = state.hero.url[key] || (state.hero.url[key] = await window.api.call('screenshots:wide', s.instId, s.file));
      if (url) art.replaceChildren(canvas, h('img', { class: 'hh-shot', src: url, alt: '', loading: 'eager' }));
    } catch { /* картинку не прочитать — остаётся нарисованная сцена */ }
  }
  showShot();
  return h('div', { class: 'homehero', onclick: () => go({ name: 'instance', id: inst.id, tab: 'content' }) },
    art,
    h('div', { class: 'hh-bar' },
      h('div', { class: 'hh-body' },
        h('div', { class: 'hh-name' }, inst.name),
        h('div', { class: 'hh-meta' },
          h('span', {}, loaderLine(inst)),
          h('span', {}, relTime(inst.lastPlayed)),
          inst.playtimeMs > 0 ? h('span', {}, tr('Время в игре:') + ' ' + fmtPlaytime(inst.playtimeMs)) : null)),
      h('div', { class: 'hh-act' },
        h('button', {
          class: 'btn primary big' + (busy ? ' stopping' : ''),
          title: 'Ctrl + Enter',
          onclick: (e) => { e.stopPropagation(); busy ? quiet(call('launch:stop', inst.id)) : play(inst.id); },
        }, icon(busy ? 'stop' : 'play', 'fill'), busy ? 'Остановить' : 'Играть'))));
}

const dayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
function fmtDay(key, opts) {
  try { return dayDate(key).toLocaleDateString(loc(), opts); } catch { return key; }
}
/** Подсказка над столбиком. */
function barTip(el, text) {
  el.setAttribute('data-tip', text);
  el.setAttribute('aria-label', text);
  return el;
}

const WEEK_ROWS = 7;
/** Неделя столбиками из блоков: самый долгий день — полный столбик. */
function drawWeek(box) {
  const s = state.week;
  const days = s ? s.days : Array.from({ length: 7 }, () => ({ day: null, ms: 0 }));
  const max = Math.max(1, ...days.map((d) => d.ms));
  box.replaceChildren(
    h('div', { class: 'week-head' }, h('span', { class: 'week-title' }, 'За неделю'), h('b', {}, s ? (s.periodMs > 0 ? fmtPlaytime(s.periodMs) : tr('пока пусто')) : '')),
    h('div', { class: 'week-cols' }, ...days.map((d, i) => {
      const n = d.ms > 0 ? Math.max(1, Math.round((d.ms / max) * WEEK_ROWS)) : 0;
      const col = h('div', { class: 'week-col' + (i === days.length - 1 ? ' today' : '') },
        h('div', { class: 'week-stack' }, ...Array.from({ length: WEEK_ROWS }, (_, k) => h('i', { class: k < n ? 'on' : '' }))),
        h('span', {}, d.day ? fmtDay(d.day, { weekday: 'short' }) : ''));
      return d.day ? barTip(col, fmtDay(d.day, { day: 'numeric', month: 'long' }) + ': ' + (d.ms > 0 ? fmtPlaytime(d.ms) : tr('не играли'))) : col;
    })),
    h('button', { class: 'linkbtn week-more', onclick: () => go({ name: 'stats' }) }, 'Вся статистика'));
}

// ---------- страница статистики ----------
function renderStats() {
  const st = state.stats;
  const body = h('div', { class: 'stats-body' });
  const root = h('div', {},
    h('div', { class: 'row between' },
      h('h1', {}, 'Статистика'),
      h('div', { class: 'seg' }, ...[[7, 'Неделя'], [30, 'Месяц'], [90, '3 месяца']].map(([n, label]) =>
        h('button', { class: st.days === n ? 'active' : '', onclick: () => { st.days = n; st.data = null; render(); } }, label)))),
    body);
  const draw = () => {
    const s = st.data;
    if (!s) return body.replaceChildren(h('div', { class: 'skel-block' }));
    if (!s.allMs) return body.replaceChildren(h('div', { class: 'empty' }, 'Здесь появится время в игре. Сыграйте хотя бы минуту.'));
    const fav = s.items[0];
    const fact = (label, value, note) => h('div', { class: 'fact' }, h('div', { class: 'fact-l' }, label), h('div', { class: 'fact-v' }, value), note ? h('div', { class: 'meta' }, note) : null);
    const maxAll = Math.max(1, ...s.items.map((i) => i.allMs));
    body.replaceChildren(
      h('div', { class: 'facts' },
        fact('Всего в игре', fmtPlaytime(s.allMs), s.launches ? tr('Запусков:') + ' ' + s.launches : null),
        fact('За выбранное время', fmtPlaytime(s.periodMs), tpl('Дней с игрой: {n} из {all}', { n: s.activeDays, all: s.days.length })),
        fact('Дней подряд', String(s.streak), s.best ? tr('Самый долгий день:') + ' ' + fmtPlaytime(s.best.ms) + ', ' + fmtDay(s.best.day, { day: 'numeric', month: 'short' }) : null),
        fav ? fact('Любимая сборка', fav.name, fmtPlaytime(fav.allMs)) : null),
      h('h2', {}, 'По дням'),
      dayChart(s.days),
      h('h2', {}, 'По сборкам'),
      h('div', { class: 'stat-list' }, ...s.items.slice(0, 20).map((i) => {
        const inst = getInst(i.id);
        const fill = h('i');
        fill.style.width = Math.max(1, (i.allMs / maxAll) * 100) + '%';
        return h('button', { class: 'stat-row', disabled: !inst, onclick: () => inst && go({ name: 'instance', id: i.id, tab: 'content' }) },
          h('span', { class: 'stat-name' }, i.name, i.exists ? null : h('span', { class: 'meta' }, ' · ', 'удалена')),
          h('span', { class: 'stat-bar' }, fill),
          h('span', { class: 'stat-ms' }, fmtPlaytime(i.allMs)));
      })));
  };
  draw();
  const want = st.days;
  window.api.call('stats:summary', want).then((s) => { if (st.days !== want) return; st.data = s; if (route().name === 'stats') draw(); })
    .catch((e) => body.replaceChildren(errorBox(e.message, render)));
  return root;
}
/** Столбики по дням: одна величина — один цвет, подписи только у краёв и шкалы, точное время — в подсказке. */
function dayChart(days) {
  const HOUR = 3600000;
  const max = Math.max(HOUR, ...days.map((d) => d.ms));
  const stepH = [1, 2, 3, 4, 6, 8, 12, 24].find((x) => (max / HOUR) / x <= 4) || 24;
  const top = Math.ceil(max / HOUR / stepH) * stepH;
  const lines = [];
  for (let v = 0; v <= top; v += stepH) {
    const l = h('div', { class: 'dc-line' }, h('span', {}, v + ' ' + tr('ч')));
    l.style.bottom = (v / top) * 100 + '%';
    lines.push(l);
  }
  const labelEvery = Math.ceil(days.length / 8);
  return h('div', { class: 'daychart' },
    h('div', { class: 'dc-plot' }, ...lines, h('div', { class: 'dc-cols' }, ...days.map((d) => {
      const bar = h('i');
      bar.style.height = d.ms > 0 ? Math.max(1.5, (d.ms / HOUR / top) * 100) + '%' : '0';
      return barTip(h('div', { class: 'dc-col' }, bar), fmtDay(d.day, { weekday: 'short', day: 'numeric', month: 'long' }) + ': ' + (d.ms > 0 ? fmtPlaytime(d.ms) : tr('не играли')));
    }))),
    h('div', { class: 'dc-x' }, ...days.map((d, i) => h('span', {}, (days.length - 1 - i) % labelEvery === 0 ? fmtDay(d.day, { day: 'numeric', month: 'short' }) : ''))));
}

// ---------- миры и копии ----------
function renderWorldsTab(body, inst) {
  const s = state.settings || {};
  const auto = s.worldBackup !== false;
  const list = h('div', { class: 'worlds' }, h('div', { class: 'skel-block' }));
  body.append(
    h('div', { class: 'world-auto' },
      h('button', { class: 'switch' + (auto ? ' on' : ''), title: 'Копировать миры перед запуском', onclick: () => quickSetting({ worldBackup: !auto }) }),
      h('div', { class: 'grow' }, h('div', { class: 'title' }, 'Копировать миры перед запуском'),
        h('div', { class: 'meta' }, 'Копируются только изменившиеся файлы, поэтому это быстро и почти не занимает место.')),
      h('button', { class: 'btn', onclick: () => quiet(call('worlds:openFolder', inst.id)) }, icon('folder'), 'Папка копий')),
    list);
  const reload = async () => {
    let worlds;
    try { worlds = (await window.api.call('worlds:list', inst.id)) || []; } catch (e) { return list.replaceChildren(errorBox(e.message, reload)); }
    if (!worlds.length) return list.replaceChildren(h('div', { class: 'empty' }, 'В этой сборке пока нет миров. Создайте мир в игре — он появится здесь.'));
    list.replaceChildren(...worlds.map((w) => worldRow(inst, w, reload)));
  };
  reload();
}
const COPY_REASONS = { manual: 'вручную', auto: 'перед запуском', restore: 'перед возвратом' };
function worldRow(inst, w, reload) {
  const open = state.worldOpen === inst.id + '/' + w.name;
  const running = state.running.has(inst.id) || state.starting.has(inst.id);
  const act = async (btn, fn, done, snd) => {
    btn.disabled = true;
    try { await fn(); toast(done, false, snd); } catch (e) { toast(e.message, true); }
    reload();
  };
  const save = h('button', { class: 'btn small primary', disabled: running || !w.exists }, icon('copy'), 'Сделать копию');
  save.addEventListener('click', () => act(save, () => window.api.call('worlds:backup', inst.id, w.name), 'Копия мира сохранена', 'backup'));
  const n = w.copies.length;
  return h('div', { class: 'world' + (open ? ' open' : '') },
    h('div', { class: 'world-head' },
      w.icon ? h('img', { class: 'world-ic', src: w.icon, alt: '' }) : h('div', { class: 'world-ic none' }, icon('globe')),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, h('span', {}, w.name)),
        h('div', { class: 'meta' }, [
          w.exists ? fmtBytes(w.size) : tr('Мир удалён, но копии остались'),
          w.played ? relTime(w.played) : null,
          n ? tr('Копий:') + ' ' + n : tr('копий ещё нет'),
        ].filter(Boolean).join(' · '))),
      n ? h('button', { class: 'btn small', onclick: () => { state.worldOpen = open ? null : inst.id + '/' + w.name; render(); } }, open ? 'Скрыть копии' : 'Показать копии') : null,
      save),
    open ? h('div', { class: 'copies' }, ...w.copies.map((c) => {
      const back = h('button', { class: 'btn small', disabled: running }, icon('refresh'), 'Вернуть');
      back.addEventListener('click', async () => {
        const when = new Date(c.at).toLocaleString(loc(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        if (!(await ask(tpl('Мир «{world}» станет таким, каким был {when}. Нынешний мир сначала сохранится отдельной копией.', { world: w.name, when }), { ok: 'Вернуть', title: 'Вернуть мир из копии?' }))) return;
        act(back, () => window.api.call('worlds:restore', inst.id, w.name, c.at), 'Мир возвращён из копии', 'restore');
      });
      const row = h('div', { class: 'copy' },
        h('span', { class: 'copy-when' }, new Date(c.at).toLocaleString(loc(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })),
        h('span', { class: 'meta grow' }, tr(COPY_REASONS[c.reason] || COPY_REASONS.auto) + ' · ' + fmtBytes(c.size)),
        back,
        h('button', { class: 'iconbtn', title: 'Удалить копию', onclick: async () => {
          if (!(await ask('Удалить эту копию мира? Вернуть её будет нельзя.', { ok: 'Удалить', danger: true }))) return;
          crumble(row);
          sfx('remove');
          await quiet(call('worlds:removeBackup', inst.id, w.name, c.at));
          reload();
        } }, icon('trash')));
      return row;
    })) : null);
}

// ---------- «почему вылетела игра» ----------
// причина → [заголовок, объяснение]
const CRASH_TEXT = {
  'memory-low': ['Игре не хватило памяти', 'Этой сборке нужно больше оперативной памяти, чем выделено.'],
  'memory-high': ['Компьютеру не хватило памяти', 'Сборке выделено больше памяти, чем сейчас свободно на компьютере. Уменьшите её или закройте другие программы.'],
  'jvm-args': ['Java не поняла свои аргументы', 'В настройках есть аргумент Java, который не подходит: {detail}'],
  'java-old': ['Нужна другая Java', 'Мод или игра рассчитаны на Java {java}, а запущена более старая.'],
  'disk-full': ['Закончилось место на диске', 'Освободите хотя бы несколько гигабайт и запустите игру снова.'],
  duplicates: ['Один мод лежит дважды', 'В папке есть две версии одного и того же мода, и игра не знает, какую взять.'],
  'missing-dep': ['Не хватает мода «{need}»', 'Без него не работает «{mod}».'],
  'dep-version': ['Не подходит версия «{need}»', 'Моду «{mod}» нужна другая версия «{need}».'],
  'mc-version': ['Мод не для этой версии игры', '«{mod}» сделан для другой версии Minecraft.'],
  'loader-old': ['Устарел загрузчик модов', 'Моду «{mod}» нужна более новая версия загрузчика.'],
  incompatible: ['Два мода не работают вместе', '«{mod}» и «{other}» мешают друг другу. Оставьте только один из них.'],
  'broken-jar': ['Повреждён файл мода', 'Файл «{mod}» скачался не полностью или испорчен. Уберите его и установите мод заново.'],
  gpu: ['Проблема с видеодрайвером', 'Игра упала внутри драйвера видеокарты. Обновите драйвер с сайта производителя и перезагрузите компьютер.'],
  'mod-error': ['Ошибка в моде «{mod}»', 'Игра остановилась, когда загружала этот мод.'],
  world: ['Мир не открывается', 'Файлы мира повреждены. Если есть копия, верните мир из неё.'],
  suspect: ['Похоже, виноват мод «{mod}»', 'Последним перед вылетом работал его код. Попробуйте запустить игру без него.'],
  unknown: ['Игра вылетела', 'Точную причину по журналу понять не удалось. Покажите журнал помощнику: он разбирает и редкие ошибки.'],
};
// исправление → подпись кнопки
const FIX_TEXT = {
  memory: 'Выделить {to} МБ',
  jvm: 'Убрать свои аргументы Java',
  java: 'Подобрать Java автоматически',
  loader: 'Поставить новейший загрузчик',
  duplicates: 'Убрать лишние копии',
  disable: 'Выключить «{title}»',
  rollback: 'Вернуть прежнюю версию «{title}»',
  update: 'Обновить «{title}»',
  install: 'Установить «{title}»',
  find: 'Найти «{title}» в каталоге',
  worlds: 'Открыть копии миров',
};

function crashView(inst, c, close = () => {}) {
  const [title, text] = CRASH_TEXT[c.kind] || CRASH_TEXT.unknown;
  const done = h('div', { class: 'crash-done', hidden: true }, icon('check'), h('span', {}, 'Исправлено. Запустите игру ещё раз.'),
    h('button', { class: 'btn primary small', onclick: () => { close(); play(inst.id); } }, icon('play', 'fill'), 'Играть'));
  const fixes = h('div', { class: 'crash-fixes' }, ...c.fixes.map((f, i) => {
    const b = h('button', { class: 'btn' + (i === 0 ? ' primary' : '') }, tpl(FIX_TEXT[f.type] || '', f));
    b.addEventListener('click', async () => {
      if (f.type === 'worlds') { close(); return go({ name: 'instance', id: inst.id, tab: 'worlds' }); }
      if (f.type === 'find') {
        close();
        Object.assign(state.discover, { cat: 'mod', instId: inst.id, query: f.query, items: [] });
        return go({ name: 'discover' });
      }
      for (const x of fixes.children) x.disabled = true;
      try {
        await window.api.call('crash:fix', inst.id, f);
        delete state.crashes[inst.id];
        invalidateContentCache(inst.id, 'mod');
        await refreshInstances();
        if (f.type === 'jvm' || f.type === 'java') await refreshSettings();
        sfx('success');
        fixes.hidden = true;
        done.hidden = false;
      } catch (e) {
        toast(e.message, true);
        for (const x of fixes.children) x.disabled = false;
      }
    });
    return b;
  }));
  return h('div', { class: 'crash' },
    h('div', { class: 'crash-face' }, crashFace()),
    h('div', { class: 'grow' },
      h('h2', {}, tpl(title, c.vars)),
      h('p', {}, tpl(text, c.vars)),
      fixes, done,
      h('div', { class: 'crash-more' },
        h('button', { class: 'linkbtn', onclick: () => { close(); go({ name: 'instance', id: inst.id, tab: 'console' }); } }, 'Журнал'),
        c.report ? h('button', { class: 'linkbtn', onclick: () => quiet(call('crash:open', inst.id, c.report)) }, 'Открыть отчёт') : null,
        h('button', { class: 'linkbtn', onclick: () => { close(); go({ name: 'assistant' }); } }, 'Спросить помощника'))));
}
/** Треснувший блок из пикселей. */
function crashFace() {
  const rows = ['0000000000', '0111111110', '0112111210', '0111111110', '0111333110', '0113111310', '0111141110', '0111411110', '0114141110', '0000000000'];
  const cls = { 0: 'edge', 1: 'base', 2: 'eye', 3: 'mouth', 4: 'crack' };
  const s = svg('svg', { viewBox: '0 0 10 10', class: 'crashface', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
  rows.forEach((r, y) => [...r].forEach((k, x) => s.append(svg('rect', { x, y, width: 1, height: 1, class: cls[k] }))));
  return s;
}
function showCrash(id, c) {
  const inst = getInst(id);
  if (!inst || !c) return false;
  state.crashes[id] = c;
  sfx('crash');
  if (document.querySelector && document.querySelector('dialog[open]')) { toast(tpl((CRASH_TEXT[c.kind] || CRASH_TEXT.unknown)[0], c.vars), true, false); return true; }
  const dlg = modal('560px');
  dlg.append(h('div', { class: 'crash-inst' }, inst.name), crashView(inst, c, () => dlg.close()), closeRow(dlg));
  showModal(dlg, false);
  return true;
}
