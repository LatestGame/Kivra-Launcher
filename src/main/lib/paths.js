'use strict';
const path = require('path');
const fs = require('fs');

function baseDir() {
  if (process.env.CUBIC_HOME) return process.env.CUBIC_HOME;
  const { app } = require('electron');
  return app.getPath('userData');
}

/** Все пути лаунчера. Считаются лениво, чтобы работать и в тестах (CUBIC_HOME). */
function get() {
  const base = baseDir();
  const shared = path.join(base, 'shared');
  return {
    base,
    shared,
    versions: path.join(shared, 'versions'),
    libraries: path.join(shared, 'libraries'),
    assets: path.join(shared, 'assets'),
    runtimes: path.join(base, 'runtimes'),
    instances: path.join(base, 'instances'),
    cache: path.join(base, 'cache'),
    settings: path.join(base, 'settings.json'),
    accounts: path.join(base, 'accounts.json'),
  };
}

function ensure(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** path.join, который не даёт выйти за пределы root (защита от ../ в именах из сети и архивов). */
function safeJoin(root, ...parts) {
  const base = path.resolve(root);
  const full = path.resolve(base, ...parts);
  const rel = path.relative(base, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Небезопасный путь: ' + parts.join('/'));
  }
  return full;
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
function assertId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('Некорректный идентификатор сборки');
  return id;
}

function instanceDir(id) {
  return safeJoin(get().instances, assertId(id));
}
function gameDir(id) {
  return path.join(instanceDir(id), 'minecraft');
}

module.exports = { get, ensure, safeJoin, assertId, instanceDir, gameDir };
