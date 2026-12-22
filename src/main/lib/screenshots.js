'use strict';
// Скриншоты из папок всех сборок (minecraft/screenshots). Наружу отдаём только данные картинок,
// пути строятся в основном процессе из id сборки и имени файла (без подкаталогов).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const store = require('./store');

const IMG_RE = /\.(png|jpe?g)$/i;
const MAX_LIST = 2000;
const THUMB_W = 360;

function electron() {
  try {
    return require('electron');
  } catch {
    return {};
  }
}

function shotsDir(instId) {
  return path.join(P.gameDir(instId), 'screenshots');
}

/** Безопасный путь к скриншоту: только имя файла, только картинки. */
function shotPath(instId, file) {
  const name = String(file || '');
  if (name !== path.basename(name) || !IMG_RE.test(name)) throw new Error('Некорректное имя файла');
  return P.safeJoin(shotsDir(instId), name);
}

function list() {
  const out = [];
  for (const inst of store.listInstances()) {
    let names;
    try {
      names = fs.readdirSync(shotsDir(inst.id));
    } catch {
      continue;
    }
    for (const f of names) {
      if (!IMG_RE.test(f)) continue;
      try {
        const st = fs.statSync(path.join(shotsDir(inst.id), f));
        if (!st.isFile()) continue;
        out.push({ instId: inst.id, instName: inst.name, mcVersion: inst.mcVersion, file: f, mtime: Math.round(st.mtimeMs), size: st.size });
      } catch {
        /* файл пропал — пропускаем */
      }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, MAX_LIST);
}

const mime = (f) => (/\.png$/i.test(f) ? 'image/png' : 'image/jpeg');

/** Уменьшенная копия (JPEG) с кэшем на диске, чтобы вкладка открывалась быстро. */
function thumb(instId, file, width = THUMB_W) {
  const p = shotPath(instId, file);
  const st = fs.statSync(p);
  const key = crypto.createHash('sha1').update(`${p}|${st.mtimeMs}|${st.size}${width === THUMB_W ? '' : '|' + width}`).digest('hex');
  const cacheFile = path.join(P.ensure(path.join(P.get().cache, 'thumbs')), key + '.jpg');
  try {
    return 'data:image/jpeg;base64,' + fs.readFileSync(cacheFile).toString('base64');
  } catch {
    /* кэша нет */
  }
  const { nativeImage } = electron();
  if (!nativeImage) return full(instId, file);
  const img = nativeImage.createFromPath(p);
  if (img.isEmpty()) throw new Error('Не удалось прочитать картинку');
  const size = img.getSize();
  const small = size.width > width ? img.resize({ width, quality: 'good' }) : img;
  const jpg = small.toJPEG(78);
  try {
    fs.writeFileSync(cacheFile, jpg);
  } catch {
    /* кэш необязателен */
  }
  return 'data:image/jpeg;base64,' + jpg.toString('base64');
}

function full(instId, file) {
  const p = shotPath(instId, file);
  if (fs.statSync(p).size > 40 * 1024 * 1024) throw new Error('Файл слишком большой');
  return `data:${mime(file)};base64,` + fs.readFileSync(p).toString('base64');
}

async function open(instId, file) {
  const err = await electron().shell.openPath(shotPath(instId, file));
  if (err) throw new Error(err);
}

function reveal(instId, file) {
  electron().shell.showItemInFolder(shotPath(instId, file));
}

function copy(instId, file) {
  const { clipboard, nativeImage } = electron();
  const img = nativeImage.createFromPath(shotPath(instId, file));
  if (img.isEmpty()) throw new Error('Не удалось прочитать картинку');
  clipboard.writeImage(img);
}

/** Удаляет в корзину (можно восстановить); без корзины — не удаляем. */
async function remove(instId, file) {
  const p = shotPath(instId, file);
  const { shell } = electron();
  if (!shell || !shell.trashItem) throw new Error('Корзина недоступна');
  await shell.trashItem(p);
}

module.exports = { list, thumb, full, open, reveal, copy, remove, shotPath };
