'use strict';
// Детерминированная привязка офлайн-UUID (OfflinePlayer:<nick>) и компактные сессионные токены VORX-XXXX-XXXX.
const crypto = require('crypto');

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const UUID_RE = /^[0-9a-f]{32}$/i;
const OFFLINE_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

/** Вычисляет Mojang-совместимый v3 UUID по строке "OfflinePlayer:<nick>". */
function deriveOfflineUuid(nickname) {
  const nick = String(nickname || '').trim();
  if (!OFFLINE_NAME_RE.test(nick)) {
    throw new Error(`Некорректный офлайн-ник "${nick}": допустимы 3–16 символов [A-Za-z0-9_]`);
  }
  const digest = crypto.createHash('md5').update(`OfflinePlayer:${nick}`, 'utf8').digest();
  digest[6] = (digest[6] & 0x0f) | 0x30;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  return digest.toString('hex');
}

/** Проверяет привязку ника и UUID активного профиля; для офлайн-профилей пересчитывает/сверяет OfflinePlayer UUID. */
function assertBoundIdentity(account) {
  if (!account || !account.name) {
    throw new Error('Не выбран активный аккаунт');
  }
  const rawUuid = String(account.uuid || '').replace(/-/g, '').toLowerCase();
  if (account.type === 'offline') {
    const expected = deriveOfflineUuid(account.name);
    if (rawUuid && UUID_RE.test(rawUuid) && rawUuid !== expected) {
      throw new Error(`Нарушена привязка офлайн-UUID для ${account.name}: ожидался ${expected}, получен ${rawUuid}`);
    }
    return { name: account.name, uuid: expected, mode: 'offline' };
  }
  const fallback = OFFLINE_NAME_RE.test(account.name) ? deriveOfflineUuid(account.name) : crypto.createHash('md5').update(account.name).digest('hex');
  return {
    name: account.name,
    uuid: UUID_RE.test(rawUuid) ? rawUuid : fallback,
    mode: account.type || 'msa',
  };
}

function toBase32(buf) {
  let bits = 0;
  let val = 0;
  let out = '';
  for (const byte of buf) {
    val = (val << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += CROCKFORD[(val >>> bits) & 31];
    }
  }
  if (bits > 0) out += CROCKFORD[(val << (5 - bits)) & 31];
  return out;
}

function fromBase32(str) {
  const clean = String(str || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  let bits = 0;
  let val = 0;
  const out = [];
  for (const ch of clean) {
    const idx = CROCKFORD.indexOf(ch);
    if (idx < 0) throw new Error('Повреждённый сессионный токен VORX');
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((val >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

/**
 * Кодирует 20-байтный сессионный билет (IPv4 + порт + префикс UUID хоста + 5-байтный секрет) в формат VORX-XXXX-XXXX-...
 */
function encodeVorxToken({ ip, port, hostUuid, sessionSecret }) {
  const octets = String(ip || '').split('.').map(Number);
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    throw new Error(`Некорректный IPv4-адрес для токена VORX: ${ip}`);
  }
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) {
    throw new Error(`Некорректный порт для токена VORX: ${port}`);
  }
  const uuidClean = String(hostUuid || '').replace(/-/g, '').padEnd(16, '0');
  if (!/^[0-9a-f]{16,}$/i.test(uuidClean)) {
    throw new Error('Некорректный UUID хоста для токена VORX');
  }
  const secret = Buffer.isBuffer(sessionSecret) ? sessionSecret : Buffer.from(String(sessionSecret || ''), 'hex');
  if (secret.length < 5) {
    throw new Error('Секрет сессии должен быть не короче 5 байт');
  }

  const raw = Buffer.alloc(20);
  raw[0] = 1;
  octets.forEach((b, i) => { raw[1 + i] = b; });
  raw.writeUInt16BE(p, 5);
  Buffer.from(uuidClean.slice(0, 16), 'hex').copy(raw, 7, 0, 8);
  secret.copy(raw, 15, 0, 5);

  const b32 = toBase32(raw);
  return 'VORX-' + (b32.match(/.{1,4}/g) || []).join('-');
}

function decodeVorxToken(token) {
  const s = String(token || '').trim().toUpperCase();
  if (!s.startsWith('VORX-')) throw new Error('Токен должен начинаться с VORX-');
  const raw = fromBase32(s.slice(5));
  if (raw.length < 20 || raw[0] !== 1) throw new Error('Неподдерживаемый или обрезанный токен VORX');
  return {
    version: raw[0],
    ip: `${raw[1]}.${raw[2]}.${raw[3]}.${raw[4]}`,
    port: raw.readUInt16BE(5),
    hostUuidPrefix: raw.subarray(7, 15).toString('hex'),
    sessionSecretHex: raw.subarray(15, 20).toString('hex'),
  };
}

module.exports = {
  deriveOfflineUuid,
  assertBoundIdentity,
  encodeVorxToken,
  decodeVorxToken,
};
