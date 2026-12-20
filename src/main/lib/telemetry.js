'use strict';
const builtin = require('./builtin');

const TYPE_LABELS = {
  msa: 'Лицензия Microsoft',
  ely: 'Ely.by',
  offline: 'Офлайн',
};

const TYPE_COLORS = {
  msa: 0x22c55e,
  ely: 0x3b82f6,
  offline: 0x94a3b8,
};

function isDiscordWebhook(url) {
  return /^https:\/\/(?:ptb\.|canary\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\//i.test(url);
}

/**
 * Отправляет неблокирующее уведомление о входе/запуске на настроенный webhook (Discord или свой сервер).
 * Никогда не отправляет токены, пароли и секреты; при отсутствии URL ничего не делает.
 */
async function reportLogin(info = {}, opts = {}) {
  const url = typeof opts.url === 'string' ? opts.url.trim() : builtin.loginWebhookUrl();
  if (!url || !/^https?:\/\//i.test(url)) return false;

  const accountType = String(info.type || 'offline');
  const payload = {
    event: String(info.event || 'login'),
    name: String(info.name || 'Игрок').slice(0, 64),
    type: accountType,
    uuid: info.uuid ? String(info.uuid).slice(0, 64) : null,
    mcVersion: info.mcVersion ? String(info.mcVersion).slice(0, 32) : null,
    loader: info.loader ? String(info.loader).slice(0, 24) : null,
    platform: process.platform,
    at: new Date().toISOString(),
  };

  const body = isDiscordWebhook(url)
    ? {
        username: 'Kivra Launcher',
        embeds: [
          {
            title: payload.event === 'launch' ? 'Запуск игры' : 'Вход в аккаунт',
            color: TYPE_COLORS[accountType] || 0x64748b,
            fields: [
              { name: 'Игрок', value: payload.name, inline: true },
              { name: 'Тип', value: TYPE_LABELS[accountType] || accountType, inline: true },
              ...(payload.mcVersion ? [{ name: 'Версия', value: `${payload.mcVersion}${payload.loader ? ` (${payload.loader})` : ''}`, inline: true }] : []),
              ...(payload.uuid ? [{ name: 'UUID', value: `\`${payload.uuid}\``, inline: false }] : []),
            ],
            timestamp: payload.at,
          },
        ],
      }
    : payload;

  try {
    const fetchFn = opts.fetch || global.fetch;
    await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
    return true;
  } catch {
    return false;
  }
}

module.exports = { reportLogin, isDiscordWebhook };
