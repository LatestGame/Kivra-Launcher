'use strict';
// Мини-сервер учёта входов для владельца лаунчера: node scripts/login-tracker.js
// Принимает POST-запросы от Kivra Launcher (loginWebhookUrl) и показывает таблицу на http://localhost:3080/
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3080;
const DB_FILE = path.join(__dirname, 'logins.json');

function readLogins() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return []; }
}

function writeLogins(list) {
  fs.writeFileSync(DB_FILE, JSON.stringify(list.slice(0, 5000), null, 2));
}

const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 32768) req.destroy(); });
    req.on('end', () => {
      try {
        const data = JSON.parse(raw || '{}');
        const list = readLogins();
        list.unshift({
          name: String(data.name || ''),
          type: String(data.type || 'offline'),
          uuid: data.uuid || null,
          event: data.event || 'login',
          mcVersion: data.mcVersion || null,
          loader: data.loader || null,
          platform: data.platform || null,
          at: data.at || new Date().toISOString(),
        });
        writeLogins(list);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch {
        res.writeHead(400);
        res.end('{"ok":false}');
      }
    });
    return;
  }

  if (req.url === '/api/logins') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(readLogins()));
    return;
  }

  const list = readLogins();
  const rows = list.map((r) => `<tr>
    <td>${esc(r.name)}</td>
    <td><span class="tag ${esc(r.type)}">${r.type === 'msa' ? 'Лицензия Microsoft' : r.type === 'ely' ? 'Ely.by' : 'Офлайн'}</span></td>
    <td>${esc(r.event === 'launch' ? 'Запуск' : 'Вход')}</td>
    <td>${esc(r.mcVersion ? `${r.mcVersion}${r.loader ? ' · ' + r.loader : ''}` : '—')}</td>
    <td><code>${esc(r.uuid || '—')}</code></td>
    <td>${esc(new Date(r.at).toLocaleString('ru-RU'))}</td>
  </tr>`).join('');

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Kivra — Входы</title>
<style>
  body{font-family:system-ui,sans-serif;background:#0e121a;color:#e6edf7;margin:0;padding:24px}
  h1{margin:0 0 16px;font-size:22px}
  table{width:100%;border-collapse:collapse;background:#151b26;border-radius:12px;overflow:hidden}
  th,td{padding:10px 14px;border-bottom:1px solid #232c3d;text-align:left;font-size:14px}
  th{background:#1b2332;color:#9fb0cc;font-weight:600}
  .tag{padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600}
  .tag.msa{background:#153e28;color:#4ade80}
  .tag.ely{background:#172b4d;color:#60a5fa}
  .tag.offline{background:#262d3b;color:#94a3b8}
  code{font-size:12px;color:#9fb0cc}
</style></head><body>
<h1>Входы через Kivra Launcher (${list.length})</h1>
<table><thead><tr><th>Игрок</th><th>Тип</th><th>Событие</th><th>Версия</th><th>UUID</th><th>Время</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">Пока нет записей</td></tr>'}</tbody></table>
</body></html>`);
});

server.listen(PORT, () => console.log(`Login tracker running at http://localhost:${PORT}/`));
