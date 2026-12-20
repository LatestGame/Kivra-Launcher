// Копирует округлый шрифт Inter из node_modules в src/renderer/fonts (CSP разрешает шрифты только из самого приложения).
const fs = require('fs'), path = require('path');
const from = path.join(__dirname, '..', 'node_modules', '@fontsource-variable', 'inter', 'files');
const to = path.join(__dirname, '..', 'src', 'renderer', 'fonts');
try {
  fs.mkdirSync(to, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(from)) {
    if (/^inter-(latin|cyrillic)(-ext)?-wght-normal\.woff2$/.test(f)) { fs.copyFileSync(path.join(from, f), path.join(to, f)); n++; }
  }
  console.log('Шрифт Inter: скопировано файлов — ' + n);
} catch (e) {
  console.warn('Шрифт Inter не найден, будет системный (' + e.message + ')');
}
