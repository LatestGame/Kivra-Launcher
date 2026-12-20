'use strict';
// Необязательные ключи, «зашитые» в вашу сборку лаунчера, — тогда пользователю ничего вводить не нужно.
// Источники (по приоритету): переменные окружения CUBIC_CURSEFORGE_KEY / CUBIC_MS_CLIENT_ID,
// затем файл src/main/builtin.json (образец — builtin.example.json).
// Ключ, вшитый в приложение, технически можно извлечь, поэтому не раздавайте такие сборки посторонним.
const fs = require('fs');
const path = require('path');

function fromFile() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'builtin.json'), 'utf8'));
  } catch {
    return {};
  }
}

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

const curseforgeKey = () => (process.env.CUBIC_CURSEFORGE_KEY !== undefined ? clean(process.env.CUBIC_CURSEFORGE_KEY) : clean(fromFile().curseforgeKey));
const msClientId = () => (process.env.CUBIC_MS_CLIENT_ID !== undefined ? clean(process.env.CUBIC_MS_CLIENT_ID) : clean(fromFile().msClientId));
const loginWebhookUrl = () => (process.env.KIVRA_LOGIN_WEBHOOK !== undefined ? clean(process.env.KIVRA_LOGIN_WEBHOOK) : clean(fromFile().loginWebhookUrl));

module.exports = { curseforgeKey, msClientId, loginWebhookUrl };
