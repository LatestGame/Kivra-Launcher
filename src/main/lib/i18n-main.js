'use strict';
// Перевод для основного процесса (заголовки системных окон выбора файлов, окно входа Microsoft):
// используем те же словари, что и интерфейс (src/renderer/i18n.js + lang/<код>.js).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const store = require('./store');

const DIR = path.join(__dirname, '..', '..', 'renderer');
let ctx = null;
const loaded = new Set();

function init() {
  if (ctx) return ctx;
  ctx = vm.createContext({ window: {}, setTimeout, clearTimeout });
  vm.runInContext(fs.readFileSync(path.join(DIR, 'i18n.js'), 'utf8'), ctx, { filename: 'i18n.js' });
  return ctx;
}

function tr(s) {
  try {
    const c = init();
    const I = c.window.I18N;
    const lang = store.getPublicSettings().language || 'ru';
    if (lang !== 'ru' && !loaded.has(lang)) {
      loaded.add(lang);
      const f = path.join(DIR, 'lang', lang + '.js');
      if (fs.existsSync(f)) vm.runInContext(fs.readFileSync(f, 'utf8'), c, { filename: lang + '.js' });
    }
    I.set(lang);
    return I.tr(s);
  } catch {
    return s;
  }
}

module.exports = { tr };
