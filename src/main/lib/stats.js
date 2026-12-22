'use strict';
// Статистика игры: сколько играли по дням и по сборкам. Хранится только на этом компьютере (stats.json).
const path = require('path');
const P = require('./paths');
const store = require('./store');

const file = () => path.join(P.get().base, 'stats.json');
const MAX_DAYS = 800;

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const nextMidnight = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
/** Полдень дня, отстоящего на back дней назад (полдень — чтобы перевод часов не сдвинул дату). */
const daysAgo = (now, back) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime(); };

function load() {
  const s = store.readJson(file(), {});
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { days: obj(s.days), names: obj(s.names), launches: obj(s.launches) };
}
function save(s) {
  const keys = Object.keys(s.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete s.days[k];
  store.writeJson(file(), s);
}
function remember(s, instId) {
  try { s.names[instId] = store.getInstance(instId).name; } catch { /* сборку удалили — имя останется прежним */ }
}

/** Прибавляет промежуток игры; ночь через полночь делится между днями. */
function add(instId, from, to) {
  if (!(to > from)) return;
  const s = load();
  for (let a = from; a < to;) {
    const b = Math.min(to, nextMidnight(a));
    const k = dayKey(a);
    const day = (s.days[k] = s.days[k] || {});
    day[instId] = (day[instId] || 0) + (b - a);
    a = b;
  }
  remember(s, instId);
  save(s);
}

function launched(instId) {
  const s = load();
  s.launches[instId] = (s.launches[instId] || 0) + 1;
  remember(s, instId);
  save(s);
}

const total = (o) => Object.values(o || {}).reduce((x, v) => x + (Number(v) || 0), 0);

/** Сводка для страницы: дни подряд (пустые — нулями), сборки по убыванию времени, серия дней. */
function summary({ days = 30, now = Date.now() } = {}) {
  const n = Math.min(366, Math.max(7, Math.round(Number(days)) || 30));
  const s = load();
  const insts = new Map(store.listInstances().map((i) => [i.id, i]));
  const list = [];
  for (let i = n - 1; i >= 0; i--) {
    const k = dayKey(daysAgo(now, i));
    list.push({ day: k, ms: total(s.days[k]) });
  }

  // время за период — из дневника; за всё время — из счётчика сборки (он вёлся и до появления статистики)
  const period = {};
  const ever = {};
  for (const [k, day] of Object.entries(s.days)) {
    for (const [id, ms] of Object.entries(day)) {
      ever[id] = (ever[id] || 0) + ms;
      if (k >= list[0].day) period[id] = (period[id] || 0) + ms;
    }
  }
  const ids = new Set([...Object.keys(ever), ...[...insts.values()].filter((i) => i.playtimeMs > 0).map((i) => i.id)]);
  const items = [...ids].map((id) => {
    const inst = insts.get(id);
    return { id, name: inst ? inst.name : s.names[id] || id, exists: !!inst, ms: period[id] || 0, allMs: Math.max(ever[id] || 0, (inst && inst.playtimeMs) || 0), launches: s.launches[id] || 0 };
  }).sort((a, b) => b.allMs - a.allMs);

  // серия: сколько дней подряд играли (сегодня можно ещё не начинать)
  let streak = 0;
  for (let i = 0; i < MAX_DAYS; i++) {
    if (total(s.days[dayKey(daysAgo(now, i))]) > 0) streak++;
    else if (i > 0) break;
  }
  const played = list.filter((d) => d.ms > 0);
  return {
    days: list,
    items,
    streak,
    periodMs: total(list.map((d) => d.ms)),
    allMs: total(items.map((i) => i.allMs)),
    activeDays: played.length,
    best: played.length ? played.reduce((a, b) => (b.ms > a.ms ? b : a)) : null,
    launches: total(s.launches),
  };
}

module.exports = { add, launched, summary, dayKey };
