'use strict';
// Копии миров. Каждая копия — обычная папка в <сборка>/world-backups/<мир>/<время>/data, её можно открыть и без лаунчера.
// Файлы, не изменившиеся с прошлой копии, не копируются заново, а становятся жёсткими ссылками на неё:
// копия большого мира занимает секунды и место только под изменения. Готовые копии никогда не переписываются.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const P = require('./paths');
const store = require('./store');

const AUTO_LIMIT = 3 * 1024 ** 3; // миры больше 3 ГБ сами не копируются: первая копия задержала бы запуск
const STAMP = /^\d{13}$/;

const savesDir = (id) => path.join(P.gameDir(id), 'saves');
const backupsRoot = (id) => path.join(P.instanceDir(id), 'world-backups');

/** Имя папки мира: любое (в том числе кириллица), но только одна папка. */
function worldName(name) {
  const n = String(name || '');
  if (!n || n !== path.basename(n) || n === '.' || n === '..' || /[\\/:\u0000-\u001f]/.test(n)) throw new Error('Некорректное имя мира');
  return n;
}
function stampOf(v) {
  const s = String(v || '');
  if (!STAMP.test(s)) throw new Error('Копия не найдена');
  return s;
}

async function dirs(root) {
  try {
    return (await fsp.readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

/** Все файлы папки: относительный путь → { size, mtimeMs }. Символические ссылки и session.lock пропускаются. */
async function walk(root) {
  const out = new Map();
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let list;
    try { list = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    await Promise.all(list.map(async (e) => {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { stack.push(r); return; }
      if (!e.isFile() || r === 'session.lock') return;
      const st = await fsp.stat(path.join(root, r));
      out.set(r, { size: st.size, mtimeMs: st.mtimeMs });
    }));
  }
  return out;
}
const same = (a, b) => !!a && !!b && a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2;
const sizeOf = (files) => { let n = 0; for (const f of files.values()) n += f.size; return n; };

async function pool(items, n, fn) {
  const it = items[Symbol.iterator]();
  await Promise.all(Array.from({ length: n }, async () => { for (let x = it.next(); !x.done; x = it.next()) await fn(x.value); }));
}

/** Копирует файлы src → dst; совпавшие с прошлой копией связывает ссылкой. Возвращает число скопированных байт. */
async function copyTree(src, dst, files, prev) {
  const folders = new Set(['']);
  for (const r of files.keys()) { const d = path.posix.dirname(r); if (d !== '.') folders.add(d); }
  for (const d of folders) await fsp.mkdir(path.join(dst, d), { recursive: true });
  let copied = 0;
  await pool(files, 12, async ([rel, st]) => {
    const to = path.join(dst, rel);
    if (prev && same(prev.files.get(rel), st)) {
      try { await fsp.link(path.join(prev.dir, rel), to); return; } catch { /* FAT32 и т.п. — просто копируем */ }
    }
    await fsp.copyFile(path.join(src, rel), to);
    const when = new Date(st.mtimeMs);
    await fsp.utimes(to, when, when);
    copied += st.size;
  });
  return copied;
}

async function stamps(id, world) {
  return (await dirs(path.join(backupsRoot(id), world))).filter((s) => STAMP.test(s)).sort((a, b) => b - a);
}
const infoOf = (id, world, stamp) => store.readJson(path.join(backupsRoot(id), world, stamp, 'info.json'), {});

async function ensureSpace(dir, need) {
  let st;
  try { st = await fsp.statfs(dir); } catch { return; }
  if (st.bavail * st.bsize < need + 512 * 1024 * 1024) throw new Error('Не хватает места на диске для копии мира');
}

const busy = new Set(); // «сборка/мир», с которым сейчас работаем
async function locked(id, world, fn) {
  const key = id + '/' + world;
  if (busy.has(key)) throw new Error('С этим миром уже идёт работа — подождите');
  busy.add(key);
  try { return await fn(); } finally { busy.delete(key); }
}

/**
 * Делает копию мира. reason: 'manual' | 'auto' | 'restore'.
 * Возвращает { created, stamp, size, copied } или { created: false, why } — если мир не менялся или слишком большой.
 */
async function snapshot(id, world, { reason, limit = AUTO_LIMIT }) {
  const src = P.safeJoin(savesDir(id), world);
  const files = await walk(src);
  if (!files.size) throw new Error('Мир не найден');
  const size = sizeOf(files);
  if (reason === 'auto' && size > limit) return { created: false, why: 'big', size };
  const list = await stamps(id, world);
  let prev = null;
  if (list[0]) {
    const dir = path.join(backupsRoot(id), world, list[0], 'data');
    prev = { dir, files: await walk(dir) };
    const unchanged = prev.files.size === files.size && [...files].every(([r, st]) => same(prev.files.get(r), st));
    if (reason !== 'manual' && unchanged) return { created: false, why: 'same', stamp: list[0] };
  }
  let need = 0;
  for (const [r, st] of files) if (!prev || !same(prev.files.get(r), st)) need += st.size;
  const root = P.ensure(path.join(backupsRoot(id), world));
  await ensureSpace(root, need);
  const stamp = String(Math.max(Date.now(), list[0] ? Number(list[0]) + 1 : 0));
  const tmp = path.join(root, '.tmp-' + stamp);
  try {
    const copied = await copyTree(src, path.join(tmp, 'data'), files, prev);
    store.writeJson(path.join(tmp, 'info.json'), { world, at: Number(stamp), reason, size, files: files.size, copied });
    await fsp.rename(tmp, path.join(root, stamp));
    return { created: true, stamp, size, copied };
  } catch (e) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}

/** Лишние автоматические копии удаляются; сделанные вручную остаются, пока их не удалит пользователь. */
async function rotate(id, world, keep) {
  const auto = (await stamps(id, world)).filter((s) => infoOf(id, world, s).reason !== 'manual');
  for (const s of auto.slice(Math.max(1, keep))) await fsp.rm(path.join(backupsRoot(id), world, s), { recursive: true, force: true });
}

async function backup(id, name) {
  const world = worldName(name);
  return locked(id, world, () => snapshot(id, world, { reason: 'manual' }));
}

const isWorld = (id, world) => !world.startsWith('.kivra-') && fs.existsSync(path.join(savesDir(id), world, 'level.dat'));

/** Перед запуском игры: копия каждого изменившегося мира. Ошибки не мешают игре — возвращаются списком. */
async function backupAll(id, { keep = 5, limit } = {}) {
  const out = { made: [], big: [], failed: [] };
  for (const world of await dirs(savesDir(id))) {
    if (!isWorld(id, world)) continue;
    try {
      await locked(id, world, async () => {
        const r = await snapshot(id, world, { reason: 'auto', limit });
        if (r.created) { out.made.push(world); await rotate(id, world, keep); } else if (r.why === 'big') out.big.push(world);
      });
    } catch (e) {
      out.failed.push({ world, message: e.message });
    }
  }
  return out;
}

/** Возвращает мир из копии. Нынешнее состояние мира перед этим сохраняется отдельной копией. */
async function restore(id, name, at) {
  const world = worldName(name);
  const stamp = stampOf(at);
  return locked(id, world, async () => {
    const from = path.join(backupsRoot(id), world, stamp, 'data');
    const files = await walk(from);
    if (!files.size) throw new Error('Копия не найдена');
    const saves = P.ensure(savesDir(id));
    const live = P.safeJoin(saves, world);
    if (isWorld(id, world)) await snapshot(id, world, { reason: 'restore' });
    await ensureSpace(saves, sizeOf(files));
    const tmp = path.join(saves, `.kivra-restore-${Date.now()}`);
    const old = path.join(saves, `.kivra-old-${Date.now()}`);
    try {
      await copyTree(from, tmp, files, null); // именно копия, а не ссылки: игра будет менять эти файлы
      const had = fs.existsSync(live);
      if (had) await fsp.rename(live, old);
      try {
        await fsp.rename(tmp, live);
      } catch (e) {
        if (had) await fsp.rename(old, live); // вернуть как было
        throw e;
      }
      await fsp.rm(old, { recursive: true, force: true }).catch(() => {});
    } catch (e) {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
    return { world, at: Number(stamp) };
  });
}

async function removeBackup(id, name, at) {
  const world = worldName(name);
  const dir = path.join(backupsRoot(id), world, stampOf(at));
  return locked(id, world, async () => {
    await fsp.rm(dir, { recursive: true, force: true });
    if (!(await stamps(id, world)).length) await fsp.rm(path.dirname(dir), { recursive: true, force: true });
  });
}

function iconOf(dir) {
  try {
    const f = path.join(dir, 'icon.png');
    if (fs.statSync(f).size > 256 * 1024) return null;
    return 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  } catch {
    return null;
  }
}

/** Миры сборки с их копиями; удалённые миры, от которых остались копии, тоже видны. */
async function list(id) {
  store.getInstance(id);
  const live = (await dirs(savesDir(id))).filter((w) => isWorld(id, w));
  const names = [...new Set([...live, ...(await dirs(backupsRoot(id)))])];
  const out = [];
  for (const world of names) {
    const dir = path.join(savesDir(id), world);
    const exists = live.includes(world);
    const all = await stamps(id, world);
    if (!exists && !all.length) continue;
    const copies = all.map((s) => {
      const i = infoOf(id, world, s);
      return { at: Number(s), reason: i.reason || 'auto', size: i.size || 0, copied: i.copied || 0 };
    });
    out.push({
      name: world,
      exists,
      size: exists ? sizeOf(await walk(dir)) : copies[0].size,
      played: exists ? Math.round(fs.statSync(path.join(dir, 'level.dat')).mtimeMs) : null,
      icon: iconOf(exists ? dir : path.join(backupsRoot(id), world, all[0], 'data')),
      copies,
    });
  }
  return out.sort((a, b) => (b.played || 0) - (a.played || 0));
}

module.exports = { list, backup, backupAll, restore, removeBackup, backupsRoot };
