'use strict';
// Весь интерфейс строится через DOM API и textContent — данные из сети (названия, описания модов)
// никогда не попадают в innerHTML. Стили задаются только классами и CSSOM (строгая CSP).

const $ = (sel, el = document) => el.querySelector(sel);
const tr = (s) => (window.I18N ? window.I18N.tr(s) : s);
const loc = () => (window.I18N ? window.I18N.locale() : 'ru-RU');

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'title' || k === 'placeholder' || k === 'alt' || k === 'aria-label') el.setAttribute(k, tr(String(v)));
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(tr(String(kid))));
  }
  // Картинки (иконки модов, скриншоты) грузятся по мере прокрутки и декодируются не в главном потоке
  if (tag === 'img' && typeof el.setAttribute === 'function') {
    if (!props || props.loading == null) el.setAttribute('loading', 'lazy');
    if (!props || props.decoding == null) el.setAttribute('decoding', 'async');
  }
  return el;
}

// ---------- значки (нарисованы вручную, SVG через DOM) ----------
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  for (const k of kids) if (k) el.append(k);
  return el;
}
const P = (d) => ['path', { d }];
const ICONS = {
  home: [P('M3 11l9-8 9 8'), P('M5 10v10h5v-6h4v6h5V10')],
  compass: [['circle', { cx: 12, cy: 12, r: 9 }], P('M15.5 8.5l-2 5-5 2 2-5z')],
  user: [['circle', { cx: 12, cy: 8, r: 4 }], P('M4 21c0-4 4-6 8-6s8 2 8 6')],
  sliders: [P('M4 7h9M17 7h3M4 17h3M11 17h9'), ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]],
  plus: [P('M12 5v14M5 12h14')],
  search: [['circle', { cx: 11, cy: 11, r: 6.5 }], P('M20 20l-4.2-4.2')],
  play: [P('M8 5l11 7-11 7z')],
  stop: [['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }]],
  back: [P('M15 5l-7 7 7 7')],
  fwd: [P('M9 5l7 7-7 7')],
  folder: [P('M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z')],
  trash: [P('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13')],
  download: [P('M12 4v11M7 11l5 5 5-5M5 20h14')],
  refresh: [P('M20 11a8 8 0 10-2 6M20 5v6h-6')],
  bolt: [P('M13 2L4 14h6l-1 8 9-12h-6z')],
  monitor: [['rect', { x: 3, y: 4, width: 18, height: 12, rx: 2 }], P('M8 20h8M12 16v4')],
  sparkle: [P('M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z'), P('M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z')],
  send: [P('M4 12l16-8-6 16-2.5-6.5z'), P('M11.5 13.5L20 4')],
  filePlus: [P('M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M12 12v5M9.5 14.5h5')],
  terminal: [P('M4 6l6 6-6 6M12 18h8')],
  box: [P('M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9')],
  puzzle: [P('M10 4a2 2 0 114 0v2h4v4h-2a2 2 0 100 4h2v4H6v-4h2a2 2 0 100-4H6V6h4z')],
  image: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 9, cy: 10, r: 1.8 }], P('M4 18l5-5 4 4 3-3 4 4')],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], P('M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4')],
  link: [P('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5')],
  check: [P('M5 12l5 5 9-10')],
  camera: [P('M4 8h3l1.5-2h7L17 8h3v11H4z'), ['circle', { cx: 12, cy: 13, r: 3.5 }]],
  server: [['rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }], ['rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }], P('M7 7.5h.01M7 16.5h.01')],
  copy: [['rect', { x: 8, y: 8, width: 12, height: 12, rx: 2 }], P('M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3')],
  upload: [P('M12 20V9M7 13l5-5 5 5M5 4h14')],
  shirt: [P('M8 4L3 7l2 4 3-1v10h8V10l3 1 2-4-5-3a4 4 0 01-8 0z')],
  users: [['circle', { cx: 9, cy: 8, r: 3.5 }], P('M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M17 11a3 3 0 100-6M18 14.5c2.5.4 4 1.9 4 4.5')],
  phone: [P('M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.3 1.8.7 2.6a2 2 0 01-.5 2.1L8 9.7a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.5c.8.4 1.7.6 2.6.7a2 2 0 011.9 2.3z')],
  mic: [['rect', { x: 9, y: 2, width: 6, height: 11, rx: 3 }], P('M5 10v1a7 7 0 0014 0v-1M12 18v4M8 22h8')],
  video: [['rect', { x: 2, y: 6, width: 14, height: 12, rx: 2 }], P('M16 10l6-3v10l-6-3z')],
  edit: [P('M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z')],
  bell: [P('M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0')],
};
function icon(name, cls = '') {
  const s = svg('svg', { viewBox: '0 0 24 24', class: ('ic ' + cls).trim() });
  for (const [tag, attrs] of ICONS[name]) s.append(svg(tag, attrs));
  return s;
}

function hashStr(str) {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) {
    x ^= str.charCodeAt(i);
    x = Math.imul(x, 16777619);
  }
  return x >>> 0;
}
/** Изометрический кубик — «обложка» сборки и логотип. Цвет задаётся оттенком. */
function cube(hue) {
  const f = (l, s = 62) => `hsl(${hue} ${s}% ${l}%)`;
  return svg('svg', { viewBox: '0 0 100 100', class: 'cube' },
    svg('polygon', { points: '50,14 84,33 50,52 16,33', fill: f(72) }),
    svg('polygon', { points: '16,33 50,52 50,90 16,71', fill: f(52) }),
    svg('polygon', { points: '84,33 50,52 50,90 84,71', fill: f(38) }),
    svg('path', { d: 'M16 33L50 52L84 33M50 52L50 90', fill: 'none', stroke: f(88, 70), 'stroke-opacity': '.35', 'stroke-width': '1.2' }));
}
function tile(inst, ...kids) {
  const hue = hashStr(inst.id) % 360;
  const media = inst && inst.iconUrl
    ? h('img', { class: 'tile-img', src: inst.iconUrl, alt: '' })
    : cube(hue);
  const t = h('div', { class: 'tile' + (inst && inst.iconUrl ? ' has-icon' : '') }, media, ...kids);
  if (!inst || !inst.iconUrl) {
    t.style.background = `linear-gradient(145deg, hsl(${hue} 50% 30%), hsl(${(hue + 45) % 360} 55% 15%))`;
  }
  return t;
}

// ---------- константы и состояние ----------
const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
const SOURCE_NAMES = { modrinth: 'Modrinth', curseforge: 'CurseForge' };
const TYPE_NAMES = { mod: 'Моды', resourcepack: 'Ресурспаки', shader: 'Шейдеры' };
const CATS = { mod: ['Моды', 'puzzle'], modpack: ['Модпаки', 'box'], resourcepack: ['Ресурспаки', 'image'], shader: ['Шейдеры', 'sun'] };

const state = {
  instances: [],
  running: new Set(),
  starting: new Set(),
  accounts: { selected: null, list: [] },
  settings: {},
  versions: null,
  logs: {},
  contentType: 'mod',
  modSort: 'name',
  cats: {},
  shots: { items: null, inst: 'all', sort: 'new', loading: false },
  skins: { list: null, current: null, currentErr: null, variantPick: {} },
  filter: '',
  updates: null,
  lib: { q: '', sort: 'played', loader: 'all' },
  bedrock: { checked: false, loading: false, info: null, install: null, edition: null, problem: null },
  servers: { list: null, ping: {}, query: '', queue: [], active: 0, licensedOnly: null },
  bdisc: { source: 'mcpedl', userPicked: false, classId: '', classes: null, query: '', sort: 'popular', items: [], loading: false, error: null, installing: new Set(), stamp: 0 },
  discover: { cat: 'mod', source: 'modrinth', sort: 'popular', category: '', query: '', instId: null, items: [], total: 0, loading: false, loadingMore: false, moreError: null, error: null, installing: new Set(), selected: new Map(), stamp: 0 },
  friends: {
    loaded: false, loading: false, data: null, activeFriend: 'all', hostInstId: '', joinInstId: '', shareInstId: '',
    chatDraft: '', friendDraft: '',
    rtc: {
      status: 'idle', peer: '', muted: false, deafened: false, cameraOn: false, screenOn: false, screenQuality: '',
      volume: 1, startedAt: 0, stream: null, videoStream: null, screenStream: null,
      remoteVideoStream: null, pc: null, audioEl: null, pendingIce: [],
      audioSender: null, videoSender: null, makingOffer: false, ringTimer: null,
    },
    p2pRtc: { pc: null, dc: null, peer: '', conns: new Map(), pendingIce: [] },
  },
};

// ---------- история переходов ----------
const nav = { stack: [{ name: 'library' }], i: 0 };
const route = () => nav.stack[nav.i];
function go(r) {
  const cur = route();
  if (r.name === 'friends' && cur.name !== 'friends') state.friends.loaded = false;
  if (cur.name === r.name && cur.id === r.id) {
    nav.stack[nav.i] = r;
  } else {
    nav.stack = nav.stack.slice(0, nav.i + 1);
    nav.stack.push(r);
    nav.i++;
  }
  render();
}
function back() { if (nav.i > 0) { nav.i--; render(); } }
function forward() { if (nav.i < nav.stack.length - 1) { nav.i++; render(); } }

// ---------- утилиты ----------
/** Звук интерфейса (sfx.js); без модуля — тишина. */
function sfx(name) {
  try { if (typeof window !== 'undefined' && window.SFX) window.SFX.play(name); } catch {}
}
function toast(msg, isErr) {
  const t = h('div', { class: 'toast' + (isErr ? ' err' : '') }, msg);
  $('#toasts').append(t);
  sfx(isErr ? 'error' : 'notify');
  setTimeout(() => {
    t.classList.toggle('out', true);
    setTimeout(() => t.remove(), 260);
  }, isErr ? 9000 : 5000);
}
async function call(channel, ...args) {
  try {
    return await window.api.call(channel, ...args);
  } catch (e) {
    toast(e.message, true);
    throw e;
  }
}
const quiet = (p) => p.catch(() => {}); // ошибка уже показана тостом

function fmtNum(n) {
  if (n == null) return '';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + tr(' млн');
  if (n >= 1e3) return Math.round(n / 1e3) + tr(' тыс.');
  return String(n);
}
const openLink = (url) => quiet(call('shell:openExternal', url));
const loaderLine = (i) => `${LOADER_NAMES[i.loader]}${i.loaderVersion ? ' ' + i.loaderVersion : ''} ${i.mcVersion}${i.modpack && i.modpack.version ? ' · ' + i.modpack.version : ''}`;
const getInst = (id) => state.instances.find((i) => i.id === id);

function modal(width) {
  const dlg = h('dialog');
  if (width) dlg.style.width = width;
  dlg.addEventListener('close', () => { sfx('close'); dlg.remove(); });
  return dlg;
}
function showModal(dlg) {
  document.body.append(dlg);
  dlg.showModal();
  sfx('open');
}
function itemIcon(m) {
  return m.icon ? h('img', { src: m.icon, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: 'ph' });
}

function searchBox(input, onClear) {
  const clearBtn = h('button', {
    type: 'button',
    class: 'search-clear',
    title: 'Очистить',
    hidden: !input.value,
    onclick: () => {
      input.value = '';
      clearBtn.hidden = true;
      if (onClear) onClear();
      if (typeof input.focus === 'function') input.focus();
    },
  }, '×');
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value) {
      e.stopPropagation();
      clearBtn.click();
    }
  });
  return h('div', { class: 'search' }, icon('search'), input, clearBtn);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'f' || e.key === 'F' || e.code === 'KeyF')) {
      const openDlg = document.querySelector && document.querySelector('dialog[open]');
      if (openDlg) return;
      const inp = document.querySelector && document.querySelector('#view .search input');
      if (inp) {
        e.preventDefault();
        inp.focus();
        if (typeof inp.select === 'function') inp.select();
      }
    }
  });
}
/** Красивое окно подтверждения вместо системного confirm(). Возвращает Promise<boolean>. */
function ask(text, { ok = 'Да', danger = false, title = null } = {}) {
  return new Promise((resolve) => {
    const dlg = modal('430px');
    dlg.className = 'confirm';
    let yesPressed = false;
    const yes = h('button', { class: 'btn ' + (danger ? 'dangerfill' : 'primary'), onclick: () => { yesPressed = true; dlg.close(); } }, ok);
    dlg.append(...[
      h('div', { class: 'confirm-ic' + (danger ? ' danger' : '') }, icon(danger ? 'trash' : 'bolt')),
      title ? h('h1', {}, title) : null,
      h('p', { class: 'sub' }, text),
      h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:18px' },
        h('button', { class: 'btn', onclick: () => dlg.close() }, 'Отмена'), yes),
    ].filter(Boolean));
    dlg.addEventListener('close', () => resolve(yesPressed));
    showModal(dlg);
    if (yes.focus) yes.focus();
  });
}
const closeRow = (dlg, ...extra) =>
  h('div', { class: 'row', style: 'margin-top:16px;justify-content:flex-end' }, ...extra, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Закрыть'));

// ---------- загрузка данных ----------
async function refreshInstances() { state.instances = await call('instances:list'); }
async function refreshAccounts() { state.accounts = await call('accounts:list'); }
async function refreshSettings() { state.settings = await call('settings:get'); }
async function refreshFriends() { state.friends.data = await call('friends:state'); state.friends.loaded = true; }

// ---------- оболочка: верхняя панель и левая колонка ----------
function renderChrome() {
  const r = route();
  const inst = r.name === 'instance' ? getInst(r.id) : null;

  $('#brand').replaceChildren(cube(accentHue()), h('span', {}, 'Kivra'));
  const dropText = $('#dropveil .dropbox');
  if (dropText && dropText.lastChild) dropText.lastChild.textContent = tr('Отпустите файлы для импорта (.mrpack, .zip, аддоны Bedrock или скин .png)');
  $('#history').replaceChildren(
    h('button', { class: 'iconbtn', title: 'Назад', disabled: nav.i === 0, onclick: back }, icon('back')),
    h('button', { class: 'iconbtn', title: 'Вперёд', disabled: nav.i >= nav.stack.length - 1, onclick: forward }, icon('fwd')),
    h('button', { class: 'kbtn', title: 'Быстрый переход (Ctrl+K)', onclick: openPalette }, icon('search'), h('span', {}, 'Быстрый переход'), h('kbd', {}, 'Ctrl K')));
  const titles = { library: 'Библиотека', discover: 'Обзор', screenshots: 'Скриншоты', skins: 'Скины', assistant: 'Помощник', friends: 'Друзья', accounts: 'Аккаунты', settings: 'Настройки' };
  $('#route-title').textContent = inst ? inst.name : tr(titles[r.name] || '');

  const live = [...state.running, ...state.starting].map(getInst).filter(Boolean);
  const chip = $('#run-chip');
  chip.replaceChildren(
    h('div', { class: 'runchip' + (live.length ? ' live' : ''), onclick: () => live.length && go({ name: 'instance', id: live[0].id, tab: 'console' }) },
      h('span', { class: 'dot' }),
      live.length ? (live.length === 1 ? `${live[0].name} — ${state.running.has(live[0].id) ? 'запущена' : 'запуск…'}` : `Активных сборок: ${live.length}`) : 'Нет активных сборок'));

  const rail = $('#rail');
  const rb = (name, title, active, onclick) => h('button', { class: 'rbtn' + (active ? ' active' : ''), title, onclick }, icon(name));
  const acc = state.accounts.list.find((a) => a.id === state.accounts.selected);
  rail.replaceChildren(
    rb('home', 'Библиотека', r.name === 'library', () => go({ name: 'library' })),
    rb('compass', 'Обзор: моды, модпаки, ресурспаки, шейдеры', r.name === 'discover' || r.name === 'project' || r.name === 'server', () => go({ name: 'discover' })),
    rb('camera', 'Скриншоты из всех сборок', r.name === 'screenshots', () => go({ name: 'screenshots' })),
    rb('shirt', 'Скины', r.name === 'skins', () => go({ name: 'skins' })),
    rb('sparkle', 'ИИ-помощник', r.name === 'assistant', () => go({ name: 'assistant' })),
    rb('users', 'Друзья и P2P-сеть', r.name === 'friends', () => go({ name: 'friends' })),
    rb('user', 'Аккаунты', r.name === 'accounts', () => go({ name: 'accounts' })),
    h('div', { class: 'rsep' }),
    ...state.instances.slice(0, 7).map((i) =>
      h('button', { class: 'rbtn tile' + (inst && inst.id === i.id ? ' active' : ''), title: i.name, onclick: () => go({ name: 'instance', id: i.id, tab: 'content' }) }, tile(i))),
    h('button', { class: 'rbtn', title: 'Новая сборка', onclick: openCreateDialog }, icon('plus')),
    h('div', { class: 'spacer' }),
    rb('sliders', 'Настройки', r.name === 'settings', () => go({ name: 'settings' })),
    h('button', { class: 'rbtn', title: acc ? acc.name : 'Нет аккаунта', onclick: () => go({ name: 'accounts' }) },
      acc ? accountAvatar(acc, 30) : icon('user')));
  placeRailIndicator(rail);
}

/** Индикатор активного пункта в левой колонке: переезжает к новому пункту, а не мигает. */
let railIndTop = null;
function placeRailIndicator(rail) {
  if (!rail || !rail.querySelector) return;
  const active = rail.querySelector('.rbtn.active');
  const ind = h('div', { class: 'rail-ind' });
  rail.append(ind);
  if (!active || typeof active.offsetTop !== 'number') { ind.hidden = true; return; }
  const top = active.offsetTop + 10;
  if (railIndTop != null && railIndTop !== top && typeof requestAnimationFrame === 'function') {
    ind.style.transform = `translateY(${railIndTop}px)`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      ind.classList.toggle('moving', true);
      ind.style.transform = `translateY(${top}px)`;
    }));
  } else {
    ind.style.transform = `translateY(${top}px)`;
  }
  railIndTop = top;
}

/** Ширина выпадающего списка — по выбранному пункту, чтобы стрелка стояла рядом с текстом. */
let measureCtx = null;
function fitSelect(sel) {
  try {
    if (!sel || !sel.options || sel.closest && sel.closest('.field')) return; // в формах — на всю ширину
    const opt = sel.options[sel.selectedIndex];
    if (!opt) return;
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    const cs = getComputedStyle(sel);
    measureCtx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const w = Math.ceil(measureCtx.measureText(opt.textContent).width) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4;
    if (w > 40) sel.style.width = Math.min(w, 420) + 'px';
  } catch { /* нет canvas (тесты) — ширина по умолчанию */ }
}
function fitSelects(root) {
  if (!root || !root.querySelectorAll) return;
  for (const sel of root.querySelectorAll('select')) {
    fitSelect(sel);
    if (!sel.dataset || sel.dataset.fit) continue;
    sel.dataset.fit = '1';
    sel.addEventListener('change', () => fitSelect(sel));
  }
}
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
  let fitPending = false;
  new MutationObserver(() => {
    if (fitPending) return;
    fitPending = true;
    requestAnimationFrame(() => { fitPending = false; fitSelects(document.body); });
  }).observe(document.body, { childList: true, subtree: true });
}

// Поисковые запросы живут только на своей странице: ушёл — запрос сброшен
let lastSearchKey = null;
function resetSearchesOnLeave(r) {
  const key = r.name + ':' + (r.id || '') + ':' + (r.tab || '');
  if (lastSearchKey !== null && key !== lastSearchKey) {
    state.filter = '';
    const d = state.discover;
    // со страницы мода/сервера возвращаемся к тем же результатам
    const inCatalog = r.name === 'discover' || r.name === 'project' || r.name === 'server';
    if (!inCatalog && d.query) { d.query = ''; d.items = []; }
    const b = state.bdisc;
    if (b && b.query && !inCatalog) { b.query = ''; b.items = []; }
    if (!inCatalog && state.servers.query) state.servers.query = '';
  }
  lastSearchKey = key;
}

function render() {
  renderChrome();
  const main = $('#main');
  main.replaceChildren();
  const r = route();
  resetSearchesOnLeave(r);
  if (r.name === 'instance') {
    if (!getInst(r.id)) { nav.stack[nav.i] = { name: 'library' }; return render(); }
    main.append(renderInstance(getInst(r.id), r));
  } else if (r.name === 'discover') main.append(renderDiscover());
  else if (r.name === 'project') main.append(renderProject(r));
  else if (r.name === 'server') main.append(renderServerPage(r));
  else if (r.name === 'screenshots') main.append(renderScreenshots());
  else if (r.name === 'skins') main.append(renderSkins());
  else if (r.name === 'assistant') main.append(renderAssistant());
  else if (r.name === 'friends') main.append(renderFriends());
  else if (r.name === 'accounts') main.append(renderAccounts());
  else if (r.name === 'settings') main.append(renderSettings());
  else main.append(renderLibrary());
  // Анимация входа — только при смене страницы, а не на каждую перерисовку
  const key = r.name + ':' + (r.id || '') + ':' + (r.tab || '');
  if (key !== lastRouteKey && main.firstChild && main.firstChild.classList) {
    const page = main.firstChild;
    page.classList.toggle('page-in', true);
    setTimeout(() => page.classList.toggle('page-in', false), 900);
    if (lastRouteKey !== null && typeof main.scrollTo === 'function') main.scrollTo(0, 0);
  }
  lastRouteKey = key;
  rememberPage(r.name);
  updateGlobalCallBar();
}
let lastRouteKey = null;
const MAIN_PAGES = ['library', 'discover', 'friends'];
/** Для «Начальный раздел → Последний открытый»: запоминаем главный раздел. */
function rememberPage(name) {
  const s = state.settings || {};
  if (s.startPage !== 'last' || !MAIN_PAGES.includes(name) || s.lastPage === name) return;
  state.settings = { ...s, lastPage: name };
  quiet(call('settings:set', { lastPage: name }));
}

// ---------- библиотека ----------
function serversLicensedOnly() {
  if (state.servers.licensedOnly != null) return state.servers.licensedOnly;
  const sel = state.accounts.list.find((a) => a.id === state.accounts.selected);
  return !(sel && (sel.type === 'offline' || sel.type === 'ely'));
}

function offlineNickInput(onSubmit) {
  const nick = h('input', { placeholder: 'Ник (латиница, 3–16 символов)', maxlength: '16', spellcheck: 'false', style: 'width:100%' });
  nick.addEventListener('keydown', (e) => { if (e.key === 'Enter') onSubmit(nick); });
  return nick;
}

async function submitOfflineNick(nick) {
  try {
    await window.api.call('accounts:addOffline', nick.value.trim());
    toast('Офлайн-профиль добавлен');
    await refreshAccounts();
    render();
  } catch (e) { toast(e.message, true); }
}

function onboardCard() {
  const nick = offlineNickInput(submitOfflineNick);
  return h('div', { class: 'panel accent', style: 'margin-bottom:20px' },
    h('h2', {}, 'Выберите, как играть'),
    h('p', { class: 'sub', style: 'margin-bottom:12px' }, 'Добавьте офлайн-профиль по нику (без лицензии) или войдите через аккаунт Microsoft.'),
    h('div', { class: 'row' },
      h('div', { style: 'flex:1;min-width:220px' }, nick),
      h('button', { class: 'btn primary', onclick: () => submitOfflineNick(nick) }, icon('plus'), 'Добавить'),
      h('button', { class: 'btn', onclick: openElyLoginDialog }, 'Войти через Ely.by'),
      h('button', { class: 'btn', onclick: () => go({ name: 'accounts' }) }, 'Войти через Microsoft')));
}

function renderLibrary() {
  const root = h('div');
  if (!state.accounts.list.length) root.append(onboardCard());

  const q = h('input', { placeholder: 'Поиск по сборкам', value: state.lib.q });
  const sort = h('select', {},
    h('option', { value: 'played' }, 'Последний запуск'),
    h('option', { value: 'name' }, 'Название'),
    h('option', { value: 'created' }, 'Дата создания'));
  sort.value = state.lib.sort;
  const loader = h('select', {}, h('option', { value: 'all' }, 'Все загрузчики'), ...Object.entries(LOADER_NAMES).map(([k, v]) => h('option', { value: k }, v)));
  loader.value = state.lib.loader;
  const grid = h('div', { class: 'groups' });
  const empty = h('div');

  const draw = () => {
    state.lib = { q: q.value, sort: sort.value, loader: loader.value };
    const needle = q.value.trim().toLowerCase();
    let list = state.instances.filter((i) => (!needle || i.name.toLowerCase().includes(needle)) && (loader.value === 'all' || i.loader === loader.value));
    if (sort.value === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort.value === 'created') list = [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    else list = [...list].sort((a, b) => (b.lastPlayed || b.createdAt || 0) - (a.lastPlayed || a.createdAt || 0));
    grid.replaceChildren(...groupedCards(list));
    empty.replaceChildren();
    if (!state.instances.length) {
      empty.append(h('div', { class: 'empty' }, cube(accentHue()), h('div', { style: 'margin:10px 0 14px' }, 'Пока нет ни одной сборки. Создайте первую или установите готовый модпак.'),
        h('div', { class: 'row', style: 'justify-content:center' },
          h('button', { class: 'btn primary', onclick: openCreateDialog }, icon('plus'), 'Новая сборка'),
          h('button', { class: 'btn', onclick: () => { state.discover.cat = 'modpack'; go({ name: 'discover' }); } }, icon('compass'), 'Найти модпак'))));
      empty.firstChild.firstChild.setAttribute('class', 'cube big');
    } else if (!list.length) empty.append(h('div', { class: 'empty' }, 'Ничего не найдено.'));
  };
  q.addEventListener('input', draw);
  sort.addEventListener('change', draw);
  loader.addEventListener('change', draw);

  root.append(
    h('div', { class: 'row between' }, h('h1', {}, 'Библиотека')),
    h('div', { class: 'toolbar' },
      searchBox(q, draw), sort, loader, h('div', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: () => openImportDialog() }, icon('download'), 'Импорт'),
      h('button', { class: 'btn primary', onclick: openCreateDialog }, icon('plus'), 'Новая сборка')),
    continueCard(),
    bedrockCard(),
    empty, grid);
  draw();
  return root;
}

/** Последняя запущенная сборка. */
function lastPlayedInst() {
  return state.instances.filter((i) => i.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0] || null;
}
function relTime(t) {
  const diff = (t - Date.now()) / 1000;
  const steps = [[60, 'second'], [3600, 'minute'], [86400, 'hour'], [604800, 'day'], [2629800, 'week'], [31557600, 'month'], [Infinity, 'year']];
  const div = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };
  try {
    const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' });
    for (const [lim, unit] of steps) if (Math.abs(diff) < lim) return rtf.format(Math.round(diff / div[unit]), unit);
  } catch {}
  return new Date(t).toLocaleString(loc());
}
/** Большая карточка «Продолжить игру» над библиотекой. */
function continueCard() {
  if (state.settings && state.settings.showResume === false) return null;
  const inst = lastPlayedInst();
  if (!inst || state.lib.q) return null;
  const busy = state.running.has(inst.id) || state.starting.has(inst.id);
  const hue = hashStr(inst.id || inst.name) % 360;
  const card = h('div', { class: 'resume', onclick: () => go({ name: 'instance', id: inst.id, tab: 'content' }) },
    h('div', { class: 'resume-art' }, tile(inst)),
    h('div', { class: 'resume-body' },
      h('div', { class: 'resume-kicker' }, 'Продолжить игру'),
      h('div', { class: 'resume-name' }, inst.name),
      h('div', { class: 'resume-meta' },
        h('span', {}, loaderLine(inst)),
        h('span', {}, relTime(inst.lastPlayed)),
        inst.playtimeMs > 0 ? h('span', {}, tr('Время в игре:') + ' ' + fmtPlaytime(inst.playtimeMs)) : null)),
    h('div', { class: 'resume-act' },
      h('button', {
        class: 'btn primary big' + (busy ? ' stopping' : ''),
        onclick: (e) => { e.stopPropagation(); busy ? quiet(call('launch:stop', inst.id)) : play(inst.id); },
      }, icon(busy ? 'stop' : 'play', 'fill'), busy ? 'Остановить' : 'Играть'),
      h('div', { class: 'hint' }, h('kbd', {}, 'Ctrl'), ' + ', h('kbd', {}, 'Enter'))));
  if (card.style) card.style.cssText = `--hue:${hue}`;
  return card;
}

// ---------- Bedrock ----------
/**
 * Карточка Minecraft: Bedrock Edition (только Windows): выбор версии (Release / Preview), скачивание прямо
 * в лаунчере (через Microsoft Store в фоне — лицензия проверяется на аккаунте Microsoft), запуск, аддоны и папка миров.
 */
function bedrockCard() {
  if (window.api.platform !== 'win32') return null;
  const b = state.bedrock;
  if (!b.checked && !b.loading) {
    b.loading = true;
    window.api.call('bedrock:detect').then((r) => { b.info = r; }).catch(() => { b.info = null; })
      .finally(() => { b.loading = false; b.checked = true; if (route().name === 'library') render(); });
  }
  if (!b.edition) {
    try { b.edition = localStorage.getItem('bedrockEdition') === 'preview' ? 'preview' : 'release'; } catch { b.edition = 'release'; }
  }
  const info = b.info || {};
  const ed = b.edition;
  const installed = ed === 'preview' ? info.preview : info.release;
  const play = async () => {
    try {
      await window.api.call('bedrock:launch', ed);
      toast(ed === 'preview' ? 'Запускаю Bedrock Preview' : 'Запускаю Minecraft Bedrock');
      if (state.settings.onLaunch === 'minimize') quiet(call('window:minimize'));
    } catch (e) { toast(e.message, true); }
  };
  const install = async () => {
    if (b.install) return;
    b.install = { edition: ed, percent: 0, stage: 'Подключаюсь к Microsoft Store…' };
    b.problem = null;
    render();
    try {
      const r = await window.api.call('bedrock:install', ed);
      if (r.ok) {
        toast(ed === 'preview' ? 'Bedrock Preview установлен' : 'Minecraft Bedrock установлен');
        b.info = await window.api.call('bedrock:detect', true);
      } else {
        b.problem = r.reason || 'failed';
      }
    } catch (e) { toast(e.message, true); }
    b.install = null;
    if (route().name === 'library') render();
  };
  const update = async () => {
    if (b.install) return;
    b.install = { edition: ed, percent: 0, stage: 'Подключаюсь к Microsoft Store…' };
    b.problem = null;
    render();
    try {
      const r = await window.api.call('bedrock:update', ed);
      if (r.ok) {
        toast(ed === 'preview' ? 'Bedrock Preview обновлён' : 'Minecraft Bedrock обновлён');
        b.update = null;
        b.info = await window.api.call('bedrock:detect', true);
      } else {
        b.problem = r.reason || 'failed';
      }
    } catch (e) { toast(e.message, true); }
    b.install = null;
    if (route().name === 'library') render();
  };
  const checkUpdate = async () => {
    if (b.checkingUpdate || b.install) return;
    b.checkingUpdate = true;
    render();
    try {
      const r = await window.api.call('bedrock:checkUpdate', ed);
      if (r && r.available) {
        b.update = { edition: ed, current: r.current, latest: r.latest };
        toast(`Доступно обновление Bedrock: ${r.latest}`);
      } else if (r && r.reason === 'nowinget') {
        toast('Для проверки нужен winget («Установщик приложений» Windows)', true);
      } else {
        b.update = null;
        toast('Установлена последняя версия Bedrock');
      }
    } catch (e) { toast(e.message, true); }
    b.checkingUpdate = false;
    if (route().name === 'library') render();
  };
  const addons = async () => {
    try {
      const r = await window.api.call('bedrock:addons', ed);
      if (!r) return;
      const lines = [];
      if (r.done.length) lines.push(`✓ Передано в игру: ${r.done.length}`);
      for (const x of r.skipped) lines.push(`✗ ${x.name}: ${x.reason}`);
      toast(lines.join('\n'), !r.done.length);
    } catch (e) { toast(e.message, true); }
  };
  const PROBLEMS = {
    license: 'Bedrock не куплен на аккаунте Microsoft, который вошёл в Microsoft Store. Купите игру или войдите в Store под аккаунтом с покупкой — потом нажмите «Скачать» ещё раз.',
    signin: 'Войдите в Microsoft Store под своим аккаунтом Microsoft, затем нажмите «Скачать» ещё раз.',
    nowinget: 'Для скачивания нужен «Установщик приложений» Windows (winget). Обновите Windows или установите «Установщик приложений».',
    failed: 'Не получилось скачать. Проверьте интернет и что вы вошли в Microsoft Store, затем попробуйте ещё раз.',
  };
  const ins = b.install;
  const seg = h('div', { class: 'seg small' }, ...[['release', 'Release'], ['preview', 'Preview']].map(([k, label]) =>
    h('button', { class: ed === k ? 'active' : '', disabled: !!ins, onclick: () => { b.edition = k; b.problem = null; try { localStorage.setItem('bedrockEdition', k); } catch {} render(); } }, label)));
  const updAvailable = installed && b.update && b.update.edition === ed ? b.update : null;
  const metaText = b.loading && !b.checked ? 'Проверяю…'
    : updAvailable ? `${tr('Установлен')} · ${installed} → ${updAvailable.latest}`
    : installed ? `${tr('Установлен')} · ${installed}`
    : 'Не установлен — скачается прямо здесь';
  const meta = ins
    ? h('div', { class: 'meta' }, h('span', { 'data-bedrock-stage': '' }, ins.stage), ' ', h('span', { 'data-bedrock-pct': '' }, ins.percent ? ins.percent + '%' : ''))
    : h('div', { class: 'meta' }, metaText);
  const bar = ins ? h('div', { class: 'bd-progress' }, h('div', { class: 'bd-fill', 'data-bedrock-bar': '', style: `width:${ins.percent || 0}%` })) : null;
  const problem = !ins && b.problem ? h('div', { class: 'hint warn' }, PROBLEMS[b.problem] || PROBLEMS.failed,
    b.problem === 'license' ? h('button', { class: 'btn small ghost', style: 'margin-left:8px', onclick: () => quiet(call('bedrock:store', ed)) }, icon('link'), 'Купить в Microsoft Store') : null) : null;
  return h('div', { class: 'item bedrock' },
    h('div', { class: 'bedrock-ic' }, cube(28)),
    h('div', { class: 'body' },
      h('div', { class: 'title' }, 'Minecraft: Bedrock Edition', ' ', seg),
      meta, bar, problem),
    installed ? h('button', { class: 'btn small ghost', title: 'Проверить обновление Bedrock', disabled: !!b.checkingUpdate || !!ins, onclick: checkUpdate }, icon('refresh'), b.checkingUpdate ? 'Проверяю…' : 'Обновления') : null,
    updAvailable ? h('button', { class: 'btn small primary', disabled: !!ins, onclick: update }, icon('download'), 'Обновить') : null,
    installed ? h('button', { class: 'btn small ghost', title: 'Добавить аддон, мир или пак (.mcpack, .mcaddon, .mcworld)', onclick: addons }, icon('filePlus'), 'Аддоны') : null,
    installed ? h('button', { class: 'iconbtn', title: 'Папка миров Bedrock', onclick: () => quiet(call('bedrock:openData', ed)) }, icon('folder')) : null,
    installed
      ? h('button', { class: 'btn small primary', onclick: play }, icon('play', 'fill'), 'Играть')
      : h('button', { class: 'btn small primary', disabled: !b.checked || !!ins, onclick: install }, icon('download'), ins ? 'Скачиваю…' : 'Скачать'));
}

/** Сборки по группам: именованные группы по алфавиту, «Без группы» в конце. Без групп — одна сетка. */
function groupedCards(list) {
  const named = [...new Set(list.map((i) => i.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (!named.length) return [h('div', { class: 'grid' }, ...list.map(instanceCard))];
  const sections = named.map((g) => [g, list.filter((i) => i.group === g)]);
  const rest = list.filter((i) => !i.group);
  if (rest.length) sections.push(['Без группы', rest]);
  return sections.map(([g, items]) => h('section', { class: 'grp' },
    h('h2', {}, g, ' ', h('span', { class: 'meta' }, String(items.length))),
    h('div', { class: 'grid' }, ...items.map(instanceCard))));
}

function instanceCard(inst) {
  const isRun = state.running.has(inst.id);
  const isStart = state.starting.has(inst.id);
  const busy = isRun || isStart;
  const btn = h('button', {
    class: 'play' + (busy ? ' stop on' : ''),
    title: busy ? 'Остановить' : 'Играть',
    onclick: (e) => { e.stopPropagation(); busy ? quiet(call('launch:stop', inst.id)) : play(inst.id); },
  }, icon(busy ? 'stop' : 'play', 'fill'));
  return h('div', { class: 'icard', onclick: () => go({ name: 'instance', id: inst.id, tab: 'content' }) },
    tile(inst, isRun ? h('span', { class: 'badge run' }, 'Запущена') : isStart ? h('span', { class: 'badge warn' }, 'Подготовка…') : null, btn),
    h('div', { class: 'iname', title: inst.name }, inst.name),
    h('div', { class: 'imeta' }, loaderLine(inst)));
}

async function play(id, opts) {
  if (!state.accounts.list.length) {
    toast('Добавьте аккаунт (раздел «Аккаунты») перед запуском', true);
    go({ name: 'accounts' });
    return;
  }
  state.logs[id] = [];
  state.starting.add(id);
  sfx('launch');
  render();
  await quiet(call('launch:start', id, opts || {}));
}

// ---------- выбор версии загрузчика из списка ----------
/** Выпадающий список версий загрузчика. getLoader/getMc — текущие значения из формы. '' — последняя стабильная. */
function loaderVersionPicker(getLoader, getMc, initial = '') {
  const sel = h('select', {}, h('option', { value: '' }, 'Последняя стабильная'));
  let want = initial || '';
  let seq = 0;
  const refresh = async () => {
    const loader = getLoader();
    const mc = getMc();
    const my = ++seq;
    if (!loader || loader === 'vanilla' || !mc) {
      sel.replaceChildren(h('option', { value: '' }, loader === 'vanilla' ? 'Не нужна для Vanilla' : 'Последняя стабильная'));
      sel.disabled = true;
      return;
    }
    sel.disabled = true;
    sel.replaceChildren(h('option', { value: '' }, 'Загрузка списка…'));
    try {
      const list = await window.api.call('loaders:versions', loader, mc);
      if (my !== seq) return;
      const opts = [h('option', { value: '' }, list.length ? 'Последняя стабильная' : 'Нет версий для этой версии игры')];
      for (const v of list) {
        const tags = [v.recommended ? tr('рекомендуемая') : '', v.latest ? tr('новейшая') : '', v.stable ? '' : tr('тестовая')].filter(Boolean);
        opts.push(h('option', { value: v.version }, v.version + (tags.length ? ` (${tags.join(', ')})` : '')));
      }
      if (want && !list.some((v) => v.version === want)) opts.push(h('option', { value: want }, want));
      sel.replaceChildren(...opts);
      sel.value = want;
      sel.disabled = false;
    } catch (e) {
      if (my !== seq) return;
      sel.replaceChildren(h('option', { value: '' }, 'Последняя стабильная'), ...(want ? [h('option', { value: want }, want)] : []));
      sel.value = want;
      sel.disabled = false;
    }
  };
  sel.addEventListener('change', () => { want = sel.value; });
  return { el: sel, refresh, clear() { want = ''; sel.value = ''; }, get value() { return sel.value; } };
}

// ---------- создание сборки ----------
function openCreateDialog() {
  const dlg = modal('460px');
  const name = h('input', { placeholder: 'Можно не заполнять — будет «Без названия»', maxlength: '48' });
  const loader = h('select', {}, ...Object.entries(LOADER_NAMES).map(([k, v]) =>
    h('option', { value: k }, k === 'forge' || k === 'neoforge' ? v + ' (экспериментально)' : v)));
  loader.value = (state.settings && state.settings.defaultLoader) || 'fabric';
  let snapsOn = false;
  const snaps = h('button', { class: 'switch', type: 'button', title: 'Показывать снапшоты' });
  const ver = h('select', {}, h('option', {}, 'Загрузка списка…'));
  const mem = h('input', { type: 'number', min: '1024', step: '512', value: String(state.settings.defaultMemoryMb || 4096) });
  const create = h('button', { class: 'btn primary', disabled: true }, 'Создать');
  // иконку можно собрать сразу; по умолчанию — случайная
  let iconPick = randomIconPick();
  const iconCanvas = h('canvas', { style: 'width:76px;height:76px' });
  const paintIcon = () => drawBlockIcon(iconCanvas, iconPick.block, iconPick.bg, 152);
  const iconBtn = h('button', { type: 'button', class: 'create-icon', title: 'Изменить иконку',
    onclick: () => openIconEditor(null, { initial: iconPick, onPick: (p) => { iconPick = p; paintIcon(); } }) }, iconCanvas,
    h('span', { class: 'create-icon-edit' }, icon('edit')));
  const reroll = h('button', { type: 'button', class: 'btn small ghost', title: 'Случайная иконка', onclick: () => { iconPick = randomIconPick(); paintIcon(); } }, icon('refresh'), 'Случайно');
  const loaderVer = loaderVersionPicker(() => loader.value, () => (state.versions ? ver.value : ''));
  loader.addEventListener('change', () => loaderVer.refresh());
  ver.addEventListener('change', () => loaderVer.refresh());

  const fillVersions = () => {
    if (!state.versions) return;
    const list = state.versions.filter((v) => v.type === 'release' || (snapsOn && v.type === 'snapshot'));
    ver.replaceChildren(...list.map((v) => h('option', { value: v.id }, v.id)));
    create.disabled = !list.length;
    loaderVer.refresh();
  };
  snaps.addEventListener('click', () => { snapsOn = !snapsOn; snaps.className = 'switch' + (snapsOn ? ' on' : ''); fillVersions(); });
  (async () => {
    try {
      state.versions = state.versions || (await window.api.call('versions:list'));
      fillVersions();
    } catch (e) {
      ver.replaceChildren(h('option', {}, 'Не удалось загрузить: ' + e.message));
    }
  })();

  create.addEventListener('click', async () => {
    create.disabled = true;
    try {
      const inst = await call('instances:create', { name: name.value, mcVersion: ver.value, loader: loader.value, loaderVersion: loaderVer.value, memoryMb: Number(mem.value) });
      try { await window.api.call('instances:setIconPng', inst.id, iconPickPng(iconPick)); } catch {}
      dlg.close();
      await refreshInstances();
      state.contentType = 'mod';
      go({ name: 'instance', id: inst.id, tab: loader.value === 'vanilla' ? 'console' : 'content' });
    } catch {
      create.disabled = false;
    }
  });

  dlg.append(
    h('h1', {}, 'Новая сборка'),
    h('div', { class: 'create-head' },
      h('div', { class: 'create-icon-col' }, iconBtn, reroll),
      h('div', { class: 'field grow', style: 'margin:0' }, h('label', { style: 'margin-top:0' }, 'Название'), name,
        h('div', { class: 'meta', style: 'margin-top:6px' }, 'Нажмите на иконку, чтобы собрать свою.'))),
    h('div', { class: 'field' }, h('label', {}, 'Загрузчик модов'), loader),
    h('div', { class: 'field' }, h('label', {}, 'Версия загрузчика'), loaderVer.el),
    h('div', { class: 'field' }, h('label', {}, 'Версия Minecraft'), ver,
      h('div', { class: 'row', style: 'margin-top:8px' }, snaps, h('span', { class: 'meta' }, 'показывать снапшоты'))),
    h('div', { class: 'field' }, h('label', {}, 'Память, МБ'), mem),
    h('div', { class: 'row', style: 'margin-top:18px;justify-content:flex-end' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Отмена'), create));
  showModal(dlg);
  paintIcon();
  name.focus();
}

// ---------- импорт из других лаунчеров ----------
const IMPORT_KIND = { prism: 'Prism Launcher', curseforge: 'CurseForge', modrinth: 'Modrinth App', atlauncher: 'ATLauncher', gdlauncher: 'GDLauncher', official: 'Minecraft Launcher', folder: 'Папка' };

function importStats(st) {
  const parts = [];
  if (st.mods) parts.push(`модов: ${st.mods}`);
  if (st.saves) parts.push(`миров: ${st.saves}`);
  if (st.resourcepacks) parts.push(`ресурспаков: ${st.resourcepacks}`);
  if (st.shaderpacks) parts.push(`шейдеров: ${st.shaderpacks}`);
  return parts.join(' · ') || 'пустая';
}

function openImportDialog() {
  const dlg = modal('640px');
  const body = h('div', { style: 'max-height:60vh;overflow:auto' });
  dlg.append(h('h1', {}, 'Импорт'), h('p', { class: 'sub' }, 'Откуда перенести сборки? Лаунчер сам найдёт их на компьютере и скопирует моды, конфиги, миры, ресурспаки и настройки — можно все сразу.'), body, closeRow(dlg));
  showModal(dlg);
  let scanned = null;

  const card = (title, sub, ic, onclick, disabled) =>
    h('button', { class: 'srccard', disabled: !!disabled, onclick }, icon(ic), h('div', { class: 'body' }, h('div', { class: 'title' }, title), h('div', { class: 'meta' }, sub)));

  const home = () => {
    body.replaceChildren();
    const grid = h('div', { class: 'srcgrid' });
    if (!scanned) grid.append(h('div', { class: 'empty' }, 'Ищу сборки других лаунчеров…'));
    else {
      for (const s of scanned) {
        const n = s.found.length;
        grid.append(card(s.name, n ? `найдено: ${n}${s.found.some((d) => d.imported) ? `, импортировано: ${s.found.filter((d) => d.imported).length}` : ''}` : 'не найдено', 'box', () => list(s), !n));
      }
    }
    grid.append(
      card('Файл модпака', '.mrpack (Modrinth) или .zip (CurseForge) — моды скачаются', 'download', () => { dlg.close(); importModpack(); }),
      card('Выбрать папку вручную', 'папка сборки любого лаунчера или .minecraft', 'folder', async () => {
        try {
          const d = await window.api.call('import:pickFolder');
          if (!d) return;
          if (!d.mcVersion) return confirmImport(d, home);
          const res = await quick(d);
          await finish([d.name], [], res.instance.id);
        } catch (e) {
          hideStatus();
          toast(e.message, true);
        }
      }));
    body.append(grid);
  };

  // Импорт без подтверждения: берём то, что определилось автоматически.
  const quick = async (d, opts = {}) => {
    const res = await window.api.call('import:instance', d.path, { name: d.name, mcVersion: d.mcVersion, loader: d.loader, loaderVersion: d.loaderVersion || '', ...opts });
    d.imported = true;
    return res;
  };
  const finish = async (ok, bad, lastId) => {
    hideStatus();
    await refreshInstances();
    if (ok.length) toast(`✓ Импортировано сборок: ${ok.length}${ok.length <= 3 ? ' (' + ok.join(', ') + ')' : ''}. Игра и загрузчик скачаются при первом запуске.`);
    for (const b of bad) toast(b, true);
    if (ok.length === 1 && lastId) {
      dlg.close();
      state.contentType = 'mod';
      go({ name: 'instance', id: lastId, tab: 'content' });
    } else render();
  };

  const list = (s) => {
    const todo = s.found.filter((d) => !d.imported);
    const all = h('button', { class: 'btn small primary', disabled: !todo.length }, icon('download'), todo.length ? `Импортировать все (${todo.length})` : 'Всё уже импортировано');
    all.addEventListener('click', async () => {
      all.disabled = true;
      const ok = [], bad = [];
      for (const [i, d] of todo.entries()) {
        all.textContent = tr(`Импорт ${i + 1} из ${todo.length}…`);
        if (!d.mcVersion) { bad.push(`${d.name}: ${tr('версия Minecraft не определена')} — ✎`); continue; }
        try { await quick(d); ok.push(d.name); } catch (e) { bad.push(`${d.name}: ${tr(e.message)}`); }
      }
      await finish(ok, bad);
      if (dlg.open) list(s);
    });
    body.replaceChildren(
      h('div', { class: 'row', style: 'margin-bottom:10px' }, h('button', { class: 'btn small', onclick: home }, '← ', 'Назад'), h('h2', { style: 'margin:0' }, s.name), h('div', { class: 'spacer' }), all),
      ...s.found.map((d) => {
        const one = h('button', { class: 'btn small primary', disabled: !!d.imported }, d.imported ? 'Уже импортирована' : 'Импортировать');
        one.addEventListener('click', async () => {
          if (!d.mcVersion) return confirmImport(d, () => list(s)); // без версии не обойтись — спрашиваем
          one.disabled = true;
          one.textContent = tr('Импорт…');
          try {
            const res = await quick(d);
            await finish([d.name], [], res.instance.id);
          } catch (e) {
            hideStatus();
            toast(e.message, true);
            one.disabled = false;
            one.textContent = tr('Импортировать');
          }
        });
        return h('div', { class: 'item' },
          h('div', { class: 'body' },
            h('div', { class: 'title' }, d.name),
            h('div', { class: 'meta' }, `${LOADER_NAMES[d.loader]}${d.loaderVersion ? ' ' + d.loaderVersion : ''} ${d.mcVersion || tr('— версия не определена')} · ${importStats(d.stats)}`)),
          h('button', { class: 'iconbtn', title: 'Изменить версию или название перед импортом', onclick: () => confirmImport(d, () => list(s)) }, '✎'),
          one);
      }));
  };

  const confirmImport = (d, back) => {
    const name = h('input', { value: d.name, maxlength: '48' });
    const ver = h('select', {}, h('option', { value: d.mcVersion || '' }, d.mcVersion || 'Загрузка списка…'));
    const loader = h('select', {}, ...Object.entries(LOADER_NAMES).map(([k, v]) => h('option', { value: k }, v)));
    loader.value = d.loader;
    const lv = loaderVersionPicker(() => loader.value, () => ver.value, d.loaderVersion || '');
    loader.addEventListener('change', () => lv.refresh());
    ver.addEventListener('change', () => lv.refresh());
    lv.refresh();
    const go_ = h('button', { class: 'btn primary' }, icon('download'), 'Импортировать');
    (async () => {
      try {
        state.versions = state.versions || (await window.api.call('versions:list'));
        const ids = state.versions.filter((v) => v.type === 'release' || v.id === d.mcVersion).map((v) => v.id);
        if (d.mcVersion && !ids.includes(d.mcVersion)) ids.unshift(d.mcVersion);
        ver.replaceChildren(...(d.mcVersion ? [] : [h('option', { value: '' }, '— выберите версию —')]), ...ids.map((id) => h('option', { value: id }, id)));
        ver.value = d.mcVersion || '';
        lv.refresh();
      } catch {}
    })();
    go_.addEventListener('click', async () => {
      if (!ver.value) return toast('Выберите версию Minecraft', true);
      go_.disabled = true;
      try {
        const res = await window.api.call('import:instance', d.path, { name: name.value, mcVersion: ver.value, loader: loader.value, loaderVersion: loader.value === 'vanilla' ? '' : lv.value });
        hideStatus();
        dlg.close();
        await refreshInstances();
        toast(`✓ «${res.instance.name}» импортирована (${importStats(res.stats)}). Игра и загрузчик скачаются при первом запуске.`);
        state.contentType = 'mod';
        go({ name: 'instance', id: res.instance.id, tab: 'content' });
      } catch (e) {
        hideStatus();
        toast(e.message, true);
        go_.disabled = false;
      }
    });
    body.replaceChildren(
      h('div', { class: 'row', style: 'margin-bottom:10px' }, h('button', { class: 'btn small', onclick: back }, '← Назад'), h('h2', { style: 'margin:0' }, d.name)),
      h('p', { class: 'hint' }, `${IMPORT_KIND[d.kind] || ''} · ${importStats(d.stats)}. Проверьте версию и загрузчик — они определены автоматически.`),
      h('div', { class: 'field' }, h('label', {}, 'Название'), name),
      h('div', { class: 'field' }, h('label', {}, 'Версия Minecraft'), ver),
      h('div', { class: 'field' }, h('label', {}, 'Загрузчик'), loader),
      h('div', { class: 'field' }, h('label', {}, 'Версия загрузчика'), lv.el),
      h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, go_));
  };

  home();
  window.api.call('import:scan').then((r) => { scanned = r; if (dlg.open && body.querySelector('.srcgrid')) home(); }).catch((e) => { scanned = []; toast(e.message, true); home(); });
}

// ---------- модпаки ----------
async function importModpack(paths) {
  let res;
  try {
    res = Array.isArray(paths) ? await window.api.call('modpacks:importPaths', paths) : await window.api.call('modpacks:importFile');
  } catch (e) {
    toast(e.message, true);
    hideStatus();
    return;
  }
  hideStatus();
  if (!res || (Array.isArray(res) && !res.length)) return;
  await refreshInstances();
  const list = Array.isArray(res) ? res : [{ name: '', result: res }];
  if (list.length === 1) {
    if (list[0].error) toast(list[0].error, true);
    else showModpackResult(list[0].result);
  } else {
    const okN = list.filter((r) => !r.error).length;
    const bad = list.filter((r) => r.error);
    toast(`Импортировано сборок: ${okN} из ${list.length}`, bad.length > 0 && okN === 0);
    for (const b of bad) toast(`${b.name}: ${b.error}`, true);
  }
  render();
}

// перетаскивание файлов модпаков в окно
function bindDrop() {
  const veil = h('div', { id: 'dropveil', hidden: true }, h('div', { class: 'dropbox' }, icon('download'), 'Отпустите файлы для импорта (.mrpack, .zip или скин .png)'));
  document.body.append(veil);
  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; veil.hidden = false; } });
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; veil.hidden = true; } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    veil.hidden = true;
    const all = Array.from(e.dataTransfer.files).map((f) => window.api.pathFor(f)).filter(Boolean);
    const mc = all.filter((p) => /\.(mcpack|mcaddon|mcworld|mctemplate)$/i.test(p));
    if (mc.length) {
      if (window.api.platform !== 'win32') return void toast('Bedrock Edition есть только на Windows.', true);
      return void quiet(importBedrockFiles(mc.slice(0, 50)));
    }
    const r0 = route();
    const instOpen = r0.name === 'instance' && r0.tab === 'content' && getInst(r0.id);
    const ct = state.contentType;
    if (instOpen && ct !== 'modpack') {
      const okExt = ct === 'mod' ? /\.jar$/i : /\.zip$/i;
      const content = all.filter((p) => okExt.test(p) || (ct === 'shader' && !/\.[a-z0-9]{2,6}$/i.test(p)));
      if (content.length && !all.some((p) => /\.mrpack$/i.test(p))) return void quiet(addFiles(getInst(r0.id), ct, false, content.slice(0, 200)));
    }
    const pngs = all.filter((p) => /\.png$/i.test(p));
    const packs = all.filter((p) => /\.(mrpack|zip)$/i.test(p));
    if (route().name === 'skins' && pngs.length) return void quiet(importSkins(pngs.slice(0, 50)));
    if (!packs.length) return toast(route().name === 'skins' ? 'Нужны PNG-файлы скинов' : 'Нужны файлы .mrpack или .zip', true);
    quiet(importModpack(packs.slice(0, 20)));
  });
}

function showModpackResult(res) {
  const dlg = modal('560px');
  const extra = [];
  if (res.manual) {
    dlg.append(
      h('h1', {}, 'Скачайте вручную'),
      h('p', { class: 'sub' }, 'Автор модпака запретил скачивание сторонними программами. Скачайте файл на сайте, затем импортируйте его кнопкой «Импорт».'),
      h('button', { class: 'btn primary', onclick: () => openLink(res.url) }, 'Открыть страницу'));
  } else {
    const inst = res.instance;
    dlg.append(h('h1', {}, 'Сборка создана'), h('p', { class: 'sub' }, `«${inst.name}» — Minecraft ${inst.mcVersion}, ${LOADER_NAMES[inst.loader]}`));
    if (res.skipped && res.skipped.length) {
      dlg.append(
        h('h2', {}, `Не скачано файлов: ${res.skipped.length}`),
        h('p', { class: 'hint' }, 'Скачайте их на сайте и добавьте кнопкой «Добавить файлы» на странице сборки:'),
        h('div', { style: 'max-height:36vh;overflow:auto;margin-top:8px' },
          ...res.skipped.map((s) =>
            h('div', { class: 'item' },
              h('div', { class: 'body' }, h('div', { class: 'title' }, s.title), h('div', { class: 'meta' }, s.reason)),
              s.url ? h('button', { class: 'btn small', onclick: () => openLink(s.url) }, 'Сайт') : null))));
    }
    extra.push(h('button', { class: 'btn primary', onclick: () => { dlg.close(); state.contentType = 'mod'; go({ name: 'instance', id: inst.id, tab: 'content' }); } }, 'Открыть сборку'));
  }
  dlg.append(closeRow(dlg, ...extra));
  showModal(dlg);
}

// ---------- страница сборки ----------
function renderInstance(inst, r) {
  const isRun = state.running.has(inst.id);
  const isStart = state.starting.has(inst.id);
  const busy = isRun || isStart;
  const tab = (key, label, ic) =>
    h('button', { class: 'pill' + (r.tab === key ? ' active' : ''), onclick: () => { r.tab = key; render(); } }, icon(ic), label);

  const root = h('div');
  root.append(
    h('div', { class: 'hero' },
      tile(inst),
      h('div', { class: 'grow' },
        h('h1', {}, inst.name),
        h('div', { class: 'sub', style: 'margin:0' }, loaderLine(inst)),
        h('div', { class: 'meta', style: 'margin-top:4px' },
          inst.lastPlayed ? 'Последний запуск: ' + new Date(inst.lastPlayed).toLocaleString(loc()) : 'Ещё не запускалась',
          inst.playtimeMs > 0 ? ` · ${tr('Время в игре:')} ${fmtPlaytime(inst.playtimeMs)}` : '')),
      h('div', { class: 'row' },
        busy
          ? h('button', { class: 'btn', onclick: () => quiet(call('launch:stop', inst.id)) }, icon('stop', 'fill'), 'Остановить')
          : h('button', { class: 'btn primary', onclick: () => { r.tab = 'console'; play(inst.id); } }, icon('play', 'fill'), 'Играть'),
        h('button', { class: 'btn', disabled: busy, title: 'Установить моды, повышающие FPS и снижающие нагрузку', onclick: () => optimizeInstance(inst) }, icon('bolt'), 'Оптимизировать'),
        h('button', { class: 'btn', onclick: () => quiet(call('instances:openFolder', inst.id)) }, icon('folder'), 'Папка'),
        h('button', { class: 'btn', disabled: busy, title: 'Сохранить сборку как модпак .mrpack', onclick: () => openExportDialog(inst) }, icon('upload'), 'Экспорт'),
        h('button', { class: 'btn', disabled: busy, onclick: async () => {
          try {
            const copy = await window.api.call('instances:duplicate', inst.id);
            await refreshInstances();
            toast('Сборка дублирована');
            go({ name: 'instance', id: copy.id, tab: 'content' });
          } catch (e) { toast(e.message, true); }
        } }, 'Дублировать'),
        h('button', { class: 'btn', title: 'Отправить сборку другу без кода', onclick: () => openShareToFriendDialog(inst) }, icon('users'), 'Поделиться с другом'),
        h('button', { class: 'btn danger', disabled: busy, onclick: () => deleteInstance(inst) }, icon('trash'), 'Удалить'))),
    h('div', { class: 'tabs' }, tab('content', 'Содержимое', 'puzzle'), tab('console', 'Журнал', 'terminal'), tab('settings', 'Настройки', 'sliders')));

  const body = h('div', { id: 'tab-body' });
  root.append(body);
  if (r.tab === 'console') renderConsoleTab(body, inst);
  else if (r.tab === 'settings') renderInstSettings(body, inst);
  else renderContentTab(body, inst);
  return root;
}

// ---------- экспорт сборки в .mrpack ----------
function openExportDialog(inst) {
  const dlg = modal('480px');
  const name = h('input', { value: inst.name, maxlength: '64' });
  const version = h('input', { value: (inst.modpack && inst.modpack.version) || '1.0.0', maxlength: '32' });
  const parts = [
    ['config', 'Настройки модов (config)', true],
    ['resourcepacks', 'Ресурспаки', true],
    ['shaderpacks', 'Шейдеры', true],
    ['options', 'Настройки игры (options.txt)', false],
    ['kubejs', 'Скрипты KubeJS', true],
    ['defaultconfigs', 'Настройки по умолчанию (defaultconfigs)', true],
  ];
  const checks = parts.map(([key, label, on]) => {
    const c = h('input', { type: 'checkbox' });
    c.checked = on;
    return [key, c, h('label', { class: 'check' }, c, ' ', label)];
  });
  const dis = h('input', { type: 'checkbox' });
  const go_ = h('button', { class: 'btn primary' }, icon('upload'), 'Экспортировать');
  go_.addEventListener('click', async () => {
    go_.disabled = true;
    try {
      const res = await window.api.call('modpacks:export', inst.id, {
        name: name.value, version: version.value, disabled: dis.checked,
        include: checks.filter(([, c]) => c.checked).map(([k]) => k),
      });
      hideStatus();
      if (!res) { go_.disabled = false; return; }
      dlg.close();
      toast(`✓ Модпак сохранён: ${res.linked} файлов по ссылкам Modrinth, ${res.included} внутри архива`);
    } catch (e) {
      hideStatus();
      toast(e.message, true);
      go_.disabled = false;
    }
  });
  dlg.append(
    h('h1', {}, 'Экспорт в .mrpack'),
    h('p', { class: 'sub' }, 'Моды с Modrinth попадут в модпак ссылками, остальные файлы — внутрь архива. Миры не экспортируются.'),
    h('div', { class: 'field' }, h('label', {}, 'Название модпака'), name),
    h('div', { class: 'field' }, h('label', {}, 'Версия модпака'), version),
    h('div', { class: 'field' }, h('label', {}, 'Что добавить'), ...checks.map(([, , l]) => l),
      h('label', { class: 'check' }, dis, ' ', 'Выключенные моды тоже')),
    h('div', { class: 'row end', style: 'margin-top:16px' }, h('button', { class: 'btn ghost', onclick: () => dlg.close() }, 'Отмена'), go_));
}

// ---------- обновление модпака ----------
function modpackPanel(inst) {
  const mp = inst.modpack;
  if (!mp) return null;
  const status = h('div', { class: 'meta' }, mp.source ? '' : 'Источник неизвестен — обновить можно из нового файла модпака.');
  const upd = h('button', { class: 'btn primary small', hidden: true }, icon('download'), 'Обновить');
  const check = h('button', { class: 'btn small', disabled: !mp.source }, icon('refresh'), 'Проверить обновление');
  // Выбор версии только запоминается — применяется кнопкой «Сохранить» в настройках сборки
  let pending = null;
  const choose = (p, label, detail) => {
    pending = p;
    status.textContent = tr(label) + (detail ? ' ' + detail : '') + '. ' + tr('Нажмите «Сохранить», чтобы применить.');
    upd.hidden = true;
  };
  const runUpdate = async (fromFile, fileId) => {
    const warn = fileId
      ? 'Переключить модпак на выбранную версию? Миры, скриншоты, ваши моды и options.txt останутся. Файлы старой версии модпака, которых нет в выбранной, будут убраны.'
      : 'Обновить модпак? Миры, скриншоты, ваши моды и options.txt останутся. Файлы старой версии модпака, которых нет в новой, будут убраны.';
    if (!(await ask(warn, { ok: fileId ? 'Переключить' : 'Обновить', title: fileId ? 'Смена версии модпака' : 'Обновление модпака' }))) return;
    try {
      const r = await window.api.call(fromFile ? 'modpacks:updateFromFile' : 'modpacks:update', inst.id, fileId ? { fileId } : undefined);
      hideStatus();
      if (!r) return;
      if (r.manual) return void showModpackResult({ manual: true, url: r.url });
      if (r.upToDate) return void toast('У вас последняя версия модпака');
      await refreshInstances();
      invalidateContentCache(inst.id);
      toast(r.version ? `✓ Модпак обновлён до ${r.version}: ${r.added} файлов, убрано старых: ${r.removed}` : `✓ Модпак обновлён: ${r.added} файлов, убрано старых: ${r.removed}`);
      if (r.skipped && r.skipped.length) toast(`Не скачано файлов: ${r.skipped.length}`, true);
      render();
    } catch (e) {
      hideStatus();
      toast(e.message, true);
    }
  };
  const pickPackVersion = async () => {
    const dlg = modal('560px');
    const body = h('div', { class: 'empty' }, 'Загружаю список версий…');
    dlg.append(h('h1', {}, `${mp.name || inst.name} — версии`), body, closeRow(dlg));
    showModal(dlg);
    try {
      const list = await window.api.call('modpacks:versions', { source: mp.source, id: mp.id });
      if (!list || !list.length) return body.replaceWith(h('div', { class: 'empty' }, 'Подходящих версий не найдено.'));
      const box = h('div', { class: 'list' });
      for (const v of list) {
        const isCurrent = mp.fileId && String(v.fileId) === String(mp.fileId);
        box.append(h('div', { class: 'item' },
          h('div', { class: 'body' },
            h('div', { class: 'title' }, v.name, ' ', h('span', { class: 'badge' }, v.versionType)),
            h('div', { class: 'meta' }, [v.date ? new Date(v.date).toLocaleDateString(loc()) : null, v.mc ? 'MC ' + v.mc : null, isCurrent ? tr('Текущая') : null].filter(Boolean).join(' · '))),
          h('button', {
            class: 'btn small' + (isCurrent ? '' : ' primary'),
            disabled: !!isCurrent,
            onclick: () => { dlg.close(); choose({ fileId: v.fileId }, 'Выбрана версия:', v.name); },
          }, isCurrent ? 'Установлено' : 'Выбрать')));
      }
      body.replaceWith(box);
    } catch (e) {
      body.replaceWith(h('div', { class: 'empty' }, e.message));
    }
  };
  upd.addEventListener('click', () => choose({ latest: true }, 'Выбрано обновление до новой версии'));
  const pickFile = async () => {
    try {
      const name = await window.api.call('modpacks:pickUpdateFile', inst.id);
      if (name) choose({ fromFile: true }, 'Выбран файл:', name);
    } catch (e) { toast(e.message, true); }
  };
  check.addEventListener('click', async () => {
    check.disabled = true;
    status.textContent = tr('Проверяю…');
    try {
      const r = await window.api.call('modpacks:checkUpdate', inst.id);
      if (r.available) { status.textContent = tr(`Есть новая версия: ${r.latest || ''}`.trim()); upd.hidden = false; }
      else status.textContent = tr('У вас последняя версия модпака');
    } catch (e) { status.textContent = tr(e.message); }
    check.disabled = false;
  });
  const el = h('div', { class: 'field' }, h('label', {}, 'Модпак'),
    h('div', { class: 'meta' }, `${mp.name || inst.name}${mp.version ? ' · ' + mp.version : ''}${mp.source ? ' · ' + SOURCE_NAMES[mp.source] : ''}`),
    h('div', { class: 'row', style: 'margin-top:8px; gap:8px; flex-wrap:wrap' }, check, upd,
      mp.source && mp.id ? h('button', { class: 'btn small', onclick: pickPackVersion }, 'Выбрать версию') : null,
      h('button', { class: 'btn small ghost', onclick: pickFile }, icon('filePlus'), 'Обновить из файла')),
    status);
  el.hasPending = () => !!pending;
  el.applyPending = async () => {
    if (!pending) return;
    const p = pending;
    pending = null;
    await runUpdate(!!p.fromFile, p.fileId);
  };
  return el;
}

async function deleteInstance(inst) {
  if (!(await ask(`Удалить сборку «${inst.name}» вместе с модами и мирами? Это нельзя отменить.`, { ok: 'Удалить', danger: true, title: 'Удалить сборку?' }))) return;
  await quiet(call('instances:delete', inst.id));
  await refreshInstances();
  nav.stack = [{ name: 'library' }];
  nav.i = 0;
  render();
}

const needsLoader = (inst, type = state.contentType) => type === 'mod' && inst.loader === 'vanilla';
const VANILLA_NOTE = 'В сборке Vanilla моды не работают. Создайте сборку с Fabric, Quilt, Forge или NeoForge — или переключитесь на ресурспаки.';

function typeSeg(onChange) {
  return h('div', { class: 'seg' }, ...Object.entries(TYPE_NAMES).map(([k, v]) =>
    h('button', {
      class: state.contentType === k ? 'active' : '',
      onclick: () => {
        if (state.contentType === k) return;
        state.contentType = k;
        state.updates = null;
        state.filter = '';
        onChange();
      },
    }, v)));
}

// ---------- содержимое сборки ----------
function renderContentTab(body, inst) {
  const type = state.contentType;
  const filter = h('input', { placeholder: 'Фильтр по названию', value: state.filter });
  filter.addEventListener('input', () => { state.filter = filter.value; drawInstalled(); });
  const noLoader = needsLoader(inst);
  const sortSel = h('select', { title: 'Сортировка' },
    h('option', { value: 'name' }, 'По названию'),
    h('option', { value: 'newest' }, 'Сначала новые'),
    h('option', { value: 'oldest' }, 'Сначала старые'),
    h('option', { value: 'size' }, 'По размеру'));
  sortSel.value = state.modSort;
  sortSel.addEventListener('change', () => { state.modSort = sortSel.value; drawInstalled(); });

  const stateSel = h('select', { title: 'Фильтр' },
    h('option', { value: 'all' }, 'Все'),
    h('option', { value: 'on' }, 'Включённые'),
    h('option', { value: 'off' }, 'Выключенные'));
  stateSel.value = state.modState || 'all';
  stateSel.addEventListener('change', () => { state.modState = stateSel.value; drawInstalled(); });

  body.append(
    h('div', { class: 'toolbar' },
      typeSeg(render),
      noLoader ? null : searchBox(filter, () => { state.filter = ''; drawInstalled(); }),
      noLoader ? null : sortSel,
      noLoader ? null : stateSel,
      noLoader ? null : h('span', { id: 'content-stats', class: 'meta' }),
      h('div', { class: 'spacer' }),
      type !== 'mod' ? null : h('button', { class: 'btn', title: 'Установить моды, повышающие FPS и снижающие нагрузку', onclick: () => optimizeInstance(inst) }, icon('bolt'), 'Оптимизировать'),
      noLoader ? null : h('button', { class: 'btn', onclick: () => checkUpdates(inst.id) }, icon('refresh'), 'Проверить обновления'),
      noLoader ? null : h('button', { class: 'btn', onclick: () => addFiles(inst, type) }, icon('filePlus'), 'Добавить файлы'),
      noLoader || type !== 'shader' ? null : h('button', { class: 'btn', title: 'Шейдер, распакованный в папку', onclick: () => addFiles(inst, type, true) }, icon('folder'), 'Добавить папку'),
      noLoader ? null : h('button', { class: 'btn primary', onclick: () => { state.discover.cat = type; state.discover.instId = inst.id; state.discover.items = []; state.discover.query = ''; go({ name: 'discover' }); } }, icon('compass'), 'Найти ещё')));
  if (noLoader) return body.append(h('div', { class: 'empty' }, VANILLA_NOTE));
  body.append(h('div', { id: 'updates-box' }), h('div', { id: 'dupes-box' }), h('div', { id: 'installed-list' }));
  renderUpdatesBox();

  const cacheKey = inst.id + ':' + type;
  state.contentCache = state.contentCache || Object.create(null);
  let items = Array.isArray(state.contentCache[cacheKey]) ? state.contentCache[cacheKey] : null;
  let dateFmt = null;
  try { dateFmt = new Intl.DateTimeFormat(loc()); } catch {}
  const fmtDate = (ts) => (dateFmt ? dateFmt.format(ts) : new Date(ts).toLocaleDateString(loc()));

  function drawInstalled() {
    const box = (body && body.querySelector && body.querySelector('#installed-list')) || $('#installed-list');
    if (!box || items == null) return;
    const statsEl = (body && body.querySelector && body.querySelector('#content-stats')) || $('#content-stats');
    if (statsEl) {
      const offCount = items.filter((m) => !m.enabled).length;
      statsEl.textContent = items.length ? (offCount ? `${items.length} (${tr('выкл')}: ${offCount})` : String(items.length)) : '';
    }
    const needle = state.filter.trim().toLowerCase();
    const stFilter = state.modState || 'all';
    const shown = items.filter((m) => {
      if (stFilter === 'on' && !m.enabled) return false;
      if (stFilter === 'off' && m.enabled) return false;
      return !needle || m.title.toLowerCase().includes(needle) || m.fileName.toLowerCase().includes(needle);
    });
    const by = state.modSort;
    if (by === 'newest') shown.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    else if (by === 'oldest') shown.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
    else if (by === 'size') shown.sort((a, b) => b.size - a.size);
    // по названию — порядок уже задан основным процессом
    if (!items.length) return box.replaceChildren(h('div', { class: 'empty' }, `Здесь пока пусто. Нажмите «Найти ещё» — раздел «${TYPE_NAMES[type]}» — или «Добавить файлы», если файл скачан вручную.`));
    if (!shown.length) return box.replaceChildren(h('div', { class: 'empty' }, 'Ничего не найдено.'));
    const mbLabel = ' ' + tr('МБ');
    const folderLabel = tr('папка');
    const manualLabel = tr('добавлен вручную');
    const depLabel = tr('зависимость');
    box.replaceChildren(...shown.map((m) =>
      h('div', { class: 'item' + (m.enabled ? '' : ' off') },
        itemIcon(m),
        h('div', { class: 'body' },
          h('div', { class: 'title' }, m.title),
          h('div', { class: 'meta' }, [m.folder ? folderLabel : null, m.version, m.source ? SOURCE_NAMES[m.source] : manualLabel, m.dep ? depLabel : null, (m.size / 1048576).toFixed(1) + mbLabel, m.mtime ? tr('добавлен ' + fmtDate(m.mtime)) : null].filter(Boolean).join(' · '))),
        h('button', {
          class: 'switch' + (m.enabled ? ' on' : ''),
          title: m.enabled ? 'Выключить' : 'Включить',
          onclick: async () => {
            const next = !m.enabled;
            m.enabled = next;
            drawInstalled();
            try {
              await window.api.call('mods:toggle', inst.id, m.fileName, next, type);
            } catch (e) {
              m.enabled = !next;
              drawInstalled();
              toast(e.message, true);
            }
          },
        }),
        h('button', {
          class: 'iconbtn',
          title: 'Удалить',
          onclick: async () => {
            if (await ask(`Удалить «${m.title}»?`, { ok: 'Удалить', danger: true })) {
              await quiet(call('mods:remove', inst.id, m.fileName, type));
              items = items.filter((x) => x.fileName !== m.fileName);
              state.contentCache[cacheKey] = items;
              drawInstalled();
            }
          },
        }, icon('trash')))));
  }
  // Мгновенно рисуем из кэша при повторном открытии сборки, не дожидаясь IPC
  if (items) drawInstalled();
  const listSig = (arr) => (arr || []).map((m) => `${m.fileName}:${m.enabled ? 1 : 0}:${m.source || ''}:${m.version || ''}:${m.icon || ''}:${m.title}:${m.mtime}`).join('|');

  (async () => {
    const prevSig = items ? listSig(items) : null;
    try {
      const fresh = await window.api.call('mods:list', inst.id, type);
      items = fresh;
      state.contentCache[cacheKey] = fresh;
    } catch (e) {
      const box = $('#installed-list');
      if (box && !items) box.replaceChildren(h('div', { class: 'empty' }, e.message));
      return;
    }
    const r = route();
    if (r.name !== 'instance' || r.id !== inst.id || r.tab !== 'content' || state.contentType !== type) return;
    if (prevSig === null || listSig(items) !== prevSig) drawInstalled();
    // Фоновая догрузка иконок, идентификация и поиск дубликатов — после первого кадра, чтобы сборка открывалась мгновенно.
    state.identified = state.identified || new Set();
    if (state.identified.has(cacheKey)) return;
    state.identified.add(cacheKey);
    const refresh = async () => {
      items = await window.api.call('mods:list', inst.id, type);
      state.contentCache[cacheKey] = items;
      const r2 = route();
      if (r2.name === 'instance' && r2.id === inst.id && state.contentType === type) drawInstalled();
    };
    setTimeout(async () => {
      const rCheck = route();
      if (rCheck.name !== 'instance' || rCheck.id !== inst.id || state.contentType !== type) return;
      try {
        if (items.some((m) => m.source && !m.iconKnown)) {
          const n = await window.api.call('mods:icons', inst.id, type);
          if (n) await refresh();
        }
        if (items.some((m) => !m.source)) {
          const res = await window.api.call('mods:identify', inst.id, type);
          if (res && res.identified) {
            await refresh();
            if (items.some((m) => m.source && !m.iconKnown) && await window.api.call('mods:icons', inst.id, type)) await refresh();
          }
        }
      } catch { /* без сети — останется как есть */ }
      if (type !== 'modpack') quiet(showDuplicates(inst, type));
    }, 60);
  })();
}

/** Плашка «найдены дубликаты» над списком: один мод лежит несколько раз. */
async function showDuplicates(inst, type) {
  let found;
  try { found = await window.api.call('mods:duplicates', inst.id, type); } catch { return; }
  const box = $('#dupes-box');
  const r = route();
  if (!box || r.name !== 'instance' || r.id !== inst.id || state.contentType !== type) return;
  if (!found.length) return box.replaceChildren();
  const extra = found.reduce((n, d) => n + d.remove.length, 0);
  box.replaceChildren(h('div', { class: 'panel dupes' },
    h('div', { class: 'row between' },
      h('div', {}, h('b', {}, `Найдены дубликаты: ${extra}`),
        h('div', { class: 'meta' }, 'Один и тот же мод лежит несколько раз — из-за этого игра может не запуститься.')),
      h('button', { class: 'btn primary small', onclick: async () => {
        try {
          const res = await window.api.call('mods:removeDuplicates', inst.id, type);
          invalidateContentCache(inst.id, type);
          toast(`Убрано дубликатов: ${res.moved}. Они сохранены в папке сборки «duplicates».`);
          render();
        } catch (e) { toast(e.message, true); }
      } }, 'Убрать дубликаты')),
    h('ul', { class: 'dupes-list' }, ...found.slice(0, 20).map((d) => h('li', {}, h('b', {}, d.title), ': ', tr('оставляю'), ' ', d.keep, ' · ', tr('уберу'), ' ', d.remove.join(', '))))));
}

function invalidateContentCache(instId, type) {
  if (!instId) return;
  const types = type ? [type] : ['mod', 'resourcepack', 'shader'];
  for (const t of types) {
    const k = instId + ':' + t;
    if (state.contentCache) delete state.contentCache[k];
    if (state.identified) state.identified.delete(k);
  }
}

async function addFiles(inst, type, folder = false, paths = null) {
  let res;
  try {
    res = paths ? await window.api.call('mods:addPaths', inst.id, type, paths)
      : await window.api.call(folder ? 'mods:addFolder' : 'mods:addFiles', inst.id, type);
  } catch (e) {
    toast(e.message, true);
    return;
  }
  if (!res) return;
  invalidateContentCache(inst.id, type);
  const lines = [];
  if (res.added.length) lines.push(`✓ Добавлено: ${res.added.length}`);
  for (const s of res.skipped) lines.push(`✗ ${s.name}: ${s.reason}`);
  toast(lines.join('\n') || 'Ничего не добавлено', !res.added.length);
  if (res.instanceUpdated) await refreshInstances();
  render();
}

async function optimizeInstance(inst) {
  if (!(await ask('Оптимизировать сборку: подобрать память под ваш компьютер и установить моды оптимизации (Sodium/Embeddium, Lithium, FerriteCore, ModernFix и др. — что подходит вашей версии и загрузчику)?', { ok: 'Оптимизировать', title: 'Оптимизация' }))) return;
  toast('Устанавливаю моды оптимизации…');
  try {
    const results = await window.api.call('mods:optimize', inst.id);
    const lines = [];
    for (const r of results) {
      if (r.status === 'installed') lines.push(`✓ ${r.title}${r.dep ? ' (зависимость)' : ''}`);
      else if (r.status === 'memory') lines.push(r.changed ? `✓ Память: ${r.from} → ${r.to} МБ` : `• Память: ${r.to} МБ — уже подходит`);
      else if (r.status === 'skipped') lines.push(`⚠ ${r.message}`);
      else if (r.status === 'already') lines.push(`• ${r.title}: уже есть`);
      else if (r.status === 'missing') lines.push(`⚠ ${r.title}: нет версии под эту сборку`);
      else if (r.status === 'manual') lines.push(`⚠ ${r.title}: скачайте вручную`);
      else lines.push(`✗ ${r.title}: ${r.message || 'ошибка'}`);
    }
    toast(lines.join('\n'));
    invalidateContentCache(inst.id, 'mod');
    if (route().name === 'instance') render();
  } catch (e) {
    toast(e.message, true);
  }
}

async function checkUpdates(instId) {
  const type = state.contentType;
  toast('Проверяю обновления…');
  try {
    const r = await window.api.call('mods:checkUpdates', instId, type);
    state.updates = { type, instId, ...r };
  } catch (e) {
    toast(e.message, true);
    return;
  }
  renderUpdatesBox();
}

function renderUpdatesBox() {
  const box = $('#updates-box');
  if (!box) return;
  box.replaceChildren();
  const u = state.updates;
  const r = route();
  if (!u || u.type !== state.contentType || r.name !== 'instance' || u.instId !== r.id) return;
  if (!u.updates.length) {
    box.append(h('div', { class: 'hint', style: 'margin:0 0 12px' }, `Всё актуально (проверено: ${u.checked}${u.failed ? `, не удалось проверить: ${u.failed}` : ''}). Файлы, добавленные вручную, не проверяются.`));
    return;
  }
  const wrap = h('div', { class: 'panel accent', style: 'margin-bottom:14px' },
    h('div', { class: 'row between', style: 'margin-bottom:10px' },
      h('h2', { style: 'margin:0' }, `Доступны обновления: ${u.updates.length}`),
      h('button', { class: 'btn primary small', onclick: () => updateAll(u) }, 'Обновить всё')));
  for (const x of u.updates) {
    wrap.append(h('div', { class: 'item' },
      h('div', { class: 'body' }, h('div', { class: 'title' }, x.title), h('div', { class: 'meta' }, `${x.current || '?'} → ${x.latest || 'новая версия'}`)),
      h('button', { class: 'btn small primary', onclick: () => updateOne(u, x) }, 'Обновить')));
  }
  box.append(wrap);
}

async function updateOne(u, x, silent) {
  try {
    await window.api.call('mods:update', u.instId, x.fileName, u.type);
    u.updates = u.updates.filter((y) => y !== x);
    if (!silent) toast(`✓ ${x.title} обновлён`);
  } catch (e) {
    toast(`✗ ${x.title}: ${e.message}`, true);
    return false;
  }
  if (!silent) render();
  return true;
}
async function updateAll(u) {
  let ok = 0;
  for (const x of [...u.updates]) if (await updateOne(u, x, true)) ok++;
  hideStatus();
  toast(`Обновлено: ${ok}`);
  render();
}

// ---------- журнал и настройки сборки ----------
function renderConsoleTab(body, inst) {
  const lines = state.logs[inst.id] || [];
  const pre = h('pre', { class: 'console', id: 'console' }, lines.join('\n') || 'Здесь появится вывод игры после запуска.');
  body.append(pre);
  pre.scrollTop = pre.scrollHeight;
}
function appendLog(id, line) {
  const arr = (state.logs[id] = state.logs[id] || []);
  arr.push(line);
  if (arr.length > 2000) arr.splice(0, arr.length - 2000);
  const pre = $('#console');
  const r = route();
  if (pre && r.name === 'instance' && r.id === id) {
    const stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
    pre.textContent = arr.join('\n');
    if (stick) pre.scrollTop = pre.scrollHeight;
  }
}

function renderInstSettings(body, inst) {
  const name = h('input', { value: inst.name, maxlength: '48' });
  const mem = h('input', { type: 'number', min: '1024', step: '512', value: String(inst.memoryMb || 4096) });
  const groups = [...new Set(state.instances.map((i) => i.group).filter(Boolean))];
  const group = h('input', { value: inst.group || '', maxlength: '32', placeholder: 'Например: Выживание', list: 'group-list', autocomplete: 'off' });
  const toDateInput = (ts) => {
    const d = new Date(ts || Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const createdDate = h('input', { type: 'date', value: toDateInput(inst.createdAt) });
  const mcSel = h('select', {}, h('option', { value: inst.mcVersion }, inst.mcVersion));
  mcSel.value = inst.mcVersion;
  const loaderSel = h('select', {}, ...Object.entries(LOADER_NAMES).map(([k, v]) =>
    h('option', { value: k }, k === 'forge' || k === 'neoforge' ? v + ' (экспериментально)' : v)));
  loaderSel.value = inst.loader;
  const lv = loaderVersionPicker(() => loaderSel.value, () => mcSel.value, inst.loaderVersion || '');
  const lvField = h('div', { class: 'field', hidden: loaderSel.value === 'vanilla' },
    h('label', {}, 'Версия загрузчика'), lv.el,
    h('div', { class: 'hint' }, 'Новая версия загрузчика скачается при следующем запуске.'));
  const onGameOrLoaderChange = () => {
    lv.clear();
    lvField.hidden = loaderSel.value === 'vanilla';
    if (loaderSel.value !== 'vanilla') lv.refresh();
  };
  mcSel.addEventListener('change', onGameOrLoaderChange);
  loaderSel.addEventListener('change', onGameOrLoaderChange);
  if (loaderSel.value !== 'vanilla') lv.refresh();
  (async () => {
    try {
      state.versions = state.versions || (await window.api.call('versions:list'));
      const ids = state.versions.filter((v) => v.type === 'release' || v.id === inst.mcVersion).map((v) => v.id);
      if (inst.mcVersion && !ids.includes(inst.mcVersion)) ids.unshift(inst.mcVersion);
      mcSel.replaceChildren(...ids.map((id) => h('option', { value: id }, id)));
      mcSel.value = inst.mcVersion;
    } catch {}
  })();
  const mpPanel = modpackPanel(inst);
  const save = async () => {
    try {
      const patch = { name: name.value, memoryMb: Number(mem.value), group: group.value, mcVersion: mcSel.value, loader: loaderSel.value };
      if (createdDate.value) {
        const parsed = Date.parse(createdDate.value + 'T12:00:00');
        if (Number.isFinite(parsed)) patch.createdAt = parsed;
      }
      if (loaderSel.value !== 'vanilla' && !lv.el.disabled) patch.loaderVersion = lv.value;
      const packPending = !!(mpPanel && mpPanel.hasPending());
      if (packPending) {
        // Версию игры и загрузчик задаст сам модпак — не перезаписываем их старыми значениями формы
        if (patch.mcVersion === inst.mcVersion) delete patch.mcVersion;
        if (patch.loader === inst.loader) delete patch.loader;
        if (patch.loaderVersion === inst.loaderVersion) delete patch.loaderVersion;
      }
      await window.api.call('instances:update', inst.id, patch);
      await refreshInstances();
      toast('Сохранено');
      if (packPending) await mpPanel.applyPending();
      render();
    } catch (e) {
      toast(e.message, true);
    }
  };
  const pickIcon = async () => {
    try {
      const updated = await window.api.call('instances:pickIcon', inst.id);
      if (!updated) return;
      await refreshInstances();
      toast('Иконка обновлена');
      render();
    } catch (e) { toast(e.message, true); }
  };
  const clearIcon = async () => {
    try {
      await window.api.call('instances:clearIcon', inst.id);
      await refreshInstances();
      toast('Иконка сброшена');
      render();
    } catch (e) { toast(e.message, true); }
  };
  body.append(h('div', { class: 'panel', style: 'max-width:520px' },
    h('div', { class: 'field' }, h('label', { style: 'margin-top:0' }, 'Иконка сборки'),
      h('div', { class: 'inst-icon-row' },
        tile(inst),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          h('button', { class: 'btn small primary', onclick: () => openIconEditor(inst) }, icon('edit'), 'Создать иконку'),
          h('button', { class: 'btn small', onclick: pickIcon }, icon('image'), 'Выбрать иконку'),
          inst.iconUrl ? h('button', { class: 'btn small ghost', onclick: clearIcon }, 'Сбросить') : null))),
    h('div', { class: 'field' }, h('label', {}, 'Название'), name),
    h('div', { class: 'field' }, h('label', {}, 'Группа (необязательно)'), group, h('datalist', { id: 'group-list' }, ...groups.map((g) => h('option', { value: g }))),
      h('div', { class: 'hint' }, 'Сборки с одинаковой группой показываются в библиотеке вместе. Пусто — без группы.')),
    h('div', { class: 'field' }, h('label', {}, 'Память, МБ'), mem),
    h('div', { class: 'field' }, h('label', {}, 'Дата сборки'), createdDate),
    h('div', { class: 'field' }, h('label', {}, 'Версия Minecraft'), mcSel),
    h('div', { class: 'field' }, h('label', {}, 'Загрузчик модов'), loaderSel),
    mpPanel,
    lvField,
    h('div', { style: 'margin-top:18px' }, h('button', { class: 'btn primary', onclick: save }, 'Сохранить'))));
}

// ---------- обзор: моды, модпаки, ресурспаки, шейдеры ----------
function renderDiscover() {
  const d = state.discover;
  if (d.cat === 'server') return renderServers();
  if (d.cat === 'bedrock') return renderBedrockDiscover();
  if (!getInst(d.instId)) d.instId = state.instances[0] ? state.instances[0].id : null;
  const isPack = d.cat === 'modpack';

  const input = h('input', { placeholder: `Поиск: ${tr(CATS[d.cat][0]).toLowerCase()}`, value: d.query });
  let searchTimer = null;
  const searchNow = () => {
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    d.query = input.value.trim();
    quiet(runSearch());
  };
  input.addEventListener('input', () => {
    d.query = input.value.trim();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTimer = null; quiet(runSearch()); }, 280);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') searchNow(); });

  const pills = discoverPills();
  const seg = h('div', { class: 'seg' }, ...Object.entries(SOURCE_NAMES).map(([k, v]) =>
    h('button', { class: d.source === k ? 'active' : '', onclick: () => { d.source = k; d.category = ''; d.items = []; d.query = input.value.trim(); render(); } }, v)));
  const instSel = h('select', {}, ...state.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${LOADER_NAMES[i.loader]} ${i.mcVersion}`)));
  if (d.instId) instSel.value = d.instId;
  instSel.addEventListener('change', () => { d.instId = instSel.value; d.items = []; d.query = ''; d.selected.clear(); render(); });

  const sortSel = h('select', { title: 'Сортировка' },
    h('option', { value: 'popular' }, 'Популярные'),
    h('option', { value: 'updated' }, 'Недавно обновлённые'),
    h('option', { value: 'newest' }, 'Новые'));
  sortSel.value = d.sort;
  sortSel.addEventListener('change', () => { d.sort = sortSel.value; quiet(runSearch()); });
  const catSel = h('select', { title: 'Категория' }, h('option', { value: '' }, 'Все категории'));
  fillCategories(catSel);
  catSel.addEventListener('change', () => { d.category = catSel.value; quiet(runSearch()); });

  const root = h('div');
  root.append(
    h('h1', {}, 'Обзор'),
    h('p', { class: 'sub' }, 'Моды, модпаки, ресурспаки и шейдеры — без рекламы.'),
    pills,
    h('div', { class: 'toolbar', style: 'margin-top:16px' },
      seg,
      searchBox(input, searchNow),
      h('button', { class: 'btn', onclick: searchNow }, 'Найти'),
      catSel, sortSel,
      isPack ? null : h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Для сборки:'), state.instances.length ? instSel : h('span', { class: 'meta' }, 'нет сборок'))),
    h('div', { id: 'discover-results' }));
  if (!isPack) root.append(h('div', { id: 'batch-bar' }));
  setTimeout(() => {
    refreshDiscoverBody();
    if (!d.items.length && !d.loading && !d.error && canSearch()) quiet(runSearch());
  }, 0);
  return root;
}

function discoverPills() {
  const d = state.discover;
  const all = [
    ...Object.entries(CATS),
    ['server', ['Серверы', 'server']],
    ...(window.api.platform === 'win32' ? [['bedrock', ['Bedrock', 'box']]] : []),
  ];
  return h('div', { class: 'pills' }, ...all.map(([k, [label, ic]]) =>
    h('button', { class: 'pill' + (d.cat === k ? ' active' : ''), onclick: () => { d.cat = k; d.category = ''; d.items = []; d.error = null; d.query = ''; render(); } }, icon(ic), label)));
}

// ---------- обзор: контент для Bedrock (CurseForge и mcpedl.com) ----------
const MCPEDL_CATS = [['addons', 'Моды'], ['maps', 'Карты'], ['textures', 'Текстуры'], ['shaders', 'Шейдеры'], ['skins', 'Скины']];

function renderBedrockDiscover() {
  const b = state.bdisc;
  if (!b.userPicked) b.source = state.settings.hasCurseforgeKey ? 'curseforge' : 'mcpedl';
  const pills = discoverPills();
  const seg = h('div', { class: 'seg' }, ...[['curseforge', 'CurseForge'], ['mcpedl', 'MCPEDL']].map(([k, v]) =>
    h('button', { class: b.source === k ? 'active' : '', onclick: () => { b.userPicked = true; b.source = k; b.classId = ''; b.items = []; b.error = null; render(); } }, v)));
  const root = h('div');
  root.append(h('h1', {}, 'Обзор'),
    h('p', { class: 'sub' }, 'Аддоны, карты, текстуры и скины для Minecraft: Bedrock Edition.'),
    pills);
  if (window.api.platform !== 'win32') {
    root.append(h('div', { class: 'empty', style: 'margin-top:16px' }, 'Bedrock Edition есть только на Windows.'));
    return root;
  }

  const input = h('input', { placeholder: 'Поиск по Bedrock', value: b.query });
  let bSearchTimer = null;
  const searchNow = () => {
    if (bSearchTimer) { clearTimeout(bSearchTimer); bSearchTimer = null; }
    b.query = input.value.trim();
    quiet(runBedrockSearch());
  };
  input.addEventListener('input', () => {
    b.query = input.value.trim();
    if (bSearchTimer) clearTimeout(bSearchTimer);
    bSearchTimer = setTimeout(() => { bSearchTimer = null; quiet(runBedrockSearch()); }, 280);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') searchNow(); });

  const catList = b.source === 'mcpedl'
    ? MCPEDL_CATS.map(([id, name]) => ({ id, name }))
    : (b.classes || []);
  const clsSel = h('select', { title: 'Раздел' }, h('option', { value: '' }, 'Все разделы'), ...catList.map((c) => h('option', { value: c.id }, c.name)));
  clsSel.value = b.classId;
  clsSel.addEventListener('change', () => { b.classId = clsSel.value; quiet(runBedrockSearch()); });

  const sortSel = h('select', { title: 'Сортировка' },
    h('option', { value: 'popular' }, 'Популярные'), h('option', { value: 'updated' }, 'Недавно обновлённые'), h('option', { value: 'newest' }, 'Новые'));
  sortSel.value = b.sort;
  sortSel.addEventListener('change', () => { b.sort = sortSel.value; quiet(runBedrockSearch()); });
  const limSel = h('select', { title: 'Сколько результатов показывать' }, ...[10, 20, 50, 100, 200].map((n) => h('option', { value: String(n) }, String(n))));
  limSel.value = String(searchLimit());
  limSel.addEventListener('change', () => { const n = Number(limSel.value); state.settings = { ...state.settings, searchLimit: n }; quiet(call('settings:set', { searchLimit: n })); quiet(runBedrockSearch()); });

  root.append(
    h('div', { class: 'toolbar', style: 'margin-top:16px' }, seg,
      h('div', { class: 'search' }, icon('search'), input), h('button', { class: 'btn', onclick: searchNow }, 'Найти'),
      clsSel, sortSel, h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Показать:'), limSel),
      h('button', { class: 'btn ghost', title: 'Файлы .mcpack, .mcaddon, .mcworld с компьютера', onclick: () => importBedrockFiles() }, icon('filePlus'), 'Добавить файлы')));
  root.append(h('div', { id: 'bedrock-results' }));

  setTimeout(() => {
    drawBedrockResults();
    if (b.source === 'curseforge' && !state.settings.hasCurseforgeKey) return;
    if (b.source === 'curseforge' && !b.classes) {
      window.api.call('bedrock:classes').then((list) => { b.classes = list; if (state.discover.cat === 'bedrock' && route().name === 'discover') render(); }).catch(() => { b.classes = []; });
    }
    if (!b.items.length && !b.loading && !b.error) quiet(runBedrockSearch());
  }, 0);
  return root;
}


async function runBedrockSearch() {
  const b = state.bdisc;
  if (b.source === 'curseforge' && !state.settings.hasCurseforgeKey) return drawBedrockResults();
  b.loading = true;
  b.error = null;
  drawBedrockResults();
  const stamp = ++b.stamp;
  try {
    const r = await window.api.call('bedrock:search', { source: b.source, query: b.query, classId: b.classId, sort: b.sort, limit: searchLimit() });
    if (stamp !== b.stamp) return;
    b.items = r.items || [];
  } catch (e) {
    if (stamp !== b.stamp) return;
    b.items = [];
    b.error = e.message;
  }
  b.loading = false;
  drawBedrockResults();
}

function drawBedrockResults() {
  const box = $('#bedrock-results');
  if (!box) return;
  const b = state.bdisc;
  box.replaceChildren();
  if (b.source === 'curseforge' && !state.settings.hasCurseforgeKey) {
    return box.append(cfKeyCard(true));
  }
  if (b.loading) return box.append(...skeletonRows(8));
  if (b.error) return box.append(errorBox(b.error, () => quiet(runBedrockSearch())));
  if (!b.items.length) return box.append(h('div', { class: 'empty' }, 'Ничего не найдено.'));
  for (const m of b.items) {
    const busy = b.installing.has(m.id);
    box.append(h('div', { class: 'item', onmouseenter: () => { if (m.source === 'curseforge') prefetchDetails(m); } },
      h('button', { class: 'item-open', title: tr('Открыть страницу'), onclick: () => openProject(m, 'bedrock') }, itemIcon(m)),
      h('div', { class: 'body clickable', onclick: () => openProject(m, 'bedrock') },
        h('div', { class: 'title' }, m.title, ' ', h('span', { class: 'meta' }, m.author ? `от ${m.author}` : '', m.author && m.downloads ? ' · ' : '', m.downloads ? fmtNum(m.downloads) + tr(' загрузок') : '')),
        h('div', { class: 'desc' }, m.description),
        m.restricted ? h('div', { class: 'meta' }, m.source === 'mcpedl' ? 'Файл открывается через страницу mcpedl.com в браузере.' : 'Автор ограничил загрузку сторонними программами — установка по ссылке на сайте.') : null),
      h('button', { class: 'btn small', onclick: () => openLink(m.url) }, 'Сайт'),
      h('button', { class: 'btn small primary', disabled: busy, onclick: () => installBedrockContent(m) }, busy ? 'Ставлю…' : 'Установить')));
  }
}

async function installBedrockContent(m) {
  const b = state.bdisc;
  b.installing.add(m.id);
  drawBedrockResults();
  try {
    const r = await window.api.call('bedrock:installContent', m.source === 'mcpedl' ? m : m.id);
    if (r.manual) {
      toast(m.source === 'mcpedl' ? 'Открываю страницу MCPEDL в браузере — скачанный файл перетащите в лаунчер' : 'Автор запретил скачивание сторонними программами — открываю страницу');
      openLink(r.url);
    } else {
      toast(`✓ «${r.title}» передан в Minecraft Bedrock — игра сама его добавит`);
    }
  } catch (e) {
    toast(e.message, true);
  }
  b.installing.delete(m.id);
  drawBedrockResults();
}

async function importBedrockFiles(paths) {
  try {
    const r = paths ? await window.api.call('bedrock:importPaths', paths) : await window.api.call('bedrock:addons', 'release');
    if (!r) return;
    const lines = [];
    if (r.done.length) lines.push(`✓ Передано в игру: ${r.done.length}`);
    for (const x of r.skipped) lines.push(`✗ ${x.name}: ${x.reason}`);
    toast(lines.join('\n'), !r.done.length);
  } catch (e) { toast(e.message, true); }
}

// ---------- серверы ----------
const SRV_TAGS = { minigame: 'Мини-игры', skyblock: 'SkyBlock', bedwars: 'BedWars', rpg: 'RPG', survival: 'Выживание', pvp: 'PvP', prison: 'Prison', anarchy: 'Анархия', pixelmon: 'Pixelmon', hub: 'Серверы игроков' };
const SRV_PARALLEL = 24; // сколько серверов опрашиваем одновременно

/** Очередь опросов: не больше SRV_PARALLEL сразу, результат обновляет только свою строку. */
function queueCheck(address, force) {
  const sv = state.servers;
  const cur = sv.ping[address];
  if (!force && cur && (cur.loading || cur.queued || (cur.at && Date.now() - cur.at < 120000 && !cur.stale))) return;
  sv.ping[address] = { ...(cur || {}), queued: true };
  sv.queue.push([address, !!force]);
  pumpChecks();
}
function pumpChecks() {
  const sv = state.servers;
  while (sv.active < SRV_PARALLEL && sv.queue.length) {
    const [address, force] = sv.queue.shift();
    sv.active++;
    const prev = sv.ping[address] || {};
    sv.ping[address] = { ...prev, queued: false, loading: true };
    window.api.call('servers:check', address, force)
      .then((r) => { sv.ping[address] = { at: r.at, data: r.data || null, error: r.error || null, licensed: r.licensed }; })
      .catch((e) => { sv.ping[address] = { at: Date.now(), error: e.message, licensed: prev.licensed }; })
      .finally(() => {
        sv.active--;
        pumpChecks();
        scheduleServersRedraw();
      });
  }
}
let srvRedraw = 0;
function scheduleServersRedraw() {
  if (srvRedraw) return;
  srvRedraw = setTimeout(() => {
    srvRedraw = 0;
    if (route().name === 'discover' && state.discover.cat === 'server') drawServers();
    else if (route().name === 'server') render();
  }, 250);
}

async function loadServers() {
  const sv = state.servers;
  try {
    // сначала — последние известные результаты с диска, чтобы список появился сразу
    const cache = await window.api.call('servers:cached').catch(() => ({}));
    for (const [k, v] of Object.entries(cache || {})) if (!sv.ping[k]) sv.ping[k] = { ...v, stale: true };
    sv.list = await window.api.call('servers:list');
  } catch (e) {
    toast(e.message, true);
    sv.list = [];
  }
  drawServers();
}

/** «онлайн / максимум»; некоторые серверы отдают максимум 0 — тогда только онлайн. */
const fmtPlayers = (pl) => { const on = Number((pl && pl.online) || 0), max = Number((pl && pl.max) || 0); return max > 0 && max >= on ? `${fmtNum(on)} / ${fmtNum(max)}` : fmtNum(on); };

function renderServers() {
  const d = state.discover;
  const sv = state.servers;
  if (!getInst(d.instId)) d.instId = state.instances[0] ? state.instances[0].id : null;
  const filter = h('input', { placeholder: 'Поиск сервера', value: sv.query || '' });
  filter.addEventListener('input', () => { sv.query = filter.value; drawServers(); });
  const instSel = h('select', {}, ...state.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${LOADER_NAMES[i.loader]} ${i.mcVersion}`)));
  if (d.instId) instSel.value = d.instId;
  instSel.addEventListener('change', () => { d.instId = instSel.value; });
  const limSel = h('select', { title: 'Сколько результатов показывать' }, ...[10, 20, 50, 100, 200].map((n) => h('option', { value: String(n) }, String(n))));
  limSel.value = String(searchLimit());
  limSel.addEventListener('change', () => {
    const n = Number(limSel.value);
    state.settings = { ...state.settings, searchLimit: n };
    quiet(call('settings:set', { searchLimit: n }));
    drawServers();
  });
  const licBox = h('input', { type: 'checkbox', checked: serversLicensedOnly() });
  licBox.addEventListener('change', () => { sv.licensedOnly = licBox.checked; drawServers(); });
  const addr = h('input', { placeholder: 'Адрес своего сервера (play.example.com)', spellcheck: 'false', style: 'width:100%' });
  const addCustom = async () => {
    const a = addr.value.trim();
    if (!a) return toast('Введите адрес сервера', true);
    try {
      await window.api.call('servers:addCustom', a, '');
      addr.value = '';
      await loadServers();
    } catch (e) { toast(e.message, true); }
  };
  addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCustom(); });
  const root = h('div');
  root.append(
    h('h1', {}, 'Обзор'),
    h('p', { class: 'sub' }, 'Популярные серверы для лицензионного аккаунта. Нажмите «Играть» — игра запустится и сразу зайдёт на сервер.'),
    discoverPills(),
    h('div', { class: 'toolbar', style: 'margin-top:16px' },
      h('div', { class: 'search' }, icon('search'), filter),
      h('button', { class: 'btn', onclick: () => { for (const s of sv.list || []) queueCheck(s.address, true); drawServers(); } }, icon('refresh'), 'Обновить'),
      h('label', { class: 'row', style: 'gap:8px;cursor:pointer' }, licBox, h('span', { class: 'meta' }, 'Только лицензионные')),
      h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Показать:'), limSel),
      h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Сборка:'), state.instances.length ? instSel : h('span', { class: 'meta' }, 'нет сборок'))),
    h('div', { class: 'row', style: 'margin:10px 0 14px;max-width:640px' }, h('div', { style: 'flex:1' }, addr), h('button', { class: 'btn', onclick: addCustom }, icon('plus'), 'Добавить сервер')),
    h('div', { id: 'servers-list' }),
    h('p', { class: 'hint', style: 'margin-top:14px' }, 'Часть списка — из каталога ', h('button', { class: 'linkbtn', onclick: () => openLink('https://craftdex.net') }, 'craftdex.net'), '. Лицензию лаунчер проверяет сам: сервер, который пускает без неё, помечается и скрывается фильтром.'));
  setTimeout(() => { if (sv.list) drawServers(); else quiet(loadServers()); }, 0);
  return root;
}

function serverRow(s, inst) {
  const sv = state.servers;
  const p = sv.ping[s.address] || {};
  const data = p.data;
  const ico = data && data.favicon ? h('img', { src: data.favicon, alt: '' }) : h('div', { class: 'ph srv-ph' }, icon('server'));
  let status;
  if (data && !p.error) {
    status = h('span', { class: 'srv-status on' }, h('i'), raw(fmtPlayers(data.players)), ' игроков', raw(` · ${data.latency} ms${data.version ? ' · ' + data.version : ''}`));
  } else if (p.loading || p.queued) {
    status = h('span', { class: 'srv-status' }, 'Проверяю…');
  } else if (p.error) {
    status = h('span', { class: 'srv-status off' }, h('i'), p.error);
  } else status = null;
  const lic = p.licensed === true ? h('span', { class: 'chip ok' }, 'Лицензия') : p.licensed === false ? h('span', { class: 'chip warn' }, 'Без лицензии') : null;
  const openSrv = () => { sfx('open'); go({ name: 'server', id: s.address, address: s.address, preview: s }); };
  return h('div', { class: 'item' },
    h('button', { class: 'item-open', title: tr('Открыть страницу'), onclick: openSrv }, ico),
    h('div', { class: 'body clickable', onclick: openSrv },
      h('div', { class: 'title' }, raw(s.name), ' ', h('span', { class: 'meta' }, raw(s.address)), lic, ...(s.tags || []).map((t) => h('span', { class: 'chip' }, SRV_TAGS[t] || t))),
      h('div', { class: 'desc' }, s.desc ? s.desc : data && data.motd ? raw(data.motd) : ''),
      status ? h('div', { class: 'meta', style: 'margin-top:3px' }, status) : null),
    h('button', { class: 'btn small', title: tr('Скопировать адрес'), onclick: () => copyText(s.address, 'Адрес скопирован') }, icon('copy')),
    s.custom ? h('button', { class: 'btn small', title: tr('Убрать из списка'), onclick: async () => { await quiet(call('servers:removeCustom', s.address)); quiet(loadServers()); } }, icon('trash')) : null,
    h('button', { class: 'btn small', disabled: !inst, onclick: () => addServerTo(inst, s, data, false) }, 'В сборку'),
    h('button', { class: 'btn small primary', disabled: !inst, onclick: () => addServerTo(inst, s, data, true) }, icon('play', 'fill'), 'Играть'));
}

function drawServers() {
  const box = $('#servers-list');
  if (!box) return;
  const sv = state.servers;
  const inst = getInst(state.discover.instId);
  if (!sv.list) return box.replaceChildren(...skeletonRows(8));
  const q = String(sv.query || '').trim().toLowerCase();
  // Серверам — минимум 50 строк и кнопка «Показать ещё»
  const limit = Math.max(50, searchLimit()) + (sv.more || 0);
  const players = (s) => { const p = sv.ping[s.address]; return p && p.data && !p.error ? p.data.players.online : -1; };
  // Пока онлайн неизвестен, проверенная подборка идёт выше случайных серверов из каталога
  const rank = (s) => { const n = players(s); return n >= 0 ? n : s.curated ? -0.5 : -1; };
  let items = sv.list.filter((s) => !q || (s.name + ' ' + s.address + ' ' + (s.tags || []).map((t) => SRV_TAGS[t] || t).join(' ') + ' ' + tr(s.desc || '')).toLowerCase().includes(q));
  // проверяем всех (очередь сама ограничивает нагрузку), показываем лучших
  for (const s of items) queueCheck(s.address);
  const licOn = serversLicensedOnly();
  items = items.filter((s) => {
    const p = sv.ping[s.address] || {};
    if (s.custom) return true; // свои показываем всегда
    if (p.error && !p.loading && !p.queued) return false; // выключенные и несуществующие прячем
    if (licOn && p.licensed === false) return false;
    // Пустые и ещё не проверенные серверы из каталога не показываем — только живые
    if (!s.curated && !q && players(s) < 1) return false;
    return true;
  });
  items.sort((a, b) => (b.custom ? 1 : 0) - (a.custom ? 1 : 0) || rank(b) - rank(a));
  const pending = sv.list.filter((s) => { const p = sv.ping[s.address]; return !p || p.loading || p.queued; }).length;
  const rows = items.slice(0, limit).map((s) => serverRow(s, inst));
  const more = items.length > limit
    ? h('button', { class: 'btn', style: 'margin:12px auto 0;display:flex', onclick: () => { sv.more = (sv.more || 0) + 50; drawServers(); } }, 'Показать ещё')
    : null;
  box.replaceChildren(...[
    pending ? h('div', { class: 'meta', style: 'margin-bottom:8px' }, `Проверяю серверы… осталось ${pending}`) : null,
    ...(rows.length ? rows : [h('div', { class: 'empty' }, pending ? 'Проверяю…' : 'Ничего не найдено.')]),
    more].filter(Boolean));
}

async function addServerTo(inst, s, data, andPlay) {
  if (!inst) return toast('Сначала создайте сборку', true);
  try {
    const r = await window.api.call('servers:addToInstance', inst.id, { address: s.address, name: s.name, favicon: data && data.favicon });
    if (!andPlay) return toast(r.added ? `Сервер добавлен в «${inst.name}» — он появится в меню «Сетевая игра»` : `Этот сервер уже есть в «${inst.name}»`);
    if (state.running.has(inst.id) || state.starting.has(inst.id)) return toast('Эта сборка уже запущена', true);
    await play(inst.id, { server: s.address });
    toast(`Запускаю «${inst.name}» и захожу на ${s.name}`);
  } catch (e) {
    toast(e.message, true);
  }
}

const searchLimit = () => ([10, 20, 50, 100, 200].includes(state.settings && state.settings.searchLimit) ? state.settings.searchLimit : 20);
const CAT_RU = {
  adventure: 'Приключения', cursed: 'Проклятое', decoration: 'Декор', economy: 'Экономика', equipment: 'Снаряжение', food: 'Еда',
  'game-mechanics': 'Механики игры', library: 'Библиотеки', magic: 'Магия', management: 'Управление', minigame: 'Мини-игры / аркады',
  mobs: 'Мобы', optimization: 'Оптимизация', social: 'Социальное', storage: 'Хранение', technology: 'Технологии',
  transportation: 'Транспорт', utility: 'Утилиты', worldgen: 'Генерация мира', combat: 'Бой', cartoon: 'Мультяшный',
  fantasy: 'Фэнтези', realistic: 'Реалистичный', 'semi-realistic': 'Полуреалистичный', simplistic: 'Простой', themed: 'Тематический',
  tweaks: 'Твики', modded: 'Для модов', 'vanilla-like': 'Как в ваниле', audio: 'Звук', blocks: 'Блоки', entities: 'Существа',
  environment: 'Окружение', fonts: 'Шрифты', gui: 'Интерфейс', items: 'Предметы', locale: 'Языки', models: 'Модели', pbr: 'PBR',
  'path-tracing': 'Трассировка лучей', reflections: 'Отражения', 'colored-lighting': 'Цветной свет', foliage: 'Растительность',
  'adventure-rpg': 'Приключения и RPG', 'armor-weapons-tools': 'Броня, оружие, инструменты', 'mini-game': 'Мини-игры / аркады',
  'map-information': 'Карты и информация', 'mc-miscellaneous': 'Разное', 'world-gen': 'Генерация мира', 'cosmetic': 'Косметика',
  'server-utility': 'Серверные утилиты', 'player-transport': 'Транспорт', 'addons': 'Дополнения', 'food-cooking': 'Еда и готовка', redstone: 'Редстоун', education: 'Обучение',
  'api-and-library': 'Библиотеки', 'twitch-integration': 'Twitch', 'miscellaneous': 'Разное',
  atmosphere: 'Атмосфера', bloom: 'Свечение', shadows: 'Тени', lightweight: 'Лёгкий', multiplayer: 'Мультиплеер', challenging: 'Хардкор', quests: 'Квесты', 'kitchen-sink': 'Всё в одном', potato: 'Для слабых ПК', screenshot: 'Для скриншотов', 'core-shaders': 'Core-шейдеры',
};
/** Названия категорий: по-русски — из словаря, на других языках — английское название источника. */
const catHuman = (slug) => String(slug).replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase());
const catName = (slug) => (/^ru/i.test(loc()) && CAT_RU[slug] ? CAT_RU[slug] : catHuman(slug));
const catLabel = (c) => (/^ru/i.test(loc()) && CAT_RU[c.name] ? CAT_RU[c.name] : c.title || catHuman(c.name));

/** Список категорий источника для выбранного раздела; грузится один раз и кэшируется. */
function fillCategories(sel) {
  const d = state.discover;
  const key = d.source + ':' + d.cat;
  const paint = (list) => {
    for (const c of list) sel.append(h('option', { value: c.id }, catLabel(c)));
    sel.value = list.some((c) => c.id === d.category) ? d.category : '';
    if (sel.value !== d.category) d.category = sel.value;
  };
  if (state.cats[key]) return paint(state.cats[key]);
  if (d.source === 'curseforge' && !state.settings.hasCurseforgeKey) return;
  window.api.call('mods:categories', { source: d.source, type: d.cat })
    .then((list) => {
      state.cats[key] = list.slice().sort((a, b) => catLabel(a).localeCompare(catLabel(b)));
      if (state.discover.source + ':' + state.discover.cat === key && sel.isConnected !== false) paint(state.cats[key]);
    })
    .catch(() => {});
}

const needsCfKey = () => state.discover.source === 'curseforge' && !state.settings.hasCurseforgeKey;
function canSearch() {
  const d = state.discover;
  if (needsCfKey()) return false;
  if (d.cat === 'modpack') return true;
  const inst = getInst(d.instId);
  return !!inst && !needsLoader(inst, d.cat);
}

async function refreshDiscoverInstalled() {
  const d = state.discover;
  if (!d || d.cat === 'modpack' || !d.instId) {
    if (d) d.installedKeys = new Set();
    return;
  }
  const stamp = `${d.instId}:${d.cat}`;
  try {
    const list = await window.api.call('mods:list', d.instId, d.cat);
    if (`${d.instId}:${d.cat}` !== stamp) return;
    const keys = new Set();
    for (const item of list || []) {
      if (item && item.source && item.id) keys.add(`${item.source}:${item.id}`);
      if (item && item.title) keys.add(`title:${String(item.title).toLowerCase()}`);
    }
    d.installedKeys = keys;
    if (route().name === 'discover') refreshDiscoverBody();
  } catch {}
}

// Недавние результаты поиска в памяти: повторный заход на вкладку открывается мгновенно
const searchCache = new Map();
const SEARCH_TTL = 5 * 60000;
async function runSearch() {
  const d = state.discover;
  if (!canSearch()) return refreshDiscoverBody();
  const inst = getInst(d.instId);
  const ckey = [d.cat, d.source, d.query, d.sort, d.category, searchLimit(), d.cat === 'modpack' ? '' : inst ? inst.mcVersion + inst.loader : ''].join('|');
  const hit = searchCache.get(ckey);
  if (hit && Date.now() - hit.at < SEARCH_TTL) {
    d.items = hit.items;
    d.total = hit.total || hit.items.length;
    d.moreError = null;
    d.loading = false;
    d.error = null;
    quiet(refreshDiscoverInstalled());
    return refreshDiscoverBody();
  }
  d.loading = true;
  d.error = null;
  d.moreError = null;
  refreshDiscoverBody();
  quiet(refreshDiscoverInstalled());
  const stamp = ++d.stamp; // игнорируем устаревшие ответы
  try {
    const res = d.cat === 'modpack'
      ? await window.api.call('modpacks:search', { source: d.source, query: d.query, limit: searchLimit(), sort: d.sort, category: d.category })
      : await window.api.call('mods:search', d.instId, { source: d.source, query: d.query, type: d.cat, limit: searchLimit(), sort: d.sort, category: d.category });
    if (stamp !== d.stamp) return;
    d.items = res.items;
    d.total = Math.max(res.total || 0, res.items.length);
    d.ckey = ckey;
    searchCache.set(ckey, { at: Date.now(), items: res.items, total: d.total });
    if (searchCache.size > 60) searchCache.delete(searchCache.keys().next().value);
  } catch (e) {
    if (stamp !== d.stamp) return;
    d.items = [];
    d.error = e.message;
  }
  d.loading = false;
  refreshDiscoverBody();
}

/** Следующая страница каталога при прокрутке до конца списка. */
async function loadMoreResults() {
  const d = state.discover;
  if (d.loading || d.loadingMore || d.error || !d.items.length || d.items.length >= d.total) return;
  d.loadingMore = true;
  d.moreError = null;
  drawMoreFooter();
  const stamp = d.stamp;
  const offset = d.items.length;
  try {
    const q = { source: d.source, query: d.query, limit: searchLimit(), sort: d.sort, category: d.category, offset };
    const res = d.cat === 'modpack' ? await window.api.call('modpacks:search', q) : await window.api.call('mods:search', d.instId, { ...q, type: d.cat });
    if (stamp !== d.stamp) return;
    const seen = new Set(d.items.map((m) => m.source + ':' + m.id));
    const fresh = (res.items || []).filter((m) => !seen.has(m.source + ':' + m.id));
    if (!fresh.length) d.total = d.items.length; // источник больше ничего не отдаёт
    d.items = d.items.concat(fresh);
    const hit = d.ckey && searchCache.get(d.ckey);
    if (hit) { hit.items = d.items; hit.total = d.total; }
    const box = $('#discover-results');
    const foot = $('#more-footer');
    if (box && foot) for (const m of fresh) box.insertBefore(discoverRow(m), foot);
  } catch (e) {
    if (stamp !== d.stamp) return;
    d.moreError = e.message;
  }
  d.loadingMore = false;
  drawMoreFooter();
}
function drawMoreFooter() {
  const d = state.discover;
  const foot = $('#more-footer');
  if (!foot) return;
  if (d.moreError) return foot.replaceChildren(errorBox(d.moreError, () => loadMoreResults()));
  if (d.loadingMore) return foot.replaceChildren(...skeletonRows(3));
  foot.replaceChildren(d.items.length >= d.total ? h('div', { class: 'meta list-end' }, tr('Показано:') + ' ' + fmtNum(d.items.length)) : h('div', { class: 'more-sentinel' }));
  const sen = foot.querySelector('.more-sentinel');
  if (sen && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((ent) => { if (ent.some((e) => e.isIntersecting)) { io.disconnect(); quiet(loadMoreResults()); } }, { rootMargin: '600px' });
    io.observe(sen);
  }
}

/** Серые заглушки в форме карточек, пока идёт загрузка. */
function skeletonRows(n = 6) {
  return Array.from({ length: n }, () => h('div', { class: 'item skel' }, h('div', { class: 'skel-ic' }), h('div', { class: 'body' }, h('div', { class: 'skel-line w40' }), h('div', { class: 'skel-line w80' }))));
}
/** Ошибка загрузки с кнопкой «Повторить». */
function errorBox(msg, retry) {
  return h('div', { class: 'empty err-box' }, h('div', {}, raw(msg || tr('Не удалось загрузить'))),
    retry ? h('button', { class: 'btn', style: 'margin-top:12px', onclick: retry }, icon('refresh'), 'Повторить') : null);
}

function cfKeyCard(bedrock = false) {
  const key = h('input', { type: 'password', placeholder: 'Вставьте ключ CurseForge', autocomplete: 'off', class: 'grow' });
  const save = async () => {
    if (!key.value.trim()) return;
    try {
      state.settings = await window.api.call('settings:set', { curseforgeKey: key.value });
      toast('Ключ сохранён');
      render();
    } catch (e) {
      toast(e.message, true);
    }
  };
  return h('div', { class: 'panel accent' },
    h('h2', {}, 'CurseForge просит бесплатный ключ'),
    h('p', { class: 'sub', style: 'margin-bottom:12px' },
      'Каталог CurseForge не отдаёт моды без ключа — это правило самого CurseForge, обойти его нельзя. Ключ нужен один раз. ',
      bedrock ? 'Без ключа можно брать файлы с mcpedl.com (вкладка MCPEDL).' : 'Большинство популярных модов есть и на Modrinth — он работает без ключа.'),
    h('div', { class: 'row' }, key, h('button', { class: 'btn primary', onclick: save }, 'Сохранить'),
      h('button', { class: 'btn', onclick: () => openLink('https://console.curseforge.com/') }, icon('link'), 'Получить ключ'),
      bedrock
        ? h('button', { class: 'btn ghost', onclick: () => { state.bdisc.source = 'mcpedl'; render(); } }, 'Открыть MCPEDL')
        : h('button', { class: 'btn ghost', onclick: () => { state.discover.source = 'modrinth'; state.discover.items = []; render(); } }, 'Перейти на Modrinth')));
}

function refreshDiscoverBody() {
  const box = $('#discover-results');
  if (!box) return;
  const d = state.discover;
  box.replaceChildren();
  if (needsCfKey()) return box.append(cfKeyCard());
  const inst = getInst(d.instId);
  if (d.cat !== 'modpack') {
    if (!inst) return box.append(h('div', { class: 'empty' }, 'Сначала создайте сборку — моды, ресурспаки и шейдеры ставятся в конкретную сборку.', h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn primary', onclick: openCreateDialog }, icon('plus'), 'Новая сборка'))));
    if (needsLoader(inst, d.cat)) return box.append(h('div', { class: 'empty' }, VANILLA_NOTE));
  }
  if (d.loading) return box.append(...skeletonRows(8));
  if (d.error) return box.append(errorBox(d.error, () => quiet(runSearch())));
  if (!d.items.length) return box.append(h('div', { class: 'empty' }, 'Ничего не найдено.'));
  for (const m of d.items) box.append(discoverRow(m));
  box.append(h('div', { id: 'more-footer' }));
  drawMoreFooter();
  drawBatchBar();
}

function discoverRow(m) {
  const d = state.discover;
  const inst = getInst(d.instId);
  {
    const key = d.cat + ':' + m.source + ':' + m.id;
    const busy = d.installing.has(key);
    const isPack = d.cat === 'modpack';
    const isInstalled = !isPack && d.installedKeys && (d.installedKeys.has(m.source + ':' + m.id) || (m.title && d.installedKeys.has('title:' + String(m.title).toLowerCase())));
    const selKey = m.source + ':' + m.id;
    const pick = isPack || isInstalled ? null : h('input', { type: 'checkbox', class: 'pick', title: tr('Выбрать для установки пачкой'), checked: d.selected.has(selKey) });
    if (pick) pick.addEventListener('change', () => { if (pick.checked) d.selected.set(selKey, m); else d.selected.delete(selKey); drawBatchBar(); });
    return (
      h('div', { class: 'item' + (pick && d.selected.has(selKey) ? ' picked' : ''), onmouseenter: () => prefetchDetails(m), onmouseleave: () => { const t = prefetchTimers.get(m.id); if (t) { clearTimeout(t); prefetchTimers.delete(m.id); } } },
        pick,
        h('button', { class: 'item-open', title: tr('Открыть страницу'), onclick: () => openProject(m, d.cat) }, itemIcon(m)),
        h('div', { class: 'body clickable', onclick: () => openProject(m, d.cat) },
          h('div', { class: 'title' }, m.title, ' ', h('span', { class: 'meta' }, m.author ? `от ${m.author} · ` : '', fmtNum(m.downloads) + tr(' загрузок'))),
          h('div', { class: 'desc' }, m.description),
          m.restricted ? h('div', { class: 'meta' }, 'Автор ограничил загрузку сторонними программами — установка по ссылке на сайте.') : null),
        h('button', { class: 'btn small', onclick: () => openLink(m.url) }, 'Сайт'),
        h('button', { class: 'btn small', onclick: () => (isPack ? openModpackVersions(m, key) : openVersions(inst, m)) }, 'Версии'),
        h('button', {
          class: 'btn small' + (isInstalled && !busy ? '' : ' primary'),
          disabled: busy || isInstalled,
          onclick: () => (isPack ? installModpack(m, key) : installMod(inst.id, m, undefined)),
        }, busy ? 'Ставлю…' : isInstalled ? 'Установлено' : 'Установить')));
  }
}

/** Панель пакетной установки: выбранные моды ставятся по очереди в текущую сборку. */
function drawBatchBar() {
  const bar = $('#batch-bar');
  if (!bar) return;
  const d = state.discover;
  const n = d.selected.size;
  bar.className = n ? 'batch-bar show' : 'batch-bar';
  if (!n) return bar.replaceChildren();
  bar.replaceChildren(
    h('span', { class: 'grow' }, tr('Выбрано:') + ' ' + n),
    h('button', { class: 'btn ghost', onclick: () => { d.selected.clear(); refreshDiscoverBody(); } }, 'Снять выбор'),
    h('button', { class: 'btn primary', disabled: !!d.batchRunning, onclick: () => quiet(installSelected()) }, icon('download'), d.batchRunning ? 'Ставлю…' : 'Установить выбранное'));
}
async function installSelected() {
  const d = state.discover;
  const inst = getInst(d.instId);
  if (!inst || d.batchRunning) return;
  const list = [...d.selected.values()];
  d.batchRunning = true;
  drawBatchBar();
  let ok = 0, fail = 0;
  for (const m of list) {
    try {
      const res = await window.api.call('mods:install', inst.id, { source: m.source, id: m.id, title: m.title, type: d.cat });
      if ((res || []).some((r) => r.status === 'installed' || r.status === 'updated' || r.status === 'already')) ok++; else fail++;
      d.selected.delete(m.source + ':' + m.id);
    } catch { fail++; }
    drawBatchBar();
  }
  d.batchRunning = false;
  invalidateContentCache(inst.id, d.cat);
  await refreshDiscoverInstalled();
  refreshDiscoverBody();
  toast(`✓ ${tr('Установлено:')} ${ok}${fail ? ` · ${tr('Не удалось:')} ${fail}` : ''}`, fail > 0 && !ok);
}

async function openModpackVersions(m, key) {
  const dlg = modal('560px');
  const body = h('div', { class: 'empty' }, 'Загружаю список версий…');
  dlg.append(h('h1', {}, `${m.title} — версии`), body, closeRow(dlg));
  showModal(dlg);
  try {
    const list = await window.api.call('modpacks:versions', { source: m.source, id: m.id });
    if (!list || !list.length) return body.replaceWith(h('div', { class: 'empty' }, 'Подходящих версий не найдено.'));
    const box = h('div', { class: 'list' });
    for (const v of list) {
      box.append(h('div', { class: 'item' },
        h('div', { class: 'body' },
          h('div', { class: 'title' }, v.name, ' ', h('span', { class: 'badge' }, v.versionType)),
          h('div', { class: 'meta' }, [v.date ? new Date(v.date).toLocaleDateString(loc()) : null, v.mc ? 'MC ' + v.mc : null].filter(Boolean).join(' · '))),
        h('button', { class: 'btn small primary', onclick: () => { dlg.close(); installModpack(m, key, v.fileId); } }, 'Установить')));
    }
    body.replaceWith(box);
  } catch (e) {
    body.replaceWith(h('div', { class: 'empty' }, e.message));
  }
}

async function installModpack(m, key, fileId) {
  const d = state.discover;
  d.installing.add(key);
  refreshDiscoverBody();
  try {
    const res = await window.api.call('modpacks:install', { source: m.source, id: m.id, fileId });
    hideStatus();
    await refreshInstances();
    showModpackResult(res);
  } catch (e) {
    hideStatus();
    toast(e.message, true);
  }
  d.installing.delete(key);
  render();
}

async function installMod(instId, m, fileId) {
  const d = state.discover;
  const type = d.cat;
  const key = type + ':' + m.source + ':' + m.id;
  d.installing.add(key);
  refreshDiscoverBody();
  try {
    const results = await window.api.call('mods:install', instId, { source: m.source, id: m.id, title: m.title, type, fileId });
    const lines = [];
    for (const r of results) {
      if (r.status === 'already' && r.dep) continue;
      if (r.status === 'installed') lines.push(`✓ ${r.title}${r.dep ? ' (зависимость)' : ''}`);
      else if (r.status === 'updated') lines.push(`✓ ${r.title}: версия заменена`);
      else if (r.status === 'already') lines.push(`• ${r.title}: уже установлен`);
      else if (r.status === 'manual') lines.push(`⚠ ${r.title}: скачайте вручную на сайте и добавьте кнопкой «Добавить файлы»`);
      else if (r.status === 'missing') lines.push(`⚠ ${r.title}: нет версии под эту сборку`);
      else lines.push(`✗ ${r.title}: ${r.message || 'ошибка'}`);
    }
    if (lines.length) toast(lines.join('\n'));
    invalidateContentCache(instId, type);
    await refreshDiscoverInstalled();
    for (const r of results) if (r.status === 'manual' && r.url) openLink(r.url);
  } catch (e) {
    toast(e.message, true);
  }
  d.installing.delete(key);
  refreshDiscoverBody();
}

async function openVersions(inst, m) {
  const dlg = modal('520px');
  const box = h('div', { style: 'max-height:50vh;overflow:auto' }, h('div', { class: 'empty' }, 'Загрузка…'));
  dlg.append(h('h1', {}, m.title), h('p', { class: 'sub' }, `Доступные версии для Minecraft ${inst.mcVersion}`), box, closeRow(dlg));
  showModal(dlg);
  try {
    const list = await window.api.call('mods:versions', inst.id, { source: m.source, id: m.id, type: state.discover.cat });
    box.replaceChildren(...(list.length
      ? list.map((v) =>
          h('div', { class: 'item' },
            h('div', { class: 'body' },
              h('div', { class: 'title' }, v.name),
              h('div', { class: 'meta' }, [v.versionType, v.date ? new Date(v.date).toLocaleDateString(loc()) : null].filter(Boolean).join(' · '))),
            h('button', { class: 'btn small primary', onclick: async () => { dlg.close(); await installMod(inst.id, m, v.fileId); } }, 'Установить')))
      : [h('div', { class: 'empty' }, 'Подходящих версий нет')]));
  } catch (e) {
    box.replaceChildren(h('div', { class: 'empty' }, e.message));
  }
}

// ---------- страница мода / сборки / сервера (как в каталоге Modrinth, в нашем стиле) ----------
const detailsCache = new Map(); // source:id -> { at, data }
const versionsCache = new Map(); // сборка:источник:id -> { at, list }
async function loadDetails(source, id) {
  const key = source + ':' + id;
  const hit = detailsCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.data;
  const data = await window.api.call('mods:details', { source, id });
  detailsCache.set(key, { at: Date.now(), data });
  if (detailsCache.size > 40) detailsCache.delete(detailsCache.keys().next().value);
  return data;
}

/** Наведение на мод в каталоге: страница грузится заранее и открывается мгновенно. */
const prefetchTimers = new Map();
function prefetchDetails(m) {
  if (!m || !m.id || !m.source || detailsCache.has(m.source + ':' + m.id) || prefetchTimers.has(m.id)) return;
  prefetchTimers.set(m.id, setTimeout(() => { prefetchTimers.delete(m.id); loadDetails(m.source, m.id).catch(() => {}); }, 120));
}
/** Разобранное описание кэшируется: повторные перерисовки страницы не разбирают Markdown заново. */
const bodyNodes = new Map();
function projectBody(p) {
  const key = p.source + ':' + p.id;
  let node = bodyNodes.get(key);
  if (!node) { node = richText(p.body); bodyNodes.set(key, node); if (bodyNodes.size > 12) bodyNodes.delete(bodyNodes.keys().next().value); }
  return node;
}

function openProject(m, cat) {
  sfx('open');
  go({ name: 'project', id: m.source + ':' + m.id, source: m.source, pid: m.id, cat: cat || state.discover.cat, tab: 'desc', preview: m });
}

/** Ссылка на другой проект Modrinth открывается внутри лаунчера, остальное — в браузере. */
function followLink(url) {
  const mr = /^https?:\/\/(?:www\.)?modrinth\.com\/(mod|modpack|resourcepack|shader|datapack|plugin)\/([A-Za-z0-9_-]{1,64})\/?$/i.exec(url);
  if (mr && mr[1] !== 'datapack' && mr[1] !== 'plugin') return openProject({ source: 'modrinth', id: mr[2] }, mr[1].toLowerCase());
  openLink(url);
}

// --- описание: Markdown (Modrinth) и HTML (CurseForge) -> безопасный DOM ---
// Разметка разбирается инертным DOMParser (скрипты не выполняются), затем копируются только
// разрешённые теги и атрибуты. Сетевые данные никогда не попадают в innerHTML живой страницы.
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function pmdInline(s) {
  const codes = [];
  s = s.replace(/```([^`]+?)```|``([^`]+?)``|`([^`]+)`/g, (_, a, b, c) => { codes.push(a || b || c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = s.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_, alt, url) => `<img alt="${escHtml(alt)}" src="${escHtml(url)}">`);
  s = s.replace(/\[([^\]]*(?:<img[^>]*>)?[^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_, text, url) => `<a href="${escHtml(url)}">${text}</a>`);
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, pre, url) => `${pre}<a href="${escHtml(url)}">${escHtml(url)}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, (_, pre, t) => `${pre}<em>${t}</em>`);
  s = s.replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, (_, pre, t) => `${pre}<em>${t}</em>`);
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escHtml(codes[+i])}</code>`);
}
function pmdToHtml(md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  let list = null; // { tag, items }
  const flushPara = () => { if (para.length) { out.push('<p>' + pmdInline(para.join(' ')) + '</p>'); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>` + list.items.map((x) => '<li>' + pmdInline(x) + '</li>').join('') + `</${list.tag}>`); list = null; } };
  const flush = () => { flushPara(); flushList(); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (/^```[\w+-]*$/.test(t)) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push('<pre><code>' + escHtml(code.join('\n')) + '</code></pre>');
      continue;
    }
    if (!t) { flush(); continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(t))) { flush(); out.push(`<h${m[1].length}>${pmdInline(m[2])}</h${m[1].length}>`); continue; }
    if (/^([-*_])(\s*\1){2,}$/.test(t)) { flush(); out.push('<hr>'); continue; }
    if ((m = /^>\s?(.*)$/.exec(t))) { flush(); out.push('<blockquote>' + pmdInline(m[1]) + '</blockquote>'); continue; }
    if (/^\|.*\|$/.test(t) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      flush();
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => pmdInline(c.trim()));
      const head = cells(t);
      i++;
      const rows = [];
      while (i + 1 < lines.length && /^\|.*\|$/.test(lines[i + 1].trim())) rows.push(cells(lines[++i]));
      out.push('<table><thead><tr>' + head.map((c) => '<th>' + c + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
      flushPara();
      const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push(m[2]);
      continue;
    }
    if (/^</.test(t)) { flush(); out.push(line); continue; } // HTML прямо в Markdown — его тоже почистит фильтр
    if (list && /^\s{2,}/.test(line)) { list.items[list.items.length - 1] += ' ' + t; continue; }
    flushList();
    para.push(t);
  }
  flush();
  return out.join('\n');
}
const MD_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'a', 'img', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'br', 'hr', 'code', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', 'center', 'details', 'summary', 'sup', 'sub', 'small', 'figure', 'figcaption', 'kbd', 'mark']);
const MD_DROP = new Set(['script', 'style', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'link', 'meta', 'svg', 'math', 'noscript', 'template', 'video', 'audio', 'source', 'frame', 'frameset']);
const safeUrl = (u) => { let s = String(u || '').trim(); if (s.startsWith('//')) s = 'https:' + s; return /^https?:\/\//i.test(s) ? s : null; };
// картинки по http блокирует CSP — у почти всех хостингов есть https-версия
const safeImg = (u) => { const s = safeUrl(u); return s ? s.replace(/^http:\/\//i, 'https://') : null; };
function cleanNode(node, out, depth) {
  if (depth > 40) return;
  for (const n of Array.from(node.childNodes)) {
    if (n.nodeType === 3) { out.append(document.createTextNode(n.nodeValue)); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName.toLowerCase();
    if (MD_DROP.has(tag)) continue;
    if (tag === 'iframe') {
      // видео с YouTube — ссылкой, встраивать чужие страницы не будем
      const src = safeUrl(n.getAttribute('src'));
      if (src) { const a = h('a', { href: src, class: 'md-video' }, icon('play', 'fill'), 'Видео'); a.addEventListener('click', (e) => { e.preventDefault(); followLink(src); }); out.append(a); }
      continue;
    }
    if (!MD_TAGS.has(tag)) { cleanNode(n, out, depth + 1); continue; }
    const el = document.createElement(tag === 'center' ? 'div' : tag);
    const align = (n.getAttribute('align') || '').toLowerCase();
    if (tag === 'center' || align === 'center' || /text-align:\s*center/i.test(n.getAttribute('style') || '')) el.className = 'md-center';
    if (tag === 'a') {
      const href = safeUrl(n.getAttribute('href'));
      if (href) { el.setAttribute('href', href); el.title = href; el.addEventListener('click', (e) => { e.preventDefault(); followLink(href); }); }
    } else if (tag === 'img') {
      const src = safeImg(n.getAttribute('src'));
      if (!src) continue;
      el.setAttribute('src', src);
      el.setAttribute('alt', n.getAttribute('alt') || '');
      el.setAttribute('loading', 'lazy');
      el.setAttribute('decoding', 'async');
      el.setAttribute('referrerpolicy', 'no-referrer');
      const w = parseInt(n.getAttribute('width'), 10);
      if (w > 0 && w <= 2000) el.style.width = w + 'px';
    } else if (tag === 'details' && n.hasAttribute('open')) el.setAttribute('open', '');
    out.append(el);
    if (tag !== 'img' && tag !== 'br' && tag !== 'hr') cleanNode(n, el, depth + 1);
  }
}
function richText(body) {
  const box = h('div', { class: 'md' });
  if (!body || !body.text) return box.append(h('p', { class: 'meta' }, 'Автор не добавил описание.')), box;
  if (typeof DOMParser !== 'function') return box.append(h('p', {}, raw(body.text.slice(0, 4000)))), box;
  const html = body.kind === 'markdown' ? pmdToHtml(body.text) : body.text;
  const safeHtml = String(html)
    .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, (m0) => (/text-align:\s*center/i.test(m0) ? ' align="center"' : ''));
  const doc = new DOMParser().parseFromString('<body>' + safeHtml + '</body>', 'text/html');
  cleanNode(doc.body, box, 0);
  return box;
}

const ENV_NAMES = { required: 'нужен', optional: 'по желанию', unsupported: 'не нужен' };
const LOADER_TITLE = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', iris: 'Iris', optifine: 'OptiFine', canvas: 'Canvas', vanilla: 'Ванильные шейдеры', minecraft: 'Minecraft' };

/** Версии Minecraft компактно: 1.21.x вместо десятка 1.21.1…1.21.10. */
function compactVersions(list) {
  const rel = list.filter((v) => /^\d+\.\d+(\.\d+)?$/.test(v));
  const groups = new Map();
  for (const v of rel) { const k = v.split('.').slice(0, 2).join('.'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(v); }
  const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); return 0; };
  return [...groups.entries()].sort((a, b) => cmp(a[0], b[0])).map(([k, vs]) => (vs.length > 1 ? k + '.x' : vs[0]));
}

function projectSide(p, bedrock) {
  const blocks = [];
  const vers = compactVersions(p.gameVersions || []);
  if (vers.length) blocks.push(h('div', { class: 'pside-block' }, h('h3', {}, 'Совместимость'), h('div', { class: 'meta' }, bedrock ? 'Minecraft: Bedrock Edition' : 'Minecraft: Java Edition'),
    h('div', { class: 'chips' }, ...vers.slice(0, 24).map((v) => h('span', { class: 'chip' }, raw(v))), vers.length > 24 ? h('span', { class: 'chip' }, raw('+' + (vers.length - 24))) : null)));
  if ((p.loaders || []).length) blocks.push(h('div', { class: 'pside-block' }, h('h3', {}, 'Платформы'),
    h('div', { class: 'chips' }, ...p.loaders.map((l) => h('span', { class: 'chip' }, LOADER_TITLE[l] || raw(l))))));
  const env = p.environment || {};
  if (env.client || env.server) blocks.push(h('div', { class: 'pside-block' }, h('h3', {}, 'Где нужен'),
    h('div', { class: 'meta' }, tr('Клиент:') + ' ' + tr(ENV_NAMES[env.client] || env.client || '—')),
    h('div', { class: 'meta' }, tr('Сервер:') + ' ' + tr(ENV_NAMES[env.server] || env.server || '—'))));
  const L = p.links || {};
  const links = [['issues', 'Сообщить о проблеме'], ['source', 'Исходный код'], ['wiki', 'Вики'], ['discord', 'Discord']].filter(([k]) => L[k]);
  links.push(['site', p.source === 'curseforge' ? 'Страница на CurseForge' : p.source === 'mcpedl' ? 'Страница на MCPEDL' : 'Страница на Modrinth']);
  blocks.push(h('div', { class: 'pside-block' }, h('h3', {}, 'Ссылки'),
    ...links.map(([k, label]) => h('button', { class: 'linkbtn pside-link', onclick: () => openLink(k === 'site' ? p.url : L[k]) }, icon('link'), label))));
  if (p.author) blocks.push(h('div', { class: 'pside-block' }, h('h3', {}, 'Автор'), h('div', {}, raw(p.author))));
  if (p.updated) blocks.push(h('div', { class: 'meta' }, tr('Обновлено:') + ' ' + new Date(p.updated).toLocaleDateString(loc())));
  return h('aside', { class: 'pside' }, ...blocks);
}

function renderProject(r) {
  const d = state.discover;
  const cat = r.cat || 'mod';
  const isPack = cat === 'modpack';
  const root = h('div', { class: 'project-page' });
  const isBedrock = cat === 'bedrock';
  const cached = isBedrock && r.source === 'mcpedl' ? { data: mcpedlDetails(r.preview || {}) } : detailsCache.get(r.source + ':' + r.pid);
  const p = cached ? cached.data : null;
  const pv = p || r.preview || { title: '…' };
  if (!p) {
    loadDetails(r.source, r.pid).then(() => { if (route() === r) render(); }).catch((e) => { r.error = e.message; if (route() === r) render(); });
  }
  const inst = getInst(d.instId);
  const m = { source: r.source, id: (p && p.id) || r.pid, title: pv.title, icon: pv.icon, url: pv.url };
  const key = cat + ':' + m.source + ':' + m.id;
  const busy = isBedrock ? state.bdisc.installing.has(r.pid) : d.installing.has(key);
  const installed = !isPack && !isBedrock && d.installedKeys && (d.installedKeys.has(m.source + ':' + m.id) || (m.title && d.installedKeys.has('title:' + String(m.title).toLowerCase())));
  const doInstall = async () => {
    if (isBedrock) { await installBedrockContent(r.preview || m); if (route() === r) render(); return; }
    if (isPack) { await installModpack(m, key); return; }
    if (!inst) return toast('Сначала создайте сборку', true);
    if (needsLoader(inst, cat)) return toast(VANILLA_NOTE, true);
    const prevCat = d.cat;
    d.cat = cat;
    await installMod(inst.id, m, undefined);
    d.cat = prevCat;
    if (route() === r) render();
  };
  const installBtn = h('button', { class: 'btn primary', disabled: busy || installed, onclick: doInstall },
    icon('download'), busy ? 'Ставлю…' : installed ? 'Установлено' : 'Установить');
  const tab = (k, label) => h('button', { class: 'pill' + (r.tab === k ? ' active' : ''), onclick: () => { r.tab = k; render(); } }, label);
  root.append(
    h('div', { class: 'phead' },
      pv.icon ? h('img', { class: 'picon', src: pv.icon, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'picon ph' }),
      h('div', { class: 'grow' },
        h('h1', {}, raw(pv.title || '')),
        pv.summary || pv.description ? h('p', { class: 'sub' }, raw(pv.summary || pv.description)) : null,
        h('div', { class: 'pstats' },
          pv.downloads != null ? h('span', {}, icon('download'), raw(fmtNum(pv.downloads)), tr(' загрузок')) : null,
          p && p.followers && r.source === 'modrinth' ? h('span', {}, icon('users'), raw(fmtNum(p.followers)), tr(' подписчиков')) : null,
          ...((p && p.categories) || []).slice(0, 5).map((c) => h('span', { class: 'chip' }, raw(catName(c)))))),
      h('div', { class: 'pactions' },
        !isPack && !isBedrock && inst ? h('div', { class: 'meta' }, tr('В сборку:') + ' ' + inst.name) : isBedrock ? h('div', { class: 'meta' }, 'Minecraft: Bedrock Edition') : null,
        installBtn,
        h('button', { class: 'btn', onclick: () => openLink(pv.url || (p && p.url)) }, icon('link'), 'Сайт'))),
    h('div', { class: 'tabs' }, tab('desc', 'Описание'), isBedrock ? null : tab('versions', 'Версии'), p && p.gallery && p.gallery.length ? tab('gallery', `${tr('Галерея')} · ${p.gallery.length}`) : null));
  const main = h('div', { class: 'pmain' });
  root.append(h('div', { class: 'pbody' }, main, p ? projectSide(p, isBedrock) : null));
  if (r.error && !p) { main.append(errorBox(r.error, () => { r.error = null; detailsCache.delete(r.source + ':' + r.pid); render(); })); return root; }
  if (!p) { main.append(h('div', { class: 'panel' }, h('div', { class: 'skel-line w40' }), h('div', { class: 'skel-line w80' }), h('div', { class: 'skel-line w80' }), h('div', { class: 'skel-block' }))); return root; }
  if (r.tab === 'gallery') {
    main.append(h('div', { class: 'pgallery' }, ...p.gallery.map((g) =>
      h('button', { class: 'pshot', onclick: () => openGalleryImage(p.gallery, g) }, h('img', { src: g.thumb, alt: g.title || '', referrerpolicy: 'no-referrer' }), g.title ? h('span', {}, raw(g.title)) : null))));
  } else if (r.tab === 'versions') {
    const box = h('div', { class: 'list' }, ...skeletonRows(5));
    const vf = r.vf || 'all';
    const vtab = (k, label) => h('button', { class: 'pill small' + (vf === k ? ' active' : ''), onclick: () => { r.vf = k; render(); } }, label);
    main.append(h('div', { class: 'vfilter' }, vtab('all', 'Все'), vtab('release', 'Релизы'), vtab('beta', 'Бета'), vtab('alpha', 'Альфа')));
    if (!(isPack || !inst)) main.append(h('p', { class: 'sub' }, tr('Версии для сборки') + ` «${inst.name}» (${LOADER_NAMES[inst.loader]} ${inst.mcVersion})`));
    main.append(box);
    const req = () => isPack ? window.api.call('modpacks:versions', { source: m.source, id: m.id })
      : inst ? window.api.call('mods:versions', inst.id, { source: m.source, id: m.id, type: cat }) : Promise.reject(new Error(tr('Сначала создайте сборку')));
    const vkey = (isPack ? 'pack:' : (inst ? inst.id : '') + ':') + m.source + ':' + m.id + ':' + cat;
    const vhit = versionsCache.get(vkey);
    (vhit && Date.now() - vhit.at < 5 * 60000 ? Promise.resolve(vhit.list) : req().then((list) => { versionsCache.set(vkey, { at: Date.now(), list }); return list; })).then((all) => {
      const latest = (all || []).find((v) => !v.versionType || /release/i.test(v.versionType));
      const list = (all || []).filter((v) => vf === 'all' || String(v.versionType || 'release').toLowerCase() === vf);
      box.replaceChildren(...(list && list.length ? list.slice(0, 100).map((v) => h('div', { class: 'item' },
        h('div', { class: 'body' },
          h('div', { class: 'title' }, raw(v.name), ' ', v.versionType ? h('span', { class: 'badge' }, raw(v.versionType)) : null, v === latest ? h('span', { class: 'chip ok' }, 'Последняя') : null),
          h('div', { class: 'meta' }, [v.date ? new Date(v.date).toLocaleDateString(loc()) : null, v.mc ? 'MC ' + v.mc : null].filter(Boolean).join(' · '))),
        h('button', { class: 'btn small primary', onclick: async () => {
          if (isPack) return installModpack(m, key, v.fileId);
          const prevCat = d.cat; d.cat = cat; await installMod(inst.id, m, v.fileId); d.cat = prevCat;
          if (route() === r) render();
        } }, 'Установить'))) : [h('div', { class: 'empty' }, 'Подходящих версий нет')]));
    }).catch((e) => box.replaceChildren(errorBox(e.message, () => render())));
  } else {
    main.append(h('div', { class: 'panel' }, projectBody(p)));
  }
  return root;
}

/** Страница Bedrock-аддона с MCPEDL собирается из данных выдачи (отдельного API страницы у них нет). */
function mcpedlDetails(m) {
  return {
    source: 'mcpedl', id: m.id, title: m.title, summary: m.description || '', icon: m.icon, downloads: m.downloads,
    author: m.author || '', categories: m.categories || [], gameVersions: m.versions || [], loaders: [], environment: {},
    gallery: (m.gallery || []).map((u) => ({ url: u, thumb: u, title: '' })), links: {}, updated: m.updated || null,
    body: { kind: 'markdown', text: [m.summary || m.description || ''].concat((m.gallery || []).slice(0, 4).map((u) => '![](' + u + ')')).join('\n\n') }, url: m.url,
  };
}

function openGalleryImage(list, g) {
  const dlg = modal('min(1100px, 92vw)');
  let i = Math.max(0, list.indexOf(g));
  const img = h('img', { class: 'pshot-big', alt: '', referrerpolicy: 'no-referrer' });
  const cap = h('div', { class: 'meta', style: 'margin-top:8px;text-align:center' });
  const show = () => { img.src = list[i].url; cap.textContent = list[i].title || `${i + 1} / ${list.length}`; };
  const step = (n) => { i = (i + n + list.length) % list.length; show(); };
  dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); });
  dlg.append(img, cap, h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' },
    list.length > 1 ? h('button', { class: 'btn', onclick: () => step(-1) }, icon('back')) : null,
    h('button', { class: 'btn', onclick: () => dlg.close() }, 'Закрыть'),
    list.length > 1 ? h('button', { class: 'btn', onclick: () => step(1) }, icon('fwd')) : null));
  show();
  showModal(dlg);
}

function renderServerPage(r) {
  const sv = state.servers;
  const s = (sv.list || []).find((x) => x.address === r.address) || r.preview || { address: r.address, name: r.address, tags: [] };
  const p = sv.ping[s.address] || {};
  queueCheck(s.address);
  const data = p.data;
  const inst = getInst(state.discover.instId);
  const lic = p.licensed === true ? h('span', { class: 'chip ok' }, 'Лицензия') : p.licensed === false ? h('span', { class: 'chip warn' }, 'Без лицензии') : null;
  const root = h('div', { class: 'project-page' });
  root.append(
    h('div', { class: 'phead' },
      data && data.favicon ? h('img', { class: 'picon pixel', src: data.favicon, alt: '' }) : h('div', { class: 'picon ph srv-ph' }, icon('server')),
      h('div', { class: 'grow' },
        h('h1', {}, raw(s.name)),
        h('p', { class: 'sub' }, raw(s.address), ' ', lic),
        h('div', { class: 'pstats' },
          data && !p.error ? h('span', { class: 'srv-status on' }, h('i'), raw(fmtPlayers(data.players)), ' игроков') : p.error ? h('span', { class: 'srv-status off' }, h('i'), raw(p.error)) : h('span', {}, 'Проверяю…'),
          data && data.latency != null ? h('span', {}, raw(data.latency + ' ms')) : null,
          ...(s.tags || []).map((t) => h('span', { class: 'chip' }, SRV_TAGS[t] || t)))),
      h('div', { class: 'pactions' },
        inst ? h('div', { class: 'meta' }, tr('Сборка:') + ' ' + inst.name) : null,
        h('button', { class: 'btn primary', disabled: !inst, onclick: () => addServerTo(inst, s, data, true) }, icon('play', 'fill'), 'Играть'),
        h('button', { class: 'btn', disabled: !inst, onclick: () => addServerTo(inst, s, data, false) }, 'В сборку'),
        h('button', { class: 'btn', onclick: () => copyText(s.address, 'Адрес скопирован') }, icon('copy'), 'Адрес'))));
  const main = h('div', { class: 'pmain' });
  if (s.desc) main.append(h('div', { class: 'panel', style: 'margin-bottom:14px' }, h('p', { style: 'margin:0' }, s.desc)));
  if (data && data.motd) main.append(h('div', { class: 'panel srv-motd' }, h('h3', { style: 'margin-top:0' }, 'Сообщение сервера'), h('pre', {}, raw(data.motd))));
  const side = h('aside', { class: 'pside' },
    h('div', { class: 'pside-block' }, h('h3', {}, 'Сервер'),
      data && data.version ? h('div', { class: 'meta' }, tr('Версия:') + ' ' + data.version) : null,
      h('div', { class: 'meta' }, tr('Адрес:') + ' ' + s.address),
      h('button', { class: 'linkbtn pside-link', onclick: () => { queueCheck(s.address, true); render(); } }, icon('refresh'), 'Обновить онлайн')));
  root.append(h('div', { class: 'pbody' }, main, side));
  return root;
}

// ---------- редактор иконки сборки ----------
// Свои пиксельные блоки 8×8, рисуются кодом на canvas в изометрии. Никаких чужих картинок.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const tex = (fn) => { const t = []; for (let y = 0; y < 8; y++) { t.push([]); for (let x = 0; x < 8; x++) t[y].push(fn(x, y)); } return t; };
function noiseTex(pal, seed) { const r = rng(seed); return tex(() => pal[Math.floor(r() * pal.length)]); }
function specks(base, color, spots) { const t = base.map((row) => row.slice()); for (const [x, y] of spots) t[y][x] = color; return t; }
const SPOTS = [[1, 1], [2, 1], [5, 2], [6, 2], [2, 5], [3, 5], [5, 6], [1, 4]];
const STONE = ['#8a8a8a', '#7d7d7d', '#959595', '#737373'];
const DIRT = ['#86603f', '#7a5536', '#946b47', '#6d4b30'];
const GRASS = ['#5aa53b', '#4e9633', '#67b346', '#478a2e'];
const PLANK = ['#b8945f', '#ad8954', '#c29e69'];
function logSide(pal, seed) { const r = rng(seed); return tex((x) => pal[(x % 2) + (r() < 0.3 ? 2 : 0)]); }
function logTop(bark, rings, seed) {
  const r = rng(seed);
  return tex((x, y) => {
    if (x === 0 || y === 0 || x === 7 || y === 7) return bark[Math.floor(r() * bark.length)];
    const d = Math.max(Math.abs(x - 3.5), Math.abs(y - 3.5));
    return rings[Math.floor(d) % rings.length];
  });
}
function planks(pal, seam, seed) {
  const r = rng(seed);
  return tex((x, y) => (y === 3 || y === 7 ? seam : (y < 3 && x === 5) || (y > 3 && y < 7 && x === 2) ? seam : pal[Math.floor(r() * pal.length)]));
}
function brick(seed) {
  const r = rng(seed);
  return tex((x, y) => {
    if (y === 3 || y === 7) return '#c9c1b6';
    if ((y < 3 && x === 3) || (y > 3 && y < 7 && x === 7)) return '#c9c1b6';
    return ['#a8503c', '#9b4634', '#b25a44'][Math.floor(r() * 3)];
  });
}
function framed(inner, frame) { return tex((x, y) => (x === 0 || y === 0 || x === 7 || y === 7 ? frame : inner(x, y))); }

const ICON_BLOCKS = [
  { id: 'grass', top: noiseTex(GRASS, 1), side: (() => { const d = noiseTex(DIRT, 2), g = noiseTex(GRASS, 3); return tex((x, y) => (y < 2 || (y === 2 && (x * 7) % 3 === 0) ? g[y][x] : d[y][x])); })() },
  { id: 'dirt', top: noiseTex(DIRT, 4), side: noiseTex(DIRT, 5) },
  { id: 'stone', top: noiseTex(STONE, 6), side: noiseTex(STONE, 7) },
  { id: 'cobble', top: noiseTex(['#7a7a7a', '#5f5f5f', '#9a9a9a', '#6b6b6b', '#4f4f4f'], 8), side: noiseTex(['#7a7a7a', '#5f5f5f', '#9a9a9a', '#6b6b6b', '#4f4f4f'], 9) },
  { id: 'log', top: logTop(['#5a4127', '#4d3720'], ['#b8945f', '#a07c4a'], 10), side: logSide(['#5f4529', '#4f3921', '#6b4f30', '#453119'], 11) },
  { id: 'planks', top: planks(PLANK, '#8a6a3f', 12), side: planks(PLANK, '#8a6a3f', 13) },
  { id: 'sand', top: noiseTex(['#e0d39a', '#d8ca8e', '#e8dca6'], 14), side: noiseTex(['#e0d39a', '#d8ca8e', '#e8dca6'], 15) },
  { id: 'tnt',
    top: tex((x, y) => (x === 0 || y === 0 || x === 7 || y === 7 ? '#c23a2b' : x >= 3 && x <= 4 && y >= 3 && y <= 4 ? '#2b2b2b' : '#9c9c9c')),
    side: tex((x, y) => (y >= 2 && y <= 5 ? ((y === 3 || y === 4) && x % 3 === 1 ? '#222' : '#ececec') : x % 2 ? '#b8322a' : '#d0453a')) },
  { id: 'diamond', top: specks(noiseTex(STONE, 16), '#5fe6e0', SPOTS), side: specks(noiseTex(STONE, 17), '#5fe6e0', SPOTS) },
  { id: 'emerald', top: specks(noiseTex(STONE, 18), '#3bd36b', SPOTS.slice(0, 6)), side: specks(noiseTex(STONE, 19), '#3bd36b', SPOTS.slice(2)) },
  { id: 'gold', top: noiseTex(['#f5cd3b', '#f0c02a', '#fbe06a'], 20), side: noiseTex(['#f5cd3b', '#e8b521', '#fbe06a'], 21) },
  { id: 'diamondBlock', top: noiseTex(['#69ece4', '#55dcd4', '#8ef5ee'], 22), side: noiseTex(['#69ece4', '#45c9c1', '#8ef5ee'], 23) },
  { id: 'leaves', top: noiseTex(['#3f8a2a', '#2f7020', '#4f9e36', '#2a5e1c'], 24), side: noiseTex(['#3f8a2a', '#2f7020', '#4f9e36', '#2a5e1c'], 25) },
  { id: 'glass', top: framed(() => 'rgba(200,235,255,.25)', '#e8f6ff'), side: framed((x, y) => (x === y + 1 || x === y + 2 ? 'rgba(255,255,255,.7)' : 'rgba(200,235,255,.25)'), '#e8f6ff') },
  { id: 'pumpkin', top: tex((x, y) => (x >= 3 && x <= 4 && y >= 3 && y <= 4 ? '#5a7a2a' : ['#e08a1e', '#d27c14'][(x + y) % 2])), side: tex((x) => ['#e08a1e', '#c87010', '#e89a30', '#c87010'][x % 4]) },
  { id: 'melon', top: noiseTex(['#7bbf3a', '#6aaa2e'], 26), side: tex((x) => (x % 3 === 0 ? '#b8e06a' : '#5f9e2a')) },
  { id: 'ice', top: noiseTex(['#9cc8ff', '#8ab9f5', '#b4d6ff'], 27), side: noiseTex(['#9cc8ff', '#7eaef0', '#b4d6ff'], 28) },
  { id: 'obsidian', top: noiseTex(['#1c1428', '#2a1d3d', '#120d1a', '#3b2857'], 29), side: noiseTex(['#1c1428', '#2a1d3d', '#120d1a', '#3b2857'], 30) },
  { id: 'netherrack', top: noiseTex(['#7a2f2f', '#6b2626', '#8c3a3a', '#5c1f1f'], 31), side: noiseTex(['#7a2f2f', '#6b2626', '#8c3a3a', '#5c1f1f'], 32) },
  { id: 'magma', top: tex((x, y) => ((x * 3 + y * 5) % 7 === 0 ? '#ffb02e' : ['#7a2a12', '#5e1f0c'][(x + y) % 2])), side: tex((x, y) => ((x * 5 + y * 3) % 7 === 0 ? '#ffb02e' : ['#7a2a12', '#5e1f0c'][(x * y) % 2])) },
  { id: 'brick', top: brick(33), side: brick(34) },
  { id: 'bookshelf', top: planks(PLANK, '#8a6a3f', 35),
    side: (() => { const r = rng(36); const cols = ['#a33', '#3a6fb0', '#3e8f4a', '#c9a23a', '#7a3fa0', '#d0d0d0']; const c = Array.from({ length: 8 }, () => cols[Math.floor(r() * cols.length)]); return tex((x, y) => (y === 0 || y === 7 || y === 4 ? '#8a6a3f' : x === 0 || x === 7 ? '#b8945f' : c[x])); })() },
  { id: 'crafting', top: tex((x, y) => (x === 0 || y === 0 || x === 7 || y === 7 ? '#6b4a26' : x === 3 || y === 3 || x === 5 || y === 5 ? '#8a6a3f' : '#c29e69')),
    side: tex((x, y) => (y === 0 ? '#6b4a26' : (x === 2 && y > 1 && y < 6) || (y === 2 && x > 0 && x < 4) ? '#7d7d7d' : (x === 5 && y > 1) ? '#6b4a26' : ['#b8945f', '#ad8954'][(x + y) % 2])) },
  { id: 'snow', top: noiseTex(['#f4f8fb', '#e8eef3', '#ffffff'], 37), side: (() => { const d = noiseTex(DIRT, 38); return tex((x, y) => (y < 3 || (y === 3 && x % 2) ? ['#f4f8fb', '#e8eef3'][(x + y) % 2] : d[y][x])); })() },
  { id: 'slime', top: tex((x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? '#4aa62e' : '#7fd65a')), side: tex((x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? (x === 3 && y === 3 ? '#2d6a1c' : '#4aa62e') : '#7fd65a')) },
  { id: 'amethyst', top: noiseTex(['#9b6ad6', '#8456c2', '#b78ae8', '#6e44a8'], 39), side: noiseTex(['#9b6ad6', '#8456c2', '#b78ae8', '#6e44a8'], 40) },
  { id: 'redstone', top: specks(noiseTex(STONE, 41), '#e0281e', SPOTS), side: specks(noiseTex(STONE, 42), '#e0281e', SPOTS.slice(1)) },
  { id: 'lapis', top: specks(noiseTex(STONE, 43), '#2f5fd0', SPOTS), side: specks(noiseTex(STONE, 44), '#2f5fd0', SPOTS.slice(0, 7)) },
];
const ICON_BGS = ['#2ecf8a', '#ffc93c', '#4aa8ff', '#8b5cf6', '#ff6fae', '#ff5a5a', '#ff9640', '#14b8a6', '#2a2f3a', '#e9edf2', ''];

function shadeHex(c, k) {
  if (c.startsWith('rgba')) return c;
  let n = c.replace('#', '');
  if (n.length === 3) n = n.split('').map((x) => x + x).join('');
  const v = parseInt(n, 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * k)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** Рисует иконку: фон-плашка и изометрический блок. size — сторона в пикселях. */
function drawBlockIcon(canvas, block, bg, size) {
  canvas.width = size;
  canvas.height = size;
  const c = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!c) return;
  c.clearRect(0, 0, size, size);
  if (bg) {
    const r = size * 0.22;
    c.beginPath();
    c.moveTo(r, 0); c.arcTo(size, 0, size, size, r); c.arcTo(size, size, 0, size, r); c.arcTo(0, size, 0, 0, r); c.arcTo(0, 0, size, 0, r);
    const g = c.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, shadeHex(bg, 1.12));
    g.addColorStop(1, shadeHex(bg, 0.9));
    c.fillStyle = g;
    c.fill();
  }
  const e = size * (bg ? 0.36 : 0.46);
  const cx = size / 2, cy = size / 2 + e * 0.02;
  const k = 0.866;
  const A = [cx, cy - e], R = [cx + e * k, cy - e / 2], F = [cx, cy], L = [cx - e * k, cy - e / 2];
  // мягкая тень под блоком
  c.save();
  c.fillStyle = 'rgba(0,0,0,.22)';
  c.beginPath();
  c.ellipse(cx, cy + e * 1.02, e * 0.95, e * 0.26, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  const face = (t, O, U, V, k2) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const col = t[y][x];
      if (!col) continue;
      const p = (a, b) => [O[0] + U[0] * a + V[0] * b, O[1] + U[1] * a + V[1] * b];
      const q = [p(x, y), p(x + 1, y), p(x + 1, y + 1), p(x, y + 1)];
      c.beginPath();
      c.moveTo(q[0][0], q[0][1]);
      for (let i = 1; i < 4; i++) c.lineTo(q[i][0], q[i][1]);
      c.closePath();
      const fill = shadeHex(col, k2);
      c.fillStyle = fill;
      c.fill();
      if (!col.startsWith('rgba')) { c.strokeStyle = fill; c.lineWidth = Math.max(0.6, size / 300); c.stroke(); }
    }
  };
  const d = (P, Q) => [(Q[0] - P[0]) / 8, (Q[1] - P[1]) / 8];
  face(block.side, L, d(L, F), [0, e / 8], 0.82);
  face(block.side, F, d(F, R), [0, e / 8], 0.64);
  face(block.top, A, d(A, R), d(A, L), 1.04);
  // тонкий контур — как у остальных значков лаунчера
  c.strokeStyle = 'rgba(0,0,0,.35)';
  c.lineWidth = Math.max(1, size / 128);
  c.beginPath();
  c.moveTo(A[0], A[1]); c.lineTo(R[0], R[1]); c.lineTo(R[0], R[1] + e); c.lineTo(F[0], F[1] + e); c.lineTo(L[0], L[1] + e); c.lineTo(L[0], L[1]); c.closePath();
  c.stroke();
}

const randomIconPick = () => ({
  block: ICON_BLOCKS[Math.floor(Math.random() * ICON_BLOCKS.length)],
  bg: ICON_BGS[Math.floor(Math.random() * (ICON_BGS.length - 1))],
});
/** PNG иконки для сохранения в сборку. */
function iconPickPng(pick) {
  const out = h('canvas');
  drawBlockIcon(out, pick.block, pick.bg, 256);
  return out.toDataURL('image/png');
}

/** Редактор. С opts.onPick — только выбирает (окно создания сборки), без — сразу сохраняет в сборку. */
function openIconEditor(inst, opts = {}) {
  const dlg = modal('760px');
  dlg.classList.add('icon-editor');
  const pick = opts.initial ? { ...opts.initial } : { block: ICON_BLOCKS[0], bg: ICON_BGS[0] };
  const big = h('canvas', { class: 'ie-big' });
  const smalls = [64, 40, 24].map((s) => h('canvas', { class: 'ie-small', style: `width:${s}px;height:${s}px` }));
  const paint = () => {
    drawBlockIcon(big, pick.block, pick.bg, 320);
    smalls.forEach((cv, i) => drawBlockIcon(cv, pick.block, pick.bg, [128, 80, 48][i]));
    for (const b of dlg.querySelectorAll('.ie-sym')) b.classList.toggle('on', b.dataset.id === pick.block.id);
    for (const b of dlg.querySelectorAll('.ie-bg')) b.classList.toggle('on', b.dataset.bg === pick.bg);
  };
  const bgRow = h('div', { class: 'ie-bgs' }, ...ICON_BGS.map((bg) => {
    const b = h('button', { class: 'ie-bg' + (bg ? '' : ' none'), title: bg ? '' : tr('Без фона'), 'data-bg': bg, onclick: () => { pick.bg = bg; paint(); } });
    if (bg) b.style.background = bg;
    return b;
  }));
  const grid = h('div', { class: 'ie-grid' }, ...ICON_BLOCKS.map((blk) => {
    const cv = h('canvas', { style: 'width:52px;height:52px' });
    drawBlockIcon(cv, blk, '', 104);
    return h('button', { class: 'ie-sym', 'data-id': blk.id, onclick: () => { pick.block = blk; paint(); } }, cv);
  }));
  const randomize = () => {
    pick.block = ICON_BLOCKS[Math.floor(Math.random() * ICON_BLOCKS.length)];
    pick.bg = ICON_BGS[Math.floor(Math.random() * (ICON_BGS.length - 1))];
    paint();
  };
  const save = async () => {
    if (opts.onPick) { opts.onPick({ ...pick }); dlg.close(); return; }
    try {
      await window.api.call('instances:setIconPng', inst.id, iconPickPng(pick));
      await refreshInstances();
      dlg.close();
      toast('Иконка обновлена');
      render();
    } catch (e) { toast(e.message, true); }
  };
  dlg.append(
    h('h1', {}, 'Редактор иконки'),
    h('div', { class: 'ie-body' },
      h('div', { class: 'ie-left' },
        h('div', { class: 'ie-preview' }, big, h('div', { class: 'ie-smalls' }, ...smalls)),
        h('button', { class: 'btn', style: 'width:100%;justify-content:center', onclick: randomize }, icon('refresh'), 'Случайно')),
      h('div', { class: 'ie-right' },
        h('div', { class: 'ie-label' }, 'Фон'), bgRow,
        h('div', { class: 'ie-label', style: 'margin-top:14px' }, 'Блок'), grid)),
    h('div', { class: 'row', style: 'justify-content:space-between;margin-top:16px' },
      h('span', { class: 'meta' }, 'Соберите иконку из фона и блока.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => dlg.close() }, 'Отмена'),
        h('button', { class: 'btn primary', onclick: save }, icon('check'), opts.onPick ? 'Выбрать' : 'Сохранить иконку'))));
  showModal(dlg);
  paint();
}

// ---------- аккаунты ----------
/** Аватар аккаунта: лицо скина (у лицензии) или буква. Лица кэшируются. */
const faceCache = new Map(); // accId -> dataURL | null
function accountAvatar(acc, size = 30) {
  const box = h('div', { class: 'avatar', style: `width:${size}px;height:${size}px` }, acc.name.slice(0, 1).toUpperCase());
  const paint = (url) => {
    if (!url) return;
    const img = h('img', { class: 'face', src: url, alt: '' });
    box.replaceChildren(img);
    box.classList && box.classList.add ? box.classList.add('hasface') : (box.className += ' hasface');
  };
  if (acc.type !== 'msa' && acc.type !== 'ely' && acc.type !== 'offline') return box;
  if (faceCache.has(acc.id)) { paint(faceCache.get(acc.id)); return box; }
  window.api.call('skins:ofAccount', acc.id).then((sk) => skinFace(sk && sk.image)).then((url) => {
    faceCache.set(acc.id, url || null);
    paint(url);
  }).catch(() => faceCache.set(acc.id, null));
  return box;
}

/** Лицо из текстуры скина (8×8 + второй слой), увеличенное без размытия. */
function skinFace(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl || typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
        g.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
        resolve(c.toDataURL());
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function renderAccounts() {
  const root = h('div', { style: 'width:100%' });
  root.append(h('h1', {}, 'Аккаунты'), h('p', { class: 'sub' }, 'Вход через Microsoft (лицензия) или офлайн-профиль по нику (без лицензии).'));
  const list = state.accounts.list;
  if (!list.length) root.append(h('div', { class: 'empty', style: 'margin-bottom:16px' }, 'Аккаунтов пока нет.'));
  for (const a of list) {
    const sel = a.id === state.accounts.selected;
    const kindLabel = a.type === 'offline' ? 'Офлайн-профиль (без входа)' : a.type === 'ely' ? 'Аккаунт Ely.by (скины и авторизация)' : 'Microsoft';
    root.append(h('div', { class: 'item' },
      accountAvatar(a, 44),
      h('div', { class: 'body' },
        h('div', { class: 'title' }, a.name, ' ', sel ? h('span', { class: 'badge run' }, 'выбран') : null),
        h('div', { class: 'meta' }, kindLabel)),
      (a.type === 'msa' || a.type === 'ely') ? h('button', { class: 'btn small', onclick: () => go({ name: 'skins' }) }, icon('shirt'), 'Скин') : null,
      sel ? null : h('button', { class: 'btn small', onclick: async () => { await quiet(call('accounts:select', a.id)); await refreshAccounts(); state.skins.current = null; render(); } }, 'Выбрать'),
      h('button', { class: 'iconbtn', title: 'Удалить', onclick: async () => { await quiet(call('accounts:remove', a.id)); faceCache.delete(a.id); await refreshAccounts(); render(); } }, icon('trash'))));
  }
  const nick = offlineNickInput(submitOfflineNick);
  root.append(
    h('h2', {}, 'Добавить аккаунт'),
    h('div', { class: 'panel', style: 'margin-bottom:16px' },
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: microsoftLogin }, 'Войти через Microsoft'),
        h('button', { class: 'btn', onclick: openElyLoginDialog }, 'Войти через Ely.by'))),
    h('h2', {}, 'Ely.by — скины и вход для пиратки'),
    h('div', { class: 'panel', style: 'margin-bottom:16px' },
      h('p', { class: 'meta', style: 'margin:0 0 12px' }, 'Бесплатная система скинов, плащей и авторизации для игры без лицензии Microsoft. Скины видны в лаунчере и в игре.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: openElyLoginDialog }, 'Войти через Ely.by'),
        h('button', { class: 'btn', onclick: () => openLink('https://ely.by') }, icon('link'), 'Сайт Ely.by'))),
    h('h2', {}, 'Офлайн-профиль'),
    h('div', { class: 'panel' },
      h('p', { class: 'meta', style: 'margin:0 0 12px' }, 'Игра под любым ником без входа и лицензии — одиночная игра, локальная сеть (LAN) и серверы без проверки лицензии. На лицензионные серверы (Hypixel и др.) так не зайти, скин и плащ с серверов Mojang не загружаются.'),
      h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:220px' }, nick), h('button', { class: 'btn', onclick: () => submitOfflineNick(nick) }, icon('plus'), 'Добавить'))));
  return root;
}

function openElyLoginDialog() {
  const dlg = modal('420px');
  const login = h('input', { placeholder: 'Логин или почта Ely.by', autocomplete: 'username', spellcheck: 'false' });
  const pass = h('input', { type: 'password', placeholder: 'Пароль', autocomplete: 'current-password' });
  const totp = h('input', { placeholder: 'Код 2FA (если включён)', inputmode: 'numeric', maxlength: '12' });
  const submit = h('button', { class: 'btn primary' }, 'Войти');
  const reg = h('button', { class: 'btn', onclick: () => openLink('https://account.ely.by/register') }, icon('link'), 'Регистрация на Ely.by');
  const cancel = h('button', { class: 'btn ghost', onclick: () => dlg.close() }, 'Отмена');
  const errBox = h('div', { class: 'meta', style: 'color:var(--danger);display:none' });

  const doLogin = async () => {
    submit.disabled = true;
    errBox.style.display = 'none';
    try {
      const acc = await window.api.call('accounts:elyLogin', login.value, pass.value, totp.value);
      dlg.close();
      if (acc && acc.id) faceCache.delete(acc.id);
      state.skins.current = null;
      toast('Вход выполнен');
      await refreshAccounts();
      render();
    } catch (e) {
      submit.disabled = false;
      const msg = String(e.message || e);
      if (/2FA|двухфактор/i.test(msg)) totp.focus();
      errBox.textContent = tr(msg);
      errBox.style.display = '';
    }
  };
  submit.addEventListener('click', doLogin);
  for (const el of [login, pass, totp]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });

  dlg.append(
    h('h1', {}, 'Войти через Ely.by'),
    h('p', { class: 'sub' }, 'Бесплатная система скинов, плащей и авторизации для игры без лицензии Microsoft. Скины видны в лаунчере и в игре.'),
    h('div', { class: 'field' }, h('label', {}, 'Логин или почта Ely.by'), login),
    h('div', { class: 'field' }, h('label', {}, 'Пароль'), pass),
    h('div', { class: 'field' }, h('label', {}, 'Код 2FA (если включён)'), totp),
    errBox,
    h('div', { class: 'row', style: 'margin-top:16px' }, reg, h('div', { class: 'spacer' }), cancel, submit));
  showModal(dlg);
  login.focus();
}

async function microsoftLogin() {
  // Окно входа Microsoft открывается поверх лаунчера и закрывается само после входа.
  try {
    await window.api.call('accounts:msLogin');
    toast('Вход выполнен');
  } catch (e) {
    toast(e.message, true);
  }
  await refreshAccounts();
  render();
}

// ---------- скриншоты ----------
const dayKey = (t) => new Date(t).toDateString();
function dayLabel(t) {
  const d = new Date(t);
  const now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (days === 0) return 'Сегодня';
  if (days === 1) return 'Вчера';
  return d.toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' });
}

// превью грузим по мере прокрутки и не больше 4 одновременно
const thumbQueue = [];
let thumbActive = 0;
function loadThumb(img, s) {
  thumbQueue.push({ img, s });
  pumpThumbs();
}
function pumpThumbs() {
  while (thumbActive < 4 && thumbQueue.length) {
    const { img, s } = thumbQueue.shift();
    if (img.isConnected === false) continue;
    thumbActive++;
    window.api.call('screenshots:thumb', s.instId, s.file)
      .then((url) => { img.src = url; img.className = 'ready'; })
      .catch(() => { img.className = 'bad'; })
      .finally(() => { thumbActive--; pumpThumbs(); });
  }
}
const lazyThumbs = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      lazyThumbs.unobserve(e.target);
      loadThumb(e.target, e.target._shot);
    }
  }, { rootMargin: '300px' })
  : null;

async function loadShots() {
  const st = state.shots;
  st.loading = true;
  try {
    st.items = await window.api.call('screenshots:list');
  } catch (e) {
    st.items = [];
    toast(e.message, true);
  }
  st.loading = false;
  if (route().name === 'screenshots') drawShots();
}

function shownShots() {
  const st = state.shots;
  let list = (st.items || []).filter((s) => st.inst === 'all' || s.instId === st.inst);
  if (st.sort === 'old') list = [...list].sort((a, b) => a.mtime - b.mtime);
  else if (st.sort === 'size') list = [...list].sort((a, b) => b.size - a.size);
  else list = [...list].sort((a, b) => b.mtime - a.mtime);
  return list;
}

function renderScreenshots() {
  const st = state.shots;
  const instSel = h('select', { title: 'Сборка' }, h('option', { value: 'all' }, 'Все сборки и версии'),
    ...state.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${i.mcVersion}`)));
  instSel.value = st.inst;
  instSel.addEventListener('change', () => { st.inst = instSel.value; drawShots(); });
  const sortSel = h('select', { title: 'Сортировка' },
    h('option', { value: 'new' }, 'Сначала новые'),
    h('option', { value: 'old' }, 'Сначала старые'),
    h('option', { value: 'size' }, 'По размеру'));
  sortSel.value = st.sort;
  sortSel.addEventListener('change', () => { st.sort = sortSel.value; drawShots(); });
  const root = h('div', { class: 'shots-page' });
  root.append(
    h('h1', {}, 'Скриншоты'),
    h('p', { class: 'sub' }, 'Все скриншоты из ваших сборок. В игре они делаются клавишей F2.'),
    h('div', { class: 'toolbar' }, instSel, sortSel, h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: loadShots }, icon('refresh'), 'Обновить'),
      st.inst !== 'all' ? h('button', { class: 'btn', onclick: () => quiet(call('screenshots:openFolder', st.inst)) }, icon('folder'), 'Открыть папку') : null),
    h('div', { id: 'shots-body', class: 'shots-body' }));
  setTimeout(() => { if (st.items == null && !st.loading) quiet(loadShots()); else drawShots(); }, 0);
  return root;
}

function drawShots() {
  const box = $('#shots-body');
  if (!box) return;
  const st = state.shots;
  box.replaceChildren();
  if (st.items == null || st.loading) return box.append(h('div', { class: 'empty' }, 'Загружаю…'));
  const list = shownShots();
  if (!list.length) return box.append(h('div', { class: 'empty' }, st.items.length ? 'В этой сборке скриншотов нет.' : 'Пока нет ни одного скриншота. Нажмите F2 в игре — снимок появится здесь.'));
  const byDay = st.sort !== 'size';
  let grid = null;
  let lastDay = null;
  list.forEach((s, idx) => {
    if (!grid || (byDay && dayKey(s.mtime) !== lastDay)) {
      if (byDay) box.append(h('h2', { class: 'daytitle' }, dayLabel(s.mtime)));
      grid = h('div', { class: 'shots' });
      box.append(grid);
      lastDay = dayKey(s.mtime);
    }
    const img = h('img', { alt: '', decoding: 'async' });
    img._shot = s;
    if (lazyThumbs) lazyThumbs.observe(img); else if (idx < 24) loadThumb(img, s);
    grid.append(h('button', { class: 'shot', title: s.file, onclick: () => openShot(list, idx) },
      img,
      h('span', { class: 'cap' }, s.instName, ' · ', new Date(s.mtime).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }))));
  });
}

async function openShot(list, idx) {
  const s = list[idx];
  const dlg = modal('min(96vw, 1440px)');
  const pic = h('img', { class: 'shotfull', alt: s.file });
  const info = h('div', { class: 'meta' }, `${s.instName} · Minecraft ${s.mcVersion} · ${new Date(s.mtime).toLocaleString(loc())} · ${(s.size / 1048576).toFixed(1)} ${tr('МБ')}`);
  const act = (label, ch, ic) => h('button', { class: 'btn small', onclick: () => quiet(call(ch, s.instId, s.file).then(() => { if (ch === 'screenshots:copy') toast('Скопировано в буфер обмена'); })) }, icon(ic), label);
  const del = h('button', { class: 'btn small danger', onclick: async () => {
    if (!(await ask('Переместить скриншот в корзину?', { ok: 'В корзину', danger: true }))) return;
    try {
      await call('screenshots:remove', s.instId, s.file);
      state.shots.items = state.shots.items.filter((x) => x !== s);
      dlg.close();
      drawShots();
    } catch { /* тост уже показан */ }
  } }, icon('trash'), 'В корзину');
  dlg.append(pic, info,
    h('div', { class: 'row', style: 'margin-top:12px;flex-wrap:wrap' },
      act('Копировать', 'screenshots:copy', 'filePlus'), act('Открыть', 'screenshots:open', 'image'), act('Показать в папке', 'screenshots:reveal', 'folder'), del,
      h('div', { class: 'spacer' }),
      idx > 0 ? h('button', { class: 'btn small', onclick: () => { dlg.close(); openShot(list, idx - 1); } }, icon('back'), 'Назад') : null,
      idx < list.length - 1 ? h('button', { class: 'btn small', onclick: () => { dlg.close(); openShot(list, idx + 1); } }, 'Дальше', icon('fwd')) : null,
      h('button', { class: 'btn small', onclick: () => dlg.close() }, 'Закрыть')));
  showModal(dlg);
  try { pic.src = await window.api.call('screenshots:full', s.instId, s.file); } catch (e) { info.textContent = tr(e.message); }
}

// ---------- скины ----------
/** Рисует скин анфас (с наложенным слоем) на маленьком canvas; увеличение — стилем. */
function drawSkin(canvas, dataUrl, variant) {
  if (typeof Image === 'undefined' || !dataUrl) return;
  const img = new Image();
  img.onload = () => {
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 16;
    canvas.height = 32;
    ctx.imageSmoothingEnabled = false;
    const modern = img.height >= 64;
    const aw = variant === 'slim' ? 3 : 4;
    const part = (sx, sy, w, hh, dx, dy, flip) => {
      if (!flip) return ctx.drawImage(img, sx, sy, w, hh, dx, dy, w, hh);
      ctx.save();
      ctx.translate(dx + w, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, w, hh, 0, 0, w, hh);
      ctx.restore();
    };
    part(8, 8, 8, 8, 4, 0);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, aw, 12, 4 - aw, 8);
    modern ? part(36, 52, aw, 12, 12, 8) : part(44, 20, aw, 12, 12, 8, true);
    part(4, 20, 4, 12, 4, 20);
    modern ? part(20, 52, 4, 12, 8, 20) : part(4, 20, 4, 12, 8, 20, true);
    part(40, 8, 8, 8, 4, 0);
    if (modern) {
      part(20, 36, 8, 12, 4, 8);
      part(44, 36, aw, 12, 4 - aw, 8);
      part(52, 52, aw, 12, 12, 8);
      part(4, 36, 4, 12, 4, 20);
      part(4, 52, 4, 12, 8, 20);
    }
  };
  img.src = dataUrl;
}
const skinCanvas = (dataUrl, variant) => {
  const c = h('canvas', { class: 'skinpv', width: '16', height: '32' });
  drawSkin(c, dataUrl, variant);
  return c;
};
/** 3D-модель скина (вращается мышью). Если 3D недоступно — плоская картинка. */
const skinView = (dataUrl, variant, opts = {}) => {
  if (!window.Skin3D) return skinCanvas(dataUrl, variant);
  const v = window.Skin3D.create({ interactive: true, ...opts });
  v.title = tr('Потяните мышью, чтобы повернуть; двойной щелчок — сбросить');
  if (dataUrl) v.setSkin(dataUrl, variant);
  return v;
};

async function loadSkins(force = false) {
  const st = state.skins;
  if (!st.launchersChecked) {
    st.launchersChecked = true;
    try {
      const r = await window.api.call('skins:importLaunchers');
      if (r && r.added) toast(`Из гардероба других лаунчеров добавлено скинов: ${r.added}`);
    } catch { /* не страшно */ }
  }
  const redraw = () => { if (route().name === 'skins') drawSkins(); };
  // список и текущий скин грузятся одновременно, а не по очереди
  const listP = window.api.call('skins:list')
    .then((l) => { st.list = l; })
    .catch((e) => { st.list = []; toast(e.message, true); })
    .then(redraw);
  let curP = Promise.resolve();
  if (state.accounts.list.length) {
    st.currentErr = null;
    curP = window.api.call('skins:current', force)
      .then((c) => { st.current = c; })
      .catch((e) => { st.current = null; st.currentErr = e.message; })
      .then(redraw);
  }
  await Promise.all([listP, curP]);
}

async function importSkins(paths) {
  let res;
  try {
    res = Array.isArray(paths) ? await window.api.call('skins:importPaths', paths) : await window.api.call('skins:import');
  } catch (e) { toast(e.message, true); return; }
  if (!res) return;
  const okN = res.filter((r) => !r.error).length;
  const bad = res.filter((r) => r.error);
  if (okN) toast(`Добавлено скинов: ${okN}`);
  for (const b of bad) toast(`${b.name}: ${b.error}`, true);
  await loadSkins();
}

/** Лицевая сторона плаща (10×16 из текстуры) — маленькая картинка для выбора. */
function capeThumb(dataUrl) {
  const c = h('canvas', { class: 'capepv', width: '10', height: '16' });
  if (dataUrl && typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      const g = c.getContext && c.getContext('2d');
      if (!g) return;
      const k = img.width / 64;
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 1 * k, 1 * k, 10 * k, 16 * k, 0, 0, 10, 16);
    };
    img.src = dataUrl;
  }
  return c;
}

function capesPanel(st) {
  const capes = st.current.capes || [];
  const pick = async (id) => {
    try {
      await call('skins:setCape', id);
      toast(id ? 'Плащ надет' : 'Плащ снят');
      st.current = null;
      drawSkins();
      await loadSkins(true);
    } catch { /* тост уже показан */ }
  };
  const none = !capes.some((c) => c.active);
  return h('div', { class: 'panel', style: 'margin-bottom:18px' },
    h('h2', {}, 'Плащ'),
    !capes.length
      ? h('div', { class: 'meta' }, 'У этого аккаунта нет плащей. Плащи выдаёт Mojang (Minecon, Migrator, за покупки и события) — когда они появятся, их можно будет надевать здесь.')
      : h('div', { class: 'capes' },
        h('button', { class: 'capecard' + (none ? ' active' : ''), onclick: () => !none && pick(null) }, h('div', { class: 'capenone' }, '✕'), h('div', { class: 'meta' }, 'Без плаща')),
        ...capes.map((c) => h('button', { class: 'capecard' + (c.active ? ' active' : ''), title: c.alias, onclick: () => !c.active && pick(c.id) }, capeThumb(c.image), h('div', { class: 'meta' }, raw(c.alias))))));
}

function accountSkinsPanel(st) {
  const list = st.current.accountSkins || [];
  return h('div', { class: 'panel', style: 'margin-bottom:18px' },
    h('h2', {}, 'Скины на аккаунте'),
    h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Mojang хранит на аккаунте только то, что сейчас надето; старые скины лежат в библиотеке ниже.'),
    h('div', { class: 'skins' }, ...list.map((sk) => h('div', { class: 'skincard' },
      skinView(sk.image, sk.variant, { size: 170 }),
      h('div', { class: 'title' }, sk.active ? 'Надет сейчас' : 'На аккаунте'),
      h('button', { class: 'btn small', onclick: () => quiet(call('skins:addImage', sk.image, st.current.name || 'Мой скин', sk.variant).then(() => { toast('Сохранено в библиотеку'); return loadSkins(); })) }, 'В библиотеку')))));
}

const SKIN_REGIONS = [
  { id: 'all', name: 'Весь лист 64×64', rects: [] },
  { id: 'head', name: 'Голова (лицо)', rects: [[8, 8, 8, 8], [0, 8, 8, 8], [16, 8, 8, 8], [24, 8, 8, 8], [8, 0, 8, 8], [16, 0, 8, 8]] },
  { id: 'hat', name: 'Внешний слой (шапка)', rects: [[40, 8, 8, 8], [32, 8, 8, 8], [48, 8, 8, 8], [56, 8, 8, 8], [40, 0, 8, 8], [48, 0, 8, 8]] },
  { id: 'body', name: 'Тело', rects: [[20, 20, 8, 12], [16, 20, 4, 12], [28, 20, 4, 12], [32, 20, 8, 12], [20, 16, 8, 4]] },
  { id: 'arm', name: 'Правая рука', rects: [[44, 20, 4, 12], [40, 20, 4, 12], [48, 20, 4, 12], [52, 20, 4, 12], [44, 16, 4, 4]] },
  { id: 'leg', name: 'Правая нога', rects: [[4, 20, 4, 12], [0, 20, 4, 12], [8, 20, 4, 12], [12, 20, 4, 12], [4, 16, 4, 4]] },
];

function fillBaseSteve(ctx) {
  ctx.clearRect(0, 0, 64, 64);
  const fill = (x, y, w, hgt, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, hgt); };
  // Голова
  fill(0, 0, 32, 16, '#c69072');
  fill(0, 0, 32, 10, '#3a2618');
  fill(8, 8, 8, 8, '#e0ac8c');
  fill(8, 8, 8, 2, '#3a2618');
  fill(9, 12, 1, 1, '#ffffff'); fill(10, 12, 1, 1, '#2f65d8');
  fill(13, 12, 1, 1, '#2f65d8'); fill(14, 12, 1, 1, '#ffffff');
  fill(11, 14, 2, 1, '#8c533e');
  // Тело + руки + ноги
  fill(16, 16, 24, 16, '#2396a3');
  fill(40, 16, 16, 16, '#1f8390');
  fill(40, 26, 16, 6, '#d9a484');
  fill(0, 16, 16, 16, '#2f4587');
  fill(0, 28, 16, 4, '#3a3e48');
  fill(16, 48, 16, 16, '#2f4587');
  fill(16, 60, 16, 4, '#3a3e48');
  fill(32, 48, 16, 16, '#1f8390');
  fill(32, 58, 16, 6, '#d9a484');
}

function openSkinEditor(existing = null, existingUrl = null) {
  const dlg = modal('860px');
  const tex = document.createElement('canvas');
  tex.width = 64; tex.height = 64;
  const tctx = tex.getContext('2d', { willReadFrequently: true });

  const zoom = document.createElement('canvas');
  zoom.width = 320; zoom.height = 320;
  zoom.className = 'skinedit-canvas';
  const zctx = zoom.getContext('2d');

  let variant = (existing && existing.variant) || 'classic';
  const pv = skinView(null, variant, { size: 220, autoRotate: false });
  const nameInput = h('input', { value: (existing && existing.name ? existing.name + tr(' (ред.)') : tr('Мой скин')), maxlength: '40', placeholder: 'Название скина' });

  let tool = 'draw'; // draw | erase | fill | pick
  let color = '#4a86ff';
  let region = 'head';
  let showGrid = true;
  const undoStack = [];

  const pushUndo = () => {
    undoStack.push(tctx.getImageData(0, 0, 64, 64));
    if (undoStack.length > 30) undoStack.shift();
  };

  const syncAll = () => {
    zctx.clearRect(0, 0, 320, 320);
    zctx.imageSmoothingEnabled = false;
    zctx.drawImage(tex, 0, 0, 320, 320);
    if (showGrid) {
      zctx.strokeStyle = 'rgba(255,255,255,0.08)';
      zctx.lineWidth = 1;
      for (let i = 1; i < 64; i++) {
        zctx.beginPath(); zctx.moveTo(i * 5 + 0.5, 0); zctx.lineTo(i * 5 + 0.5, 320); zctx.stroke();
        zctx.beginPath(); zctx.moveTo(0, i * 5 + 0.5); zctx.lineTo(320, i * 5 + 0.5); zctx.stroke();
      }
    }
    const reg = SKIN_REGIONS.find((r) => r.id === region);
    if (reg && reg.rects.length) {
      zctx.strokeStyle = 'rgba(74, 134, 255, 0.9)';
      zctx.lineWidth = 1.5;
      for (const [rx, ry, rw, rh] of reg.rects) {
        zctx.strokeRect(rx * 5 + 0.5, ry * 5 + 0.5, rw * 5 - 1, rh * 5 - 1);
      }
    }
    const url = tex.toDataURL('image/png');
    if (pv.setSkin) pv.setSkin(url, variant);
  };

  if (existingUrl) {
    const img = new Image();
    img.onload = () => { tctx.clearRect(0, 0, 64, 64); tctx.drawImage(img, 0, 0, 64, 64); syncAll(); };
    img.src = existingUrl;
  } else {
    fillBaseSteve(tctx);
    setTimeout(syncAll, 0);
  }

  const hexToRgba = (hex) => {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return [255, 255, 255, 255];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  };
  const floodFill = (sx, sy, rgba) => {
    const imgData = tctx.getImageData(0, 0, 64, 64);
    const d = imgData.data;
    const idx0 = (sy * 64 + sx) * 4;
    const target = [d[idx0], d[idx0 + 1], d[idx0 + 2], d[idx0 + 3]];
    if (target.every((v, i) => v === rgba[i])) return;
    const stack = [[sx, sy]];
    const seen = new Uint8Array(64 * 64);
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || x >= 64 || y < 0 || y >= 64) continue;
      const p = y * 64 + x;
      if (seen[p]) continue;
      const off = p * 4;
      if (d[off] !== target[0] || d[off + 1] !== target[1] || d[off + 2] !== target[2] || d[off + 3] !== target[3]) continue;
      seen[p] = 1;
      d[off] = rgba[0]; d[off + 1] = rgba[1]; d[off + 2] = rgba[2]; d[off + 3] = rgba[3];
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    tctx.putImageData(imgData, 0, 0);
  };

  const colorInput = h('input', { type: 'color', value: color });
  colorInput.addEventListener('input', () => { color = colorInput.value; });

  const paintAt = (ev, startStroke = false) => {
    const rect = zoom.getBoundingClientRect();
    const x = Math.max(0, Math.min(63, Math.floor(((ev.clientX - rect.left) / rect.width) * 64)));
    const y = Math.max(0, Math.min(63, Math.floor(((ev.clientY - rect.top) / rect.height) * 64)));
    if (tool === 'pick') {
      const px = tctx.getImageData(x, y, 1, 1).data;
      if (px[3] > 0) {
        color = '#' + [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
        colorInput.value = color;
      }
      return;
    }
    if (startStroke) pushUndo();
    if (tool === 'erase') tctx.clearRect(x, y, 1, 1);
    else if (tool === 'fill') floodFill(x, y, hexToRgba(color));
    else { tctx.fillStyle = color; tctx.fillRect(x, y, 1, 1); }
    syncAll();
  };

  let painting = false;
  zoom.addEventListener('pointerdown', (ev) => {
    painting = true;
    if (zoom.setPointerCapture) zoom.setPointerCapture(ev.pointerId);
    paintAt(ev, true);
  });
  zoom.addEventListener('pointermove', (ev) => { if (painting && (tool === 'draw' || tool === 'erase')) paintAt(ev, false); });
  const endPaint = () => { painting = false; };
  zoom.addEventListener('pointerup', endPaint);
  zoom.addEventListener('pointercancel', endPaint);

  const toolBtns = [];
  const toolSeg = h('div', { class: 'seg' }, ...[['draw', 'Кисть'], ['fill', 'Заливка'], ['erase', 'Ластик'], ['pick', 'Пипетка']].map(([k, lbl]) => {
    const b = h('button', { class: tool === k ? 'active' : '', onclick: () => { tool = k; toolBtns.forEach((x, i) => { x.className = ['draw', 'fill', 'erase', 'pick'][i] === tool ? 'active' : ''; }); } }, lbl);
    toolBtns.push(b);
    return b;
  }));

  const regSel = h('select', { title: 'Подсветка части скина' }, ...SKIN_REGIONS.map((r) => h('option', { value: r.id }, r.name)));
  regSel.value = region;
  regSel.addEventListener('change', () => { region = regSel.value; syncAll(); });

  const varSegBtns = [];
  const varSeg = h('div', { class: 'seg' }, ...[['classic', 'Классич.'], ['slim', 'Тонкие']].map(([k, lbl]) => {
    const b = h('button', { class: variant === k ? 'active' : '', onclick: () => { variant = k; varSegBtns.forEach((x, i) => { x.className = ['classic', 'slim'][i] === variant ? 'active' : ''; }); syncAll(); } }, lbl);
    varSegBtns.push(b);
    return b;
  }));

  const SWATCHES = ['#e0ac8c', '#c69072', '#3a2618', '#141824', '#ffffff', '#4a86ff', '#2ecf8a', '#e5534b', '#ffc857', '#9b6bff', '#2396a3', '#3a3e48'];
  const palRow = h('div', { class: 'skinedit-pal' }, colorInput, ...SWATCHES.map((sw) =>
    h('button', { class: 'skinedit-swatch', style: `background:${sw}`, title: sw, onclick: () => { color = sw; colorInput.value = sw; if (tool === 'erase' || tool === 'pick') { tool = 'draw'; toolBtns.forEach((x, i) => { x.className = i === 0 ? 'active' : ''; }); } } })));

  const saveLibBtn = h('button', {
    class: 'btn',
    onclick: async () => {
      saveLibBtn.disabled = true;
      try {
        await call('skins:addImage', tex.toDataURL('image/png'), nameInput.value.trim() || tr('Мой скин'), variant);
        dlg.close();
        toast('Скин сохранён в библиотеку');
        await loadSkins();
      } catch (e) {
        toast(e.message, true);
        saveLibBtn.disabled = false;
      }
    },
  }, 'Только в библиотеку');

  const saveBtn = h('button', {
    class: 'btn primary',
    onclick: async () => {
      saveBtn.disabled = true;
      try {
        const saved = await call('skins:addImage', tex.toDataURL('image/png'), nameInput.value.trim() || tr('Мой скин'), variant);
        const selAcc = state.accounts.list.find((a) => a.id === state.accounts.selected);
        if (selAcc && saved && saved.id) {
          await call('skins:apply', saved.id, variant);
          faceCache.delete(selAcc.id);
          toast('Скин сохранён и надет в игру');
        } else {
          toast('Скин сохранён в библиотеку');
        }
        dlg.close();
        state.skins.current = null;
        await loadSkins();
        render();
      } catch (e) {
        toast(e.message, true);
        saveBtn.disabled = false;
      }
    },
  }, icon('check'), 'Сохранить и надеть');

  dlg.append(
    h('h1', {}, 'Редактор скина (64×64)'),
    h('p', { class: 'sub' }, 'Рисуйте прямо в лаунчере с живым 3D-превью и сразу надевайте скин в игру.'),
    h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
      toolSeg,
      regSel,
      h('button', { class: 'btn small', onclick: () => { const prev = undoStack.pop(); if (prev) { tctx.putImageData(prev, 0, 0); syncAll(); } } }, 'Отменить'),
      h('button', { class: 'btn small', onclick: () => { pushUndo(); fillBaseSteve(tctx); syncAll(); } }, 'Шаблон Стива'),
      h('button', { class: 'btn small', onclick: () => { pushUndo(); tctx.clearRect(0, 0, 64, 64); syncAll(); } }, 'Очистить'),
      h('button', { class: 'btn small', onclick: () => { showGrid = !showGrid; syncAll(); } }, 'Сетка')),
    palRow,
    h('div', { class: 'skinedit-grid' },
      zoom,
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;align-items:flex-start' },
        pv,
        h('div', { class: 'field', style: 'width:100%' }, h('label', { style: 'margin-top:0' }, 'Название'), nameInput),
        varSeg)),
    closeRow(dlg, saveLibBtn, saveBtn)
  );
  showModal(dlg);
}

function renderSkins() {
  const st = state.skins;
  const root = h('div');
  root.append(
    h('h1', {}, 'Скины'),
    h('p', { class: 'sub' }, 'Храните скины здесь и меняйте их в один клик. Можно нарисовать свой скин или добавить PNG 64×64 (или 64×32).'),
    h('div', { class: 'toolbar' },
      h('button', { class: 'btn primary', onclick: () => openSkinEditor() }, icon('edit'), 'Создать скин'),
      h('button', { class: 'btn', onclick: () => importSkins() }, icon('plus'), 'Добавить PNG'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => { st.list = null; st.current = null; drawSkins(); quiet(loadSkins(true)); } }, icon('refresh'), 'Обновить')),
    h('div', { id: 'skins-body' }));
  setTimeout(() => { if (st.list == null) quiet(loadSkins()); else drawSkins(); }, 0);
  return root;
}

function drawSkins() {
  const box = $('#skins-body');
  if (!box) return;
  const st = state.skins;
  box.replaceChildren();
  const hasAcc = state.accounts.list.length > 0;
  const acc = state.accounts.list.find((a) => a.id === state.accounts.selected);
  const isEly = !!(acc && acc.type === 'ely');
  const isPirate = !!(acc && (acc.type === 'ely' || acc.type === 'offline'));
  const elyActions = isEly
    ? [
      h('p', { class: 'meta', style: 'margin:8px 0 0' }, 'Выбранный скин применяется в игру локально; при желании его также можно загрузить на ely.by/skins.'),
      h('button', { class: 'btn small', style: 'margin-top:8px', onclick: () => openLink('https://ely.by/skins') }, icon('link'), 'Открыть каталог скинов Ely.by'),
    ]
    : (isPirate ? [
      h('p', { class: 'meta', style: 'margin:8px 0 0' }, 'Локальный скин встраивается прямо в игру для этого профиля — не сбросится на Стива.'),
    ] : []);
  box.append(h('div', { class: 'panel', style: 'margin-bottom:18px' },
    h('h2', {}, hasAcc ? `Сейчас на аккаунте ${acc ? acc.name : ''}` : 'Аккаунт'),
    !hasAcc
      ? h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Чтобы менять скин, войдите в аккаунт Microsoft. Библиотеку скинов можно собирать и без входа.'),
        h('button', { class: 'btn small', onclick: () => go({ name: 'accounts' }) }, 'К аккаунтам'))
      : st.current
        ? h('div', { class: 'row skin-current' }, skinView(st.current.image, st.current.variant, { size: 300, autoRotate: true, cape: ((st.current.capes || []).find((c) => c.active) || {}).image || null }),
          h('div', {}, h('div', { class: 'title' }, st.current.variant === 'slim' ? 'Тонкие руки' : 'Классический'),
            st.current.image ? h('button', { class: 'btn small', style: 'margin-top:8px',
              onclick: () => quiet(call('skins:saveCurrent').then(() => { toast('Сохранено в библиотеку'); return loadSkins(); })) }, 'Сохранить в библиотеку') : null,
            ...elyActions))
        : isPirate
          ? h('div', {}, h('div', { class: 'meta' }, st.currentErr || 'Загружаю…'), ...elyActions)
          : h('div', { class: 'meta' }, st.currentErr || 'Загружаю…')));
  if (hasAcc && acc && acc.type === 'msa' && st.current && st.current.capes) box.append(capesPanel(st));
  if (hasAcc && acc && acc.type === 'msa' && st.current && (st.current.accountSkins || []).length) box.append(accountSkinsPanel(st));
  if (st.list == null) return box.append(h('div', { class: 'empty' }, 'Загружаю…'));
  if (!st.list.length) return box.append(h('div', { class: 'empty' }, 'В библиотеке пока нет скинов. Добавьте PNG-файл или перетащите его в окно. Скины из гардероба официального лаунчера появятся здесь сами.'));
  const grid = h('div', { class: 'skins' });
  for (const sk of st.list) {
    const variant = st.variantPick[sk.id] || sk.variant;
    const cv = skinView(null, variant, { size: 190 });
    const show = (url) => (cv.setSkin ? cv.setSkin(url, variant) : drawSkin(cv, url, variant));
    const urls = st.urls || (st.urls = new Map()); // картинки скинов не запрашиваем повторно
    if (urls.has(sk.id)) show(urls.get(sk.id));
    else window.api.call('skins:image', sk.id).then((url) => { urls.set(sk.id, url); show(url); }).catch(() => {});
    const seg = h('div', { class: 'seg' }, ...[['classic', 'Классич.'], ['slim', 'Тонкие']].map(([k, label]) =>
      h('button', { class: variant === k ? 'active' : '', onclick: async () => {
        st.variantPick[sk.id] = k;
        quiet(call('skins:update', sk.id, { variant: k }));
        sk.variant = k;
        drawSkins();
      } }, label)));
    grid.append(h('div', { class: 'skincard' },
      cv,
      seg,
      h('div', { class: 'row', style: 'justify-content:center' },
        h('button', { class: 'btn small primary', disabled: !hasAcc, title: hasAcc ? '' : 'Войдите в аккаунт', onclick: async () => {
          try {
            await call('skins:apply', sk.id, variant);
            if (acc && acc.id) faceCache.delete(acc.id);
            toast('Скин надет');
            st.current = null;
            quiet(loadSkins());
            render();
          } catch { /* тост уже показан */ }
        } }, 'Применить'),
        h('button', { class: 'iconbtn', title: 'Редактировать скин', onclick: () => openSkinEditor(sk, urls.get(sk.id)) }, icon('edit')),
        h('button', { class: 'iconbtn', title: 'Удалить', onclick: async () => {
          if (!(await ask('Удалить этот скин из библиотеки?', { ok: 'Удалить', danger: true }))) return;
          await quiet(call('skins:remove', sk.id));
          await loadSkins();
        } }, icon('trash')))));
  }
  box.append(grid);
}

// ---------- ИИ-помощник ----------
const AI_KEY_URL = 'https://aistudio.google.com/apikey';
const raw = (t) => document.createTextNode(t == null ? '' : String(t)); // ответы ИИ не переводим и не трогаем

/** Простая и безопасная разметка ответа (жирный, `код`, списки, заголовки, блоки кода, ссылки) — без innerHTML. */
function mdInline(text) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^)\s]+\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(raw(text.slice(last, m.index)));
    const t = m[0];
    if (t.startsWith('**')) out.push(h('b', {}, raw(t.slice(2, -2))));
    else if (t.startsWith('`')) out.push(h('code', {}, raw(t.slice(1, -1))));
    else {
      const mm = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(t);
      out.push(h('a', { href: '#', onclick: (e) => { e.preventDefault && e.preventDefault(); openLink(mm[2]); } }, raw(mm[1])));
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(raw(text.slice(last)));
  return out;
}
function md(text) {
  const box = h('div', { class: 'md' });
  const parts = String(text).split(/```[a-zA-Z0-9]*\n?/);
  parts.forEach((chunk, i) => {
    if (i % 2 === 1) {
      const code = chunk.replace(/\n$/, '');
      box.append(h('div', { class: 'md-code' }, h('pre', {}, raw(code)),
        h('button', { class: 'md-copy', type: 'button', title: 'Копировать', onclick: () => copyText(code) }, icon('copy'))));
      return;
    }
    let list = null;
    for (const line of chunk.split('\n')) {
      const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (li) {
        if (!list) { list = h(/^\s*\d/.test(line) ? 'ol' : 'ul', {}); box.append(list); }
        list.append(h('li', {}, mdInline(li[1])));
        continue;
      }
      list = null;
      const hd = /^\s*#{1,4}\s+(.*)$/.exec(line);
      if (hd) box.append(h('div', { class: 'mdh' }, mdInline(hd[1])));
      else if (line.trim()) box.append(h('p', {}, mdInline(line)));
    }
  });
  return box;
}

function renderAssistant() {
  const ai = state.ai || (state.ai = { messages: [], instId: undefined, withLogs: false, busy: false });
  if (ai.instId === undefined && state.instances.length) ai.instId = state.instances[0].id;
  const root = h('div', { class: 'ai-page' });
  if (!state.aiProviders) {
    window.api.call('ai:providers').then((l) => { state.aiProviders = l; if (route().name === 'assistant') render(); }).catch(() => {});
    root.append(h('div', { class: 'empty' }, 'Загрузка…'));
    return root;
  }
  if (!aiReady()) return renderAiSetup(root);
  const prov = aiProv(state.settings.aiProvider);

  const instSel = h('select', { title: 'Сборка, о которой спрашиваете' },
    h('option', { value: '' }, 'Без сборки'),
    ...state.instances.map((i) => h('option', { value: i.id }, `${i.name} · ${loaderLine(i)}`)));
  if (ai.instId && !getInst(ai.instId)) ai.instId = null;
  instSel.value = ai.instId || '';
  instSel.addEventListener('change', () => { ai.instId = instSel.value || null; drawAi(); });
  const logsSw = h('button', { id: 'ai-logs-sw', class: 'switch' + (ai.withLogs ? ' on' : ''), type: 'button', title: 'Приложить журнал и отчёт о вылете', onclick: () => { ai.withLogs = !ai.withLogs; logsSw.className = 'switch' + (ai.withLogs ? ' on' : ''); } });

  const input = h('textarea', { class: 'ai-input', rows: '1', placeholder: 'Спросите про моды, вылеты, крафты, настройки…', maxlength: '4000' });
  const sendBtn = h('button', { class: 'btn primary ai-send', title: 'Отправить', onclick: () => sendAi(input) }, icon('send'));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi(input); } });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight || 0, 160) + 'px';
    input.style.overflowY = (input.scrollHeight || 0) > 160 ? 'auto' : 'hidden';
  });

  root.append(
    h('div', { class: 'row between' },
      h('div', {}, h('h1', {}, 'Помощник'), h('p', { id: 'ai-subtitle', class: 'sub', style: 'margin:0' }, `${prov ? prov.name + ' — ' : ''}моды, сборки, вылеты, крафты, серверы и настройки.`)),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { ai.messages = []; drawAi(); } }, icon('plus'), 'Новый чат'),
        h('button', { class: 'iconbtn', title: 'Настройки помощника', onclick: openAiSettings }, icon('sliders')))),
    h('div', { class: 'toolbar ai-ctx' },
      h('span', { class: 'meta' }, 'Сборка:'), instSel,
      h('div', { class: 'row', style: 'gap:8px' }, logsSw, h('span', { class: 'meta' }, 'приложить журнал и отчёт о вылете'))),
    h('div', { id: 'ai-chat', class: 'ai-chat' }),
    h('div', { class: 'ai-composer' }, input, sendBtn),
    h('div', { class: 'hint', style: 'margin-top:8px' }, prov && prov.local ? 'Вопросы обрабатываются на этом компьютере (Ollama) и никуда не отправляются.' : 'Вопросы уходят выбранному провайдеру ИИ по вашему ключу. Бесплатные тарифы могут использовать их для улучшения сервиса — не пишите личные данные.'));
  setTimeout(() => { drawAi(); if (input.focus) input.focus(); }, 0);
  return root;
}

const AI_CHIPS = [
  ['Собери модпак для выживания с модами и шейдерами на Fabric 1.21.4', false],
  ['Почему игра вылетает?', true],
  ['Какие моды добавить в эту сборку?', false],
  ['Как поднять FPS?', false],
  ['Какие шейдеры поставить?', false],
];

/** Кнопка «Копировать» под сообщением чата ИИ. */
function msgTools(text) {
  const btn = h('button', { class: 'msg-tool', type: 'button', title: 'Копировать сообщение' }, icon('copy'), h('span', {}, 'Копировать'));
  btn.addEventListener('click', async () => {
    await copyText(text, 'Сообщение скопировано');
    btn.classList.toggle('done', true);
    const lbl = btn.lastChild; if (lbl) lbl.textContent = tr('Скопировано');
    setTimeout(() => { btn.classList.toggle('done', false); if (lbl) lbl.textContent = tr('Копировать'); }, 1600);
  });
  return h('div', { class: 'msg-tools' }, btn);
}
function drawAi() {
  const box = $('#ai-chat');
  if (!box) return;
  const ai = state.ai;
  box.replaceChildren();
  if (!ai.messages.length) {
    const selInst = ai.instId ? getInst(ai.instId) : null;
    box.append(h('div', { class: 'ai-empty' },
      h('div', { class: 'confirm-ic' }, icon('sparkle')),
      h('div', { class: 'title' }, 'Чем помочь?'),
      h('p', { class: 'sub' }, selInst ? `Помощник видит сборку «${selInst.name}» и её моды.` : 'Выберите сборку сверху — тогда помощник учтёт её версию и моды.'),
      h('div', { class: 'pills', style: 'justify-content:center' }, ...AI_CHIPS.map(([q, logs]) =>
        h('button', { class: 'pill', onclick: () => {
          if (logs) {
            if (!ai.instId && state.instances.length) {
              ai.instId = state.instances[0].id;
              const sel = $('.ai-ctx select');
              if (sel) sel.value = ai.instId;
            }
            if (!ai.instId) return toast('Сначала выберите сборку сверху — помощник прочитает её журнал', true);
            ai.withLogs = true;
            const sw = $('#ai-logs-sw');
            if (sw) sw.className = 'switch on';
          }
          const ta = $('.ai-input'); if (ta) { ta.value = q; sendAi(ta); }
        } }, q)))));
  }
  for (const m of ai.messages) {
    if (m.role === 'user') box.append(h('div', { class: 'msg user' }, h('div', { class: 'msg-col' }, h('div', { class: 'bubble' }, raw(m.text)), msgTools(m.text))));
    else if (m.role === 'assistant') box.append(h('div', { class: 'msg bot' }, h('div', { class: 'ai-av' }, icon('sparkle')), h('div', { class: 'msg-col' }, h('div', { class: 'bubble' }, md(m.text), m.actions ? aiActionsView(m) : null), msgTools(m.text))));
    else box.append(h('div', { class: 'msg bot' }, h('div', { class: 'ai-av err' }, '!'), h('div', { class: 'bubble err' }, String(m.text))));
  }
  if (ai.busy) box.append(h('div', { class: 'msg bot' }, h('div', { class: 'ai-av' }, icon('sparkle')), h('div', { class: 'bubble typing' }, h('span'), h('span'), h('span'))));
  box.scrollTop = box.scrollHeight || 0;
  const send = $('.ai-send');
  if (send) send.disabled = ai.busy;
}

/** Человеческое описание действия ИИ. */
function aiActionText(a) {
  const i = a.instance;
  switch (a.action) {
    case 'create_instance': return `Создать сборку «${a.name || tr('Без названия')}» — Minecraft ${a.mcVersion}, ${LOADER_NAMES[a.loader] || a.loader}`;
    case 'build_modpack': {
      const cnt = (a.mods || []).length + (a.resourcepacks || []).length + (a.shaders || []).length;
      const base = `Собрать модпак «${a.name || tr('Новая сборка')}» — Minecraft ${a.mcVersion}, ${LOADER_NAMES[a.loader] || a.loader}`;
      return cnt ? tr(`${base} (${cnt} комп.)`) : tr(base);
    }
    case 'install_mod': return i ? `Установить ${a.query} в «${i}»` : `Установить ${a.query}`;
    case 'remove_mod': return i ? `Удалить мод ${a.name} из «${i}»` : `Удалить мод ${a.name}`;
    case 'toggle_mod': return a.enabled ? `Включить мод ${a.name}` : `Выключить мод ${a.name}`;
    case 'set_memory': return i ? `Память «${i}»: ${a.memoryMb} МБ` : `Память: ${a.memoryMb} МБ`;
    case 'rename_instance': return i ? `Переименовать «${i}» в «${a.name}»` : `Переименовать сборку в «${a.name}»`;
    case 'update_instance': {
      const parts = [];
      if (a.name) parts.push(`«${a.name}»`);
      if (a.mcVersion) parts.push(`Minecraft ${a.mcVersion}`);
      if (a.loader) parts.push(LOADER_NAMES[a.loader] || a.loader);
      if (a.loaderVersion) parts.push(a.loaderVersion);
      if (a.memoryMb) parts.push(`${a.memoryMb} МБ`);
      const desc = parts.join(', ');
      return i ? `Изменить «${i}»: ${desc}` : `Изменить сборку: ${desc}`;
    }
    case 'duplicate_instance': return i ? `Дублировать «${i}»` : 'Дублировать сборку';
    case 'delete_instance': return i ? `Удалить сборку «${i}»` : 'Удалить сборку';
    case 'optimize': return i ? `Оптимизировать «${i}»` : 'Оптимизировать сборку';
    case 'launch':
      if (a.server) return i ? `Запустить «${i}» и зайти на ${a.server}` : `Запустить сборку и зайти на ${a.server}`;
      return i ? `Запустить «${i}»` : 'Запустить сборку';
    default: return a.action;
  }
}

function aiActionsView(m) {
  const rows = m.actions.map((x) => h('div', { class: 'ai-act ' + x.st },
    h('span', { class: 'ai-act-ic' }, x.st === 'ok' ? '✓' : x.st === 'err' ? '✕' : x.st === 'run' ? '…' : '•'),
    h('div', {}, h('div', {}, aiActionText(x.a)), x.note ? h('div', { class: 'meta' }, x.note) : null)));
  const btns = m.actState === 'ask' ? h('div', { class: 'row', style: 'margin-top:10px' },
    h('button', { class: 'btn small primary', onclick: () => runAiActions(m) }, icon('play', 'fill'), 'Выполнить'),
    h('button', { class: 'btn small', onclick: () => { m.actState = 'cancel'; drawAi(); } }, 'Отмена')) : null;
  return h('div', { class: 'ai-acts' }, ...rows, btns, m.actState === 'cancel' ? h('div', { class: 'meta', style: 'margin-top:6px' }, 'Отменено') : null);
}

async function runAiActions(m) {
  const ai = state.ai;
  m.actState = 'running';
  let created = null; // сборка, созданная в этом же списке
  for (const x of m.actions) {
    x.st = 'run';
    drawAi();
    try {
      const a = { ...x.a };
      if (created && a.instance && a.instance.toLowerCase() === created.name.toLowerCase()) a.instance = created.id;
      const r = await window.api.call('ai:runAction', a, created ? created.id : ai.instId || '');
      if (r.instanceId) {
        await refreshInstances();
        created = getInst(r.instanceId);
        invalidateContentCache(r.instanceId);
      } else if (r.deletedId) {
        if (ai.instId === r.deletedId) ai.instId = '';
        invalidateContentCache(r.deletedId);
      } else if (ai.instId) {
        invalidateContentCache(ai.instId);
      }
      x.st = r.ok ? 'ok' : 'err';
      x.note = r.summary;
    } catch (e) {
      x.st = 'err';
      x.note = e.message;
    }
  }
  m.actState = 'done';
  await refreshInstances().catch(() => {});
  if (route().name === 'assistant') drawAi();
  else render();
}

async function sendAi(input) {
  const ai = state.ai;
  const text = String(input.value || '').trim();
  if (!text || ai.busy) return;
  input.value = '';
  input.style.height = 'auto';
  ai.messages.push({ role: 'user', text });
  ai.busy = true;
  drawAi();
  const withLogs = ai.withLogs;
  try {
    const history = ai.messages.filter((m) => m.role === 'user' || m.role === 'assistant');
    const res = await window.api.call('ai:chat', history, { instId: ai.instId || '', withLogs });
    const acts = Array.isArray(res.actions) ? res.actions : [];
    const needsConfirm = acts.some((a) => a && a.action === 'delete_instance');
    const aiMsg = {
      role: 'assistant',
      text: res.text || (acts.length ? tr('Вот что я сделаю:') : ''),
      actions: acts.length ? acts.map((a) => ({ a, st: 'wait' })) : null,
      actState: acts.length ? (needsConfirm ? 'ask' : 'running') : null,
    };
    ai.messages.push(aiMsg);
    if (acts.length && !needsConfirm) {
      ai.busy = false;
      if (route().name === 'assistant') drawAi();
      await runAiActions(aiMsg);
      return;
    }
  } catch (e) {
    ai.messages.push({ role: 'error', text: e.message });
  }
  ai.busy = false;
  if (route().name === 'assistant') drawAi();
}

const aiProv = (id) => (state.aiProviders || []).find((p) => p.id === id) || null;
/** Помощник готов к работе: у выбранного провайдера есть ключ (или ключ не нужен). */
function aiReady() {
  const st = state.settings;
  const p = aiProv(st.aiProvider || 'gemini');
  if (!p) return false;
  if (p.id === 'custom') return !!st.aiBaseUrl;
  return p.noKey || (st.aiKeysSet || []).includes(p.id);
}

/** Простое подключение: вставил любой ключ — лаунчер сам понял, чей он, и проверил. */
function renderAiQuick(root) {
  const ai = state.ai;
  const keyInput = h('input', { type: 'password', placeholder: 'Вставьте API-ключ', autocomplete: 'off', spellcheck: 'false', style: 'width:100%' });
  const go = h('button', { class: 'btn primary' }, 'Подключить');
  const doGo = async () => {
    const key = String(keyInput.value || '').trim();
    if (!key) return toast('Вставьте ключ', true);
    go.disabled = true;
    go.textContent = tr('Проверяю…');
    try {
      const r = await window.api.call('ai:connect', key);
      state.settings = r.settings;
      toast(`Готово — подключён ${r.name}`);
      render();
    } catch (e) {
      toast(e.message, true);
      go.disabled = false;
      go.textContent = tr('Подключить');
    }
  };
  go.addEventListener('click', doGo);
  keyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doGo(); });
  const freeKey = (id, label) => {
    const p = aiProv(id);
    return p && p.keyUrl ? h('button', { class: 'btn', onclick: () => openLink(p.keyUrl) }, icon('link'), raw(label)) : null;
  };
  root.append(
    h('h1', {}, 'Помощник'),
    h('p', { class: 'sub' }, 'ИИ ответит на вопросы про Minecraft, разберёт вылет по журналу и подскажет моды для вашей сборки.'),
    h('div', { class: 'panel', style: 'width:100%' },
      h('h2', {}, 'Вставьте API-ключ'),
      h('p', { class: 'hint', style: 'margin:0 0 12px' }, 'Подойдёт ключ любого ИИ: Google Gemini, ChatGPT, Claude, OpenRouter, Groq, DeepSeek, Mistral — лаунчер сам поймёт, чей он.'),
      h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:240px' }, keyInput), go),
      h('div', { class: 'hint', style: 'margin:16px 0 8px' }, 'Нет ключа? Бесплатно его можно получить здесь:'),
      h('div', { class: 'row', style: 'flex-wrap:wrap' }, freeKey('gemini', 'Google Gemini'), freeKey('groq', 'Groq'), freeKey('openrouter', 'OpenRouter')),
      h('p', { class: 'hint', style: 'margin:14px 0 0' }, 'Ключ хранится только на этом компьютере, в зашифрованном виде.'),
      h('button', { class: 'linkbtn', style: 'margin-top:10px', onclick: () => { ai.setupAdvanced = true; render(); } }, 'Другие варианты (Ollama, свой сервер)…')));
  return root;
}

function renderAiSetup(root) {
  const ai = state.ai;
  if (!ai.setupAdvanced) return renderAiQuick(root);
  const pick = aiProv(ai.setupProvider || state.settings.aiProvider || 'gemini') || state.aiProviders[0];
  const grid = h('div', { class: 'srcgrid', style: 'margin-bottom:16px' }, ...state.aiProviders.map((p) =>
    h('button', { class: 'srccard' + (p.id === pick.id ? ' active' : ''), onclick: () => { ai.setupProvider = p.id; render(); } },
      icon(p.local ? 'monitor' : 'sparkle'),
      h('div', { class: 'body' }, h('div', { class: 'title' }, raw(tr(p.name))),
        h('div', { class: 'meta' }, p.local ? 'бесплатно, без интернета' : p.free ? 'есть бесплатный тариф' : p.id === 'custom' ? 'любой OpenAI-совместимый сервер' : 'платно, по своему ключу')))));
  const keyInput = h('input', { type: 'password', placeholder: pick.keyHint ? `Вставьте ключ (${pick.keyHint})` : 'Вставьте ключ', autocomplete: 'off', spellcheck: 'false', style: 'width:100%' });
  const urlInput = h('input', { placeholder: 'https://ваш-сервер/v1 или http://localhost:1234/v1', style: 'width:100%', value: state.settings.aiBaseUrl || '' });
  const save = h('button', { class: 'btn primary' }, pick.noKey ? 'Подключить' : 'Сохранить');
  const doSave = () => saveAiProvider(pick, keyInput, urlInput, save);
  save.addEventListener('click', doSave);
  keyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSave(); });
  let steps;
  if (pick.id === 'ollama') {
    steps = [h('li', {}, 'Скачайте и установите Ollama с сайта ollama.com.'), h('li', {}, 'В командной строке скачайте модель: ollama pull llama3.2 (или любую другую).'), h('li', {}, 'Нажмите «Подключить» — ключ не нужен, всё работает на вашем компьютере.')];
  } else if (pick.id === 'custom') {
    steps = [h('li', {}, 'Укажите адрес OpenAI-совместимого сервера (LM Studio, vLLM, свой сервер и т.п.).'), h('li', {}, 'Ключ — если сервер его требует.'), h('li', {}, 'Нажмите «Сохранить».')];
  } else {
    steps = [h('li', {}, `Откройте сайт ${pick.name} и войдите в аккаунт.`), h('li', {}, 'Создайте API-ключ (кнопка «Create API key» / «Создать ключ») и скопируйте его.'), h('li', {}, 'Вставьте ключ ниже и нажмите «Сохранить».')];
  }
  root.append(
    h('h1', {}, 'Помощник'),
    h('p', { class: 'sub' }, h('button', { class: 'linkbtn', onclick: () => { ai.setupAdvanced = false; render(); } }, '← Просто вставить ключ')),
    grid,
    h('div', { class: 'panel', style: 'width:100%' },
      h('h2', {}, raw(tr(pick.name))),
      h('ol', { class: 'ai-steps' }, ...steps),
      pick.keyUrl ? h('div', { class: 'row', style: 'margin:6px 0 14px' }, h('button', { class: 'btn', onclick: () => openLink(pick.keyUrl) }, icon('link'), pick.id === 'ollama' ? 'Открыть ollama.com' : 'Открыть страницу ключей')) : null,
      pick.id === 'custom' ? h('div', { class: 'field' }, h('label', {}, 'Адрес сервера'), urlInput) : null,
      h('div', { class: 'row', style: 'margin-top:8px' }, pick.noKey ? null : h('div', { style: 'flex:1;min-width:240px' }, keyInput), save),
      h('p', { class: 'hint', style: 'margin:12px 0 0' }, pick.local ? 'Вопросы никуда не отправляются — ИИ работает на этом компьютере.' : 'Ключ хранится только на этом компьютере, в зашифрованном виде, и отправляется только выбранному провайдеру.')));
  return root;
}

async function saveAiProvider(p, keyInput, urlInput, btn) {
  const key = String(keyInput.value || '').trim();
  const patch = { aiProvider: p.id };
  if (p.id === 'custom') {
    if (!String(urlInput.value || '').trim()) return toast('Укажите адрес сервера', true);
    patch.aiBaseUrl = String(urlInput.value).trim();
    if (key) patch.aiKey = { provider: p.id, key };
  } else if (!p.noKey) {
    if (!key) return toast('Вставьте ключ', true);
    patch.aiKey = { provider: p.id, key };
  }
  btn.disabled = true;
  const prev = state.settings.aiProvider;
  try {
    state.settings = await window.api.call('settings:set', patch);
    if (p.id === 'custom' && !state.settings.aiBaseUrl) throw new Error('Адрес должен начинаться с https:// (или http://localhost для своего компьютера)');
    await window.api.call('ai:models', p.id); // сразу проверяем, что всё работает
    if (p.id === 'gemini' && !state.settings.aiModel) {
      state.settings = await window.api.call('settings:set', { aiModel: 'gemini-4-hydrogen' });
    }
    toast('Готово — помощник подключён');
  } catch (e) {
    toast(e.message, true);
    btn.disabled = false;
    try {
      const undo = { aiProvider: prev || 'gemini' };
      if (patch.aiKey) undo.aiKey = { provider: p.id, key: '' };
      state.settings = await window.api.call('settings:set', undo);
    } catch {}
    return;
  }
  state.ai.setupProvider = null;
  render();
}

// совместимость со старым кодом
const saveGeminiKey = (input, btn) => saveAiProvider(aiProv('gemini') || { id: 'gemini' }, input, { value: '' }, btn);

function openAiSettings() {
  const dlg = modal('520px');
  const st = state.settings;
  const provSel = h('select', {}, ...state.aiProviders.map((p) => h('option', { value: p.id }, raw(tr(p.name) + ((st.aiKeysSet || []).includes(p.id) ? ' ✓' : '')))));
  provSel.value = st.aiProvider || 'gemini';
  const modelSel = h('select', {}, h('option', { value: '' }, 'Автоматически'));
  const key = h('input', { type: 'password', placeholder: 'Новый ключ (если хотите сменить)', autocomplete: 'off' });
  const url = h('input', { placeholder: 'https://ваш-сервер/v1', value: st.aiBaseUrl || '' });
  const urlField = h('div', { class: 'field' }, h('label', {}, 'Адрес сервера'), url);
  const keyField = h('div', { class: 'field' }, h('label', {}, 'Ключ'), key);
  const hint = h('div', { class: 'hint' });
  const loadModels = () => {
    const targetProv = provSel.value;
    const p = aiProv(targetProv);
    urlField.hidden = targetProv !== 'custom';
    keyField.hidden = !!(p && p.noKey);
    const want = targetProv === st.aiProvider ? st.aiModel || '' : (st.aiModels || {})[targetProv] || '';
    const baseOpts = [h('option', { value: '' }, 'Автоматически (быстрая/бесплатная)')];
    if (want) baseOpts.push(h('option', { value: want }, raw(want)));
    modelSel.replaceChildren(...baseOpts);
    modelSel.value = want;
    const ready = p && (p.noKey || (st.aiKeysSet || []).includes(p.id) || (p.id === 'custom' && st.aiBaseUrl));
    hint.textContent = ready ? '' : tr('Для этого провайдера ещё нет ключа — введите его ниже.');
    if (!ready) return;
    window.api.call('ai:models', targetProv).then((list) => {
      if (provSel.value !== targetProv) return;
      if (targetProv !== 'gemini') list.sort((a, b) => (b.free ? 1 : 0) - (a.free ? 1 : 0) || a.id.localeCompare(b.id));
      const opts = [
        h('option', { value: '' }, 'Автоматически (быстрая/бесплатная)'),
        ...list.map((m) => h('option', { value: m.id }, raw(`${m.free ? '🆓 ' : ''}${m.name && m.name !== m.id ? m.name + ' — ' : ''}${m.id}`))),
      ];
      if (want && !list.some((m) => m.id === want)) opts.push(h('option', { value: want }, raw(want)));
      modelSel.replaceChildren(...opts);
      modelSel.value = want;
    }).catch((e) => { if (provSel.value === targetProv) hint.textContent = tr(e.message); });
  };
  provSel.addEventListener('change', loadModels);
  dlg.append(
    h('h1', {}, 'Настройки помощника'),
    h('div', { class: 'field' }, h('label', {}, 'Провайдер ИИ'), provSel),
    hint,
    urlField,
    keyField,
    h('div', { class: 'field' }, h('label', {}, 'Модель'), modelSel),
    h('div', { class: 'row', style: 'margin-top:16px;justify-content:space-between' },
      h('button', { class: 'btn danger', onclick: async () => {
        const p = aiProv(provSel.value);
        if (!(await ask(`Удалить ключ ${p ? p.name : ''} с этого компьютера?`, { ok: 'Удалить', danger: true }))) return;
        state.settings = await call('settings:set', { aiKey: { provider: provSel.value, key: '' } });
        dlg.close(); render();
      } }, icon('trash'), 'Удалить ключ'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => dlg.close() }, 'Отмена'),
        h('button', { class: 'btn primary', onclick: async () => {
          const hadKey = (st.aiKeysSet || []).includes(provSel.value);
          const prevProv = st.aiProvider || 'gemini';
          try {
            const patch = { aiProvider: provSel.value };
            if (key.value.trim()) patch.aiKey = { provider: provSel.value, key: key.value.trim() };
            if (provSel.value === 'custom') patch.aiBaseUrl = url.value.trim();
            state.settings = await window.api.call('settings:set', patch);
            const curSaved = (st.aiModels || {})[provSel.value] || (provSel.value === st.aiProvider ? st.aiModel || '' : '');
            const chosenModel = modelSel.value || (provSel.value === 'gemini' && patch.aiKey ? curSaved || 'gemini-4-hydrogen' : '');
            if (!(patch.aiKey && provSel.value === 'gemini' && !chosenModel)) {
              state.settings = await window.api.call('settings:set', { aiModel: chosenModel });
            }
            if (patch.aiKey || patch.aiBaseUrl) await window.api.call('ai:models', provSel.value);
            toast('Сохранено');
            dlg.close();
            render();
          } catch (e) {
            if (key.value.trim() && !hadKey) {
              try { state.settings = await window.api.call('settings:set', { aiProvider: prevProv, aiKey: { provider: provSel.value, key: '' } }); } catch {}
            }
            toast(e.message, true);
          }
        } }, 'Сохранить'))));
  showModal(dlg);
  loadModels();
}

// ---------- тема ----------
const THEMES = [
  ['green', 'Тёмно-зелёная', ['#16181c', '#25282e', '#2ecf8a']],
  ['dark', 'Тёмно-синяя', ['#0f1420', '#1a2233', '#4a86ff']],
  ['light', 'Светлая', ['#f3f5f8', '#ffffff', '#12a468']],
  ['custom', 'Своя тема', null],
];
const currentTheme = () => {
  const t = state.settings && state.settings.theme;
  return THEMES.some(([k]) => k === t) ? t : 'green';
};

// цвета: разбор, смешивание, яркость
const hexRgb = (hx) => { const n = parseInt(String(hx).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = hexRgb(a); const y = hexRgb(b); return rgbHex(x.map((v, i) => v + (y[i] - v) * t)); };
const luma = (hx) => { const [r, g, b] = hexRgb(hx).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function hueOf(hx) {
  const [r, g, b] = hexRgb(hx).map((v) => v / 255);
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
  if (!d) return 0;
  let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((hh * 60 + 360) % 360);
}
/** Оттенок кубика-логотипа — под цвет акцента темы. */
function accentHue() {
  const t = currentTheme();
  if (t === 'custom') return hueOf((state.settings.customTheme || {}).accent || '#a855f7');
  const row = THEMES.find(([k]) => k === t);
  return hueOf(row && row[2] ? row[2][2] : '#4a86ff');
}

/** Своя тема: из 4 цветов вычисляем остальные. */
function customVars(c) {
  const light = luma(c.bg) > 0.4;
  const toward = light ? '#000000' : '#ffffff';
  return {
    '--bg': c.bg,
    '--bar': mixHex(c.bg, c.card, 0.35),
    '--card': c.card,
    '--card-hover': mixHex(c.card, toward, 0.05),
    '--field': mixHex(c.card, c.bg, 0.4),
    '--line': mixHex(c.card, toward, 0.1),
    '--line-strong': mixHex(c.card, toward, 0.2),
    '--scroll': mixHex(c.card, toward, 0.16),
    '--text': c.text,
    '--muted': mixHex(c.text, c.bg, 0.38),
    '--accent': c.accent,
    '--accent-ink': luma(c.accent) > 0.45 ? '#0b0d12' : '#ffffff',
  };
}
const CUSTOM_VARS = ['--bg', '--bar', '--card', '--card-hover', '--field', '--line', '--line-strong', '--scroll', '--text', '--muted', '--accent', '--accent-ink'];

function applyThemeBg() {
  if (typeof document === 'undefined' || !document.body) return;
  const bg = state.settings && state.settings.themeBg;
  let layer = $('#theme-bg-layer');
  const cl = document.body.classList;
  if (!bg || !bg.url) {
    if (layer) layer.remove();
    if (cl && typeof cl.remove === 'function') cl.remove('has-theme-bg');
    return;
  }
  if (cl && typeof cl.add === 'function') cl.add('has-theme-bg');
  if (!layer) {
    layer = h('div', { id: 'theme-bg-layer' });
    if (typeof document.body.prepend === 'function') document.body.prepend(layer);
    else if (typeof document.body.append === 'function') document.body.append(layer);
  }
  const curSrc = layer.dataset && layer.dataset.src;
  const curKind = layer.dataset && layer.dataset.kind;
  if (curSrc !== bg.url || curKind !== bg.kind) {
    const oldVid = layer.querySelector && layer.querySelector('video');
    if (oldVid) { try { oldVid.pause(); oldVid.removeAttribute('src'); oldVid.load(); } catch {} }
    const media = bg.kind === 'video'
      ? h('video', { class: 'theme-bg-media', src: bg.url, autoplay: true, loop: true, muted: true, playsinline: true })
      : h('img', { class: 'theme-bg-media', src: bg.url, alt: '' });
    if (bg.kind === 'video') {
      media.muted = true;
      media.loop = true;
      if (typeof media.play === 'function') media.play().catch(() => {});
    }
    const scrim = h('div', { class: 'theme-bg-scrim' });
    layer.replaceChildren(media, scrim);
    if (layer.dataset) {
      layer.dataset.src = bg.url;
      layer.dataset.kind = bg.kind;
    }
  }
  const scrimEl = layer.querySelector && layer.querySelector('.theme-bg-scrim');
  const op = Number(bg.opacity);
  const vis = Number.isFinite(op) ? Math.min(1, Math.max(0.1, op)) : 0.65;
  if (scrimEl) scrimEl.style.opacity = String((1 - vis).toFixed(2));
}

function applyTheme() {
  const root = document.documentElement;
  const t = currentTheme();
  root.dataset.theme = t;
  for (const v of CUSTOM_VARS) root.style && root.style.removeProperty && root.style.removeProperty(v);
  if (t === 'custom') {
    const c = state.settings.customTheme || {};
    const vars = customVars({ accent: c.accent || '#a855f7', bg: c.bg || '#141018', card: c.card || '#221b2a', text: c.text || '#efe9f5' });
    for (const [k, v] of Object.entries(vars)) root.style && root.style.setProperty && root.style.setProperty(k, v);
    root.dataset.scheme = luma(vars['--bg']) > 0.4 ? 'light' : 'dark';
  } else if (root.dataset) delete root.dataset.scheme;
  applyThemeBg();
  quiet(call('window:theme', t));
}
async function setTheme(t) {
  state.settings = { ...state.settings, theme: t };
  applyTheme();
  render();
  try { state.settings = await window.api.call('settings:set', { theme: t }); applyTheme(); } catch (e) { toast(e.message, true); }
}
let customSaveTimer = 0;
function setCustomColor(key, value) {
  state.settings = { ...state.settings, customTheme: { ...(state.settings.customTheme || {}), [key]: value } };
  applyTheme();
  clearTimeout(customSaveTimer);
  customSaveTimer = setTimeout(() => quiet(call('settings:set', { customTheme: state.settings.customTheme }).then(() => quiet(call('window:theme', 'custom')))), 300);
}

/** Выбор темы в настройках: карточки встроенных тем и редактор своей. */
function themePicker() {
  const cur = currentTheme();
  const c = state.settings.customTheme || { accent: '#a855f7', bg: '#141018', card: '#221b2a', text: '#efe9f5' };
  const swatch = (bg, card, accent) => {
    const sw = h('div', { class: 'sw' }, h('i', { style: 'width:40%' }), h('i', { style: 'width:22%' }));
    sw.style.background = bg;
    sw.children[0].style.background = card;
    sw.children[1].style.background = accent;
    return sw;
  };
  const cards = THEMES.map(([k, label, col]) => h('button', { class: 'themecard' + (cur === k ? ' active' : ''), onclick: () => setTheme(k) },
    col ? swatch(col[0], col[1], col[2]) : swatch(c.bg, c.card, c.accent), label));
  const editor = cur !== 'custom' ? null : h('div', { class: 'colorrow' }, ...[['accent', 'Акцент'], ['bg', 'Фон'], ['card', 'Карточки'], ['text', 'Текст']].map(([k, label]) => {
    const inp = h('input', { type: 'color', value: c[k] });
    inp.addEventListener('input', () => setCustomColor(k, inp.value));
    return h('label', {}, inp, h('span', {}, label));
  }), h('button', { class: 'btn small', style: 'align-self:center;justify-self:start', onclick: () => {
    state.settings = { ...state.settings, customTheme: { accent: '#a855f7', bg: '#141018', card: '#221b2a', text: '#efe9f5' } };
    applyTheme();
    quiet(call('settings:set', { customTheme: state.settings.customTheme }));
    render();
  } }, icon('refresh'), 'Сбросить'));

  const bg = state.settings.themeBg;
  let bgSaveTimer = 0;
  const bgOpacity = bg ? h('input', { type: 'range', min: '0.1', max: '1', step: '0.01', value: String(bg.opacity ?? 0.65), style: 'width:130px', title: 'Яркость фона' }) : null;
  if (bgOpacity) {
    bgOpacity.addEventListener('input', () => {
      const v = Number(bgOpacity.value);
      state.settings = { ...state.settings, themeBg: { ...state.settings.themeBg, opacity: v } };
      applyThemeBg();
      clearTimeout(bgSaveTimer);
      bgSaveTimer = setTimeout(() => quiet(call('settings:set', { themeBg: { opacity: v } })), 250);
    });
  }
  const bgBox = h('div', { class: 'theme-bg-box' },
    h('div', { class: 'row', style: 'flex-wrap:wrap;gap:10px' },
      h('span', { class: 'meta' }, 'Фон (фото или видео):'),
      h('button', {
        class: 'btn small',
        onclick: async () => {
          try {
            const updated = await window.api.call('theme:pickBg');
            if (!updated) return;
            state.settings = updated;
            applyThemeBg();
            toast('Фон темы обновлён');
            render();
          } catch (e) { toast(e.message, true); }
        },
      }, icon('image'), 'Выбрать фото / видео'),
      bg ? h('span', { class: 'badge' }, bg.name || (bg.kind === 'video' ? 'Видео' : 'Фото')) : null,
      bg ? h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'meta' }, 'Яркость:'), bgOpacity) : null,
      bg ? h('button', {
        class: 'btn small ghost',
        onclick: async () => {
          try {
            state.settings = await window.api.call('theme:clearBg');
            applyThemeBg();
            toast('Фон убран');
            render();
          } catch (e) { toast(e.message, true); }
        },
      }, icon('trash'), 'Убрать фон') : null));

  return h('div', {}, h('div', { class: 'themes' }, ...cards), editor, bgBox);
}

// ---------- язык ----------
async function applyLanguage() {
  const l = (state.settings && state.settings.language) || 'ru';
  if (!window.I18N) return;
  await window.I18N.load(l);
  window.I18N.set(l);
}
async function setLanguage(l) {
  state.settings = { ...state.settings, language: l };
  await applyLanguage();
  render();
  try { state.settings = await window.api.call('settings:set', { language: l }); } catch (e) { toast(e.message, true); }
}

// ---------- настройки ----------
async function quickSetting(patch) {
  state.settings = { ...state.settings, ...patch };
  applySfxSettings();
  applyUiPrefs();
  render();
  try { state.settings = await window.api.call('settings:set', patch); } catch (e) { toast(e.message, true); }
}

function applySfxSettings() {
  const s = state.settings || {};
  if (typeof window !== 'undefined' && window.SFX) window.SFX.configure({ enabled: s.sfxEnabled !== false, volume: s.sfxVolume != null ? s.sfxVolume : 60, minor: s.sfxMinor !== false });
}

/** Масштаб интерфейса и анимации. */
function applyUiPrefs() {
  const s = state.settings || {};
  const root = typeof document !== 'undefined' && document.documentElement;
  if (!root) return;
  if (root.style) root.style.zoom = String((Number(s.uiScale) || 100) / 100);
  if (root.classList) {
    root.classList.toggle('motion-reduced', s.motion === 'reduced');
    root.classList.toggle('motion-off', s.motion === 'off');
    root.classList.toggle('density-compact', s.density === 'compact');
    root.classList.toggle('no-grain', s.grain === false);
    root.classList.toggle('no-grid', s.bgGrid === false);
  }
}

/** Ряд «подпись + сегментированный выбор». */
function segRow(label, value, opts, onPick) {
  return h('div', { class: 'row', style: 'margin-bottom:12px' }, h('span', { class: 'meta' }, label), h('div', { class: 'seg' },
    ...opts.map(([k, text]) => h('button', { class: String(value) === String(k) ? 'active' : '', onclick: () => onPick(k) }, text))));
}
/** Ряд «переключатель + заголовок + пояснение». */
function switchRow(on, title, desc, onToggle, extra) {
  return h('div', { class: 'row', style: 'margin-bottom:12px' },
    h('button', { class: 'switch' + (on ? ' on' : ''), title, onclick: onToggle }),
    h('div', { class: 'grow' }, h('div', { class: 'title' }, title), h('div', { class: 'meta' }, desc)),
    extra || null);
}

function interfacePanel() {
  const s = state.settings;
  return h('div', { class: 'panel' },
    h('h2', {}, 'Интерфейс'),
    segRow('Масштаб:', s.uiScale || 100, [[90, '90%'], [100, '100%'], [110, '110%'], [125, '125%']], (k) => quickSetting({ uiScale: k })),
    segRow('Анимации:', s.motion || 'full', [['full', 'Все'], ['reduced', 'Меньше'], ['off', 'Выключить']], (k) => quickSetting({ motion: k })),
    segRow('Начальный раздел:', s.startPage || 'library', [['library', 'Библиотека'], ['discover', 'Обзор'], ['friends', 'Друзья'], ['last', 'Последний открытый']], (k) => quickSetting({ startPage: k })),
    switchRow(s.showResume !== false, 'Карточка «Продолжить игру»', 'Показывать последнюю сборку над библиотекой.', () => quickSetting({ showResume: s.showResume === false })));
}

function soundPanel() {
  const s = state.settings;
  const on = s.sfxEnabled !== false;
  const vol = s.sfxVolume != null ? s.sfxVolume : 60;
  const out = h('span', { class: 'meta mono' }, vol + '%');
  const range = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(vol), class: 'range', disabled: !on, 'aria-label': 'Громкость звуков' });
  const fill = () => { if (range.style && range.style.setProperty) range.style.setProperty('--pct', range.value + '%'); };
  fill();
  range.addEventListener('input', () => {
    fill();
    out.textContent = range.value + '%';
    if (window.SFX) window.SFX.configure({ volume: Number(range.value) });
    sfx('click');
  });
  range.addEventListener('change', () => quickSetting({ sfxVolume: Number(range.value) }));
  return h('div', { class: 'panel' },
    h('h2', {}, 'Звук'),
    h('div', { class: 'row', style: 'margin-bottom:12px' },
      h('button', { class: 'switch' + (on ? ' on' : ''), title: 'Звуки интерфейса', onclick: () => quickSetting({ sfxEnabled: !on }) }),
      h('div', { class: 'grow' }, h('div', { class: 'title' }, 'Звуки интерфейса'), h('div', { class: 'meta' }, 'Короткие звуки на клики, запуск игры, уведомления и ошибки.')),
      h('button', { class: 'btn small', disabled: !on, onclick: () => sfx('launch') }, icon('play'), 'Проверить')),
    switchRow(on && s.sfxMinor !== false, 'Звуки наведения и прокрутки', 'Тихие щелчки при наведении на кнопки и прокрутке списков.', () => on && quickSetting({ sfxMinor: s.sfxMinor === false })),
    h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Громкость звуков'), range, out));
}

function renderSettings() {
  const s = state.settings;
  const javaPath = h('input', { value: s.javaPath || '', placeholder: 'Пусто = Java скачается автоматически' });
  const mem = h('input', { type: 'number', min: '1024', step: '512', value: String(s.defaultMemoryMb || 4096) });
  const jvmx = h('input', { value: s.extraJvmArgs || '', placeholder: 'Например: -XX:+UseZGC' });
  // Поля сохраняются сами, когда ввод закончен (уход из поля или Enter)
  const autosave = async (patch) => {
    try { state.settings = await window.api.call('settings:set', patch); toast('Настройки сохранены'); } catch (e) { toast(e.message, true); }
  };
  javaPath.addEventListener('change', () => autosave({ javaPath: javaPath.value }));
  mem.addEventListener('change', () => autosave({ defaultMemoryMb: Number(mem.value) }));
  jvmx.addEventListener('change', () => autosave({ extraJvmArgs: jvmx.value }));


  const sw = (on, title, desc, patch, extra) => switchRow(on, title, desc, () => quickSetting(patch), extra);
  const panel = (title, ...kids) => h('div', { class: 'panel' }, h('h2', {}, title), ...kids);
  const hint = (t) => h('div', { class: 'meta', style: 'margin:-4px 0 12px' }, t);
  const sys = state.sysInfo;
  // сведения о системе запрашиваются один раз за сессию
  if (!sys && !state.sysInfoAsked) {
    state.sysInfoAsked = true;
    quiet(window.api.call('system:info').then((i) => { if (i && i.version) { state.sysInfo = i; if (route().name === 'settings') render(); } }));
  }
  const cfKey = h('input', { type: 'password', placeholder: 'Вставьте ключ CurseForge', autocomplete: 'off', class: 'grow' });
  const saveCf = async () => {
    if (!cfKey.value.trim()) return toast('Вставьте ключ', true);
    try { state.settings = await window.api.call('settings:set', { curseforgeKey: cfKey.value }); toast('Ключ сохранён'); render(); } catch (e) { toast(e.message, true); }
  };
  const SECTIONS = {
    appearance: () => panel('Внешний вид',
      h('div', { class: 'row', style: 'margin-bottom:12px' }, h('span', { class: 'meta' }, 'Язык:'), h('div', { class: 'seg' },
        ...Object.entries(window.I18N ? window.I18N.LANGS : { ru: 'Русский' }).map(([k, label]) =>
          h('button', { class: (state.settings.language || 'ru') === k ? 'active' : '', onclick: () => setLanguage(k) }, label)))),
      h('div', { class: 'meta', style: 'margin:4px 0 8px' }, 'Тема:'),
      themePicker()),
    interface: () => h('div', {},
      interfacePanel(),
      panel('Оформление',
        segRow('Плотность:', s.density || 'normal', [['normal', 'Обычная'], ['compact', 'Компактная']], (k) => quickSetting({ density: k })),
        sw(s.grain !== false, 'Зернистость фона', 'Лёгкий шум поверх интерфейса, как на бумаге.', { grain: s.grain === false }),
        sw(s.bgGrid !== false, 'Блочная сетка на фоне', 'Едва заметная сетка из квадратов вверху страниц.', { bgGrid: s.bgGrid === false }))),
    sounds: () => soundPanel(),
    catalog: () => h('div', {},
      panel('Каталог',
        segRow('Источник по умолчанию:', s.defaultSource || 'modrinth', [['modrinth', 'Modrinth'], ['curseforge', 'CurseForge']], (k) => { state.discover.source = k; state.discover.items = []; quickSetting({ defaultSource: k }); }),
        segRow('Результатов на странице:', searchLimit(), [[10, '10'], [20, '20'], [50, '50'], [100, '100'], [200, '200']], (k) => quickSetting({ searchLimit: Number(k) })),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => { searchCache.clear(); detailsCache.clear(); state.cats = {}; state.discover.items = []; toast('Кэш каталога очищен'); } }, icon('trash'), 'Очистить кэш каталога'),
          h('span', { class: 'meta' }, 'Результаты поиска и страницы модов загрузятся заново.'))),
      panel('Ключ CurseForge',
        s.curseforgeBuiltin
          ? h('p', { class: 'meta', style: 'margin:0' }, 'Встроенный ключ уже работает — ничего вводить не нужно.')
          : h('div', {},
            h('p', { class: 'meta', style: 'margin:0 0 10px' }, s.hasCurseforgeKey ? 'Ключ сохранён и зашифрован на этом компьютере.' : 'Без ключа каталог CurseForge не работает. Ключ бесплатный.'),
            h('div', { class: 'row' }, cfKey, h('button', { class: 'btn primary', onclick: saveCf }, s.hasCurseforgeKey ? 'Заменить' : 'Сохранить'),
              h('button', { class: 'btn', onclick: () => openLink('https://console.curseforge.com/') }, icon('link'), 'Получить ключ'),
              s.hasCurseforgeKey ? h('button', { class: 'btn danger', onclick: async () => { try { state.settings = await window.api.call('settings:set', { curseforgeKey: '' }); toast('Ключ удалён'); render(); } catch (e) { toast(e.message, true); } } }, icon('trash'), 'Удалить') : null)))),
    java: () => panel('Java и память',
      h('div', { class: 'field' }, h('label', { style: 'margin-top:0' }, 'Путь к Java (необязательно)'), javaPath,
        h('div', { class: 'meta', style: 'margin-top:4px' }, 'Пусто — лаунчер сам скачает нужную Java для каждой версии.')),
      h('div', { class: 'field' }, h('label', {}, 'Память по умолчанию для новых сборок, МБ'),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, mem),
          sys ? h('button', { class: 'btn', onclick: () => { mem.value = String(sys.recommendedMb); autosave({ defaultMemoryMb: sys.recommendedMb }); } }, icon('bolt'), 'Подобрать') : null),
        sys ? h('div', { class: 'meta', style: 'margin-top:4px' }, tr('Оперативной памяти в компьютере:') + ' ' + Math.round(sys.totalMemMb / 1024) + ' ' + tr('ГБ') + ' · ' + tr('рекомендуется') + ' ' + sys.recommendedMb + ' ' + tr('МБ')) : null),
      h('div', { class: 'field' }, h('label', {}, 'Дополнительные аргументы Java'), jvmx,
        h('div', { class: 'meta', style: 'margin-top:4px' }, 'Для опытных. Память (-Xmx) задаётся в настройках сборки.')),
      h('div', { style: 'margin-top:14px' }, sw(s.javaTuning !== false, 'Оптимизированные параметры Java', 'Сборщик мусора G1 с настройками для Minecraft: меньше подлагиваний и фризов. Работает для всех версий.', { javaTuning: s.javaTuning === false }))),
    window: () => panel('Запуск игры',
      sw(s.gameFullscreen === true, 'Запускать в полноэкранном режиме', 'Игра откроется сразу на весь экран.', { gameFullscreen: s.gameFullscreen !== true }),
      segRow('При запуске игры:', s.onLaunch || 'keep', [['keep', 'Оставить лаунчер'], ['minimize', 'Свернуть лаунчер']], (k) => quickSetting({ onLaunch: k })),
      segRow('Загрузчик для новых сборок:', s.defaultLoader || 'fabric', [['fabric', 'Fabric'], ['quilt', 'Quilt'], ['forge', 'Forge'], ['neoforge', 'NeoForge'], ['vanilla', 'Vanilla']], (k) => quickSetting({ defaultLoader: k }))),
    network: () => panel('Сеть',
      sw(!!s.offlineMode, 'Офлайн-режим', 'Игра без интернета для владельца лицензии: ваш ник, одиночная игра и LAN. Лицензионные серверы без входа не пустят. Без интернета лаунчер включает этот режим сам. Сборку нужно хотя бы раз запустить с интернетом.', { offlineMode: !s.offlineMode })),
    downloads: () => panel('Загрузки',
      segRow('Скорость загрузок:', s.downloadSpeed || 'normal', [['low', 'Бережно'], ['normal', 'Обычно'], ['max', 'Максимум']], (k) => quickSetting({ downloadSpeed: k })),
      hint('Сколько файлов игры, Java и модпаков качать одновременно. «Бережно» не забивает интернет, «Максимум» — быстрее на хорошем канале.')),
    system: () => panel('Запуск и система',
      sw(s.autostart === true, 'Запускать вместе с Windows', 'Лаунчер откроется сам после входа в систему.', { autostart: s.autostart !== true }),
      sw(s.hwAccel !== false, 'Аппаратное ускорение', 'Интерфейс рисует видеокарта — плавнее. Выключите, если окно мерцает или чёрное. Нужен перезапуск.', { hwAccel: s.hwAccel === false },
        h('button', { class: 'btn small', onclick: () => quiet(call('system:restart')) }, icon('refresh'), 'Перезапустить')),
      h('div', { class: 'row', style: 'margin-top:4px' },
        h('button', { class: 'btn', onclick: () => quiet(call('system:openDataFolder')) }, icon('folder'), 'Открыть папку лаунчера'),
        h('span', { class: 'meta' }, 'Сборки, миры, скины и настройки хранятся здесь.'))),
    notify: () => panel('Уведомления',
      sw(s.notifications !== false, 'Уведомления Windows', 'Показывать системные уведомления о входящих звонках, сообщениях друзей, заявках и сборках.', { notifications: s.notifications === false },
        h('button', { class: 'btn small', onclick: () => quiet(call('notify:show', { title: 'Kivra Launcher', body: 'Уведомления Windows работают!', route: 'friends' }).then((ok) => ok && toast('Уведомление отправлено'))) }, icon('bell'), 'Проверить'))),
    about: () => h('div', {},
      panel('О лаунчере',
        h('div', { class: 'about-head' }, cube(150), h('div', {},
          h('div', { class: 'title', style: 'font-size:18px' }, 'Kivra Launcher'),
          h('div', { class: 'meta' }, sys ? tr('Версия') + ' ' + sys.version + ' · Electron ' + sys.electron : '…'))),
        h('p', { class: 'sub', style: 'margin:12px 0 0' }, 'Лаунчер не показывает рекламу и не отправляет телеметрию. Сеть используется только для Mojang, Modrinth, CurseForge, загрузчиков модов и входа Microsoft.')),
      panel('Сброс',
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: async () => {
            if (!(await ask('Вернуть масштаб, анимации, плотность, звуки и фон к стандартным?', { ok: 'Сбросить' }))) return;
            quickSetting({ uiScale: 100, motion: 'full', density: 'normal', grain: true, bgGrid: true, sfxEnabled: true, sfxVolume: 60, sfxMinor: true, showResume: true, startPage: 'library' });
            toast('Настройки интерфейса сброшены');
          } }, icon('refresh'), 'Сбросить настройки интерфейса'),
          h('span', { class: 'meta' }, 'Сборки, аккаунты и ключи не затрагиваются.')))),
  };
  const GROUPS = [
    ['Отображение', [['appearance', 'Внешний вид', 'sun'], ['interface', 'Интерфейс', 'sliders'], ['sounds', 'Звуки', 'bell']]],
    ['Игра', [['java', 'Java и память', 'terminal'], ['window', 'Запуск игры', 'play'], ['network', 'Сеть', 'link']]],
    ['Контент', [['catalog', 'Каталог', 'compass'], ['downloads', 'Загрузки', 'download']]],
    ['Система', [['system', 'Запуск и система', 'monitor'], ['notify', 'Уведомления', 'bell'], ['about', 'О лаунчере', 'box']]],
  ];
  const cur = SECTIONS[state.settingsTab] ? state.settingsTab : 'appearance';
  const nav = h('nav', { class: 'set-nav' }, ...GROUPS.map(([g, items]) => h('div', { class: 'set-group' },
    h('div', { class: 'set-group-title' }, g),
    ...items.map(([k, label, ic]) => h('button', {
      class: 'set-link' + (cur === k ? ' active' : ''),
      onclick: () => { if (state.settingsTab === k) return; state.settingsTab = k; render(); },
    }, icon(ic), label)))));
  return h('div', { style: 'width:100%' },
    h('h1', {}, 'Настройки'),
    h('div', { class: 'set-layout' }, nav, h('div', { class: 'set-content' }, SECTIONS[cur]())));
}

// ---------- буфер обмена, время в игре, друзья, P2P и звонки без кодов ----------
async function copyText(text, okMsg = 'Скопировано') {
  const s = String(text || '');
  try {
    if (window.api && typeof window.api.call === 'function') {
      const ok = await window.api.call('clipboard:write', s);
      if (ok) { toast(okMsg); return; }
    }
  } catch {}
  try {
    if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(s);
      toast(okMsg);
      return;
    }
  } catch {}
  toast('Скопируйте вручную', true);
}

function fmtPlaytime(ms) {
  const totalMs = Math.max(0, Number(ms || 0));
  if (totalMs > 0 && totalMs < 60000) return `${Math.max(1, Math.floor(totalMs / 1000))} ${tr('сек')}`;
  const mins = Math.floor(totalMs / 60000);
  if (mins < 60) return `${mins} ${tr('мин')}`;
  return `${Math.floor(mins / 60)} ${tr('ч')} ${mins % 60} ${tr('мин')}`;
}

function fmtCallDuration(startedAt) {
  const secs = Math.max(0, Math.floor((Date.now() - Number(startedAt || Date.now())) / 1000));
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

async function openShareToFriendDialog(inst) {
  let friendsList = (state.friends.data && state.friends.data.friends) || [];
  if (!state.friends.loaded) {
    try {
      await refreshFriends();
      friendsList = (state.friends.data && state.friends.data.friends) || [];
    } catch {}
  }
  const dlg = modal('480px');
  const sel = h('select', {},
    h('option', { value: 'all' }, 'Всем друзьям'),
    ...friendsList.map((fr) => h('option', { value: fr.id }, fr.name)));
  sel.value = (state.friends.activeFriend && friendsList.some((fr) => fr.id === state.friends.activeFriend))
    ? state.friends.activeFriend : 'all';

  const sendBtn = h('button', {
    class: 'btn primary',
    disabled: !friendsList.length,
    onclick: async () => {
      sendBtn.disabled = true;
      try {
        const res = await window.api.call('friends:sharePack', { friendId: sel.value, instId: inst.id });
        dlg.close();
        toast(res.sentTo && res.sentTo.length
          ? `Сборка отправлена: ${res.sentTo.join(', ')}`
          : 'Сборка отправлена в чат друзей');
        await refreshFriends().catch(() => {});
        if (route().name === 'friends') render();
      } catch (e) {
        toast(e.message, true);
        sendBtn.disabled = false;
      }
    },
  }, icon('send'), 'Отправить другу');

  dlg.append(
    h('h1', {}, 'Поделиться сборкой с другом'),
    h('p', { class: 'sub' }, `${inst.name} · ${loaderLine(inst)}`),
    friendsList.length
      ? h('div', { class: 'field' }, h('label', {}, 'Кому отправить'), sel)
      : h('div', { class: 'hint' }, 'Сначала добавьте друга во вкладке «Друзья» — тогда сборку можно будет отправить в 1 клик без всяких кодов.'),
    h('div', { class: 'row', style: 'margin-top:14px' },
      sendBtn,
      !friendsList.length ? h('button', { class: 'btn', onclick: () => { dlg.close(); go({ name: 'friends' }); } }, 'Открыть «Друзья»') : null),
    closeRow(dlg)
  );
  showModal(dlg);
}

async function installSharedPackAction(pack, triggerBtn) {
  if (!pack) return;
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const res = await window.api.call('friends:installPack', pack);
    hideStatus();
    await refreshInstances();
    toast(`Установлено файлов: ${res.installed.length}`);
    state.contentType = 'mod';
    go({ name: 'instance', id: res.instance.id, tab: 'content' });
  } catch (e) {
    hideStatus();
    toast(e.message, true);
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

// ---------- голосовые, видеозвонки и демонстрация экрана 4K/2K/1080p (WebRTC, без кодов) ----------
function playIncomingRingTone() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.26);
    });
    setTimeout(() => { try { ctx.close(); } catch {} }, 800);
  } catch {}
}

function updateGlobalCallBar() {
  if (typeof document === 'undefined' || !document.body) return;
  const old = $('#global-call-bar');
  if (old) old.remove();
  const r = state.friends && state.friends.rtc;
  if (!r || r.status !== 'incoming' || route().name === 'friends') return;
  const bar = h('div', { id: 'global-call-bar', class: 'f-call-bar incoming' },
    h('div', { class: 'row' },
      icon(r.cameraOn ? 'video' : 'phone'),
      h('div', {},
        h('div', { class: 'title' }, `${tr(r.cameraOn ? 'Входящий видеозвонок' : 'Входящий звонок')} — ${r.peer}`),
        h('div', { class: 'meta' }, 'Голос + Видео + Демонстрация экрана (WebRTC)'))),
    h('div', { class: 'row' },
      h('button', { class: 'btn small primary', onclick: () => { go({ name: 'friends' }); rtcAcceptCall(r.peer, { video: false }); } }, icon('phone'), 'Ответить'),
      h('button', { class: 'btn small', onclick: () => { go({ name: 'friends' }); rtcAcceptCall(r.peer, { video: true }); } }, icon('video'), 'С видео'),
      h('button', { class: 'btn small danger', onclick: () => rtcDeclineCall(r.peer) }, 'Отклонить')));
  document.body.append(bar);
}

function rtcCleanup(resetPeer = true) {
  const r = state.friends.rtc;
  if (r.recorder) stopStreamRecording();
  if (r.ringTimer) { if (typeof clearInterval === 'function') clearInterval(r.ringTimer); r.ringTimer = null; }
  if (r.pc) { try { r.pc.close(); } catch {} r.pc = null; }
  if (r.stream) { try { for (const t of r.stream.getTracks()) t.stop(); } catch {} r.stream = null; }
  if (r.videoStream) { try { for (const t of r.videoStream.getTracks()) t.stop(); } catch {} r.videoStream = null; }
  if (r.screenStream) { try { for (const t of r.screenStream.getTracks()) t.stop(); } catch {} r.screenStream = null; }
  if (r.audioEl) { try { r.audioEl.srcObject = null; } catch {} }
  if (r.remoteVideoEl) { try { r.remoteVideoEl.srcObject = null; } catch {} r.remoteVideoEl = null; }
  if (r.localVideoEl) { try { r.localVideoEl.srcObject = null; } catch {} r.localVideoEl = null; }
  r.remoteVideoStream = null;
  r.remoteVideoTrack = null;
  r.remoteHasVideo = false;
  r.remoteScreenOn = false;
  r.remoteScreenQuality = '';
  r.audioSender = null;
  r.videoSender = null;
  r.videoTransceiver = null;
  r.makingOffer = false;
  r.iceRetried = false;
  r.pendingIce = [];
  r.startedAt = 0;
  r.muted = false;
  r.deafened = false;
  r.cameraOn = false;
  r.screenOn = false;
  r.screenQuality = '';
  if (resetPeer) {
    r.status = 'idle';
    r.peer = '';
  }
  updateGlobalCallBar();
}

async function rtcSendOffer(peerName, { iceRestart = false } = {}) {
  const r = state.friends.rtc;
  if (!r.pc || !peerName || r.makingOffer) return;
  r.makingOffer = true;
  try {
    const offer = await r.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    await r.pc.setLocalDescription(offer);
    await window.api.call('friends:callAction', {
      action: 'offer',
      to: peerName,
      data: {
        sdp: r.pc.localDescription.sdp,
        video: !!(r.cameraOn || r.screenOn),
        hasVideo: !!(r.cameraOn || r.screenOn),
        screenOn: !!r.screenOn,
        screenQuality: r.screenQuality || '',
      },
    });
  } finally {
    r.makingOffer = false;
  }
}

async function tuneVideoBitrate(sender, tierId, fps = 60) {
  if (!sender || typeof sender.getParameters !== 'function') return;
  try {
    const params = sender.getParameters();
    params.encodings = params.encodings && params.encodings.length ? params.encodings : [{}];
    const bitrates = { '4K': 24000000, '2K': 16000000, '1080p': 10000000, '720p': 5500000 };
    const minBitrates = { '4K': 4000000, '2K': 2500000, '1080p': 1500000, '720p': 800000 };
    params.encodings[0].maxBitrate = bitrates[tierId] || 10000000;
    params.encodings[0].minBitrate = minBitrates[tierId] || 1500000;
    params.encodings[0].maxFramerate = Math.max(15, Math.min(60, Number(fps) || 60));
    params.encodings[0].scaleResolutionDownBy = 1.0;
    params.encodings[0].priority = 'high';
    params.encodings[0].networkPriority = 'high';
    // Сохраняем полное разрешение (4K/2K/1080p) без мыльного даунскейла
    params.degradationPreference = 'maintain-resolution';
    await sender.setParameters(params);
  } catch {}
}

function getVideoTransceiver(r) {
  if (!r || !r.pc || typeof r.pc.getTransceivers !== 'function') return r ? r.videoTransceiver || null : null;
  const list = r.pc.getTransceivers() || [];
  const isVideoTr = (t) =>
    (t.sender && t.sender === r.videoSender) ||
    (t.receiver && t.receiver.track && t.receiver.track.kind === 'video') ||
    (t.sender && t.sender.track && t.sender.track.kind === 'video');
  const negotiated = list.find((t) => t.mid != null && isVideoTr(t));
  if (negotiated) {
    r.videoTransceiver = negotiated;
    if (negotiated.sender) r.videoSender = negotiated.sender;
    return negotiated;
  }
  if (r.videoTransceiver && list.includes(r.videoTransceiver)) return r.videoTransceiver;
  const found = list.find(isVideoTr) || null;
  if (found) r.videoTransceiver = found;
  return found;
}

function kickRemoteVideoPlay() {
  const r = state.friends && state.friends.rtc;
  if (!r) return;
  const playEl = (el, stream) => {
    if (!el) return;
    el.muted = true;
    if (stream && el.srcObject !== stream) el.srcObject = stream;
    if (typeof el.play === 'function') el.play().catch(() => {});
  };
  if (r.remoteVideoEl && r.remoteVideoStream) playEl(r.remoteVideoEl, r.remoteVideoStream);
  if (r.localVideoEl && (r.screenStream || r.videoStream)) playEl(r.localVideoEl, r.screenStream || r.videoStream);
  if (typeof document !== 'undefined' && document.querySelector) {
    const svVid = document.querySelector('dialog.stream-viewer-dlg[open] video');
    if (svVid && r.remoteVideoStream && svVid.dataset && svVid.dataset.role === 'remote') {
      playEl(svVid, r.remoteVideoStream);
    }
  }
}

function ensureRemoteVideoStream(r, pc) {
  if (!r) return null;
  if (!r.remoteVideoStream) {
    let trk = r.remoteVideoTrack || null;
    if (!trk && pc && typeof pc.getReceivers === 'function') {
      const vr = pc.getReceivers().find((rec) => rec.track && rec.track.kind === 'video');
      if (vr && vr.track) trk = vr.track;
    }
    if (trk && typeof MediaStream !== 'undefined') {
      r.remoteVideoTrack = trk;
      const ms = new MediaStream([trk]);
      r.remoteVideoStream = ms;
      trk.onunmute = () => {
        r.remoteVideoStream = ms;
        r.remoteHasVideo = true;
        kickRemoteVideoPlay();
        if (route().name === 'friends') render();
      };
    }
  }
  return r.remoteVideoStream;
}

function preferHardwareVideoCodecs(transceiver) {
  try {
    if (!transceiver || typeof transceiver.setCodecPreferences !== 'function') return;
    if (typeof RTCRtpReceiver === 'undefined' || typeof RTCRtpReceiver.getCapabilities !== 'function') return;
    const caps = RTCRtpReceiver.getCapabilities('video');
    if (!caps || !caps.codecs || !caps.codecs.length) return;
    // На Windows аппаратный H.264 MediaFoundation часто даёт чёрный кадр при захвате экрана;
    // ставим VP9/VP8 первыми для стабильной картинки на любых GPU.
    const rank = (mime) => {
      const m = String(mime || '').toLowerCase();
      if (m.includes('vp9')) return 0;
      if (m.includes('vp8')) return 1;
      if (m.includes('av1')) return 2;
      if (m.includes('h264')) return 3;
      return 4;
    };
    const sorted = [...caps.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
    transceiver.setCodecPreferences(sorted);
  } catch {}
}

async function rtcCreatePeer(peerName, { video = false, isAnswerer = false } = {}) {
  if (typeof RTCPeerConnection === 'undefined') return null;
  const r = state.friends.rtc;
  if (r.pc) { try { r.pc.close(); } catch {} r.pc = null; }
  let stream = null;
  if (navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const audioCfg = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (video) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioCfg, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      } catch {
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: audioCfg }); } catch {}
      }
    } else {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: audioCfg }); } catch {}
    }
  }
  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
    iceCandidatePoolSize: 4,
  });
  r.audioSender = null;
  r.videoSender = null;
  r.videoTransceiver = null;
  r.remoteVideoTrack = null;
  if (stream) {
    for (const track of stream.getTracks()) {
      const sender = pc.addTrack(track, stream);
      if (track.kind === 'audio') r.audioSender = sender;
      if (track.kind === 'video') { r.videoSender = sender; r.cameraOn = true; }
    }
  } else {
    toast('Микрофон недоступен — подключено только прослушивание');
    try { pc.addTransceiver('audio', { direction: 'recvonly' }); } catch {}
  }
  if (!r.videoSender && !isAnswerer) {
    try {
      const tr = pc.addTransceiver('video', { direction: 'sendrecv' });
      preferHardwareVideoCodecs(tr);
      r.videoTransceiver = tr || null;
      r.videoSender = tr && tr.sender ? tr.sender : null;
    } catch {}
  } else if (r.videoSender) {
    try {
      const tr = pc.getTransceivers && pc.getTransceivers().find((t) => t.sender === r.videoSender);
      if (tr) { r.videoTransceiver = tr; preferHardwareVideoCodecs(tr); }
    } catch {}
  }
  pc.onicecandidate = (ev) => {
    if (ev.candidate && peerName) {
      window.api.call('friends:callAction', { action: 'ice', to: peerName, data: { candidate: ev.candidate } }).catch(() => {});
    }
  };
  pc.ontrack = (ev) => {
    const ms = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
    if (ev.track && ev.track.kind === 'video') {
      r.remoteVideoTrack = ev.track;
      r.remoteVideoStream = ms;
      if (!ev.track.muted) r.remoteHasVideo = true;
      ev.track.onunmute = () => {
        r.remoteVideoTrack = ev.track;
        r.remoteVideoStream = ms;
        r.remoteHasVideo = true;
        kickRemoteVideoPlay();
        if (route().name === 'friends') render();
      };
      ev.track.onended = () => {
        if (r.remoteVideoStream === ms) {
          r.remoteVideoStream = null;
          r.remoteVideoTrack = null;
          r.remoteHasVideo = false;
          r.remoteScreenOn = false;
          if (route().name === 'friends') render();
        }
      };
      if (r.remoteHasVideo) {
        kickRemoteVideoPlay();
        if (route().name === 'friends') render();
      }
      return;
    }
    if (!r.audioEl && typeof document !== 'undefined') {
      r.audioEl = h('audio', { style: 'display:none' });
      r.audioEl.autoplay = true;
      document.body.append(r.audioEl);
    }
    if (r.audioEl) {
      r.audioEl.srcObject = ms;
      r.audioEl.muted = !!r.deafened;
      r.audioEl.volume = r.volume != null ? r.volume : 1;
      if (r.audioEl.play) r.audioEl.play().catch(() => {});
    }
  };
  pc.oniceconnectionstatechange = () => {
    const st = pc.iceConnectionState;
    if (st === 'connected' || st === 'completed') {
      r.iceRetried = false;
      r.status = 'connected';
      if (!r.startedAt) r.startedAt = Date.now();
      if (route().name === 'friends') render();
    } else if (st === 'failed' && !r.iceRetried && peerName) {
      r.iceRetried = true;
      rtcSendOffer(peerName, { iceRestart: true }).catch(() => {});
    }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      r.iceRetried = false;
      r.status = 'connected';
      if (!r.startedAt) r.startedAt = Date.now();
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      rtcCleanup();
    }
    if (route().name === 'friends') render();
  };
  r.stream = stream;
  r.pc = pc;
  return pc;
}

async function rtcStartCall(friendName, { video = false } = {}) {
  if (!friendName) return toast('Сначала добавьте друга в список', true);
  const r = state.friends.rtc;
  if (r.status !== 'idle') rtcCleanup();
  r.status = 'calling';
  r.peer = friendName;
  r.cameraOn = !!video;
  render();
  try {
    await window.api.call('friends:callAction', { action: 'invite', to: friendName, data: { video: !!video } });
    if (typeof setInterval === 'function') {
      let tries = 0;
      r.ringTimer = setInterval(() => {
        if (r.status !== 'calling' || r.peer !== friendName) {
          if (r.ringTimer) { if (typeof clearInterval === 'function') clearInterval(r.ringTimer); r.ringTimer = null; }
          return;
        }
        tries++;
        if (tries >= 9) {
          rtcCleanup();
          toast('Друг не отвечает', true);
          if (route().name === 'friends') render();
          return;
        }
        window.api.call('friends:callAction', { action: 'invite', to: friendName, data: { video: !!video } }).catch(() => {});
      }, 3500);
      if (r.ringTimer && r.ringTimer.unref) r.ringTimer.unref();
    }
  } catch (e) {
    rtcCleanup();
    toast(e.message, true);
    render();
  }
}

async function rtcAcceptCall(peerName, { video = false } = {}) {
  const r = state.friends.rtc;
  const target = peerName || r.peer;
  if (!target) return;
  r.peer = target;
  r.status = 'connecting';
  r.cameraOn = !!video;
  render();
  try {
    await rtcCreatePeer(target, { video: !!video, isAnswerer: true }).catch(() => null);
    await window.api.call('friends:callAction', { action: 'accept', to: target, data: { video: !!video } });
  } catch (e) {
    rtcCleanup();
    toast(e.message, true);
    render();
  }
}

async function rtcDeclineCall(peerName) {
  const target = peerName || state.friends.rtc.peer;
  if (target) {
    await window.api.call('friends:callAction', { action: 'decline', to: target }).catch(() => {});
  }
  rtcCleanup();
  render();
}

async function rtcHangup() {
  const target = state.friends.rtc.peer;
  if (target) {
    await window.api.call('friends:callAction', { action: 'hangup', to: target }).catch(() => {});
  }
  rtcCleanup();
  render();
}

function rtcToggleMute() {
  const r = state.friends.rtc;
  r.muted = !r.muted;
  if (r.stream) {
    for (const t of r.stream.getAudioTracks()) t.enabled = !r.muted;
  }
  render();
}

function rtcToggleDeafen() {
  const r = state.friends.rtc;
  r.deafened = !r.deafened;
  if (r.audioEl) r.audioEl.muted = r.deafened;
  render();
}

async function rtcAttachLocalVideo(stream, tierId = '1080p', fps = 60) {
  const r = state.friends.rtc;
  const track = stream ? stream.getVideoTracks()[0] : null;
  if (!r.pc) return;
  if (track && 'contentHint' in track) {
    try { track.contentHint = r.screenOn ? 'detail' : 'motion'; } catch {}
  }
  let vt = getVideoTransceiver(r);
  if (r.videoSender && typeof r.videoSender.replaceTrack === 'function') {
    await r.videoSender.replaceTrack(track);
    if (stream && typeof r.videoSender.setStreams === 'function') {
      try { r.videoSender.setStreams(stream); } catch {}
    }
  } else if (track) {
    r.videoSender = r.pc.addTrack(track, stream);
    vt = getVideoTransceiver(r);
  }
  // Важно: после голосового звонка видео-трансивер часто остаётся в recvonly/inactive,
  // из-за чего собеседник видит чёрный экран. Явно переключаем направление перед SDP-оффером.
  if (vt && 'direction' in vt) {
    try { vt.direction = track ? 'sendrecv' : (r.remoteHasVideo ? 'recvonly' : 'sendrecv'); } catch {}
  }
  if (track && r.videoSender) await tuneVideoBitrate(r.videoSender, tierId, fps);
  if (r.peer) {
    window.api.call('friends:callAction', {
      action: 'meta',
      to: r.peer,
      data: { hasVideo: !!track, screenOn: !!r.screenOn, screenQuality: r.screenQuality || '' },
    }).catch(() => {});
  }
  await rtcSendOffer(r.peer).catch(() => {});
}

async function rtcToggleCamera() {
  const r = state.friends.rtc;
  if (!r.pc) return;
  if (r.cameraOn) {
    if (r.videoStream) { try { for (const t of r.videoStream.getTracks()) t.stop(); } catch {} r.videoStream = null; }
    if (r.stream) { for (const t of r.stream.getVideoTracks()) { t.stop(); r.stream.removeTrack(t); } }
    r.cameraOn = false;
    if (!r.screenOn) await rtcAttachLocalVideo(null);
    render();
    return;
  }
  if (!navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return toast('Камера недоступна на этом устройстве', true);
  }
  try {
    if (r.screenOn) await stopScreenShare(false);
    const cam = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    r.videoStream = cam;
    r.cameraOn = true;
    await rtcAttachLocalVideo(cam, '1080p');
    render();
  } catch (e) {
    toast('Не удалось включить камеру: ' + e.message, true);
  }
}

async function captureScreenCascade(sourceId, qualityMode = '1080p', fps = 60) {
  const TIERS = {
    '4K': { label: '4K', w: 3840, h: 2160 },
    '2K': { label: '2K', w: 2560, h: 1440 },
    '1080p': { label: '1080p', w: 1920, h: 1080 },
    '720p': { label: '720p', w: 1280, h: 720 },
  };
  const order = qualityMode === '720p' ? [TIERS['720p']]
    : qualityMode === '2k' ? [TIERS['2K'], TIERS['1080p'], TIERS['720p']]
      : qualityMode === '4k' ? [TIERS['4K'], TIERS['2K'], TIERS['1080p']]
        : [TIERS['1080p'], TIERS['720p']];

  for (const tier of order) {
    try {
      let st;
      if (sourceId && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          st = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: sourceId,
                minWidth: Math.min(tier.w, 1280),
                minHeight: Math.min(tier.h, 720),
                maxWidth: tier.w,
                maxHeight: tier.h,
                maxFrameRate: fps,
              },
            },
          });
        } catch {}
      }
      if ((!st || !st.getVideoTracks().length) && navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
        st = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: tier.w }, height: { ideal: tier.h }, frameRate: { ideal: fps, max: fps } }, audio: false });
      }
      const trk = st && st.getVideoTracks()[0];
      if (!trk || trk.readyState === 'ended') continue;
      if ('contentHint' in trk) { try { trk.contentHint = 'detail'; } catch {} }
      const cfg = (trk.getSettings && trk.getSettings()) || {};
      const actualH = Number(cfg.height || tier.h);
      const actualLabel = actualH >= 2000 ? '4K' : actualH >= 1300 ? '2K' : actualH >= 900 ? '1080p' : '720p';
      return { stream: st, label: actualLabel };
    } catch { /* пробуем следующее разрешение каскада */ }
  }
  throw new Error('Не удалось захватить экран (проверьте разрешения захвата экрана)');
}

async function stopScreenShare(renegotiate = true) {
  const r = state.friends.rtc;
  if (r.screenStream) { try { for (const t of r.screenStream.getTracks()) t.stop(); } catch {} r.screenStream = null; }
  r.screenOn = false;
  r.screenQuality = '';
  if (renegotiate && r.pc && !r.cameraOn) await rtcAttachLocalVideo(null);
  if (route().name === 'friends') render();
}

async function openScreenSharePicker() {
  const r = state.friends.rtc;
  if (r.screenOn) return stopScreenShare(true);
  if (!r.pc) return toast('Сначала начните звонок с другом', true);
  let sources = [];
  try {
    sources = await window.api.call('screen:sources');
  } catch {}
  const dlg = modal('680px');
  let pickedId = sources[0] ? sources[0].id : '';
  let quality = '1080p';
  let fps = 60;

  const qSel = h('select', {},
    h('option', { value: '1080p' }, '1080p (Full HD — плавно)'),
    h('option', { value: '720p' }, '720p (быстро, без лагов)'),
    h('option', { value: '2k' }, '2K (1440p)'),
    h('option', { value: '4k' }, '4K (2160p)'));
  qSel.addEventListener('change', () => { quality = qSel.value; });

  const fpsSel = h('select', {}, h('option', { value: '60' }, '60 FPS'), h('option', { value: '30' }, '30 FPS'));
  fpsSel.addEventListener('change', () => { fps = Number(fpsSel.value); });

  const cards = [];
  const grid = h('div', { class: 'src-pick-grid' },
    ...(sources.length
      ? sources.map((s) => {
        const card = h('button', {
          class: 'src-pick-card' + (s.id === pickedId ? ' active' : ''),
          onclick: () => { pickedId = s.id; cards.forEach((c) => c.classList.toggle('active', c === card)); },
        }, s.thumbnail ? h('img', { src: s.thumbnail, alt: '' }) : null, h('div', { class: 'title', style: 'font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, s.name));
        cards.push(card);
        return card;
      })
      : [h('div', { class: 'empty' }, 'Нажмите «Начать показ», чтобы выбрать экран средствами системы.')]));

  const startBtn = h('button', {
    class: 'btn primary',
    onclick: async () => {
      startBtn.disabled = true;
      try {
        if (r.cameraOn) {
          if (r.videoStream) { try { for (const t of r.videoStream.getTracks()) t.stop(); } catch {} r.videoStream = null; }
          r.cameraOn = false;
        }
        const { stream, label } = await captureScreenCascade(pickedId, quality, fps);
        dlg.close();
        r.screenStream = stream;
        r.screenOn = true;
        r.screenQuality = label;
        const trk = stream.getVideoTracks()[0];
        if (trk) trk.onended = () => { stopScreenShare(true).catch(() => {}); };
        await rtcAttachLocalVideo(stream, label, fps);
        toast(`Демонстрация экрана запущена (${label} · ${fps} FPS)`);
        render();
      } catch (e) {
        toast(e.message, true);
        startBtn.disabled = false;
      }
    },
  }, icon('monitor'), 'Начать показ');

  dlg.append(
    h('h1', {}, 'Демонстрация экрана'),
    h('p', { class: 'sub' }, 'Выберите экран или окно Minecraft. Рекомендуется 1080p или 720p для плавной картинки без лагов.'),
    h('div', { class: 'row', style: 'gap:10px' }, qSel, fpsSel),
    grid,
    closeRow(dlg, startBtn)
  );
  showModal(dlg);
}

function rtcSetVolume(v) {
  const r = state.friends.rtc;
  r.volume = Math.max(0, Math.min(1, Number(v)));
  if (r.audioEl) r.audioEl.volume = r.volume;
}

function stopStreamRecording() {
  const r = state.friends.rtc;
  if (!r.recorder) return;
  try {
    if (r.recorder.state !== 'inactive') r.recorder.stop();
  } catch {}
}

function toggleStreamRecording(stream, label = 'kivra-stream') {
  const r = state.friends.rtc;
  if (r.recorder) {
    stopStreamRecording();
    return;
  }
  if (!stream || typeof MediaRecorder === 'undefined') {
    return toast('Запись видео недоступна', true);
  }
  try {
    const tracks = [...stream.getVideoTracks()];
    for (const at of (stream.getAudioTracks ? stream.getAudioTracks() : [])) tracks.push(at);
    if (r.audioEl && r.audioEl.srcObject && r.audioEl.srcObject.getAudioTracks) {
      for (const rt of r.audioEl.srcObject.getAudioTracks()) {
        if (!tracks.includes(rt)) tracks.push(rt);
      }
    }
    const recStream = typeof MediaStream !== 'undefined' ? new MediaStream(tracks) : stream;
    const mimes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm'];
    const mimeType = (typeof MediaRecorder.isTypeSupported === 'function' && mimes.find((m) => MediaRecorder.isTypeSupported(m))) || '';
    const opts = { videoBitsPerSecond: 14000000 };
    if (mimeType) opts.mimeType = mimeType;
    const rec = new MediaRecorder(recStream, opts);
    const chunks = [];
    r.recorder = rec;
    r.recordingStartedAt = Date.now();
    rec.ondataavailable = (ev) => {
      if (ev && ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onstop = async () => {
      r.recorder = null;
      r.recordingStartedAt = 0;
      if (route().name === 'friends') render();
      try {
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
        const ab = await blob.arrayBuffer();
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const res = await window.api.call('friends:saveRecording', {
          bytes: new Uint8Array(ab),
          name: `${String(label || 'stream').replace(/[^a-zA-Z0-9_-]/g, '_')}-${stamp}.webm`,
        });
        if (res && res.saved) toast('Видео сохранено');
      } catch (e) {
        toast(e.message, true);
      }
    };
    rec.start(1000);
    toast('Запись видео начата');
    render();
  } catch (e) {
    r.recorder = null;
    r.recordingStartedAt = 0;
    toast('Не удалось начать запись: ' + e.message, true);
  }
}

function openStreamViewer(stream, title = 'Демонстрация экрана', quality = '', muted = false) {
  if (!stream || typeof document === 'undefined') return;
  const dlg = h('dialog', { class: 'stream-viewer-dlg' });
  // Звук звонка всегда идёт через r.audioEl — <video> держим muted=true, чтобы автовоспроизведение не блокировалось чёрным кадром.
  const vid = h('video', { autoplay: true, muted: true, playsinline: true });
  vid.muted = true;
  if (vid.dataset) vid.dataset.role = muted ? 'local' : 'remote';
  vid.srcObject = stream;
  vid.onloadedmetadata = () => { if (typeof vid.play === 'function') vid.play().catch(() => {}); };
  if (typeof vid.play === 'function') vid.play().catch(() => {});

  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let dragX = 0;
  let dragY = 0;

  const zoomLabel = h('span', { style: 'min-width:48px;text-align:center;font-weight:700;font-size:12px' }, '100%');
  const stage = h('div', { class: 'sv-stage', style: 'cursor:zoom-in' }, vid);

  const clampPan = () => {
    const sw = (stage && stage.clientWidth) || 960;
    const sh = (stage && stage.clientHeight) || 540;
    const maxX = Math.max(0, ((zoom - 1) * sw) / 2);
    const maxY = Math.max(0, ((zoom - 1) * sh) / 2);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  };

  const applyTransform = () => {
    if (zoom <= 1.01) { zoom = 1; panX = 0; panY = 0; }
    clampPan();
    vid.style.transform = `translate(${panX.toFixed(1)}px, ${panY.toFixed(1)}px) scale(${zoom.toFixed(2)})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    stage.style.cursor = zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in';
  };

  const setZoom = (next) => {
    zoom = Math.max(1, Math.min(4, Math.round(next * 100) / 100));
    applyTransform();
  };

  stage.addEventListener('wheel', (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const delta = e && e.deltaY < 0 ? 0.25 : -0.25;
    setZoom(zoom + delta);
  });
  stage.addEventListener('dblclick', () => setZoom(zoom > 1.05 ? 1 : 2));
  stage.addEventListener('mousedown', (e) => {
    if (!e || e.button !== 0 || zoom <= 1) return;
    dragging = true;
    dragX = e.clientX - panX;
    dragY = e.clientY - panY;
    applyTransform();
  });
  const onMove = (e) => {
    if (!dragging) return;
    panX = e.clientX - dragX;
    panY = e.clientY - dragY;
    applyTransform();
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    applyTransform();
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  const wrap = h('div', { class: 'sv-wrap' });
  const fsBtn = h('button', {
    class: 'btn small',
    onclick: () => {
      if (document.fullscreenElement === wrap) {
        document.exitFullscreen && document.exitFullscreen().catch(() => {});
      } else if (wrap.requestFullscreen) {
        wrap.requestFullscreen().catch(() => {});
      }
    },
  }, icon('monitor'), 'Во весь экран');

  const closeViewer = () => {
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    }
    if (document.fullscreenElement === wrap && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    try { vid.srcObject = null; } catch {}
    dlg.close();
  };

  wrap.append(
    h('div', { class: 'sv-top' },
      h('div', { class: 'sv-pill' },
        h('span', { class: 'f-live-pill' }, 'В эфире'),
        h('span', {}, title),
        quality ? h('span', { class: 'badge' }, quality) : null),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn small' + (state.friends.rtc.recorder ? ' danger' : ''),
          onclick: () => toggleStreamRecording(stream, title),
        }, icon('video'), state.friends.rtc.recorder ? 'Стоп запись' : 'Записать видео'),
        fsBtn,
        h('button', { class: 'btn small danger', onclick: closeViewer }, 'Закрыть'))),
    stage,
    h('div', { class: 'sv-bottom' },
      h('button', { class: 'btn small', title: 'Отдалить', onclick: () => setZoom(zoom - 0.25) }, '−'),
      zoomLabel,
      h('button', { class: 'btn small', title: 'Приблизить', onclick: () => setZoom(zoom + 0.25) }, '+'),
      h('button', { class: 'btn small', title: 'Сбросить масштаб', onclick: () => setZoom(1) }, '100%'),
      h('span', { class: 'meta', style: 'font-size:11px;margin-left:4px' }, 'Колёсико — приблизить, перетаскивание — сдвинуть'))
  );

  dlg.addEventListener('close', () => {
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    }
    try { vid.srcObject = null; } catch {}
  });
  dlg.append(wrap);
  showModal(dlg);
}

async function handleVoiceSignal(sig) {
  if (!sig || !sig.from || !sig.kind) return;
  const r = state.friends.rtc;
  if (sig.kind === 'call_invite') {
    if (r.status === 'calling' && r.peer && r.peer.toLowerCase() === sig.from.toLowerCase()) {
      // Встречный звонок от того же друга — сразу принимаем
      if (r.ringTimer) { if (typeof clearInterval === 'function') clearInterval(r.ringTimer); r.ringTimer = null; }
      return rtcAcceptCall(sig.from, { video: !!(r.cameraOn || (sig.data && sig.data.video)) });
    }
    if (r.status === 'idle' || (r.status === 'incoming' && r.peer && r.peer.toLowerCase() === sig.from.toLowerCase())) {
      const wasIdle = r.status === 'idle';
      r.status = 'incoming';
      r.peer = sig.from;
      r.cameraOn = !!(sig.data && sig.data.video);
      if (wasIdle) {
        playIncomingRingTone();
        await refreshFriends().catch(() => {});
      }
      if (route().name !== 'friends') {
        if (wasIdle) toast(`${tr(r.cameraOn ? 'Видеозвонок' : 'Входящий звонок')} — ${sig.from}`);
        updateGlobalCallBar();
      } else {
        render();
      }
    }
    return;
  }
  if (sig.kind === 'call_accept') {
    if (r.ringTimer) { if (typeof clearInterval === 'function') clearInterval(r.ringTimer); r.ringTimer = null; }
    if (r.status === 'calling' && r.peer.toLowerCase() === sig.from.toLowerCase()) {
      r.status = 'connecting';
      try {
        const pc = await rtcCreatePeer(sig.from, { video: !!r.cameraOn });
        if (pc) {
          await rtcSendOffer(sig.from);
        } else {
          r.status = 'connected';
          r.startedAt = Date.now();
        }
      } catch (e) {
        toast(e.message, true);
        rtcCleanup();
      }
      if (route().name === 'friends') render();
    }
    return;
  }
  if (sig.kind === 'call_decline' || sig.kind === 'call_hangup') {
    if (r.peer && r.peer.toLowerCase() === sig.from.toLowerCase()) {
      const msg = sig.kind === 'call_decline' ? `${sig.from} отклонил(а) звонок` : `${sig.from} завершил(а) звонок`;
      rtcCleanup();
      toast(msg);
      if (route().name === 'friends') render();
    }
    return;
  }
  if (sig.kind === 'rtc_meta' && sig.data) {
    if (r.peer && r.peer.toLowerCase() === sig.from.toLowerCase()) {
      r.remoteHasVideo = sig.data.hasVideo !== false && !!sig.data.hasVideo;
      r.remoteScreenOn = !!sig.data.screenOn;
      r.remoteScreenQuality = String(sig.data.screenQuality || '');
      if (!r.remoteHasVideo) {
        r.remoteVideoStream = null;
      } else {
        ensureRemoteVideoStream(r, r.pc);
        kickRemoteVideoPlay();
      }
      if (route().name === 'friends') render();
    }
    return;
  }
  if (sig.kind === 'rtc_offer' && sig.data && sig.data.sdp) {
    if (r.ringTimer) { if (typeof clearInterval === 'function') clearInterval(r.ringTimer); r.ringTimer = null; }
    try {
      const pc = r.pc || await rtcCreatePeer(sig.from, { video: false, isAnswerer: true });
      if (!pc) return;
      const myNick = String((state.friends.data && state.friends.data.profile && state.friends.data.profile.name) || '').toLowerCase();
      const polite = myNick < String(sig.from || '').toLowerCase();
      if (pc.signalingState !== 'stable') {
        if (!polite) return;
        try { await pc.setLocalDescription({ type: 'rollback' }); } catch {}
      }
      await pc.setRemoteDescription({ type: 'offer', sdp: sig.data.sdp });
      for (const c of r.pendingIce) { try { await pc.addIceCandidate(c); } catch {} }
      r.pendingIce = [];
      // Привязываемся именно к согласованному видео-трансиверу (mid != null), чтобы не писать в пустой локальный трансивер
      const vt = getVideoTransceiver(r);
      if (vt) {
        r.videoTransceiver = vt;
        if (vt.sender) r.videoSender = vt.sender;
        preferHardwareVideoCodecs(vt);
        if ('direction' in vt) {
          try { vt.direction = (r.cameraOn || r.screenOn) ? 'sendrecv' : 'recvonly'; } catch {}
        }
      }
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      await window.api.call('friends:callAction', {
        action: 'answer',
        to: sig.from,
        data: { sdp: pc.localDescription.sdp, hasVideo: !!(r.cameraOn || r.screenOn), screenOn: !!r.screenOn, screenQuality: r.screenQuality || '' },
      });
      if (sig.data.hasVideo === false) {
        r.remoteVideoStream = null;
        r.remoteHasVideo = false;
        r.remoteScreenOn = false;
        r.remoteScreenQuality = '';
      } else if (sig.data.hasVideo) {
        r.remoteHasVideo = true;
        r.remoteScreenOn = !!sig.data.screenOn;
        r.remoteScreenQuality = String(sig.data.screenQuality || '');
        ensureRemoteVideoStream(r, pc);
        kickRemoteVideoPlay();
      }
      r.status = 'connected';
      if (!r.startedAt) r.startedAt = Date.now();
      updateGlobalCallBar();
      if (route().name === 'friends') render();
    } catch {}
    return;
  }
  if (sig.kind === 'rtc_answer' && sig.data && sig.data.sdp) {
    try {
      if (!r.pc) return;
      await r.pc.setRemoteDescription({ type: 'answer', sdp: sig.data.sdp });
      for (const c of r.pendingIce) { try { await r.pc.addIceCandidate(c); } catch {} }
      r.pendingIce = [];
      if (sig.data.hasVideo === false) {
        r.remoteVideoStream = null;
        r.remoteHasVideo = false;
      } else if (sig.data.hasVideo) {
        r.remoteHasVideo = true;
        r.remoteScreenOn = !!sig.data.screenOn;
        r.remoteScreenQuality = String(sig.data.screenQuality || '');
        ensureRemoteVideoStream(r, r.pc);
        kickRemoteVideoPlay();
      }
      r.status = 'connected';
      if (!r.startedAt) r.startedAt = Date.now();
      if (route().name === 'friends') render();
    } catch {}
    return;
  }
  if (sig.kind === 'rtc_ice' && sig.data && sig.data.candidate) {
    if (r.pc && r.pc.remoteDescription) {
      r.pc.addIceCandidate(sig.data.candidate).catch(() => {});
    } else {
      r.pendingIce.push(sig.data.candidate);
    }
  }
}

// ---------- WebRTC DataChannel мост для P2P-мира через интернет без проброса портов ----------
function p2pBridgeReset() {
  const p = state.friends.p2pRtc;
  if (p.dc) { try { p.dc.close(); } catch {} p.dc = null; }
  if (p.pc) { try { p.pc.close(); } catch {} p.pc = null; }
  p.peer = '';
  p.pendingIce = [];
}

function sendBridgePacket(dc, opByte, connId, data) {
  if (!dc || dc.readyState !== 'open') return;
  const payload = data ? (data instanceof Uint8Array ? data : new Uint8Array(data)) : new Uint8Array(0);
  const frame = new Uint8Array(5 + payload.length);
  const view = new DataView(frame.buffer);
  view.setUint8(0, opByte);
  view.setUint32(1, connId >>> 0, false);
  if (payload.length) frame.set(payload, 5);
  try { dc.send(frame.buffer); } catch {}
}

function wireP2PDataChannel(dc, role) {
  const p = state.friends.p2pRtc;
  dc.binaryType = 'arraybuffer';
  p.dc = dc;
  dc.onmessage = (ev) => {
    const buf = new Uint8Array(ev.data);
    if (buf.length < 5) return;
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const opByte = view.getUint8(0);
    const connId = view.getUint32(1, false);
    const op = opByte === 1 ? 'open' : opByte === 2 ? 'data' : 'close';
    const data = op === 'data' ? buf.subarray(5) : undefined;
    window.api.call('friends:p2pBridge', { role, op, connId, data }).catch(() => {});
  };
}

async function startGuestP2PWebRtc(peerName) {
  if (typeof RTCPeerConnection === 'undefined' || !peerName) return;
  p2pBridgeReset();
  const p = state.friends.p2pRtc;
  p.peer = peerName;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  p.pc = pc;
  const dc = pc.createDataChannel('mc-p2p');
  wireP2PDataChannel(dc, 'guest');
  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      window.api.call('friends:callAction', { action: 'p2p_ice', to: peerName, data: { candidate: ev.candidate } }).catch(() => {});
    }
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await window.api.call('friends:callAction', { action: 'p2p_offer', to: peerName, data: { sdp: pc.localDescription.sdp } });
}

async function handleP2PSignal(sig) {
  if (typeof RTCPeerConnection === 'undefined' || !sig || !sig.from || !sig.data) return;
  const p = state.friends.p2pRtc;
  if (sig.kind === 'p2p_offer' && sig.data.sdp) {
    p2pBridgeReset();
    p.peer = sig.from;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    p.pc = pc;
    pc.ondatachannel = (ev) => wireP2PDataChannel(ev.channel, 'host');
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        window.api.call('friends:callAction', { action: 'p2p_ice', to: sig.from, data: { candidate: ev.candidate } }).catch(() => {});
      }
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: sig.data.sdp });
    for (const c of p.pendingIce) { try { await pc.addIceCandidate(c); } catch {} }
    p.pendingIce = [];
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await window.api.call('friends:callAction', { action: 'p2p_answer', to: sig.from, data: { sdp: pc.localDescription.sdp } });
  } else if (sig.kind === 'p2p_answer' && sig.data.sdp && p.pc) {
    await p.pc.setRemoteDescription({ type: 'answer', sdp: sig.data.sdp }).catch(() => {});
    for (const c of p.pendingIce) { try { await p.pc.addIceCandidate(c); } catch {} }
    p.pendingIce = [];
  } else if (sig.kind === 'p2p_ice' && sig.data.candidate) {
    if (p.pc && p.pc.remoteDescription) p.pc.addIceCandidate(sig.data.candidate).catch(() => {});
    else p.pendingIce.push(sig.data.candidate);
  }
}

let friendsTickTimer = null;
function ensureFriendsTick() {
  if (friendsTickTimer || typeof document === 'undefined' || typeof setInterval !== 'function') return;
  friendsTickTimer = setInterval(() => {
    if (route().name !== 'friends') return;
    const r = state.friends.rtc;
    const callEl = document.getElementById && document.getElementById('f-call-timer');
    if (callEl && r.status === 'connected' && r.startedAt) {
      callEl.textContent = fmtCallDuration(r.startedAt);
    }
    const ptEl = document.getElementById && document.getElementById('f-playtime');
    const prof = state.friends.data && state.friends.data.profile;
    if (ptEl && prof && state.running.size) {
      ptEl.textContent = fmtPlaytime(prof.playtimeMs);
    }
  }, 1000);
  if (friendsTickTimer.unref) friendsTickTimer.unref();
}

function renderFriends() {
  ensureFriendsTick();
  const f = state.friends;
  if (!f.loaded && !f.loading) {
    f.loading = true;
    refreshFriends().catch(() => {
      f.data = { profile: { name: 'Игрок', type: 'offline', uuid: '', playtimeMs: 0, activity: 'В лаунчере', net: {} }, friends: [], requestsIn: [], requestsOut: [], nearby: [], messages: [], p2p: null, lanPorts: {} };
      f.loaded = true;
    }).finally(() => { f.loading = false; if (route().name === 'friends') render(); });
  }

  const selAcc = state.accounts.list.find((a) => a.id === state.accounts.selected);
  const d = f.data || {
    profile: { name: (selAcc && selAcc.name) || 'Игрок', type: (selAcc && selAcc.type) || 'offline', uuid: (selAcc && selAcc.uuid) || '', playtimeMs: 0, activity: 'В лаунчере', net: {} },
    friends: [], requestsIn: [], requestsOut: [], nearby: [], messages: [], p2p: null, lanPorts: {},
  };
  const prof = d.profile || {};
  const accBadge = prof.type === 'msa' ? 'Лицензия' : prof.type === 'ely' ? 'Ely.by' : 'Офлайн / пиратка';
  const netInfo = prof.net || {};
  const netBadge = netInfo.globalOnline ? 'Сеть друзей активна' : netInfo.lanPort ? 'Локальная сеть (LAN/VPN)' : 'Подключение…';
  const netCls = netInfo.globalOnline ? 'badge run' : 'badge';

  const chatRecip = h('select', {},
    h('option', { value: 'all' }, 'Все друзья'),
    ...(d.friends || []).map((fr) => h('option', { value: fr.id }, fr.name)));
  chatRecip.value = (f.activeFriend && (f.activeFriend === 'all' || (d.friends || []).some((fr) => fr.id === f.activeFriend)))
    ? f.activeFriend : 'all';
  chatRecip.addEventListener('change', () => { f.activeFriend = chatRecip.value; render(); });

  // Панель активного / входящего звонка + видеосцена и показ экрана
  const rtc = f.rtc;
  let callBanner = null;
  let videoStage = null;
  if (rtc.status === 'incoming') {
    callBanner = h('div', { class: 'f-call-bar incoming' },
      h('div', { class: 'row' },
        icon(rtc.cameraOn ? 'video' : 'phone'),
        h('div', {},
          h('div', { class: 'title' }, `${tr(rtc.cameraOn ? 'Входящий видеозвонок' : 'Входящий звонок')} — ${rtc.peer}`),
          h('div', { class: 'meta' }, 'Голос + Видео + Демонстрация экрана (WebRTC)'))),
      h('div', { class: 'row' },
        h('button', { class: 'btn small primary', onclick: () => rtcAcceptCall(rtc.peer, { video: false }) }, icon('phone'), 'Ответить'),
        h('button', { class: 'btn small', onclick: () => rtcAcceptCall(rtc.peer, { video: true }) }, icon('video'), 'С видео'),
        h('button', { class: 'btn small danger', onclick: () => rtcDeclineCall(rtc.peer) }, 'Отклонить')));
  } else if (rtc.status === 'calling' || rtc.status === 'connecting') {
    callBanner = h('div', { class: 'f-call-bar' },
      h('div', { class: 'row' },
        icon(rtc.cameraOn ? 'video' : 'phone'),
        h('div', {},
          h('div', { class: 'title' }, `${tr(rtc.status === 'calling' ? 'Вызов' : 'Подключение')}: ${rtc.peer}…`),
          h('div', { class: 'meta' }, 'Ожидание ответа друга'))),
      h('button', { class: 'btn small danger', onclick: rtcHangup }, 'Отменить'));
  } else if (rtc.status === 'connected') {
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(rtc.volume != null ? rtc.volume : 1), style: 'width:90px', title: 'Громкость' });
    vol.addEventListener('input', () => rtcSetVolume(vol.value));
    const localStream = rtc.screenStream || rtc.videoStream;
    const remoteReady = !!(rtc.remoteVideoStream && rtc.remoteHasVideo);
    const activeViewerStream = remoteReady ? rtc.remoteVideoStream : localStream;
    const activeViewerTitle = remoteReady ? rtc.peer : (rtc.screenOn ? `Ваш экран (${rtc.screenQuality || '1080p'})` : 'Ваша камера');
    const activeViewerQuality = remoteReady ? (rtc.remoteScreenQuality || '') : (rtc.screenOn ? (rtc.screenQuality || '1080p') : '');
    callBanner = h('div', { class: 'f-call-bar' },
      h('div', { class: 'row' },
        icon(rtc.screenOn || rtc.cameraOn || remoteReady ? 'video' : 'phone'),
        h('div', {},
          h('div', { class: 'title' }, `В звонке с ${rtc.peer}`),
          h('div', { class: 'meta' },
            'Голос активен', ' · ',
            h('span', { id: 'f-call-timer' }, fmtCallDuration(rtc.startedAt)),
            rtc.screenOn && rtc.screenQuality ? ' · ' + tr(`Экран ${rtc.screenQuality}`) : ''))),
      h('div', { class: 'row' },
        vol,
        h('button', { class: 'btn small', onclick: rtcToggleMute }, icon('mic'), rtc.muted ? 'Микрофон выкл' : 'Микрофон вкл'),
        h('button', { class: 'btn small', onclick: rtcToggleDeafen }, rtc.deafened ? 'Звук выкл' : 'Звук вкл'),
        h('button', { class: 'btn small' + (rtc.cameraOn ? ' primary' : ''), onclick: rtcToggleCamera }, icon('video'), rtc.cameraOn ? 'Камера вкл' : 'Видео'),
        h('button', { class: 'btn small' + (rtc.screenOn ? ' primary' : ''), onclick: openScreenSharePicker }, icon('monitor'), rtc.screenOn ? `Экран (${rtc.screenQuality || '1080p'})` : 'Экран'),
        activeViewerStream
          ? h('button', { class: 'btn small primary', onclick: () => openStreamViewer(activeViewerStream, activeViewerTitle, activeViewerQuality, !remoteReady) }, icon('monitor'), 'Во весь экран')
          : null,
        activeViewerStream
          ? h('button', {
            class: 'btn small' + (rtc.recorder ? ' danger' : ''),
            onclick: () => toggleStreamRecording(activeViewerStream, activeViewerTitle),
          }, icon('video'), rtc.recorder ? `Стоп запись (${fmtCallDuration(rtc.recordingStartedAt)})` : 'Записать видео')
          : null,
        h('button', { class: 'btn small danger', onclick: rtcHangup }, 'Завершить звонок')));

    if (remoteReady || localStream) {
      const tiles = [];
      if (remoteReady) {
        if (!rtc.remoteVideoEl) rtc.remoteVideoEl = h('video', { autoplay: true, muted: true, playsinline: true });
        const rv = rtc.remoteVideoEl;
        rv.muted = true;
        if (rv.srcObject !== rtc.remoteVideoStream) rv.srcObject = rtc.remoteVideoStream;
        rv.onloadedmetadata = () => { if (typeof rv.play === 'function') rv.play().catch(() => {}); };
        rv.oncanplay = () => { if (typeof rv.play === 'function') rv.play().catch(() => {}); };
        const rQuality = rtc.remoteScreenQuality || '';
        const openRemote = () => openStreamViewer(rtc.remoteVideoStream, rtc.peer, rQuality, false);
        tiles.push(h('div', { class: 'f-video-tile', onclick: openRemote },
          rv,
          h('span', { class: 'f-video-tag' },
            h('span', { class: 'f-live-pill' }, 'В эфире'),
            rtc.peer,
            rQuality ? ` · ${rQuality}` : ''),
          h('button', {
            class: 'btn small primary',
            style: 'position:absolute;right:10px;bottom:10px',
            onclick: (ev) => { ev && ev.stopPropagation && ev.stopPropagation(); openRemote(); },
          }, icon('search'), 'Смотреть стрим')));
      }
      if (localStream) {
        if (!rtc.localVideoEl) rtc.localVideoEl = h('video', { autoplay: true, muted: true, playsinline: true });
        const lv = rtc.localVideoEl;
        lv.muted = true;
        if (lv.srcObject !== localStream) lv.srcObject = localStream;
        lv.onloadedmetadata = () => { if (typeof lv.play === 'function') lv.play().catch(() => {}); };
        const lTitle = rtc.screenOn ? `Ваш экран (${rtc.screenQuality || '1080p'})` : 'Ваша камера';
        const openLocal = () => openStreamViewer(localStream, lTitle, rtc.screenOn ? (rtc.screenQuality || '1080p') : '', true);
        tiles.push(h('div', { class: 'f-video-tile', onclick: openLocal },
          lv,
          h('span', { class: 'f-video-tag' }, lTitle),
          h('button', {
            class: 'btn small',
            style: 'position:absolute;right:10px;bottom:10px',
            onclick: (ev) => { ev && ev.stopPropagation && ev.stopPropagation(); openLocal(); },
          }, icon('monitor'), 'Во весь экран')));
      }
      videoStage = h('div', { class: 'f-video-stage' }, ...tiles);
      if (typeof setTimeout === 'function') setTimeout(kickRemoteVideoPlay, 0);
    }
  }

  // Добавление друзей по нику
  const friendInput = h('input', { id: 'f-friend-input', placeholder: 'Никнейм друга в Minecraft', value: f.friendDraft || '' });
  friendInput.addEventListener('input', () => { f.friendDraft = friendInput.value; });
  const addFriendAction = async () => {
    try {
      const res = await window.api.call('friends:add', friendInput.value);
      friendInput.value = '';
      f.friendDraft = '';
      toast(res && (!res.status || res.status === 'added' || res.autoAccepted) ? 'Вы теперь друзья!' : 'Заявка в друзья отправлена');
      await refreshFriends();
      render();
    } catch (e) { toast(e.message, true); }
  };
  friendInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addFriendAction(); });

  const renderPeerAvatar = (p, size = 36) => {
    if (p.uuid || p.type === 'msa' || p.type === 'ely') return accountAvatar(p, size);
    return h('div', { class: 'avatar', style: `width:${size}px;height:${size}px` }, (p.name || '?')[0].toUpperCase());
  };

  // Сборка для отправки другу
  const shareSel = h('select', {},
    state.instances.length
      ? state.instances.map((i) => h('option', { value: i.id }, `${i.name} (${i.mcVersion})`))
      : h('option', { value: '' }, 'Сначала создайте сборку'));
  const shareInstId = f.shareInstId && state.instances.some((i) => i.id === f.shareInstId)
    ? f.shareInstId : ((state.instances[0] && state.instances[0].id) || '');
  shareSel.value = shareInstId;
  shareSel.addEventListener('change', () => { f.shareInstId = shareSel.value; });

  // P2P-мир по приглашению без кода
  const hostInstId = f.hostInstId && state.instances.some((i) => i.id === f.hostInstId)
    ? f.hostInstId : (state.running.size ? [...state.running][0] : ((state.instances[0] && state.instances[0].id) || ''));
  const detectedPort = (d.lanPorts && hostInstId && d.lanPorts[hostInstId]) ? String(d.lanPorts[hostInstId]) : '';
  const hostSel = h('select', {},
    state.instances.length
      ? state.instances.map((i) => h('option', { value: i.id }, `${i.name} (${i.mcVersion})`))
      : h('option', { value: '' }, 'Сначала создайте сборку'));
  hostSel.value = hostInstId;
  hostSel.addEventListener('change', () => { f.hostInstId = hostSel.value; render(); });

  const portInput = h('input', { type: 'number', min: '1024', max: '65535', value: detectedPort, placeholder: 'LAN-порт из Minecraft (1024–65535)' });
  const joinSel = h('select', {},
    state.instances.length
      ? state.instances.map((i) => h('option', { value: i.id }, `${i.name} (${i.mcVersion})`))
      : h('option', { value: '' }, 'Сначала создайте сборку'));
  const joinInstId = f.joinInstId && state.instances.some((i) => i.id === f.joinInstId)
    ? f.joinInstId : ((state.instances[0] && state.instances[0].id) || '');
  joinSel.value = joinInstId;
  joinSel.addEventListener('change', () => { f.joinInstId = joinSel.value; });

  const p2p = d.p2p;
  let worldBox;
  if (p2p && p2p.mode === 'host') {
    worldBox = h('div', { class: 'f-box' },
      h('div', { class: 'row between', style: 'margin-bottom:6px' },
        h('span', { class: 'badge run' }, 'Мир открыт для друзей'),
        h('span', { class: 'meta' }, `Участников: ${p2p.peers || 0}`)),
      h('div', { class: 'title' }, p2p.instanceName),
      h('div', { class: 'meta', style: 'margin:4px 0 8px' }, `LAN-порт ${p2p.lanPort} · приглашения отправлены друзьям в чат`),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: async () => { try { await window.api.call('friends:inviteWorld', { friendId: chatRecip.value, instId: hostSel.value || null, lanPort: p2p.lanPort }); toast('Приглашение отправлено'); await refreshFriends(); render(); } catch (e) { toast(e.message, true); } } }, icon('send'), 'Повторить приглашение'),
        h('button', { class: 'btn small danger', onclick: async () => { await quiet(call('friends:stopP2P')); await refreshFriends(); render(); } }, 'Закрыть доступ')));
  } else if (p2p && p2p.mode === 'join') {
    worldBox = h('div', { class: 'f-box' },
      h('div', { class: 'title', style: 'margin-bottom:4px' }, `Мир друга ${p2p.from}: ${p2p.instanceName}`),
      h('div', { class: 'meta', style: 'margin-bottom:8px' }, 'Адрес для Minecraft:', ' ', h('strong', {}, p2p.address)),
      h('div', { class: 'field', style: 'margin-bottom:8px' }, joinSel),
      h('div', { class: 'row' },
        h('button', { class: 'btn small primary', disabled: !joinSel.value, onclick: () => play(joinSel.value, { server: p2p.address }) }, icon('play', 'fill'), 'Запустить и войти'),
        h('button', { class: 'btn small', onclick: () => copyText(p2p.address, 'Адрес скопирован') }, icon('copy'), 'Копировать'),
        h('button', { class: 'btn small danger', onclick: async () => { p2pBridgeReset(); await quiet(call('friends:stopP2P')); await refreshFriends(); render(); } }, 'Отключиться')));
  } else {
    worldBox = h('div', { class: 'f-box' },
      h('div', { class: 'title', style: 'margin-bottom:6px' }, 'Пригласить друзей в одиночный мир'),
      h('div', { class: 'field', style: 'margin-bottom:8px' }, hostSel),
      h('div', { class: 'f-row-full' },
        portInput,
        h('button', {
          class: 'btn primary',
          disabled: !(d.friends || []).length,
          onclick: async () => {
            try {
              const res = await window.api.call('friends:inviteWorld', { friendId: chatRecip.value, instId: hostSel.value || null, lanPort: Number(portInput.value) || null });
              toast(res.sentTo && res.sentTo.length ? `Приглашение отправлено: ${res.sentTo.join(', ')}` : 'Приглашение отправлено в чат');
              await refreshFriends();
              render();
            } catch (e) { toast(e.message, true); }
          },
        }, icon('link'), 'Пригласить в мир')),
      h('div', { class: 'hint' }, 'Откройте мир для сети (LAN) в Minecraft — порт подставится сам, а друзья получат кнопку входа в 1 клик.'));
  }

function fmtFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
  return `${(n / (1024 * 1024)).toFixed(2)} МБ`;
}

function fileToAttachment(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Файл не выбран'));
    const mime = file.type || (/\.(gif)$/i.test(file.name || '') ? 'image/gif' : 'application/octet-stream');
    const ext = mime === 'image/gif' ? 'gif' : mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'bin';
    const name = file.name || `clipboard-${Date.now()}.${ext}`;
    const sourcePath = (window.api && typeof window.api.pathFor === 'function') ? window.api.pathFor(file) : '';
    if (sourcePath && (!mime.startsWith('image/') || (file.size || 0) > 8 * 1024 * 1024)) {
      return resolve({ name, mime, size: file.size || 0, sourcePath, dataUrl: '' });
    }
    if (typeof FileReader === 'undefined') {
      return reject(new Error('Не удалось прочитать файл'));
    }
    const reader = new FileReader();
    reader.onload = () => resolve({ name, mime, size: file.size || 0, sourcePath, dataUrl: String(reader.result || '') });
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

async function openImageLightbox(att) {
  if (!att || typeof document === 'undefined') return;
  let srcUrl = att.dataUrl || '';
  if (!srcUrl && att.filePath) {
    try { srcUrl = await window.api.call('friends:readAttachment', att); } catch {}
  }
  if (!srcUrl) return;
  const dlg = modal('820px');
  dlg.append(
    h('div', { class: 'row between', style: 'margin-bottom:10px' },
      h('div', { class: 'title', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, att.name || 'Изображение'),
      h('div', { class: 'row' },
        h('button', {
          class: 'btn small',
          onclick: async () => {
            try {
              const res = await window.api.call('friends:saveAttachment', att);
              if (res && res.saved) toast('Файл сохранён');
            } catch (e) { toast(e.message, true); }
          },
        }, icon('download'), 'Сохранить файл'),
        h('button', { class: 'btn small', onclick: () => dlg.close() }, 'Закрыть'))),
    h('div', { style: 'display:flex;justify-content:center;align-items:center;max-height:72vh;overflow:auto;background:#0a0d14;border-radius:10px;padding:8px' },
      h('img', { src: srcUrl, alt: att.name || '', style: 'max-width:100%;max-height:68vh;object-fit:contain;border-radius:6px' })));
  showModal(dlg);
}

function closeChatContextMenu() {
  if (typeof document === 'undefined') return;
  const old = $('#chat-ctx-menu');
  if (old) old.remove();
}

function openChatContextMenu(ev, m, onReply) {
  if (typeof document === 'undefined' || !document.body || !m) return;
  if (ev && ev.preventDefault) ev.preventDefault();
  if (ev && ev.stopPropagation) ev.stopPropagation();
  closeChatContextMenu();

  const item = (label, ic, fn, cls = '') => h('button', {
    class: 'chat-ctx-item' + (cls ? ' ' + cls : ''),
    onclick: async (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      closeChatContextMenu();
      try { await fn(); } catch (err) { toast(err.message, true); }
    },
  }, ic ? icon(ic) : null, label);

  const items = [];
  const copyVal = m.text || (m.attachment && m.attachment.name) || '';
  if (copyVal) {
    items.push(item('Копировать', 'copy', () => copyText(copyVal, 'Сообщение скопировано')));
  }
  items.push(item('Ответить', 'send', () => onReply(m)));
  items.push(item(m.pinned ? 'Открепить' : 'Закрепить', 'link', async () => {
    await window.api.call('friends:pinMessage', { id: m.id, pinned: !m.pinned });
    toast(m.pinned ? 'Сообщение откреплено' : 'Сообщение закреплено');
    await refreshFriends();
    render();
  }));
  if (m.attachment) {
    items.push(item('Сохранить файл', 'download', async () => {
      const res = await window.api.call('friends:saveAttachment', m.attachment);
      if (res && res.saved) toast('Файл сохранён');
    }));
  }
  items.push(item('Удалить', 'trash', async () => {
    await window.api.call('friends:deleteMessage', { id: m.id });
    toast('Сообщение удалено');
    await refreshFriends();
    render();
  }, 'danger'));

  const menu = h('div', { id: 'chat-ctx-menu', class: 'chat-ctx-menu' }, ...items);
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1200;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
  const x = Math.min(Math.max(8, (ev && ev.clientX) || 120), vw - 210);
  const y = Math.min(Math.max(8, (ev && ev.clientY) || 120), vh - 220);
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  document.body.append(menu);

  const dismiss = () => {
    closeChatContextMenu();
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', onKey);
    }
  };
  const onKey = (e) => { if (e && e.key === 'Escape') dismiss(); };
  if (typeof window !== 'undefined' && window.addEventListener) {
    setTimeout(() => {
      window.addEventListener('click', dismiss);
      window.addEventListener('keydown', onKey);
    }, 0);
  }
}

  // Чат
  const chatInput = h('input', { id: 'f-chat-input', placeholder: (d.friends || []).length ? 'Сообщение… (Ctrl+V вставить фото/GIF/файл)' : 'Сначала добавьте друга слева, чтобы писать в чат…', value: f.chatDraft || '' });
  chatInput.addEventListener('input', () => { f.chatDraft = chatInput.value; });
  const attachFileObj = async (file) => {
    try {
      f.pendingAttachment = await fileToAttachment(file);
      render();
      setTimeout(() => { const el = $('#f-chat-input'); if (el) el.focus(); }, 0);
    } catch (e) { toast(e.message, true); }
  };
  chatInput.addEventListener('paste', (e) => {
    const cd = e && e.clipboardData;
    if (!cd) return;
    let file = (cd.files && cd.files[0]) || null;
    if (!file && cd.items) {
      for (const it of Array.from(cd.items)) {
        if (it && it.kind === 'file') { file = it.getAsFile(); break; }
      }
    }
    if (file) {
      if (e.preventDefault) e.preventDefault();
      attachFileObj(file);
    }
  });
  const pickAttachmentAction = async () => {
    try {
      const att = await window.api.call('friends:pickAttachment');
      if (!att) return;
      f.pendingAttachment = att;
      render();
      setTimeout(() => { const el = $('#f-chat-input'); if (el) el.focus(); }, 0);
    } catch (e) { toast(e.message, true); }
  };
  const sendChatAction = async () => {
    const textToSend = String(chatInput.value || '').trim();
    const attToSend = f.pendingAttachment || null;
    const replyToSend = f.replyTo || null;
    if (!textToSend && !attToSend) return;
    try {
      await window.api.call('friends:chat', {
        friendId: chatRecip.value,
        text: textToSend,
        attachment: attToSend,
        replyTo: replyToSend,
      });
      chatInput.value = '';
      f.chatDraft = '';
      f.pendingAttachment = null;
      f.replyTo = null;
      await refreshFriends();
      render();
      setTimeout(() => { const el = $('#f-chat-input'); if (el) el.focus(); }, 0);
    } catch (e) { toast(e.message, true); }
  };
  chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChatAction(); });
  const selFrObj = (d.friends || []).find((fr) => fr.id === chatRecip.value);
  const shownMsgs = (d.messages || []).filter((m) =>
    chatRecip.value === 'all' ||
    m.friendId === chatRecip.value ||
    m.friendId === 'all' ||
    (selFrObj && m.from && m.from.toLowerCase() === selFrObj.name.toLowerCase())
  ).slice(-60);
  const pinnedMsgs = shownMsgs.filter((m) => m.pinned);
  const startReply = (m) => {
    f.replyTo = { id: m.id, from: m.from, text: m.text || (m.attachment ? m.attachment.name : '') };
    render();
    setTimeout(() => { const el = $('#f-chat-input'); if (el) el.focus(); }, 0);
  };
  setTimeout(() => {
    const cl = $('.chat-log');
    if (cl) cl.scrollTop = cl.scrollHeight;
  }, 0);

  let quickNickBox = null;
  if (!selAcc) {
    const qNick = h('input', { placeholder: 'Никнейм в Minecraft (3–16 символов)', maxlength: '16', spellcheck: 'false' });
    const saveNick = async () => {
      const nick = String(qNick.value || '').trim();
      if (!nick) return toast('Введите никнейм', true);
      try {
        await window.api.call('accounts:addOffline', nick);
        toast('Профиль создан — теперь друзья видят ваш ник');
        await refreshAccounts();
        await refreshFriends();
        render();
      } catch (e) { toast(e.message, true); }
    };
    qNick.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveNick(); });
    quickNickBox = h('div', { class: 'panel', style: 'border-color:color-mix(in srgb,var(--warn) 55%,var(--line))' },
      h('div', { class: 'title', style: 'margin-bottom:4px' }, 'Укажите ваш ник, чтобы друзья могли вас найти и позвонить'),
      h('p', { class: 'meta', style: 'margin:0 0 10px' }, 'Сейчас используется временный профиль без ника. Задайте свой никнейм — по нему к вам будут приходить заявки и звонки.'),
      h('div', { class: 'f-row-full' },
        qNick,
        h('button', { class: 'btn primary', onclick: saveNick }, icon('check'), 'Сохранить ник')));
  }

  return h('div', { class: 'f-page' },
    h('h1', {}, 'Друзья'),
    h('div', { class: 'panel accent f-hero' },
      h('div', { class: 'f-hero-left' },
        renderPeerAvatar(prof, 44),
        h('div', {},
          h('div', { class: 'title', style: 'font-size:17px' }, prof.name || tr('Игрок'), ' ', h('span', { class: 'badge' }, accBadge)),
          h('div', { class: 'meta', style: 'margin-top:4px' },
            tr(prof.activity || 'В лаунчере'),
            ' · ',
            'Время в игре:', ' ', h('span', { id: 'f-playtime' }, fmtPlaytime(prof.playtimeMs))))),
      h('span', { class: netCls }, netBadge)),

    quickNickBox,
    callBanner,
    videoStage,

    h('div', { class: 'f-cols' },
      h('div', { class: 'panel' },
        h('h2', {}, 'Список друзей'),
        h('div', { class: 'f-row-full', style: 'margin-bottom:14px' },
          friendInput,
          h('button', { class: 'btn primary', onclick: addFriendAction }, icon('plus'), 'Добавить')),

        (d.requestsIn || []).length ? h('div', { style: 'margin-bottom:14px' },
          h('div', { class: 'meta', style: 'margin-bottom:6px' }, `Входящие заявки (${d.requestsIn.length})`),
          h('div', { class: 'f-list' },
            d.requestsIn.map((req) =>
              h('div', { class: 'f-friend' },
                renderPeerAvatar(req, 34),
                h('div', { class: 'body' },
                  h('div', { class: 'title' }, req.name),
                  h('div', { class: 'meta' }, 'Хочет добавить вас в друзья')),
                h('div', { class: 'f-actions' },
                  h('button', { class: 'btn small primary', onclick: async () => { await quiet(call('friends:accept', req.name)); await refreshFriends(); render(); } }, 'Принять'),
                  h('button', { class: 'btn small', onclick: async () => { await quiet(call('friends:decline', req.name)); await refreshFriends(); render(); } }, 'Отклонить')))))) : null,

        (d.friends || []).length
          ? h('div', { class: 'f-list' },
            d.friends.map((fr) =>
              h('div', {
                class: 'f-friend' + (chatRecip.value === fr.id ? ' active' : ''),
                onclick: (ev) => {
                  if (ev && ev.target && ev.target.closest && ev.target.closest('.f-actions')) return;
                  f.activeFriend = fr.id;
                  render();
                },
              },
                renderPeerAvatar(fr, 36),
                h('div', { class: 'body' },
                  h('div', { class: 'title' },
                    h('span', { class: 'f-dot' + (fr.online ? ' on' : '') }),
                    ' ',
                    fr.name),
                  h('div', { class: 'meta' },
                    tr(fr.activity || (fr.online ? 'В лаунчере' : 'Не в сети')),
                    fr.playtimeMs ? ` · ${fmtPlaytime(fr.playtimeMs)}` : '')),
                h('div', { class: 'f-actions' },
                  h('button', { class: 'btn small' + (chatRecip.value === fr.id ? ' primary' : ''), onclick: () => { f.activeFriend = fr.id; render(); } }, 'Чат'),
                  h('button', {
                    class: 'btn small primary',
                    disabled: rtc.status !== 'idle',
                    onclick: () => rtcStartCall(fr.name, { video: false }),
                  }, icon('phone'), 'Позвонить'),
                  h('button', {
                    class: 'btn small',
                    disabled: rtc.status !== 'idle',
                    title: 'Видеозвонок',
                    onclick: () => rtcStartCall(fr.name, { video: true }),
                  }, icon('video')),
                  h('button', {
                    class: 'iconbtn',
                    title: 'Удалить',
                    onclick: async () => { await quiet(call('friends:remove', fr.id)); await refreshFriends(); render(); },
                  }, icon('trash'))))))
          : h('div', { class: 'empty', style: 'padding:20px 12px' }, 'Друзей пока нет. Введите ник друга выше, чтобы отправить приглашение.'),

        (d.nearby || []).length ? h('div', { style: 'margin-top:16px' },
          h('div', { class: 'meta', style: 'margin-bottom:6px' }, 'Игроки рядом (LAN / VPN)'),
          h('div', { class: 'f-list' },
            d.nearby.map((n) =>
              h('div', { class: 'f-friend' },
                renderPeerAvatar(n, 32),
                h('div', { class: 'body' },
                  h('div', { class: 'title' }, n.name),
                  h('div', { class: 'meta' }, tr(n.activity || 'В лаунчере'))),
                n.requested
                  ? h('span', { class: 'badge' }, 'Заявка отправлена')
                  : h('button', { class: 'btn small', onclick: async () => { await quiet(call('friends:add', n.name)); await refreshFriends(); render(); } }, icon('plus'), 'Добавить'))))) : null,

        (d.requestsOut || []).length ? h('div', { style: 'margin-top:14px' },
          h('div', { class: 'meta', style: 'margin-bottom:6px' }, 'Отправленные заявки'),
          h('div', { class: 'f-list' },
            d.requestsOut.map((r) =>
              h('div', { class: 'f-friend' },
                h('div', { class: 'body' },
                  h('div', { class: 'title' }, r.name),
                  h('div', { class: 'meta' }, r.host ? `${r.host} · ожидание ответа` : 'Ожидание ответа')),
                h('button', { class: 'btn small', onclick: async () => { await quiet(call('friends:decline', r.name)); await refreshFriends(); render(); } }, 'Отменить'))))) : null),

      h('div', { class: 'panel' },
        h('div', { class: 'row between', style: 'margin-bottom:8px' },
          h('h2', { style: 'margin:0' }, 'Чат, сборки и игра вместе'),
          h('div', { class: 'row' }, h('span', { class: 'meta' }, 'Кому:'), chatRecip)),
        h('div', { class: 'f-channels' },
          h('button', {
            class: 'f-chan-btn' + (chatRecip.value === 'all' ? ' active' : ''),
            onclick: () => { f.activeFriend = 'all'; render(); },
          }, '# Общий чат (все друзья)'),
          ...(d.friends || []).map((fr) =>
            h('button', {
              class: 'f-chan-btn' + (chatRecip.value === fr.id ? ' active' : ''),
              onclick: () => { f.activeFriend = fr.id; render(); },
            }, `@${fr.name}`))),

        pinnedMsgs.length ? h('div', { class: 'chat-pinned-bar' },
          h('span', { class: 'badge' }, `Закреплено: ${pinnedMsgs.length}`),
          h('span', { class: 'chat-pinned-txt' },
            `${pinnedMsgs[pinnedMsgs.length - 1].from}: ${pinnedMsgs[pinnedMsgs.length - 1].text || (pinnedMsgs[pinnedMsgs.length - 1].attachment ? pinnedMsgs[pinnedMsgs.length - 1].attachment.name : '')}`),
          h('button', {
            class: 'btn small ghost',
            title: 'Открепить',
            onclick: async () => {
              await quiet(call('friends:pinMessage', { id: pinnedMsgs[pinnedMsgs.length - 1].id, pinned: false }));
              await refreshFriends();
              render();
            },
          }, '×')) : null,

        (() => {
          const logEl = h('div', { class: 'chat-log' },
            shownMsgs.length
              ? shownMsgs.map((m) => {
                const isImg = m.attachment && String(m.attachment.mime || '').startsWith('image/');
                const msgEl = h('div', {
                  class: 'chat-msg' + (m.me ? ' me' : '') + (m.pinned ? ' pinned' : ''),
                  title: 'ПКМ — меню сообщения',
                  oncontextmenu: (ev) => openChatContextMenu(ev, m, startReply),
                },
                  h('div', { class: 'head' },
                    h('span', {}, m.from, m.pinned ? h('span', { class: 'chat-pin-tag' }, ' · Закреплено') : null),
                    h('span', {}, m.time ? new Date(m.time).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) : '')),
                  m.replyTo ? h('div', { class: 'chat-reply-quote' }, `↩ ${m.replyTo.from}: ${m.replyTo.text}`) : null,
                  m.text ? h('div', { class: 'txt' }, m.text) : null,
                  m.attachment
                    ? (isImg && m.attachment.dataUrl
                      ? h('div', { class: 'chat-att-img-wrap' },
                        h('img', {
                          class: 'chat-img',
                          src: m.attachment.dataUrl,
                          alt: m.attachment.name || '',
                          onclick: () => openImageLightbox(m.attachment),
                        }))
                      : h('div', { class: 'chat-file-card' },
                        icon('filePlus'),
                        h('div', { class: 'grow', style: 'min-width:0' },
                          h('div', { class: 'title', style: 'font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, m.attachment.name),
                          h('div', { class: 'meta', style: 'font-size:11px' }, fmtFileSize(m.attachment.size))),
                        h('button', {
                          class: 'btn small',
                          onclick: async () => {
                            try {
                              const res = await window.api.call('friends:saveAttachment', m.attachment);
                              if (res && res.saved) toast('Файл сохранён');
                            } catch (e) { toast(e.message, true); }
                          },
                        }, icon('download'), 'Сохранить')))
                    : null,
                  m.sharePack ? h('div', { style: 'margin-top:6px' },
                    h('button', {
                      class: 'btn small primary',
                      onclick: (ev) => installSharedPackAction(m.sharePack, ev.currentTarget),
                    }, icon('download'), `Установить сборку «${m.sharePack.name}»`)) : null,
                  m.worldInvite ? h('div', { style: 'margin-top:6px' },
                    h('button', {
                      class: 'btn small primary',
                      onclick: async () => {
                        try {
                          const res = await window.api.call('friends:joinAndConnect', { invite: m.worldInvite, instId: joinSel.value || null });
                          if (res && res.hotConnected) toast(`Подключаю запущенную игру к «${m.worldInvite.instanceName}»`);
                          await refreshFriends();
                          render();
                        } catch (e) { toast(e.message, true); }
                      },
                    }, icon('link'), `Войти в мир «${m.worldInvite.instanceName}»`)) : null);
                return msgEl;
              })
              : h('div', { class: 'meta', style: 'text-align:center;padding:16px' }, (d.friends || []).length ? 'Сообщений пока нет — напишите первое сообщение ниже!' : 'Добавьте друга слева, чтобы начать переписку, звонить и делиться сборками.'));
          logEl.addEventListener('dragover', (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); });
          logEl.addEventListener('drop', (ev) => {
            if (ev && ev.preventDefault) ev.preventDefault();
            const file = ev && ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
            if (file) attachFileObj(file);
          });
          return logEl;
        })(),

        f.replyTo ? h('div', { class: 'chat-reply-bar' },
          h('span', { class: 'meta', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, `Ответ ${f.replyTo.from}: ${f.replyTo.text}`),
          h('button', { class: 'btn small ghost', onclick: () => { f.replyTo = null; render(); } }, '×')) : null,

        f.pendingAttachment ? h('div', { class: 'chat-att-bar' },
          String(f.pendingAttachment.mime || '').startsWith('image/')
            ? h('img', { src: f.pendingAttachment.dataUrl, alt: '', style: 'width:34px;height:34px;object-fit:cover;border-radius:6px' })
            : icon('filePlus'),
          h('div', { class: 'grow', style: 'min-width:0' },
            h('div', { class: 'title', style: 'font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, f.pendingAttachment.name),
            h('div', { class: 'meta', style: 'font-size:11px' }, fmtFileSize(f.pendingAttachment.size))),
          h('button', { class: 'btn small ghost', onclick: () => { f.pendingAttachment = null; render(); } }, '×')) : null,

        h('div', { class: 'f-row-full', style: 'margin-bottom:14px' },
          h('button', { class: 'btn', title: 'Прикрепить файл или GIF', onclick: pickAttachmentAction }, icon('filePlus')),
          chatInput,
          h('button', { class: 'btn primary', onclick: sendChatAction }, icon('send'), 'Отправить')),

        h('div', { class: 'f-box', style: 'margin-bottom:12px' },
          h('div', { class: 'title', style: 'margin-bottom:6px' }, 'Отправить сборку другу в 1 клик'),
          h('div', { class: 'f-row-full' },
            shareSel,
            (() => {
              const sb = h('button', {
                class: 'btn primary',
                disabled: !state.instances.length || !(d.friends || []).length,
                onclick: async () => {
                  sb.disabled = true;
                  try {
                    const res = await window.api.call('friends:sharePack', { friendId: chatRecip.value, instId: shareSel.value });
                    if (res && res.delivered && res.delivered.length) toast(`Сборка доставлена: ${res.delivered.join(', ')}`);
                    else if (res && res.queued && res.queued.length) toast(`Сборка в очереди для ${res.queued.join(', ')} — доставится при входе в сеть`);
                    else toast(res && res.sentTo && res.sentTo.length ? `Сборка отправлена: ${res.sentTo.join(', ')}` : 'Сборка отправлена');
                    await refreshFriends();
                    render();
                  } catch (e) { toast(e.message, true); sb.disabled = false; }
                },
              }, icon('send'), 'Отправить сборку');
              return sb;
            })())),

        worldBox)));
}

// ---------- палитра команд (Ctrl+K) ----------
function paletteItems() {
  const pages = [
    ['home', 'Библиотека', 'library'], ['compass', 'Обзор', 'discover'], ['camera', 'Скриншоты', 'screenshots'],
    ['shirt', 'Скины', 'skins'], ['sparkle', 'Помощник', 'assistant'], ['users', 'Друзья', 'friends'],
    ['user', 'Аккаунты', 'accounts'], ['sliders', 'Настройки', 'settings'],
  ].map(([ic, label, name]) => ({ group: 'Разделы', ic, label: tr(label), run: () => go({ name }) }));
  const insts = [...state.instances]
    .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))
    .flatMap((i) => [
      { group: 'Сборки', ic: 'box', label: i.name, meta: loaderLine(i), run: () => go({ name: 'instance', id: i.id, tab: 'content' }) },
      { group: 'Сборки', ic: 'play', label: `${tr('Запустить')}: ${i.name}`, meta: loaderLine(i), run: () => play(i.id), hiddenUntilSearch: true },
    ]);
  const last = lastPlayedInst();
  const actions = [
    last ? { group: 'Действия', ic: 'play', label: tr('Запустить последнюю сборку'), meta: last.name, kbd: 'Ctrl Enter', run: () => play(last.id) } : null,
    { group: 'Действия', ic: 'plus', label: tr('Новая сборка'), run: openCreateDialog },
    { group: 'Действия', ic: 'download', label: tr('Импорт сборки'), run: () => openImportDialog() },
    { group: 'Действия', ic: 'puzzle', label: tr('Найти модпак'), run: () => { state.discover.cat = 'modpack'; go({ name: 'discover' }); } },
  ].filter(Boolean);
  return [...actions, ...pages, ...insts];
}

/** Нестрогий поиск: все буквы запроса по порядку; выше — совпадение с начала слова. */
function fuzzyScore(text, q) {
  const t = text.toLowerCase();
  if (!q) return 1;
  const idx = t.indexOf(q);
  if (idx === 0) return 100;
  if (idx > 0) return (/[\s:·-]/.test(t[idx - 1]) ? 80 : 60) - idx * 0.1;
  let pos = 0;
  for (const ch of q) {
    pos = t.indexOf(ch, pos);
    if (pos < 0) return 0;
    pos++;
  }
  return 20 - pos * 0.05;
}

function openPalette() {
  if (typeof document !== 'undefined' && document.querySelector && document.querySelector('dialog.palette[open]')) return;
  const dlg = modal();
  dlg.className = 'palette';
  const input = h('input', { placeholder: 'Поиск: сборки, разделы, действия…', spellcheck: 'false', 'aria-label': 'Быстрый переход' });
  const list = h('div', { class: 'pal-list', role: 'listbox' });
  const all = paletteItems();
  let shown = [];
  let sel = 0;

  const highlight = () => {
    shown.forEach((it, i) => {
      if (!it.el) return;
      it.el.classList.toggle('sel', i === sel);
      if (i === sel && typeof it.el.scrollIntoView === 'function') it.el.scrollIntoView({ block: 'nearest' });
    });
  };
  const runItem = (it) => {
    if (!it) return;
    dlg.close();
    it.run();
  };
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = all
      .filter((it) => q || !it.hiddenUntilSearch)
      .map((it) => ({ it, s: fuzzyScore(it.label + ' ' + (it.meta || ''), q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => (q ? b.s - a.s : 0))
      .slice(0, 40)
      .map((x) => x.it);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    const nodes = [];
    let group = null;
    shown.forEach((it, i) => {
      if (!q && it.group !== group) { group = it.group; nodes.push(h('div', { class: 'pal-group' }, group)); }
      it.el = h('button', { class: 'pal-item', type: 'button', onclick: () => runItem(it), onmousemove: () => { if (sel !== i) { sel = i; highlight(); } } },
        icon(it.ic),
        h('span', { class: 'pal-label' }, it.label),
        it.meta ? h('span', { class: 'pal-meta' }, it.meta) : null,
        it.kbd ? h('kbd', {}, it.kbd) : null);
      nodes.push(it.el);
    });
    if (!shown.length) nodes.push(h('div', { class: 'pal-empty' }, 'Ничего не найдено.'));
    list.replaceChildren(...nodes);
    highlight();
  };
  input.addEventListener('input', () => { sel = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); highlight(); sfx('hover'); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + shown.length) % Math.max(1, shown.length); highlight(); sfx('hover'); }
    else if (e.key === 'Enter') { e.preventDefault(); runItem(shown[sel]); }
  });
  dlg.append(
    h('div', { class: 'pal-head' }, icon('search'), input, h('kbd', {}, 'Esc')),
    list,
    h('div', { class: 'pal-foot' }, '↑↓ выбор · Enter открыть · Esc закрыть'));
  draw();
  document.body.append(dlg);
  dlg.showModal();
  sfx('palette');
  if (input.focus) input.focus();
}

// ---------- свои выпадающие списки вместо системных ----------
// <select> остаётся в разметке (value и событие change работают как раньше), меняется только всплывающий список.
let selMenu = null;
function closeSelectMenu() {
  if (!selMenu) return;
  const m = selMenu;
  selMenu = null;
  m.sel.classList.toggle('sel-open', false);
  m.el.classList.toggle('out', true);
  setTimeout(() => { try { m.el.hidePopover && m.el.hidePopover(); } catch {} m.el.remove(); }, 120);
  m.cleanup();
}
function openSelectMenu(sel) {
  if (selMenu && selMenu.sel === sel) return closeSelectMenu();
  closeSelectMenu();
  const entries = [];
  for (const node of sel.children) {
    if (node.tagName === 'OPTGROUP') {
      entries.push({ group: node.label });
      for (const o of node.children) entries.push({ opt: o });
    } else if (node.tagName === 'OPTION') entries.push({ opt: node });
  }
  const optCount = entries.filter((e) => e.opt).length;
  const el = h('div', { class: 'sel-menu', role: 'listbox' });
  el.setAttribute('popover', 'manual');
  const search = optCount > 10 ? h('input', { class: 'sel-search', placeholder: 'Поиск…', spellcheck: 'false' }) : null;
  const list = h('div', { class: 'sel-list' });
  let items = [];
  let cur = 0;

  const mark = () => items.forEach((it, i) => {
    it.el.classList.toggle('hot', i === cur);
    if (i === cur && it.el.scrollIntoView) it.el.scrollIntoView({ block: 'nearest' });
  });
  const choose = (o) => {
    if (o.disabled) return;
    sfx('click');
    const changed = sel.value !== o.value;
    sel.value = o.value;
    closeSelectMenu();
    if (sel.focus) sel.focus();
    if (changed) {
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };
  const draw = () => {
    const q = search ? search.value.trim().toLowerCase() : '';
    const nodes = [];
    items = [];
    let pendingGroup = null;
    for (const e of entries) {
      if (e.group != null) { pendingGroup = e.group; continue; }
      const o = e.opt;
      if (o.hidden || (q && !o.textContent.toLowerCase().includes(q))) continue;
      if (pendingGroup != null) { nodes.push(h('div', { class: 'sel-group' }, pendingGroup)); pendingGroup = null; }
      const on = o.value === sel.value;
      const row = h('button', { type: 'button', class: 'sel-opt' + (on ? ' on' : '') + (o.disabled ? ' off' : ''), disabled: o.disabled, onclick: () => choose(o) },
        h('span', { class: 'sel-txt' }, o.textContent), on ? icon('check') : null);
      const idx = items.length;
      row.addEventListener('mousemove', () => { if (cur !== idx) { cur = idx; mark(); } });
      items.push({ el: row, opt: o });
      nodes.push(row);
    }
    if (!items.length) nodes.push(h('div', { class: 'sel-empty' }, 'Ничего не найдено.'));
    list.replaceChildren(...nodes);
    const selIdx = items.findIndex((it) => it.opt.value === sel.value);
    cur = q ? 0 : Math.max(0, selIdx);
    mark();
  };
  if (search) {
    el.append(h('div', { class: 'sel-head' }, icon('search'), search));
    search.addEventListener('input', draw);
  }
  el.append(list);

  const place = () => {
    const r = sel.getBoundingClientRect();
    const vh = window.innerHeight;
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 300 && above > below;
    const maxH = Math.min(380, up ? above : below);
    el.style.minWidth = Math.max(r.width, 160) + 'px';
    el.style.maxWidth = Math.max(r.width, Math.min(560, window.innerWidth - r.left - 12)) + 'px';
    el.style.left = Math.min(r.left, window.innerWidth - 172) + 'px';
    list.style.maxHeight = (maxH - (search ? 46 : 0)) + 'px';
    if (up) { el.style.top = 'auto'; el.style.bottom = (vh - r.top + 6) + 'px'; el.classList.toggle('up', true); }
    else { el.style.bottom = 'auto'; el.style.top = (r.bottom + 6) + 'px'; }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSelectMenu(); if (sel.focus) sel.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(items.length - 1, cur + 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[cur]) choose(items[cur].opt); }
    else if (e.key === 'Tab') closeSelectMenu();
    else if (!search && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      // быстрый переход по первой букве, как в системном списке
      const k = e.key.toLowerCase();
      const start = cur + 1;
      for (let i = 0; i < items.length; i++) {
        const it = items[(start + i) % items.length];
        if (it.opt.textContent.trim().toLowerCase().startsWith(k)) { cur = items.indexOf(it); mark(); break; }
      }
    }
  };
  const onDown = (e) => { if (!el.contains(e.target) && e.target !== sel) closeSelectMenu(); };
  const onScroll = (e) => { if (!el.contains(e.target)) closeSelectMenu(); };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', closeSelectMenu);
  window.addEventListener('blur', closeSelectMenu);
  const cleanup = () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', closeSelectMenu);
    window.removeEventListener('blur', closeSelectMenu);
  };

  document.body.append(el);
  draw();
  place();
  try { el.showPopover(); } catch {}
  selMenu = { el, sel, cleanup };
  sel.classList.toggle('sel-open', true);
  sfx('open');
  if (search) search.focus();
  mark();
}
function bindSelectMenus() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  const ok = (t) => t && t.tagName === 'SELECT' && !t.multiple && !(t.size > 1) && !t.disabled;
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !ok(e.target)) return;
    e.preventDefault();
    if (e.target.focus) e.target.focus();
    openSelectMenu(e.target);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!ok(e.target) || selMenu) return;
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
      e.preventDefault();
      openSelectMenu(e.target);
    }
  }, true);
}

/** Звуки на клики и наведение — одним делегированным обработчиком на весь интерфейс. */
function bindUiSounds() {
  if (typeof document === 'undefined' || !document.addEventListener) return;
  const clickable = 'button, .icard, .pill, .srccard, a, summary, .resume, select';
  let hoverTimer = null;
  let lastDown = 0;
  document.addEventListener('pointerdown', (e) => {
    lastDown = Date.now();
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; } // наведение и клик — один звук, а не два
    const t = e.target && e.target.closest && e.target.closest(clickable);
    if (!t || t.disabled || t.tagName === 'SELECT') return; // у списка свой звук открытия
    if (t.classList.contains('switch')) sfx('toggle');
    else if (!t.closest('dialog.palette') && !t.closest('.sel-menu')) sfx('click');
  }, true);
  let lastHover = null;
  document.addEventListener('pointerover', (e) => {
    const t = e.target && e.target.closest && e.target.closest('.rbtn, .icard, .resume, .pal-item, .sel-opt');
    if (t && t !== lastHover && !t.disabled) {
      if (hoverTimer) clearTimeout(hoverTimer);
      // звук наведения — только если курсор задержался, а не пролетел мимо к клику
      hoverTimer = setTimeout(() => { hoverTimer = null; if (Date.now() - lastDown > 150) sfx('hover'); }, 70);
    }
    lastHover = t;
  }, true);

  // Прокрутка: тихий «щелчок трещотки» каждые ~110 px — только когда листает пользователь,
  // а не когда список прокручивается сам (чат, переход на страницу).
  let userScrollAt = 0;
  const mark = () => { userScrollAt = Date.now(); };
  document.addEventListener('wheel', mark, { capture: true, passive: true });
  document.addEventListener('pointerdown', mark, true);
  document.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(e.key)) mark();
  }, true);
  const pos = new WeakMap();
  document.addEventListener('scroll', (e) => {
    const el = e.target === document ? document.scrollingElement : e.target;
    if (!el || typeof el.scrollTop !== 'number') return;
    const prev = pos.get(el) || { top: el.scrollTop, acc: 0 };
    const d = Math.abs(el.scrollTop - prev.top);
    prev.top = el.scrollTop;
    const userish = Date.now() - userScrollAt < 400 || (e.buttons || 0) > 0;
    prev.acc = userish ? prev.acc + d : 0;
    if (prev.acc >= 110) { prev.acc %= 110; sfx('scroll'); }
    pos.set(el, prev);
  }, true);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.code === 'KeyK' || e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      openPalette();
    } else if (e.key === 'Enter') {
      const a = document.activeElement;
      const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
      if (typing || (document.querySelector && document.querySelector('dialog[open]'))) return;
      const last = lastPlayedInst();
      if (last && !state.running.has(last.id) && !state.starting.has(last.id)) { e.preventDefault(); play(last.id); }
    }
  });
}

// ---------- события из основного процесса ----------
let hideTimer;
function showStatus(text, pct) {
  clearTimeout(hideTimer);
  $('#statusbar').hidden = false;
  $('#status-text').textContent = tr(text);
  $('#status-fill').style.width = pct + '%';
}
function hideStatus() {
  clearTimeout(hideTimer);
  $('#statusbar').hidden = true;
}

function bindEvents() {
  window.api.on('launch:progress', (p) => {
    const inst = getInst(p.id);
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    showStatus(`${inst ? inst.name + ': ' : ''}${tr(p.phase)}${p.total > 1 ? ` — ${p.done}/${p.total}` : ''}`, pct);
  });
  window.api.on('bedrock:progress', (p) => {
    const b = state.bedrock;
    if (!b.install) return;
    b.install.percent = p.percent || 0;
    b.install.stage = p.stage || b.install.stage;
    const st = document.querySelector('[data-bedrock-stage]');
    if (st) st.textContent = tr(b.install.stage);
    const pc = document.querySelector('[data-bedrock-pct]');
    if (pc) pc.textContent = b.install.percent ? b.install.percent + '%' : '';
    const bar = document.querySelector('[data-bedrock-bar]');
    if (bar) bar.style.width = b.install.percent + '%';
  });
  window.api.on('modpack:progress', (p) => {
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    showStatus(`Модпак: ${tr(p.phase)}${p.total > 1 ? ` — ${p.done}/${p.total}` : ''}`, pct);
  });
  window.api.on('mods:progress', (p) => {
    showStatus(`Скачиваю: ${p.title}`, 60);
    hideTimer = setTimeout(hideStatus, 2500);
  });
  window.api.on('notify:open', (p) => {
    if (p && p.route) go({ name: p.route });
  });
  window.api.on('friends:event', (ev) => {
    if (!ev) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const typingFriends = activeEl && (activeEl.id === 'f-chat-input' || activeEl.id === 'f-friend-input');
    const refocusId = typingFriends ? activeEl.id : null;
    if (ev.type === 'state' && ev.payload) {
      state.friends.data = ev.payload;
      state.friends.loaded = true;
      const streamOpen = typeof document !== 'undefined' && document.querySelector && document.querySelector('dialog.stream-viewer-dlg[open]');
      if (route().name === 'friends' && !typingFriends && !streamOpen) render();
    } else if (ev.type === 'chat' && ev.payload && state.friends.data) {
      state.friends.data.messages = [...(state.friends.data.messages || []).filter((m) => m.id !== ev.payload.id), ev.payload].slice(-200);
      if (route().name === 'friends') {
        render();
        if (refocusId) { const el = $('#' + refocusId); if (el) { el.focus(); el.setSelectionRange && el.setSelectionRange(el.value.length, el.value.length); } }
      }
    } else if (ev.type === 'lan-detected' && ev.payload && state.friends.data) {
      state.friends.data.lanPorts = { ...(state.friends.data.lanPorts || {}), [ev.payload.instId]: ev.payload.port };
      if (route().name === 'friends') render();
    } else if (ev.type === 'friend-request' && ev.payload) {
      toast(`${ev.payload.name} хочет добавить вас в друзья`);
      refreshFriends().then(() => { if (route().name === 'friends') render(); }).catch(() => {});
    } else if (ev.type === 'friend-accepted' && ev.payload) {
      toast(`${ev.payload.name} принял(а) заявку в друзья`);
      refreshFriends().then(() => { if (route().name === 'friends') render(); }).catch(() => {});
    } else if (ev.type === 'pack-share' && ev.payload && ev.payload.pack) {
      if (route().name !== 'friends') toast(`${ev.payload.from} поделился сборкой «${ev.payload.pack.name}»`);
    } else if (ev.type === 'world-invite' && ev.payload && ev.payload.invite) {
      if (route().name !== 'friends') toast(`${ev.payload.from} приглашает в мир «${ev.payload.invite.instanceName}»`);
    } else if (ev.type === 'signal' && ev.payload) {
      if (ev.payload.kind && ev.payload.kind.startsWith('p2p_')) handleP2PSignal(ev.payload);
      else handleVoiceSignal(ev.payload);
    } else if (ev.type === 'p2p-webrtc-connect' && ev.payload) {
      startGuestP2PWebRtc(ev.payload.from).catch(() => {});
    } else if (ev.type === 'p2p-bridge' && ev.payload) {
      const opByte = ev.payload.op === 'open' ? 1 : ev.payload.op === 'data' ? 2 : 3;
      sendBridgePacket(state.friends.p2pRtc.dc, opByte, ev.payload.connId, ev.payload.data);
    }
  });
  window.api.on('launch:log', (p) => appendLog(p.id, p.line));
  window.api.on('launch:state', (p) => {
    if (p.state === 'starting') state.starting.add(p.id);
    if (p.state === 'running') {
      state.starting.delete(p.id);
      if (!state.running.has(p.id)) sfx('success');
      state.running.add(p.id);
      hideTimer = setTimeout(hideStatus, 1500);
    }
    if (p.state === 'stopped') {
      state.starting.delete(p.id);
      state.running.delete(p.id);
      hideStatus();
      const logs = state.logs[p.id] || [];
      if (p.code !== 0 && p.code != null) {
        const last = logs.filter((l) => l.startsWith('Ошибка')).pop();
        toast(last || `Игра завершилась с кодом ${p.code}. Подробности — во вкладке «Журнал».`, true);
      }
      refreshInstances().then(render);
      return;
    }
    render();
  });
}

// ---------- старт ----------
async function init() {
  document.body.dataset.platform = window.api.platform || '';
  bindEvents();
  bindDrop();
  await Promise.all([refreshSettings(), refreshInstances()].map(quiet));
  await applyLanguage().catch(() => {});
  applyTheme();
  applySfxSettings();
  applyUiPrefs();
  {
    const st = state.settings || {};
    if (st.defaultSource === 'curseforge' || st.defaultSource === 'modrinth') state.discover.source = st.defaultSource;
    const start = st.startPage === 'last' ? st.lastPage : st.startPage;
    if (start && start !== 'library' && MAIN_PAGES.includes(start)) nav.stack = [{ name: start }];
  }
  bindUiSounds();
  bindSelectMenus();
  render();
  // Аккаунты и список запущенных сборок подгружаются параллельно и не задерживают первый экран
  Promise.all([refreshAccounts(), window.api.call('launch:running').then((ids) => {
    for (const id of ids || []) state.running.add(id);
  })].map(quiet)).then(() => render());
}

init();
