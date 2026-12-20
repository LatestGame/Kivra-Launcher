'use strict';
// Минимальное чтение базы SQLite только на чтение (без сторонних библиотек):
// заголовок, b-деревья таблиц и индексов, переполнение страниц, формат записей и журнал WAL.
// Нужно, чтобы забрать скины из гардероба других лаунчеров (Modrinth App хранит их в app.db).
const fs = require('fs');

const MAX_DB = 512 * 1024 * 1024;

function open(file) {
  const st = fs.statSync(file);
  if (st.size > MAX_DB) throw new Error('База слишком большая');
  const db = fs.readFileSync(file);
  if (db.length < 100 || db.toString('latin1', 0, 16) !== 'SQLite format 3\u0000') throw new Error('Это не база SQLite');
  let pageSize = db.readUInt16BE(16);
  if (pageSize === 1) pageSize = 65536;
  const reserved = db[20];
  const usable = pageSize - reserved;
  const pages = new Map(); // свежие страницы из WAL
  try {
    readWal(file + '-wal', pageSize, pages);
  } catch {
    /* журнала нет или он повреждён — читаем основной файл */
  }
  const page = (n) => {
    if (pages.has(n)) return pages.get(n);
    const off = (n - 1) * pageSize;
    if (n < 1 || off + pageSize > db.length) throw new Error('Страница вне файла: ' + n);
    return db.subarray(off, off + pageSize);
  };
  return { page, pageSize, usable };
}

/** Берёт из WAL последние зафиксированные версии страниц. */
function readWal(file, pageSize, out) {
  if (!fs.existsSync(file)) return;
  const w = fs.readFileSync(file);
  if (w.length < 32) return;
  const magic = w.readUInt32BE(0);
  if (magic !== 0x377f0682 && magic !== 0x377f0683) return;
  if (w.readUInt32BE(8) !== pageSize) return;
  const salt1 = w.readUInt32BE(16);
  const salt2 = w.readUInt32BE(20);
  const frame = 24 + pageSize;
  let pending = new Map();
  for (let off = 32; off + frame <= w.length; off += frame) {
    if (w.readUInt32BE(off + 8) !== salt1 || w.readUInt32BE(off + 12) !== salt2) break; // старые кадры
    const pgno = w.readUInt32BE(off);
    pending.set(pgno, w.subarray(off + 24, off + frame));
    if (w.readUInt32BE(off + 4) !== 0) { // кадр фиксации транзакции
      for (const [k, v] of pending) out.set(k, v);
      pending = new Map();
    }
  }
}

function varint(buf, off) {
  let v = 0n;
  for (let i = 0; i < 8; i++) {
    const b = buf[off + i];
    v = (v << 7n) | BigInt(b & 0x7f);
    if (!(b & 0x80)) return [v, i + 1];
  }
  v = (v << 8n) | BigInt(buf[off + 8]);
  return [v, 9];
}
const num = (v) => (v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v);

/** Полная полезная нагрузка ячейки (с учётом страниц переполнения). */
function payload(db, pg, off, total, isTable) {
  const U = db.usable;
  const X = isTable ? U - 35 : Math.floor(((U - 12) * 64) / 255) - 23;
  if (total <= X) return pg.subarray(off, off + total);
  const M = Math.floor(((U - 12) * 32) / 255) - 23;
  let K = M + ((total - M) % (U - 4));
  const local = K <= X ? K : M;
  const parts = [pg.subarray(off, off + local)];
  let got = local;
  let next = pg.readUInt32BE(off + local);
  let guard = 0;
  while (got < total && next && guard++ < 100000) {
    const p = db.page(next);
    const take = Math.min(U - 4, total - got);
    parts.push(p.subarray(4, 4 + take));
    got += take;
    next = p.readUInt32BE(0);
  }
  return Buffer.concat(parts);
}

/** Разбирает запись SQLite в массив значений. */
function record(buf) {
  const [hlen, n0] = varint(buf, 0);
  let h = n0;
  const types = [];
  while (h < Number(hlen)) {
    const [t, n] = varint(buf, h);
    types.push(Number(t));
    h += n;
  }
  let off = Number(hlen);
  const out = [];
  for (const t of types) {
    if (t === 0) out.push(null);
    else if (t >= 1 && t <= 6) {
      const size = [0, 1, 2, 3, 4, 6, 8][t];
      let v = 0n;
      for (let i = 0; i < size; i++) v = (v << 8n) | BigInt(buf[off + i]);
      if (size && buf[off] & 0x80) v -= 1n << BigInt(size * 8);
      out.push(num(v));
      off += size;
    } else if (t === 7) { out.push(buf.readDoubleBE(off)); off += 8; }
    else if (t === 8) out.push(0);
    else if (t === 9) out.push(1);
    else if (t >= 12 && t % 2 === 0) { const l = (t - 12) / 2; out.push(Buffer.from(buf.subarray(off, off + l))); off += l; }
    else if (t >= 13) { const l = (t - 13) / 2; out.push(buf.toString('utf8', off, off + l)); off += l; }
    else out.push(null);
  }
  return out;
}

/** Обходит b-дерево с корнем root; для каждой строки вызывает fn(values, rowid). */
function walk(db, root, fn, seen = new Set(), depth = 0) {
  if (seen.has(root) || depth > 40) return;
  seen.add(root);
  const pg = db.page(root);
  const hdr = root === 1 ? 100 : 0;
  const type = pg[hdr];
  const cells = pg.readUInt16BE(hdr + 3);
  const interior = type === 0x05 || type === 0x02;
  const cellPtr = hdr + (interior ? 12 : 8);
  for (let i = 0; i < cells; i++) {
    let off = pg.readUInt16BE(cellPtr + i * 2);
    if (type === 0x05) { // внутренняя страница таблицы
      walk(db, pg.readUInt32BE(off), fn, seen, depth + 1);
    } else if (type === 0x0d) { // лист таблицы
      const [len, n1] = varint(pg, off); off += n1;
      const [rowid, n2] = varint(pg, off); off += n2;
      fn(record(payload(db, pg, off, Number(len), true)), num(rowid));
    } else if (type === 0x02 || type === 0x0a) { // индекс (таблицы WITHOUT ROWID)
      if (type === 0x02) { walk(db, pg.readUInt32BE(off), fn, seen, depth + 1); off += 4; }
      const [len, n1] = varint(pg, off); off += n1;
      fn(record(payload(db, pg, off, Number(len), false)), null);
    } else return;
  }
  if (interior) walk(db, pg.readUInt32BE(hdr + 8), fn, seen, depth + 1);
}

/** Список таблиц: [{ name, root, sql }]. */
function tables(db) {
  const out = [];
  walk(db, 1, (r) => {
    if ((r[0] === 'table' || r[0] === 'index') && typeof r[3] === 'number' && r[3] > 0) out.push({ type: r[0], name: r[1], table: r[2], root: r[3], sql: r[4] || '' });
  });
  return out;
}

/** Все строки таблицы (массивы значений). */
function rows(db, root, limit = 100000) {
  const out = [];
  walk(db, root, (r, rowid) => { if (out.length < limit) out.push({ values: r, rowid }); });
  return out;
}

module.exports = { open, tables, rows, record, varint };
