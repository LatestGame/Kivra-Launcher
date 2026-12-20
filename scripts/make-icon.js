'use strict';
// Иконка лаунчера (exe, ярлык, панель задач): пиксельный изометрический кубик, как блок в игре.
// Внутри лаунчера кубики гладкие — это только иконка программы.
// Собирает build/icon.png, build/icon.ico и src/main/icon.png. Запуск: npm run icon
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
// Плоская палитра: у каждой грани основной цвет, светлее и темнее (для текстуры)
const PAL = {
  top: ['#5fd49d', '#7be3b2', '#4cc18b'].map(hex),
  left: ['#2fb57a', '#3cc487', '#28a26c'].map(hex),
  right: ['#1d8456', '#259264', '#176e47'].map(hex),
  ridge: hex('#b6efd3'), // светлое ребро между верхом и боками
  edge: hex('#0b2619'), // контур
};

/** Детерминированный «шум» для текстуры: один и тот же рисунок при каждой сборке. */
function noise(x, y, n) {
  let h = (x * 374761393 + y * 668265263 + n * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Рисует кубик на сетке n×n пикселей. Возвращает RGBA. */
function drawCube(n) {
  const face = (x, y) => {
    const cx = x + 0.5, cy = y + 0.5, h = n / 2, q = n / 4;
    if (Math.abs(cx - h) / h + Math.abs(cy - q) / q <= 1) return 'top';
    if (cx <= h && cy >= q + cx / 2 && cy <= 3 * q + cx / 2) return 'left';
    if (cx >= h && cy >= h - (cx - h) / 2 && cy <= n - (cx - h) / 2) return 'right';
    return null;
  };
  const px = Buffer.alloc(n * n * 4);
  const put = (x, y, c) => { const i = (y * n + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = c[3]; };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const f = face(x, y);
      if (!f) continue;
      const out = (dx, dy) => { const nx = x + dx, ny = y + dy; return nx < 0 || ny < 0 || nx >= n || ny >= n || !face(nx, ny); };
      if (out(1, 0) || out(-1, 0) || out(0, 1) || out(0, -1)) { put(x, y, PAL.edge); continue; }
      if (f === 'top' && face(x, y + 1) !== 'top') { put(x, y, PAL.ridge); continue; }
      const r = noise(x, y, n);
      const k = n <= 16 ? 0.1 : 0.16;
      put(x, y, PAL[f][r < k ? 1 : r > 1 - k ? 2 : 0]);
    }
  }
  return px;
}

/** Увеличение без сглаживания (пиксели остаются чёткими). */
function scale(src, n, s) {
  const m = n * s, out = Buffer.alloc(m * m * 4);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const si = (((y / s) | 0) * n + ((x / s) | 0)) * 4;
    src.copy(out, (y * m + x) * 4, si, si + 4);
  }
  return out;
}

const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Классическая запись (BMP) для мелких размеров: её понимают все программы Windows. */
function dib(size, rgba) {
  const hdr = Buffer.alloc(40);
  hdr.writeUInt32LE(40, 0); hdr.writeInt32LE(size, 4); hdr.writeInt32LE(size * 2, 8); hdr.writeUInt16LE(1, 12); hdr.writeUInt16LE(32, 14);
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const si = ((size - 1 - y) * size + x) * 4, di = (y * size + x) * 4;
    px[di] = rgba[si + 2]; px[di + 1] = rgba[si + 1]; px[di + 2] = rgba[si]; px[di + 3] = rgba[si + 3];
  }
  return Buffer.concat([hdr, px, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
}

/** ICO: мелкие размеры в BMP, крупные в PNG. */
function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let off = head.length;
  entries.forEach(({ size, buf }, i) => {
    const o = 6 + i * 16;
    head[o] = size >= 256 ? 0 : size; head[o + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(buf.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += buf.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.buf)]);
}

// 16 px рисуется отдельно (своя сетка), остальные — из сетки 32 целым увеличением
const g16 = drawCube(16), g32 = drawCube(32);
const img = (size) => (size === 16 ? g16 : size === 48 ? scale(g16, 16, 3) : scale(g32, 32, size / 32));
const sizes = [16, 32, 48, 64, 128, 256];
fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), ico(sizes.map((s) => ({ size: s, buf: s <= 48 ? dib(s, img(s)) : png(s, img(s)) }))));
fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), png(512, img(512)));
fs.writeFileSync(path.join(ROOT, 'src', 'main', 'icon.png'), png(256, img(256)));
console.log('Готово: build/icon.ico, build/icon.png, src/main/icon.png');
