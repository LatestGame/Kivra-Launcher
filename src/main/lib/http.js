'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

const UA = 'KivraLauncher/0.1.0 (open-source; no telemetry)';

class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} — ${url}${body ? ': ' + String(body).slice(0, 200) : ''}`);
    this.status = status;
    this.url = url;
  }
}

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Error('Отменено'));
    const t = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new Error('Отменено'));
        },
        { once: true }
      );
    }
  });

function assertHttps(url) {
  const u = new URL(url);
  // http — только к этому компьютеру (локальный ИИ Ollama); всё остальное — строго https
  const local = u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) throw new Error('Разрешены только https-адреса: ' + url);
  return u;
}

async function request(url, { method = 'GET', headers = {}, body, timeout = 30000 } = {}) {
  assertHttps(url);
  return fetch(url, {
    method,
    headers: { 'User-Agent': UA, ...headers },
    body,
    signal: AbortSignal.timeout(timeout),
  });
}

async function parseBody(res, url) {
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    /* не JSON */
  }
  if (!res.ok) {
    const e = new HttpError(res.status, url, text);
    e.json = json;
    throw e;
  }
  return json;
}

async function getJson(url, headers = {}, opts = {}) {
  const res = await request(url, { headers: { Accept: 'application/json', ...headers }, timeout: opts.timeout || 30000 });
  return parseBody(res, url);
}

async function postJson(url, data, headers = {}, opts = {}) {
  const res = await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(data),
    timeout: opts.timeout || 30000,
  });
  return parseBody(res, url);
}

async function postForm(url, data) {
  const res = await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(data).toString(),
  });
  return parseBody(res, url);
}

/** Скачивает файл во временный .part, проверяет хэш, атомарно переименовывает. */
async function download(url, dest, { sha1, sha512, onBytes, retries = 3 } = {}) {
  const algo = sha512 ? 'sha512' : sha1 ? 'sha1' : null;
  const expected = sha512 || sha1;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await request(url, { timeout: 300000 });
      if (!res.ok) throw new HttpError(res.status, url);
      const hash = algo ? crypto.createHash(algo) : null;
      const tap = new Transform({
        transform(chunk, _enc, cb) {
          if (hash) hash.update(chunk);
          if (onBytes) onBytes(chunk.length);
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), tap, fs.createWriteStream(tmp));
      if (hash && hash.digest('hex').toLowerCase() !== String(expected).toLowerCase()) {
        throw new Error('Контрольная сумма не совпала: ' + path.basename(dest));
      }
      fs.renameSync(tmp, dest);
      return dest;
    } catch (e) {
      lastErr = e;
      fs.rmSync(tmp, { force: true });
      if (e.status === 404 || e.status === 403) break;
      if (attempt < retries) await sleep(400 * attempt);
    }
  }
  throw lastErr;
}

/** true, если файл нужно (пере)скачать. Для скорости сверяем только размер. */
function needsDownload(dest, size) {
  try {
    const st = fs.statSync(dest);
    if (typeof size === 'number' && size > 0) return st.size !== size;
    return st.size === 0;
  } catch {
    return true;
  }
}

async function ensureFile(url, dest, opts = {}) {
  if (!needsDownload(dest, opts.size)) return false;
  await download(url, dest, opts);
  return true;
}

/** Параллельный map с ограничением числа одновременных задач. */
async function pMap(items, limit, fn) {
  let next = 0;
  let firstErr;
  const results = new Array(items.length);
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !firstErr) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (e) {
        firstErr = firstErr || e;
      }
    }
  });
  await Promise.all(workers);
  if (firstErr) throw firstErr;
  return results;
}

module.exports = {
  UA,
  HttpError,
  sleep,
  request,
  getJson,
  postJson,
  postForm,
  download,
  ensureFile,
  needsDownload,
  pMap,
};
