'use strict';
// Минимальный распаковщик zip/jar (store + deflate) без зависимостей.
// Нужен для нативных библиотек старых версий Minecraft и для модпаков.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { safeJoin } = require('./paths');

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('Не найден конец zip-архива');
}

function readEntries(buf) {
  const eocd = findEocd(buf);
  const total = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  if (off === 0xffffffff) throw new Error('Zip64 не поддерживается');
  const entries = [];
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('Повреждён каталог zip');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const uncompSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    entries.push({ name, method, compSize, uncompSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readData(buf, e) {
  if (buf.readUInt32LE(e.localOff) !== 0x04034b50) throw new Error('Повреждён заголовок файла: ' + e.name);
  const nameLen = buf.readUInt16LE(e.localOff + 26);
  const extraLen = buf.readUInt16LE(e.localOff + 28);
  const start = e.localOff + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return raw;
  if (e.method === 8) return zlib.inflateRawSync(raw);
  throw new Error('Неподдерживаемый метод сжатия: ' + e.method);
}

/** Имена всех записей архива. */
function listEntries(zipPath) {
  return readEntries(fs.readFileSync(zipPath)).map((e) => e.name);
}

/** Содержимое одной записи (Buffer) или null, если её нет. */
function readEntry(zipPath, name, maxBytes = 16 * 1024 * 1024) {
  const buf = fs.readFileSync(zipPath);
  const e = readEntries(buf).find((x) => x.name === name);
  if (!e) return null;
  if (e.uncompSize > maxBytes) throw new Error('Файл в архиве слишком большой: ' + name);
  return readData(buf, e);
}

/**
 * Распаковывает архив в destDir.
 * filter(name) -> bool: пропускать лишнее. map(name) -> относительный путь назначения или null (пропустить).
 * Ограничения по числу файлов и общему размеру защищают от «архивных бомб».
 */
function extractZip(zipPath, destDir, { filter, map, maxBytes = 4 * 1024 ** 3, maxFiles = 50000 } = {}) {
  const buf = fs.readFileSync(zipPath);
  const written = [];
  let total = 0;
  for (const e of readEntries(buf)) {
    if (e.name.endsWith('/')) continue;
    if (filter && !filter(e.name)) continue;
    const rel = map ? map(e.name) : e.name;
    if (!rel) continue;
    total += e.uncompSize;
    if (total > maxBytes) throw new Error('Архив слишком большой после распаковки');
    if (written.length >= maxFiles) throw new Error('В архиве слишком много файлов');
    const target = safeJoin(destDir, rel); // защита от zip-slip
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, readData(buf, e));
    written.push(rel);
  }
  return written;
}

// ---------- запись zip (для экспорта сборки в .mrpack) ----------
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Пишет zip по частям прямо в файл: add(name, Buffer), close(). Без Zip64 (до 4 ГБ). */
function createZipWriter(outPath) {
  const fd = fs.openSync(outPath, 'w');
  const central = [];
  let offset = 0;
  const names = new Set();
  const write = (b) => { fs.writeSync(fd, b); offset += b.length; };
  const dosTime = () => {
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return [time, date];
  };
  return {
    add(name, data) {
      name = String(name).replace(/\\/g, '/');
      if (!name || name.startsWith('/') || name.split('/').includes('..') || names.has(name)) throw new Error('Недопустимое имя в архиве: ' + name);
      names.add(name);
      const nameBuf = Buffer.from(name, 'utf8');
      const crc = crc32(data);
      const comp = data.length > 64 ? zlib.deflateRawSync(data, { level: 6 }) : null;
      const useDeflate = comp && comp.length < data.length;
      const body = useDeflate ? comp : data;
      if (offset + body.length + 1024 > 0xffffffff) throw new Error('Архив больше 4 ГБ — уберите лишнее из экспорта');
      const [time, date] = dosTime();
      const h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(useDeflate ? 8 : 0, 8);
      h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22);
      h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
      const localOff = offset;
      write(h); write(nameBuf); write(body);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(useDeflate ? 8 : 0, 10);
      c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24);
      c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(localOff, 42);
      central.push(Buffer.concat([c, nameBuf]));
    },
    close() {
      const start = offset;
      for (const c of central) write(c);
      const e = Buffer.alloc(22);
      e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length, 8); e.writeUInt16LE(central.length, 10);
      e.writeUInt32LE(offset - start, 12); e.writeUInt32LE(start, 16);
      write(e);
      fs.closeSync(fd);
      return central.length;
    },
    abort() { try { fs.closeSync(fd); } catch {} fs.rmSync(outPath, { force: true }); },
  };
}

module.exports = { extractZip, listEntries, readEntry, createZipWriter, crc32 };
