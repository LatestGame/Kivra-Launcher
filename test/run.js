'use strict';
// Запуск: node test/run.js   (Electron и сеть не нужны — сеть подменяется)
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const assert = require('assert');
const { execFileSync } = require('child_process');

const lib = (f) => require(path.join(__dirname, '..', 'src', 'main', 'lib', f));
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const sha512 = (b) => crypto.createHash('sha512').update(b).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cubic-test-'));
const useHome = () => (process.env.CUBIC_HOME = tmp());

// ---------- подмена fetch ----------
let routes = new Map();
let requests = [];
function mockFetch() {
  global.fetch = async (url, opts = {}) => {
    requests.push({ url: String(url), opts });
    const key = String(url);
    let h = routes.get(key);
    if (!h) {
      for (const [k, v] of routes) if (k instanceof RegExp && k.test(key)) h = v;
    }
    if (!h) return new Response('not mocked: ' + key, { status: 404 });
    const r = typeof h === 'function' ? h(opts) : h;
    if (r instanceof Response) return r;
    const body = Buffer.isBuffer(r) || typeof r === 'string' ? r : JSON.stringify(r);
    return new Response(body, { status: 200 });
  };
}
const route = (url, handler) => routes.set(url, handler);

// ---------- мини-раннер ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------- помощник: сборка zip вручную ----------
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name);
    const comp = zlib.deflateRawSync(data);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(20, 4);
    l.writeUInt16LE(8, 8);
    l.writeUInt32LE(comp.length, 18);
    l.writeUInt32LE(data.length, 22);
    l.writeUInt16LE(nameBuf.length, 26);
    const local = Buffer.concat([l, nameBuf, comp]);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(comp.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([c, nameBuf]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(entries.length, 8);
  e.writeUInt16LE(entries.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, e]);
}

// =====================================================================
test('paths: safeJoin и assertId блокируют выход из папки', () => {
  useHome();
  const P = lib('paths');
  assert.throws(() => P.safeJoin('/a/b', '../x'));
  assert.throws(() => P.safeJoin('/a/b', '/etc/passwd'));
  assert.strictEqual(P.safeJoin('/a/b', 'c/d'), path.resolve('/a/b/c/d'));
  assert.throws(() => P.assertId('../evil'));
  assert.throws(() => P.assertId('A B'));
  P.assertId('my-pack-1a2b');
});

test('zip: распаковка, фильтр и защита от zip-slip', () => {
  useHome();
  const { extractZip } = lib('zip');
  const dir = tmp();
  const z = path.join(dir, 'n.zip');
  fs.writeFileSync(z, makeZip([
    { name: 'liblwjgl.so', data: Buffer.from('native-bytes'.repeat(50)) },
    { name: 'META-INF/MANIFEST.MF', data: Buffer.from('x') },
  ]));
  const out = path.join(dir, 'out');
  const written = extractZip(z, out, { filter: (n) => !n.startsWith('META-INF/') });
  assert.deepStrictEqual(written, ['liblwjgl.so']);
  assert.strictEqual(fs.readFileSync(path.join(out, 'liblwjgl.so'), 'utf8'), 'native-bytes'.repeat(50));
  assert.ok(!fs.existsSync(path.join(out, 'META-INF')));

  const evil = path.join(dir, 'evil.zip');
  fs.writeFileSync(evil, makeZip([{ name: '../pwned.txt', data: Buffer.from('x') }]));
  assert.throws(() => extractZip(evil, path.join(dir, 'o2')), /Небезопасный путь/);
  assert.ok(!fs.existsSync(path.join(dir, 'pwned.txt')));
});

test('zip: архив, созданный системной утилитой zip', () => {
  let ok = true;
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello '.repeat(100));
    execFileSync('zip', ['-q', 'x.zip', 'a.txt'], { cwd: dir });
  } catch {
    ok = false;
  }
  if (!ok) return; // zip не установлен — пропускаем
  lib('zip').extractZip(path.join(dir, 'x.zip'), path.join(dir, 'o'));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'o', 'a.txt'), 'utf8'), 'hello '.repeat(100));
});

test('launchcore: правила ОС/архитектуры/фич', () => {
  const { ruleAllows } = lib('launchcore');
  const linux = { os: 'linux', arch: 'x64' };
  assert.ok(ruleAllows(undefined, {}, linux));
  assert.ok(ruleAllows([{ action: 'allow' }], {}, linux));
  assert.ok(!ruleAllows([{ action: 'allow', os: { name: 'windows' } }], {}, linux));
  assert.ok(ruleAllows([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], {}, linux));
  assert.ok(!ruleAllows([{ action: 'allow' }, { action: 'disallow', os: { name: 'osx' } }], {}, { os: 'osx', arch: 'arm64' }));
  assert.ok(!ruleAllows([{ action: 'allow', os: { arch: 'x86' } }], {}, linux));
  assert.ok(!ruleAllows([{ action: 'allow', features: { is_demo_user: true } }], {}, linux));
  assert.ok(ruleAllows([{ action: 'allow', features: { is_demo_user: true } }], { is_demo_user: true }, linux));
});

test('launchcore: библиотеки (Mojang, maven-стиль, старые natives)', () => {
  const { collectLibraries, libraryPath } = lib('launchcore');
  assert.strictEqual(libraryPath('net.fabricmc:fabric-loader:0.16.0'), 'net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar');
  assert.strictEqual(libraryPath('org.lwjgl:lwjgl:3.3.1:natives-linux'), 'org/lwjgl/lwjgl/3.3.1/lwjgl-3.3.1-natives-linux.jar');
  const meta = {
    libraries: [
      { name: 'a:b:1', downloads: { artifact: { path: 'a/b/1/b-1.jar', url: 'https://u/b.jar', sha1: 'x', size: 1 } } },
      { name: 'win:only:1', rules: [{ action: 'allow', os: { name: 'windows' } }], downloads: { artifact: { path: 'w.jar', url: 'u', sha1: 'x', size: 1 } } },
      { name: 'net.fabricmc:fabric-loader:0.16.0', url: 'https://maven.fabricmc.net' },
      {
        name: 'org.lwjgl.lwjgl:lwjgl-platform:2.9.4',
        natives: { linux: 'natives-linux', windows: 'natives-windows' },
        extract: { exclude: ['META-INF/'] },
        downloads: { classifiers: { 'natives-linux': { path: 'n/linux.jar', url: 'https://u/n.jar', sha1: 'y', size: 2 } } },
      },
    ],
  };
  const r = collectLibraries(meta, { os: 'linux', arch: 'x64' });
  assert.deepStrictEqual(r.classpath.map((c) => c.path), ['a/b/1/b-1.jar', 'net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar']);
  assert.strictEqual(r.classpath[1].url, 'https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar');
  assert.deepStrictEqual(r.natives.map((n) => n.path), ['n/linux.jar']);
});

test('launchcore: сборка аргументов (новый и старый формат)', () => {
  const { buildCommand } = lib('launchcore');
  const ctx = {
    playerName: 'Steve', uuid: 'u', accessToken: 'tok', userType: 'msa', versionName: 'v', gameDir: '/g', assetsRoot: '/a',
    assetIndexId: '12', nativesDir: '/n', classpath: ['/c1.jar', '/c2.jar'], libraryDir: '/l', memoryMb: 2048, versionType: 'release',
  };
  const modern = buildCommand({
    mainClass: 'Main',
    arguments: {
      jvm: [{ rules: [{ action: 'allow', os: { name: 'windows' } }], value: '-Dwin=1' }, '-Djava.library.path=${natives_directory}', '-cp', '${classpath}'],
      game: ['--username', '${auth_player_name}', { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' }, '--accessToken', '${auth_access_token}'],
    },
  }, ctx, { os: 'linux', arch: 'x64' });
  assert.ok(modern.jvm.includes('-Xmx2048M'));
  assert.ok(!modern.jvm.includes('-Dwin=1'));
  assert.ok(modern.jvm.includes('-Djava.library.path=/n'));
  assert.strictEqual(modern.jvm[modern.jvm.indexOf('-cp') + 1], ['/c1.jar', '/c2.jar'].join(path.delimiter));
  assert.deepStrictEqual(modern.game, ['--username', 'Steve', '--accessToken', 'tok']);

  const legacy = buildCommand({ mainClass: 'Old', minecraftArguments: '--username ${auth_player_name} --session ${auth_session} --gameDir ${game_directory}' }, ctx);
  assert.deepStrictEqual(legacy.game, ['--username', 'Steve', '--session', 'tok', '--gameDir', '/g']);
  assert.ok(legacy.jvm.includes('-cp'));
  assert.ok(legacy.jvm.some((a) => a.startsWith('-Djava.library.path=')));
});

test('mojang.resolve: наследование inheritsFrom и объединение библиотек', async () => {
  useHome();
  const P = lib('paths');
  const mojang = lib('mojang');
  const put = (id, json) => {
    const f = P.safeJoin(P.get().versions, id, id + '.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(json));
  };
  put('1.20.1', {
    id: '1.20.1', mainClass: 'Vanilla', assetIndex: { id: '5' }, downloads: { client: { url: 'u' } },
    libraries: [{ name: 'org.ow2.asm:asm:9.3' }, { name: 'x:y:1' }],
    arguments: { game: ['--a'], jvm: ['-cp', '${classpath}'] },
  });
  put('fabric-1.20.1', {
    id: 'fabric-1.20.1', inheritsFrom: '1.20.1', mainClass: 'Knot',
    libraries: [{ name: 'org.ow2.asm:asm:9.6' }, { name: 'f:l:1' }],
    arguments: { game: ['--b'], jvm: ['-DX=1'] },
  });
  const m = await mojang.resolve('fabric-1.20.1');
  assert.strictEqual(m.mainClass, 'Knot');
  assert.strictEqual(m.baseId, '1.20.1');
  assert.strictEqual(m.id, 'fabric-1.20.1');
  assert.deepStrictEqual(m.libraries.map((l) => l.name), ['org.ow2.asm:asm:9.6', 'f:l:1', 'x:y:1']); // версия потомка побеждает
  assert.deepStrictEqual(m.arguments.game, ['--a', '--b']);
  assert.ok(m.downloads.client);
});

test('store: настройки скрывают ключ, сборки создаются и удаляются', () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  store.setSettings({ curseforgeKey: '  secret-key  ', defaultMemoryMb: 99999999, javaPath: ' /usr/bin/java ' });
  const pub = store.getPublicSettings();
  assert.strictEqual(pub.hasCurseforgeKey, true);
  assert.ok(!JSON.stringify(pub).includes('secret-key'));
  assert.strictEqual(store.getSecrets().curseforgeKey, 'secret-key');
  assert.strictEqual(pub.defaultMemoryMb, 65536);
  assert.strictEqual(pub.javaPath, '/usr/bin/java');

  const a = store.createInstance({ name: 'Моя сборка!', mcVersion: '1.20.1', loader: 'fabric' });
  assert.match(a.id, /^[a-z0-9-]+$/);
  assert.ok(fs.existsSync(P.gameDir(a.id)));
  assert.strictEqual(store.listInstances().length, 1);
  // без названия — имя подставляется само, повторно с номером
  assert.strictEqual(store.createInstance({ name: '', mcVersion: '1.20.1', loader: 'fabric' }).name, 'Без названия');
  assert.strictEqual(store.createInstance({ name: '   ', mcVersion: '1.20.1', loader: 'fabric' }).name, 'Без названия 2');
  assert.throws(() => store.createInstance({ name: 'x', mcVersion: '../../etc', loader: 'fabric' }));
  assert.throws(() => store.createInstance({ name: 'x', mcVersion: '1.20.1', loader: 'evil' }));
  store.deleteInstance(a.id);
  assert.strictEqual(store.listInstances().length, 2);
  assert.ok(store.listInstances().every((i) => /^[a-z0-9][a-z0-9-]*$/.test(i.id)));
  assert.throws(() => store.deleteInstance('../x'));
});

test('http.download: хэш проверяется, битый файл не остаётся на диске', async () => {
  useHome();
  mockFetch();
  routes = new Map();
  const { download } = lib('http');
  const data = Buffer.from('jar-bytes');
  route('https://cdn.example/a.jar', data);
  const dir = tmp();
  const dest = path.join(dir, 'a.jar');
  await download('https://cdn.example/a.jar', dest, { sha1: sha1(data), retries: 1 });
  assert.ok(fs.readFileSync(dest).equals(data));
  const bad = path.join(dir, 'b.jar');
  await assert.rejects(download('https://cdn.example/a.jar', bad, { sha1: 'deadbeef', retries: 1 }), /Контрольная сумма/);
  assert.ok(!fs.existsSync(bad) && !fs.existsSync(bad + '.part'));
  await assert.rejects(download('http://insecure.example/a.jar', path.join(dir, 'c.jar'), { retries: 1 }), /https/);
});

test('modrinth: поиск, выбор версии и обязательные зависимости', async () => {
  mockFetch();
  routes = new Map();
  requests = [];
  const mr = lib('providers/modrinth');
  route(/api\.modrinth\.com\/v2\/search/, { total_hits: 1, hits: [{ project_id: 'AANobbMI', slug: 'sodium', title: 'Sodium', description: 'fast', icon_url: 'https://cdn.modrinth.com/i.png', downloads: 5, author: 'jelly' }] });
  const s = await mr.search({ query: 'sodium', mc: '1.20.1', loader: 'quilt' });
  assert.strictEqual(s.items[0].url, 'https://modrinth.com/mod/sodium');
  const q = new URL(requests[0].url).searchParams;
  assert.deepStrictEqual(JSON.parse(q.get('facets')), [['project_type:mod'], ['versions:1.20.1'], ['categories:quilt', 'categories:fabric']]);
  assert.strictEqual(q.get('index'), 'relevance');
  assert.ok(requests[0].opts.headers['User-Agent']);

  route(/\/project\/AANobbMI\/version/, [
    { id: 'v-beta', version_type: 'beta', loaders: ['fabric'], version_number: '2.0b', files: [{ filename: 'beta.jar', url: 'https://cdn/b.jar', primary: true, hashes: { sha512: 'b' }, size: 1 }], dependencies: [] },
    { id: 'v-rel-fabric', version_type: 'release', loaders: ['fabric'], version_number: '1.0', files: [{ filename: 'x.jar', url: 'https://cdn/x.jar', hashes: { sha512: 'x' }, size: 1 }, { filename: 'main.jar', url: 'https://cdn/main.jar', primary: true, hashes: { sha512: 'm' }, size: 2 }], dependencies: [{ project_id: 'P1', dependency_type: 'required' }, { project_id: 'P2', dependency_type: 'optional' }, { version_id: 'only-version', dependency_type: 'required' }] },
  ]);
  const f = await mr.resolveFile({ id: 'AANobbMI', mc: '1.20.1', loader: 'fabric' });
  assert.strictEqual(f.fileName, 'main.jar'); // release лучше beta, primary лучше первого файла
  assert.deepStrictEqual(f.deps, [{ source: 'modrinth', id: 'P1' }]);
  assert.strictEqual(f.sha512, 'm');
  // Quilt: подходящего quilt-файла нет -> берём fabric
  const fq = await mr.resolveFile({ id: 'AANobbMI', mc: '1.20.1', loader: 'quilt' });
  assert.strictEqual(fq.fileName, 'main.jar');
  route(/\/project\/EMPTY\/version/, []);
  assert.strictEqual(await mr.resolveFile({ id: 'EMPTY', mc: '1.20.1', loader: 'fabric' }), null);
});

test('curseforge: нужен ключ, поиск, фильтры, ручная загрузка при запрете автора', async () => {
  mockFetch();
  routes = new Map();
  requests = [];
  const cf = lib('providers/curseforge');
  assert.throws(() => cf.create(''), /API-ключ/);
  const c = cf.create('KEY');
  route(/api\.curseforge\.com\/v1\/mods\/search/, {
    pagination: { totalCount: 2 },
    data: [
      { id: 306612, name: 'Fabric API', slug: 'fabric-api', summary: 's', downloadCount: 9, logo: { thumbnailUrl: 'https://media.forgecdn.net/t.png' }, authors: [{ name: 'modmuss' }], links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/fabric-api' }, allowModDistribution: true },
      { id: 2, name: 'Locked', slug: 'locked', summary: 's', downloadCount: 1, authors: [], links: {}, allowModDistribution: false },
    ],
  });
  const s = await c.search({ query: 'api', mc: '1.20.1', loader: 'fabric' });
  const q = new URL(requests[0].url).searchParams;
  assert.strictEqual(requests[0].opts.headers['x-api-key'], 'KEY');
  assert.strictEqual(q.get('gameId'), '432');
  assert.strictEqual(q.get('classId'), '6');
  assert.strictEqual(q.get('modLoaderType'), '4');
  assert.strictEqual(q.get('gameVersion'), '1.20.1');
  assert.strictEqual(s.items[0].id, '306612');
  assert.strictEqual(s.items[1].restricted, true);

  route(/\/mods\/10\/files/, { data: [
    { id: 100, fileName: 'old.jar', downloadUrl: 'https://edge.forgecdn.net/old.jar', releaseType: 1, fileDate: '2023-01-01', hashes: [{ algo: 1, value: 'aa' }], fileLength: 3, dependencies: [], isAvailable: true },
    { id: 101, fileName: 'new.jar', downloadUrl: 'https://edge.forgecdn.net/new.jar', releaseType: 1, fileDate: '2024-01-01', hashes: [{ algo: 2, value: 'md5' }, { algo: 1, value: 'bb' }], fileLength: 4, dependencies: [{ modId: 5, relationType: 3 }, { modId: 6, relationType: 2 }], isAvailable: true },
    { id: 102, fileName: 'alpha.jar', downloadUrl: 'https://edge.forgecdn.net/alpha.jar', releaseType: 3, fileDate: '2025-01-01', hashes: [], dependencies: [], isAvailable: true },
  ] });
  const f = await c.resolveFile({ id: '10', mc: '1.20.1', loader: 'fabric' });
  assert.strictEqual(f.fileName, 'new.jar');
  assert.strictEqual(f.sha1, 'bb');
  assert.deepStrictEqual(f.deps, [{ source: 'curseforge', id: '5' }]);

  route(/\/mods\/20\/files/, { data: [{ id: 7, fileName: 'x.jar', downloadUrl: null, releaseType: 1, fileDate: '2024-01-01', hashes: [], dependencies: [] }] });
  route(/\/mods\/20$/, { data: { id: 20, name: 'Locked', slug: 'locked', links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/locked' } } });
  const m = await c.resolveFile({ id: '20', mc: '1.20.1', loader: 'fabric' });
  assert.strictEqual(m.manual, true);
  assert.strictEqual(m.url, null);
  assert.strictEqual(m.pageUrl, 'https://www.curseforge.com/minecraft/mc-mods/locked/files/7');

  // Quilt: сначала quilt (5), затем fabric (4)
  requests = [];
  route(/\/mods\/30\/files/, (opts) => ({ data: [] }));
  assert.strictEqual(await c.resolveFile({ id: '30', mc: '1.20.1', loader: 'quilt' }), null);
  assert.deepStrictEqual(requests.map((r) => new URL(r.url).searchParams.get('modLoaderType')), ['5', '4']);
});

test('mods: установка с зависимостями, повтор, выключение, удаление, защита имён', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'T', mcVersion: '1.20.1', loader: 'fabric' });
  const files = {
    main: { fileName: 'main-1.0.jar', url: 'https://x/main.jar', deps: [{ source: 'modrinth', id: 'dep1' }, { source: 'modrinth', id: 'depMissing' }, { source: 'curseforge', id: 'cfLocked' }, { source: 'modrinth', id: 'main' }] },
    dep1: { fileName: 'dep one (1).jar', url: 'https://x/dep.jar', deps: [] },
    cfLocked: { manual: true, pageUrl: 'https://www.curseforge.com/minecraft/mc-mods/l/files/1', fileName: 'l.jar', deps: [] },
    evil: { fileName: '../evil.jar', url: 'https://x/e.jar', deps: [] },
  };
  const provider = {
    async resolveFile({ id }) { return files[id] || null; },
    async getProject(id) { return { title: 'Title-' + id }; },
  };
  const downloaded = [];
  const deps = {
    providerFor: () => provider,
    download: async (url, dest) => { downloaded.push(dest); fs.writeFileSync(dest, 'jar'); },
  };
  const res = await mods.install(inst.id, { source: 'modrinth', id: 'main', title: 'Main Mod' }, () => {}, deps);
  assert.deepStrictEqual(res.map((r) => r.status + ':' + r.title), ['installed:Main Mod', 'installed:Title-dep1', 'missing:Title-depMissing', 'manual:Title-cfLocked']);
  assert.strictEqual(res[1].dep, true);

  let list = mods.list(inst.id);
  assert.deepStrictEqual(list.map((m) => m.title), ['Main Mod', 'Title-dep1']);
  const again = await mods.install(inst.id, { source: 'modrinth', id: 'main', title: 'Main Mod' }, () => {}, deps);
  assert.strictEqual(again[0].status, 'already');
  assert.strictEqual(downloaded.length, 2);

  mods.toggle(inst.id, 'main-1.0.jar', false);
  list = mods.list(inst.id);
  assert.strictEqual(list.find((m) => m.fileName === 'main-1.0.jar').enabled, false);
  mods.toggle(inst.id, 'main-1.0.jar', true);
  assert.strictEqual(mods.list(inst.id).find((m) => m.fileName === 'main-1.0.jar').enabled, true);
  mods.remove(inst.id, 'main-1.0.jar');
  assert.strictEqual(mods.list(inst.id).length, 1);

  await assert.rejects(mods.install(inst.id, { source: 'modrinth', id: 'evil' }, () => {}, deps), /Недопустимое имя/);
  await assert.rejects(mods.install(inst.id, { source: 'modrinth', id: 'nope' }, () => {}, deps), /подходящей версии нет/);
  assert.throws(() => mods.toggle(inst.id, '../x.jar', true));
  assert.ok(!fs.existsSync(path.join(P.gameDir(inst.id), '..', 'evil.jar')));

  const van = store.createInstance({ name: 'V', mcVersion: '1.20.1', loader: 'vanilla' });
  await assert.rejects(mods.search(van.id, { source: 'modrinth', query: 'a' }, deps), /Vanilla/);
});

test('loaders: префикс NeoForge и сравнение версий', () => {
  const { neoForgePrefix, cmpVersion } = lib('loaders');
  assert.strictEqual(neoForgePrefix('1.21'), '21.0.');
  assert.strictEqual(neoForgePrefix('1.20.4'), '20.4.');
  assert.ok(cmpVersion('21.1.10', '21.1.9') > 0);
  assert.ok(cmpVersion('20.4.237', '21.0.1') < 0);
});

test('auth: цепочка Microsoft → Xbox → Minecraft и ожидание кода', async () => {
  useHome();
  mockFetch();
  routes = new Map();
  requests = [];
  const auth = lib('auth');
  const store = lib('store');
  let polls = 0;
  route('https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode', { user_code: 'ABCD1234', device_code: 'dc', verification_uri: 'https://www.microsoft.com/link', interval: 0, expires_in: 60 });
  route('https://login.microsoftonline.com/consumers/oauth2/v2.0/token', () => {
    polls++;
    if (polls < 3) return new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 400 });
    return { access_token: 'MS_AT', refresh_token: 'MS_RT' };
  });
  route('https://user.auth.xboxlive.com/user/authenticate', { Token: 'XBL' });
  route('https://xsts.auth.xboxlive.com/xsts/authorize', { Token: 'XSTS', DisplayClaims: { xui: [{ uhs: 'UHS' }] } });
  route('https://api.minecraftservices.com/authentication/login_with_xbox', { access_token: 'MC_TOKEN_123456', expires_in: 86400 });
  route('https://api.minecraftservices.com/minecraft/profile', { id: 'abcdef0123456789abcdef0123456789', name: 'Alex' });

  await assert.rejects(auth.deviceStart(''), /Client ID/);
  const dc = await auth.deviceStart('CLIENT');
  assert.strictEqual(dc.user_code, 'ABCD1234');
  const tok = await auth.devicePoll('CLIENT', dc);
  assert.strictEqual(polls, 3);
  const acc = await auth.completeMicrosoftLogin('CLIENT', tok);
  assert.strictEqual(acc.name, 'Alex');
  assert.ok(!JSON.stringify(acc).includes('MC_TOKEN'));

  const bodies = Object.fromEntries(requests.map((r) => [r.url, r.opts.body]));
  assert.strictEqual(JSON.parse(bodies['https://user.auth.xboxlive.com/user/authenticate']).Properties.RpsTicket, 'd=MS_AT');
  assert.strictEqual(JSON.parse(bodies['https://api.minecraftservices.com/authentication/login_with_xbox']).identityToken, 'XBL3.0 x=UHS;XSTS');
  const profileReq = requests.find((r) => r.url.endsWith('/minecraft/profile'));
  assert.strictEqual(profileReq.opts.headers.Authorization, 'Bearer MC_TOKEN_123456');

  const raw = store.selectedAccountRaw();
  assert.ok(!fs.readFileSync(lib('paths').get().accounts, 'utf8').includes('MC_TOKEN_123456') || raw.mcToken.startsWith('raw:'));
  const la = await auth.launchAuth(raw);
  assert.deepStrictEqual({ ...la }, { name: 'Alex', uuid: 'abcdef0123456789abcdef0123456789', token: 'MC_TOKEN_123456', userType: 'msa' });

  // XSTS-ошибка превращается в понятное сообщение
  route('https://xsts.auth.xboxlive.com/xsts/authorize', () => new Response(JSON.stringify({ XErr: 2148916233 }), { status: 401 }));
  await assert.rejects(auth.xboxChain('x'), /нет профиля Xbox/);
});

// ---------- сквозной запуск с поддельной Java ----------
async function runLaunchScenario(loader) {
  const home = useHome();
  mockFetch();
  routes = new Map();
  requests = [];
  const store = lib('store');
  const auth = lib('auth');
  const launch = lib('launch');
  const P = lib('paths');

  const clientJar = Buffer.from('CLIENT-JAR');
  const libJar = Buffer.from('LIB-JAR');
  const asset = Buffer.from('PNGDATA');
  const assetIdx = Buffer.from(JSON.stringify({ objects: { 'icons/a.png': { hash: sha1(asset), size: asset.length } } }));
  const versionJson = {
    id: '1.20.1', type: 'release', mainClass: 'net.minecraft.client.main.Main',
    assetIndex: { id: '5', url: 'https://launchermeta.mojang.com/idx5.json', sha1: sha1(assetIdx), size: assetIdx.length },
    downloads: { client: { url: 'https://piston-data.mojang.com/client.jar', sha1: sha1(clientJar), size: clientJar.length } },
    javaVersion: { component: 'java-runtime-gamma' },
    libraries: [
      { name: 'com.example:lib:1.0', downloads: { artifact: { path: 'com/example/lib/1.0/lib-1.0.jar', url: 'https://libraries.minecraft.net/com/example/lib/1.0/lib-1.0.jar', sha1: sha1(libJar), size: libJar.length } } },
      { name: 'win:only:1', rules: [{ action: 'allow', os: { name: 'windows' } }], downloads: { artifact: { path: 'w/w.jar', url: 'https://libraries.minecraft.net/w/w.jar', sha1: 'x', size: 1 } } },
    ],
    arguments: {
      game: ['--username', '${auth_player_name}', '--version', '${version_name}', '--gameDir', '${game_directory}', '--assetsDir', '${assets_root}', '--assetIndex', '${assets_index_name}', '--uuid', '${auth_uuid}', '--accessToken', '${auth_access_token}', '--userType', '${user_type}'],
      jvm: ['-Djava.library.path=${natives_directory}', '-cp', '${classpath}'],
    },
  };
  route('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', { versions: [{ id: '1.20.1', type: 'release', url: 'https://piston-meta.mojang.com/v1/1.20.1.json' }] });
  route('https://piston-meta.mojang.com/v1/1.20.1.json', versionJson);
  route('https://launchermeta.mojang.com/idx5.json', assetIdx);
  route('https://piston-data.mojang.com/client.jar', clientJar);
  route('https://libraries.minecraft.net/com/example/lib/1.0/lib-1.0.jar', libJar);
  route(`https://resources.download.minecraft.net/${sha1(asset).slice(0, 2)}/${sha1(asset)}`, asset);
  if (loader === 'fabric') {
    const loaderJar = Buffer.from('FABRIC-LOADER');
    route('https://meta.fabricmc.net/v2/versions/loader/1.20.1', [{ loader: { version: '0.16.0', stable: false } }, { loader: { version: '0.15.9', stable: true } }]);
    route('https://meta.fabricmc.net/v2/versions/loader/1.20.1/0.15.9/profile/json', {
      id: 'fabric-loader-0.15.9-1.20.1', inheritsFrom: '1.20.1', type: 'release', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [{ name: 'net.fabricmc:fabric-loader:0.15.9', url: 'https://maven.fabricmc.net/' }],
      arguments: { game: [], jvm: ['-DFabricMcEmu=net.minecraft.client.main.Main'] },
    });
    route('https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.15.9/fabric-loader-0.15.9.jar', loaderJar);
  }

  const fakeJava = path.join(home, 'fake-java.sh');
  fs.writeFileSync(fakeJava, '#!/bin/sh\necho "ARGS: $*"\nexit 0\n', { mode: 0o755 });
  store.setSettings({ javaPath: fakeJava });
  store.saveAccountRaw({ id: 'acc1', type: 'msa', name: 'Steve', uuid: 'a'.repeat(32), clientId: 'C', mcToken: store.seal('tok'), mcExpires: Date.now() + 3600e3, msRefresh: store.seal('r') });
  const inst = store.createInstance({ name: 'E2E', mcVersion: '1.20.1', loader, memoryMb: 3072 });

  const events = [];
  let stopped;
  const done = new Promise((r) => (stopped = r));
  const send = (ch, p) => {
    events.push([ch, p]);
    if (ch === 'launch:state' && p.state === 'stopped') stopped(p);
  };
  await launch.start(inst.id, { send });
  const end = await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error('таймаут запуска')), 15000))]);
  return { events, end, inst, P, store, home };
}

test('запуск: Vanilla — скачивание, команда Java, прогресс', async () => {
  if (process.platform === 'win32') return;
  const { events, end, inst, P } = await runLaunchScenario('vanilla');
  assert.strictEqual(end.code, 0);
  const logs = events.filter((e) => e[0] === 'launch:log').map((e) => e[1].line);
  const args = logs.find((l) => l.startsWith('ARGS: '));
  assert.ok(args, 'нет вывода процесса: ' + logs.join('|'));
  assert.ok(args.includes('-Xmx3072M'));
  assert.ok(args.includes('net.minecraft.client.main.Main'));
  assert.ok(args.includes('--username Steve'));
  assert.ok(args.includes('--version 1.20.1'));
  assert.ok(args.includes('--userType msa'));
  assert.ok(args.includes('--assetIndex 5'));
  const cp = args.split(' -cp ')[1].split(' ')[0].split(path.delimiter);
  assert.deepStrictEqual(cp.map((p) => path.basename(p)), ['lib-1.0.jar', '1.20.1.jar']);
  assert.ok(!args.includes('w.jar'), 'библиотека только для Windows попала в classpath');
  assert.ok(fs.existsSync(path.join(P.get().assets, 'objects', sha1(Buffer.from('PNGDATA')).slice(0, 2), sha1(Buffer.from('PNGDATA')))));
  assert.ok(fs.existsSync(path.join(P.get().versions, '1.20.1', '1.20.1.jar')));
  // прогресс троттлится, но итоговое событие приходит всегда: скачано 3 файла (клиент, библиотека, ресурс)
  assert.ok(events.some((e) => e[0] === 'launch:progress' && e[1].phase === 'Файлы готовы' && e[1].done === 3 && e[1].total === 3));
  assert.deepStrictEqual(events.filter((e) => e[0] === 'launch:state').map((e) => e[1].state), ['starting', 'running', 'stopped']);
  assert.ok(lib('store').getInstance(inst.id).lastPlayed);
  assert.strictEqual(lib('launch').runningIds().length, 0);
});

test('запуск: Fabric — профиль загрузчика, главный класс Knot, версия запоминается', async () => {
  if (process.platform === 'win32') return;
  const { events, end, inst, store } = await runLaunchScenario('fabric');
  assert.strictEqual(end.code, 0);
  const args = events.filter((e) => e[0] === 'launch:log').map((e) => e[1].line).find((l) => l.startsWith('ARGS: '));
  assert.ok(args.includes('net.fabricmc.loader.impl.launch.knot.KnotClient'));
  assert.ok(args.includes('-DFabricMcEmu='));
  assert.ok(args.includes('--version fabric-loader-0.15.9-1.20.1'));
  const cp = args.split(' -cp ')[1].split(' ')[0].split(path.delimiter).map((p) => path.basename(p));
  assert.deepStrictEqual(cp, ['fabric-loader-0.15.9.jar', 'lib-1.0.jar', '1.20.1.jar']);
  const saved = store.getInstance(inst.id);
  assert.strictEqual(saved.launchVersionId, 'fabric-loader-0.15.9-1.20.1');
  assert.strictEqual(saved.loaderVersion, '0.15.9'); // выбрана стабильная, не самая новая
});

test('запуск: без аккаунта понятная ошибка и сброс состояния', async () => {
  useHome();
  const launch = lib('launch');
  const store = lib('store');
  const inst = store.createInstance({ name: 'NoAcc', mcVersion: '1.20.1', loader: 'vanilla' });
  const states = [];
  await assert.rejects(launch.start(inst.id, { send: (c, p) => c === 'launch:state' && states.push(p.state) }), /Добавьте аккаунт/);
  assert.deepStrictEqual(states, ['starting', 'stopped']);
  assert.strictEqual(launch.runningIds().length, 0);
});

// =====================================================================
//                       НОВЫЕ ВОЗМОЖНОСТИ
// =====================================================================
test('zip: список записей, чтение, map и лимиты', () => {
  const { extractZip, listEntries, readEntry } = lib('zip');
  const dir = tmp();
  const z = path.join(dir, 'p.zip');
  fs.writeFileSync(z, makeZip([
    { name: 'manifest.json', data: Buffer.from('{"a":1}') },
    { name: 'overrides/config/a.toml', data: Buffer.from('A') },
    { name: 'server-overrides/s.txt', data: Buffer.from('S') },
  ]));
  assert.deepStrictEqual(listEntries(z), ['manifest.json', 'overrides/config/a.toml', 'server-overrides/s.txt']);
  assert.strictEqual(readEntry(z, 'manifest.json').toString(), '{"a":1}');
  assert.strictEqual(readEntry(z, 'нет-такого'), null);
  assert.throws(() => readEntry(z, 'manifest.json', 3), /слишком большой/);
  const out = path.join(dir, 'o');
  const w = extractZip(z, out, { map: (n) => (n.startsWith('overrides/') ? n.slice(10) : null) });
  assert.deepStrictEqual(w, ['config/a.toml']);
  assert.throws(() => extractZip(z, path.join(dir, 'o2'), { maxBytes: 1 }), /слишком большой/);
  assert.throws(() => extractZip(z, path.join(dir, 'o3'), { maxFiles: 1 }), /слишком много/);
});

test('провайдеры: ресурспаки, шейдеры, модпаки, выбор версии', async () => {
  mockFetch();
  routes = new Map();
  requests = [];
  const mr = lib('providers/modrinth');
  route(/api\.modrinth\.com\/v2\/search/, { total_hits: 0, hits: [{ project_id: 'S1', slug: 'bsl', title: 'BSL', description: '', downloads: 1, author: 'a' }] });
  let r = await mr.search({ query: 'bsl', mc: '1.20.1', loader: 'fabric', type: 'shader' });
  let facets = JSON.parse(new URL(requests.pop().url).searchParams.get('facets'));
  assert.deepStrictEqual(facets, [['project_type:shader'], ['versions:1.20.1']]); // загрузчик для шейдеров не фильтруется
  assert.strictEqual(r.items[0].url, 'https://modrinth.com/shader/bsl');
  await mr.search({ query: '', mc: '1.20.1', loader: 'fabric', type: 'modpack' });
  facets = JSON.parse(new URL(requests.pop().url).searchParams.get('facets'));
  assert.deepStrictEqual(facets, [['project_type:modpack']]); // для модпаков версия игры не фильтруется
  await assert.rejects(mr.search({ type: 'bogus' }), /Неизвестный тип/);

  route(/\/project\/RP\/version\?/, [{ id: 'rp1', version_type: 'release', loaders: ['minecraft'], version_number: '3', files: [{ filename: 'pack.zip', url: 'https://cdn/p.zip', primary: true, hashes: { sha1: 's1', sha512: 's5' }, size: 1 }], dependencies: [] }]);
  const f = await mr.resolveFile({ id: 'RP', mc: '1.20.1', loader: 'fabric', type: 'resourcepack' });
  assert.strictEqual(f.fileName, 'pack.zip');
  const q = new URL(requests.pop().url).searchParams;
  assert.strictEqual(q.get('loaders'), null);
  assert.strictEqual(q.get('game_versions'), '["1.20.1"]');

  route(/\/version\/VID$/, { id: 'VID', version_type: 'beta', loaders: ['fabric'], version_number: '0.9', files: [{ filename: 'old.jar', url: 'https://cdn/o.jar', primary: true, hashes: {}, size: 1 }], dependencies: [] });
  assert.strictEqual((await mr.resolveFile({ id: 'X', mc: '1.20.1', loader: 'fabric', fileId: 'VID' })).fileName, 'old.jar');
  route(/\/project\/LP\/version\?/, [{ id: 'a', version_number: '2', version_type: 'release', date_published: '2024' }, { id: 'b', version_number: '1', version_type: 'beta', date_published: '2023' }]);
  assert.deepStrictEqual((await mr.listFiles({ id: 'LP', mc: '1.20.1', loader: 'fabric' })).map((x) => x.fileId + ':' + x.versionType), ['a:release', 'b:beta']);

  const cf = lib('providers/curseforge').create('K');
  requests = [];
  route(/api\.curseforge\.com\/v1\/mods\/search/, { pagination: { totalCount: 0 }, data: [] });
  await cf.search({ query: 'x', mc: '1.20.1', loader: 'fabric', type: 'resourcepack' });
  let cq = new URL(requests.pop().url).searchParams;
  assert.strictEqual(cq.get('classId'), '12');
  assert.strictEqual(cq.get('modLoaderType'), null);
  await cf.search({ query: 'x', type: 'shader' });
  assert.strictEqual(new URL(requests.pop().url).searchParams.get('classId'), '6552');
  await cf.search({ query: 'x', mc: '1.20.1', type: 'modpack' });
  cq = new URL(requests.pop().url).searchParams;
  assert.strictEqual(cq.get('classId'), '4471');
  assert.strictEqual(cq.get('gameVersion'), null);

  route(/\/mods\/9\/files\/55$/, { data: { id: 55, fileName: 'pinned.jar', downloadUrl: 'https://edge.forgecdn.net/p.jar', hashes: [], dependencies: [] } });
  assert.strictEqual((await cf.resolveFile({ id: '9', mc: '1.20.1', loader: 'fabric', fileId: '55' })).fileName, 'pinned.jar');
  route(/\/mods\/9\/files\?/, { data: [{ id: 2, displayName: 'v2', fileName: 'a.jar', releaseType: 2, fileDate: '2024-02-01' }, { id: 1, displayName: 'v1', fileName: 'b.jar', releaseType: 1, fileDate: '2024-01-01' }] });
  assert.deepStrictEqual((await cf.listFiles({ id: '9', mc: '1.20.1', loader: 'fabric' })).map((x) => x.fileId + ':' + x.versionType), ['2:beta', '1:release']);

  requests = [];
  route('https://api.curseforge.com/v1/mods/files', (opts) => ({ data: JSON.parse(opts.body).fileIds.map((id) => ({ id })) }));
  const many = await cf.filesByIds(Array.from({ length: 120 }, (_, i) => i + 1));
  assert.strictEqual(many.length, 120);
  assert.strictEqual(requests.length, 3); // пачками по 50
  assert.strictEqual(requests[0].opts.method, 'POST');
  assert.strictEqual(requests[0].opts.headers['x-api-key'], 'K');
});

test('mods: ресурспаки/шейдеры, выбор версии, проверка и установка обновлений', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'U', mcVersion: '1.20.1', loader: 'fabric' });
  const state = { latest: { fileId: 'v1', fileName: 'a-1.jar', versionName: '1.0' } };
  const calls = [];
  const provider = {
    async resolveFile(q) {
      calls.push(q);
      if (q.type === 'resourcepack') return { fileName: 'pack.zip', url: 'https://x/p.zip', fileId: 'rp1', versionName: 'R', deps: [] };
      if (q.type === 'shader') return { fileName: 'bad.jar', url: 'https://x/s', fileId: 's', deps: [] };
      if (q.fileId) return { fileName: 'a-0.5.jar', url: 'https://x/a05.jar', fileId: q.fileId, versionName: '0.5', deps: [] };
      return { url: 'https://x/' + state.latest.fileName, deps: [], ...state.latest };
    },
    async getProject(id) { return { title: 'Title-' + id }; },
    async listFiles() { return [{ fileId: 'v2', name: '2.0', versionType: 'release' }]; },
  };
  const deps = { providerFor: () => provider, download: async (u, dest) => fs.writeFileSync(dest, 'x') };

  // ресурспак -> папка resourcepacks; неверное расширение отклоняется
  const rp = await mods.install(inst.id, { source: 'modrinth', id: 'RP', title: 'Pack', type: 'resourcepack' }, () => {}, deps);
  assert.strictEqual(rp[0].status, 'installed');
  assert.ok(fs.existsSync(path.join(P.gameDir(inst.id), 'resourcepacks', 'pack.zip')));
  assert.strictEqual(mods.list(inst.id, 'resourcepack')[0].title, 'Pack');
  assert.strictEqual(mods.list(inst.id, 'mod').length, 0);
  await assert.rejects(mods.install(inst.id, { source: 'modrinth', id: 'SH', type: 'shader' }, () => {}, deps), /Недопустимое имя/);
  assert.ok(calls.some((c) => c.type === 'resourcepack' && c.loader === 'fabric'));
  mods.toggle(inst.id, 'pack.zip', false, 'resourcepack');
  assert.strictEqual(mods.list(inst.id, 'resourcepack')[0].enabled, false);
  mods.remove(inst.id, 'pack.zip', 'resourcepack');
  assert.strictEqual(mods.list(inst.id, 'resourcepack').length, 0);

  // версии
  assert.deepStrictEqual(await mods.versions(inst.id, { source: 'modrinth', id: 'M' }, deps), [{ fileId: 'v2', name: '2.0', versionType: 'release' }]);

  // установка v1, затем проверка обновлений
  await mods.install(inst.id, { source: 'modrinth', id: 'M', title: 'Mod M' }, () => {}, deps);
  let chk = await mods.checkUpdates(inst.id, 'mod', deps);
  assert.deepStrictEqual(chk.updates, []);
  assert.strictEqual(chk.checked, 1);
  state.latest = { fileId: 'v2', fileName: 'a-2.jar', versionName: '2.0' };
  chk = await mods.checkUpdates(inst.id, 'mod', deps);
  assert.deepStrictEqual(chk.updates.map((u) => [u.fileName, u.current, u.latest]), [['a-1.jar', '1.0', '2.0']]);

  // выключенный мод после обновления остаётся выключенным
  mods.toggle(inst.id, 'a-1.jar', false);
  const up = await mods.update(inst.id, 'a-1.jar', 'mod', () => {}, deps);
  assert.strictEqual(up[0].status, 'updated');
  const l = mods.list(inst.id);
  assert.deepStrictEqual(l.map((m) => [m.fileName, m.enabled, m.version]), [['a-2.jar', false, '2.0']]);
  assert.ok(!fs.existsSync(path.join(P.gameDir(inst.id), 'mods', 'a-1.jar.disabled')));
  assert.deepStrictEqual((await mods.checkUpdates(inst.id, 'mod', deps)).updates, []);

  // выбор конкретной (старой) версии заменяет установленную
  const pin = await mods.install(inst.id, { source: 'modrinth', id: 'M', title: 'Mod M', fileId: 'v05' }, () => {}, deps);
  assert.strictEqual(pin[0].status, 'updated');
  assert.deepStrictEqual(mods.list(inst.id).map((m) => m.fileName), ['a-0.5.jar']);

  // вручную добавленный файл обновлять нечем
  fs.writeFileSync(path.join(P.gameDir(inst.id), 'mods', 'manual.jar'), 'x');
  await assert.rejects(mods.update(inst.id, 'manual.jar', 'mod', () => {}, deps), /вручную/);
  // ошибки источника при проверке не ломают остальное
  const bad = { providerFor: () => ({ resolveFile: async () => { throw new Error('boom'); } }) };
  const r = await mods.checkUpdates(inst.id, 'mod', bad);
  assert.deepStrictEqual([r.updates.length, r.failed], [0, 1]);
});

test('модпаки: импорт .mrpack (хосты, env, overrides, откат при ошибке)', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mp = lib('modpacks');
  const dir = tmp();
  const index = {
    formatVersion: 1, game: 'minecraft', name: 'Super Pack', versionId: '1.0',
    dependencies: { minecraft: '1.20.1', 'fabric-loader': '0.15.9' },
    files: [
      { path: 'mods/ok.jar', hashes: { sha1: 'a', sha512: 'b' }, downloads: ['https://cdn.modrinth.com/data/x/ok.jar'], fileSize: 1 },
      { path: 'mods/evil-host.jar', hashes: { sha1: 'a' }, downloads: ['https://evil.example/e.jar', 'http://cdn.modrinth.com/insecure.jar'], fileSize: 1 },
      { path: 'mods/server-only.jar', env: { client: 'unsupported', server: 'required' }, downloads: ['https://cdn.modrinth.com/s.jar'], fileSize: 1 },
      { path: 'shaderpacks/s.zip', hashes: { sha1: 'a' }, downloads: ['https://github.com/o/r/releases/s.zip'], fileSize: 1 },
    ],
  };
  const pack = path.join(dir, 'p.mrpack');
  fs.writeFileSync(pack, makeZip([
    { name: 'modrinth.index.json', data: Buffer.from(JSON.stringify(index)) },
    { name: 'overrides/config/a.toml', data: Buffer.from('A') },
    { name: 'client-overrides/options.txt', data: Buffer.from('O') },
    { name: 'server-overrides/server.properties', data: Buffer.from('S') },
  ]));
  const downloaded = [];
  const deps = { providerFor: () => { throw new Error('не нужен'); }, download: async (url, dest, o) => { downloaded.push(url); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, 'x'); } };
  const prog = [];
  const res = await mp.importFile(pack, (p) => prog.push(p.phase), deps);
  assert.strictEqual(res.instance.name, 'Super Pack');
  assert.strictEqual(res.instance.loader, 'fabric');
  assert.strictEqual(res.instance.loaderVersion, '0.15.9');
  assert.strictEqual(res.instance.mcVersion, '1.20.1');
  assert.deepStrictEqual(downloaded.sort(), ['https://cdn.modrinth.com/data/x/ok.jar', 'https://github.com/o/r/releases/s.zip']);
  assert.deepStrictEqual(res.skipped.map((s) => s.title), ['evil-host.jar']);
  const g = P.gameDir(res.instance.id);
  assert.ok(fs.existsSync(path.join(g, 'mods', 'ok.jar')));
  assert.ok(fs.existsSync(path.join(g, 'shaderpacks', 's.zip')));
  assert.ok(!fs.existsSync(path.join(g, 'mods', 'server-only.jar')));
  assert.strictEqual(fs.readFileSync(path.join(g, 'config', 'a.toml'), 'utf8'), 'A');
  assert.ok(fs.existsSync(path.join(g, 'options.txt')));
  assert.ok(!fs.existsSync(path.join(g, 'server.properties')));
  assert.ok(prog.includes('Файлы модпака'));

  // «path traversal» в индексе — ошибка и откат (сборка не остаётся)
  const before = store.listInstances().length;
  const evil = path.join(dir, 'evil.mrpack');
  fs.writeFileSync(evil, makeZip([{ name: 'modrinth.index.json', data: Buffer.from(JSON.stringify({ ...index, files: [{ path: '../../escape.jar', downloads: ['https://cdn.modrinth.com/e.jar'], hashes: {} }] })) }]));
  await assert.rejects(mp.importFile(evil, () => {}, deps), /Небезопасный путь/);
  assert.strictEqual(store.listInstances().length, before);

  const junk = path.join(dir, 'junk.zip');
  fs.writeFileSync(junk, makeZip([{ name: 'readme.txt', data: Buffer.from('x') }]));
  await assert.rejects(mp.importFile(junk, () => {}, deps), /Не похоже на модпак/);
});

test('модпаки: импорт CurseForge, ручные файлы, установка из каталога', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mp = lib('modpacks');
  const dir = tmp();
  const manifest = {
    manifestType: 'minecraftModpack', name: 'CF Pack', overrides: 'overrides',
    minecraft: { version: '1.20.1', modLoaders: [{ id: 'forge-47.2.0', primary: true }] },
    files: [{ projectID: 1, fileID: 11, required: true }, { projectID: 2, fileID: 22, required: true }, { projectID: 3, fileID: 33, required: true }, { projectID: 4, fileID: 44, required: false }, { projectID: 5, fileID: 55, required: true }],
  };
  const pack = path.join(dir, 'cf.zip');
  fs.writeFileSync(pack, makeZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) },
    { name: 'overrides/config/c.toml', data: Buffer.from('C') },
  ]));
  const got = [];
  const provider = {
    async filesByIds(ids) {
      got.push(ids);
      return [
        { id: 11, fileName: 'mod-a.jar', downloadUrl: 'https://edge.forgecdn.net/a.jar', hashes: [{ algo: 1, value: 'h' }] },
        { id: 22, fileName: 'locked.jar', displayName: 'Locked', downloadUrl: null },
        { id: 33, fileName: 'rp.zip', downloadUrl: 'https://edge.forgecdn.net/rp.zip' },
        // 55 — нет в ответе
      ];
    },
  };
  const urls = [];
  const deps = { providerFor: (s) => { assert.strictEqual(s, 'curseforge'); return provider; }, download: async (url, dest) => { urls.push(url); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, 'x'); } };
  const res = await mp.importFile(pack, () => {}, deps);
  assert.deepStrictEqual(got[0], [11, 22, 33, 55]); // необязательный мод не запрашивается
  assert.strictEqual(res.instance.loader, 'forge');
  assert.strictEqual(res.instance.loaderVersion, '47.2.0');
  const g = P.gameDir(res.instance.id);
  assert.ok(fs.existsSync(path.join(g, 'mods', 'mod-a.jar')));
  assert.ok(fs.existsSync(path.join(g, 'resourcepacks', 'rp.zip')));
  assert.ok(fs.existsSync(path.join(g, 'config', 'c.toml')));
  assert.deepStrictEqual(res.skipped.map((s) => s.title).sort(), ['Locked', 'Мод #5', 'Необязательный мод #4']);
  assert.ok(res.skipped.every((s) => s.url.startsWith('https://www.curseforge.com/')));

  // без API-ключа — понятная ошибка, сборка не создаётся
  const n = store.listInstances().length;
  await assert.rejects(mp.importFile(pack, () => {}, { providerFor: () => lib('providers/curseforge').create('') , download: async () => {} }), /API-ключ/);
  assert.strictEqual(store.listInstances().length, n);
  assert.deepStrictEqual(mp.parseCurseLoader({ minecraft: { modLoaders: [{ id: 'neoforge-21.1.77' }] } }), { loader: 'neoforge', version: '21.1.77' });
  assert.deepStrictEqual(mp.parseCurseLoader({ minecraft: { modLoaders: [] } }), { loader: 'vanilla', version: null });
  assert.throws(() => mp.parseCurseLoader({ minecraft: { modLoaders: [{ id: 'liteloader-1' }] } }), /Неподдерживаемый/);

  // установка из каталога: скачивается, импортируется, временный файл удаляется
  const mrIndex = { game: 'minecraft', name: 'From Catalog', dependencies: { minecraft: '1.20.1' }, files: [] };
  const mrpack = makeZip([{ name: 'modrinth.index.json', data: Buffer.from(JSON.stringify(mrIndex)) }]);
  let tmpFile;
  const catalog = {
    providerFor: () => ({ resolveFile: async (q) => { assert.strictEqual(q.type, 'modpack'); return { fileName: 'x.mrpack', url: 'https://cdn.modrinth.com/x.mrpack', sha512: 'z' }; } }),
    download: async (url, dest) => { tmpFile = dest; fs.writeFileSync(dest, mrpack); },
  };
  const c = await mp.installFromCatalog({ source: 'modrinth', id: 'P' }, () => {}, catalog);
  assert.strictEqual(c.instance.name, 'From Catalog');
  assert.strictEqual(c.instance.loader, 'vanilla');
  assert.ok(!fs.existsSync(tmpFile));
  const manual = await mp.installFromCatalog({ source: 'curseforge', id: 'P' }, () => {}, { providerFor: () => ({ resolveFile: async () => ({ manual: true, pageUrl: 'https://www.curseforge.com/x/files/1' }) }), download: async () => { throw new Error('не должно скачиваться'); } });
  assert.deepStrictEqual([manual.manual, manual.url], [true, 'https://www.curseforge.com/x/files/1']);
});

test('store: версия загрузчика при создании сборки', () => {
  useHome();
  const store = lib('store');
  assert.strictEqual(store.createInstance({ name: 'A', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: ' 0.15.9 ' }).loaderVersion, '0.15.9');
  assert.strictEqual(store.createInstance({ name: 'B', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '' }).loaderVersion, null);
  assert.strictEqual(store.createInstance({ name: 'C', mcVersion: '1.20.1', loader: 'vanilla', loaderVersion: '1.2.3' }).loaderVersion, null);
  assert.throws(() => store.createInstance({ name: 'D', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '../x' }), /версия загрузчика/);
});

test('встроенные ключи: берутся из окружения, наружу не отдаются, свой ключ приоритетнее', () => {
  useHome();
  const store = lib('store');
  const builtin = lib('builtin');
  delete process.env.CUBIC_CURSEFORGE_KEY;
  delete process.env.CUBIC_MS_CLIENT_ID;
  const fromFileCf = builtin.curseforgeKey();
  let pub = store.getPublicSettings();
  assert.strictEqual(pub.hasCurseforgeKey, !!fromFileCf);
  assert.strictEqual(pub.curseforgeBuiltin, !!fromFileCf);
  if (fromFileCf) assert.ok(!JSON.stringify(pub).includes(fromFileCf), 'встроенный ключ не должен попадать в интерфейс');
  process.env.CUBIC_CURSEFORGE_KEY = '';
  process.env.CUBIC_MS_CLIENT_ID = '';
  pub = store.getPublicSettings();
  assert.strictEqual(pub.hasCurseforgeKey, false);
  assert.strictEqual(pub.curseforgeBuiltin, false);
  process.env.CUBIC_CURSEFORGE_KEY = '  built-in-key  ';
  process.env.CUBIC_MS_CLIENT_ID = 'built-in-id';
  try {
    pub = store.getPublicSettings();
    assert.deepStrictEqual([pub.hasCurseforgeKey, pub.curseforgeBuiltin], [true, true]);
    assert.ok(!('msClientId' in pub), 'Client ID не отдаётся в интерфейс');
    assert.ok(!JSON.stringify(pub).includes('built-in-key'), 'ключ не должен попадать в интерфейс');
    assert.strictEqual(store.getSecrets().curseforgeKey, 'built-in-key');
    assert.strictEqual(store.getSecrets().msClientId, 'built-in-id');
    store.setSettings({ curseforgeKey: 'user-key', msClientId: 'user-id' });
    assert.strictEqual(store.getSecrets().curseforgeKey, 'user-key');
    // Client ID задаётся только через CUBIC_MS_CLIENT_ID или builtin.json — из настроек его не переопределить
    assert.strictEqual(store.getSecrets().msClientId, 'built-in-id');
  } finally {
    delete process.env.CUBIC_CURSEFORGE_KEY;
    delete process.env.CUBIC_MS_CLIENT_ID;
  }
});

test('mods.addFiles: копирует подходящие файлы, остальное пропускает с причиной', () => {
  useHome();
  const store = lib('store');
  const mods = lib('mods');
  const P = lib('paths');
  const inst = store.createInstance({ name: 'Ручные', mcVersion: '1.20.1', loader: 'fabric' });
  const src = tmp();
  fs.writeFileSync(path.join(src, 'ok.jar'), 'jar');
  fs.writeFileSync(path.join(src, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(src, 'pack.zip'), 'zip');
  const r = mods.addFiles(inst.id, 'mod', [path.join(src, 'ok.jar'), path.join(src, 'notes.txt'), path.join(src, 'pack.zip'), path.join(src, 'нет-такого.jar')]);
  assert.deepStrictEqual(r.added, ['ok.jar']);
  assert.deepStrictEqual(r.skipped.map((x) => x.name).sort(), ['notes.txt', 'pack.zip', 'нет-такого.jar'].sort());
  assert.ok(fs.existsSync(path.join(P.gameDir(inst.id), 'mods', 'ok.jar')));
  assert.ok(mods.list(inst.id, 'mod').some((m) => m.fileName === 'ok.jar' && m.source === null));
  // ресурспаки — только .zip
  const rp = mods.addFiles(inst.id, 'resourcepack', [path.join(src, 'pack.zip'), path.join(src, 'ok.jar')]);
  assert.deepStrictEqual(rp.added, ['pack.zip']);
  assert.strictEqual(rp.skipped.length, 1);
});

test('аккаунты: офлайн-профиль работает без лицензии и сразу выбирается', async () => {
  const home = useHome();
  const store = lib('store');
  const auth = lib('auth');
  fs.mkdirSync(home, { recursive: true });
  const P = lib('paths');
  await assert.rejects(() => auth.launchAuth(null), /аккаунт/);
  // без лицензии — можно добавить, проверить ник и сразу запустить
  assert.throws(() => store.addOfflineAccount('a b'), /латинские/);
  const st = store.addOfflineAccount('Steve');
  assert.strictEqual(st.type, 'offline');
  assert.strictEqual(st.uuid, store.offlineUuid('Steve'));
  assert.match(st.uuid, /^[0-9a-f]{12}3[0-9a-f]{3}[89ab][0-9a-f]{15}$/);
  assert.strictEqual(store.selectedAccountRaw().id, st.id);
  assert.throws(() => store.addOfflineAccount('steve'), /уже есть/);
  const r1 = await auth.launchAuth(store.getAccountRaw(st.id));
  assert.deepStrictEqual([r1.name, r1.token, r1.userType, r1.offline], ['Steve', '0', 'legacy', true]);
  // при наличии аккаунта Microsoft новый офлайн-профиль тоже сразу становится выбранным
  store.writeJson(P.get().accounts, { selected: 'm1', list: [{ id: 'm1', type: 'msa', name: 'Real', uuid: 'abc' }] });
  const off = store.addOfflineAccount('Notch_2');
  assert.strictEqual(store.selectedAccountRaw().id, off.id);
  assert.throws(() => store.addOfflineAccount('notch_2'), /уже есть/);
  const r = await auth.launchAuth(store.getAccountRaw(off.id));
  assert.deepStrictEqual([r.name, r.token, r.userType], ['Notch_2', '0', 'legacy']);
  // убрали лицензию — офлайн-профиль по-прежнему запускается
  store.removeAccount('m1');
  const r2 = await auth.launchAuth(store.getAccountRaw(off.id));
  assert.deepStrictEqual([r2.name, r2.token, r2.userType], ['Notch_2', '0', 'legacy']);
});

test('Ely.by: вход (включая 2FA), сохранение в store, launchAuth и офлайн-запас', async () => {
  useHome();
  const store = lib('store');
  const auth = lib('auth');
  await assert.rejects(() => auth.elyLogin('', 'p'), /логин.*пароль/);
  // 2FA: сервер просит код -> err.need2fa = true
  await assert.rejects(
    () => auth.elyLogin('user@mail', 'secret', '', {
      postJson: async () => {
        const e = new Error('HTTP 403');
        e.status = 403;
        e.json = { errorMessage: 'Account protected with two factor auth.' };
        throw e;
      },
    }),
    (e) => e.need2fa === true && /двухфактор/.test(e.message)
  );
  // Успешный вход с 2FA (password:code)
  let sent = null;
  const acc = await auth.elyLogin('user@mail', 'secret', '654321', {
    postJson: async (url, body) => {
      sent = { url, body };
      return {
        accessToken: 'ely-tok-1',
        clientToken: body.clientToken,
        selectedProfile: { id: 'ff-c8-fd-c9-5824509e8a57c99b940fb996'.replace(/-/g, ''), name: 'ElyTester' },
      };
    },
  });
  assert.strictEqual(sent.url, 'https://authserver.ely.by/auth/authenticate');
  assert.strictEqual(sent.body.password, 'secret:654321');
  assert.strictEqual(acc.type, 'ely');
  assert.strictEqual(acc.name, 'ElyTester');
  assert.strictEqual(store.selectedAccountRaw().id, acc.id);
  // повторный вход за тем же UUID сохраняет тот же id
  const acc2 = await auth.elyLogin('user@mail', 'secret', '111222', {
    postJson: async (url, body) => ({ accessToken: 'ely-tok-2', clientToken: body.clientToken, selectedProfile: { id: acc.uuid, name: 'ElyTester' } }),
  });
  assert.strictEqual(acc2.id, acc.id);

  // launchAuth: обновление токена, офлайн при сбое сети, отказ при 401
  const raw = store.getAccountRaw(acc.id);
  const ok = await auth.launchAuth(raw, {
    offlineMode: false,
    deps: { postJson: async (url) => { assert.ok(url.endsWith('/refresh')); return { accessToken: 'ely-tok-3', selectedProfile: { name: 'ElyRenamed' } }; } },
  });
  assert.deepStrictEqual([ok.name, ok.token, ok.ely, !!ok.offline], ['ElyRenamed', 'ely-tok-3', true, false]);

  const offNet = await auth.launchAuth(store.getAccountRaw(acc.id), {
    offlineMode: false,
    deps: { postJson: async () => { throw new TypeError('fetch failed'); } },
  });
  assert.deepStrictEqual([offNet.name, offNet.token, offNet.ely, offNet.offline], ['ElyRenamed', 'ely-tok-3', true, true]);

  await assert.rejects(
    auth.launchAuth(store.getAccountRaw(acc.id), {
      offlineMode: false,
      deps: { postJson: async () => { const e = new Error('HTTP 401'); e.status = 401; throw e; } },
    }),
    /Сессия Ely\.by истекла/
  );
});

test('Ely.by: скины (http -> https), skinOfEly, ofAccount, current и authlib-injector', async () => {
  useHome();
  const store = lib('store');
  const auth = lib('auth');
  const skins = lib('skins');
  const launch = lib('launch');
  const P = lib('paths');
  const pngHdr = (w = 64, h = 64) => {
    const b = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.writeUInt32BE(13, 8);
    b.write('IHDR', 12, 'latin1');
    b.writeUInt32BE(w, 16);
    b.writeUInt32BE(h, 20);
    return b;
  };
  const requested = [];
  const fakeReq = async (u) => {
    requested.push(u);
    return { ok: true, status: 200, arrayBuffer: async () => pngHdr(64, 64) };
  };
  // чужой домен запрещён, а http://ely.by поднимается до https://
  await assert.rejects(skins.texture('https://evil.example/skin.png', { request: fakeReq }), /Неожиданный адрес/);
  const dataUrl = await skins.texture('http://ely.by/storage/skins/demo.png', { request: fakeReq });
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  assert.strictEqual(requested[0], 'https://ely.by/storage/skins/demo.png');

  const texPayload = Buffer.from(JSON.stringify({
    textures: {
      SKIN: { url: 'http://ely.by/storage/skins/s1.png', metadata: { model: 'slim' } },
      CAPE: { url: 'http://ely.by/storage/capes/c1.png' },
    },
  })).toString('base64');
  const deps = {
    getJson: async (u) => {
      assert.ok(u.includes('skinsystem.ely.by/profile/ElySkinUser'));
      return { id: 'a'.repeat(32), name: 'ElySkinUser', properties: [{ name: 'textures', value: texPayload }] };
    },
    request: fakeReq,
  };
  const acc = await auth.elyLogin('ElySkinUser', 'pw', '', {
    postJson: async () => ({ accessToken: 't', clientToken: 'c', selectedProfile: { id: 'a'.repeat(32), name: 'ElySkinUser' } }),
  });
  const s1 = await skins.skinOfEly('ElySkinUser', deps, { force: true });
  assert.strictEqual(s1.variant, 'slim');
  assert.ok(s1.image && s1.cape && s1.capes.length === 1);
  const byAcc = await skins.ofAccount(acc.id, deps);
  assert.strictEqual(byAcc.variant, 'slim');
  assert.ok(byAcc.image);
  const cur = await skins.current(deps, { force: true });
  assert.deepStrictEqual([cur.name, cur.ely, cur.variant], ['ElySkinUser', true, 'slim']);

  // ensureAuthlibInjector: скачивает, а если уже есть — повторно не качает
  assert.strictEqual(await launch.ensureAuthlibInjector({ offline: true }), null);
  let dlCount = 0;
  const dlPath = await launch.ensureAuthlibInjector({
    deps: {
      download: async (_url, dest) => {
        dlCount++;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.alloc(12000, 1));
        return dest;
      },
    },
  });
  assert.strictEqual(dlCount, 1);
  assert.ok(fs.existsSync(dlPath) && dlPath.startsWith(P.get().cache));
  await launch.ensureAuthlibInjector({ deps: { download: async () => { throw new Error('не должно качать повторно'); } } });
});

test('настройки: тема и число результатов проверяются', () => {
  useHome();
  const store = lib('store');
  assert.strictEqual(store.getPublicSettings().theme, 'green');
  store.setSettings({ theme: 'light', searchLimit: 100 });
  let pub = store.getPublicSettings();
  assert.deepStrictEqual([pub.theme, pub.searchLimit], ['light', 100]);
  store.setSettings({ theme: 'pink', searchLimit: 7 });
  pub = store.getPublicSettings();
  assert.deepStrictEqual([pub.theme, pub.searchLimit], ['light', 100]);
});

test('mods.searchPaged: страницы собираются параллельно без дублей', async () => {
  const mods = lib('mods');
  const calls = [];
  const provider = { async search(p) { calls.push(p.offset); return { total: 500, items: Array.from({ length: p.limit }, (_, i) => ({ source: 'curseforge', id: String(p.offset + i) })) }; } };
  const r = await mods.searchPaged(provider, 'curseforge', { query: 'x', offset: 0 }, 200);
  assert.strictEqual(r.items.length, 200);
  assert.deepStrictEqual(calls.sort((a, b) => a - b), [0, 50, 100, 150]);
  assert.strictEqual(new Set(r.items.map((i) => i.id)).size, 200);
});

function tinyPng(w, hgt) {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(hgt, 20);
  return b;
}

test('группы сборок: сохраняются, очищаются, пустая убирает группу', () => {
  useHome();
  const store = lib('store');
  const a = store.createInstance({ name: 'Группа', mcVersion: '1.20.1', loader: 'fabric' });
  assert.strictEqual(store.updateInstance(a.id, { group: '  Выживание  ' }).group, 'Выживание');
  assert.strictEqual(store.getInstance(a.id).group, 'Выживание');
  assert.strictEqual(store.updateInstance(a.id, { group: '   ' }).group, null);
  assert.strictEqual(store.updateInstance(a.id, { group: 'x'.repeat(80) }).group.length, 32);
});

test('скриншоты: список по сборкам с датами, защита от выхода из папки', () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const shots = lib('screenshots');
  const a = store.createInstance({ name: 'Скрины', mcVersion: '1.20.1', loader: 'fabric' });
  const dir = require('path').join(P.gameDir(a.id), 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(require('path').join(dir, 'old.png'), 'x');
  fs.writeFileSync(require('path').join(dir, 'new.png'), 'yy');
  fs.writeFileSync(require('path').join(dir, 'note.txt'), 'z');
  fs.utimesSync(require('path').join(dir, 'old.png'), 1000, 1000);
  const list = shots.list();
  assert.deepStrictEqual(list.map((x) => x.file), ['new.png', 'old.png']);
  assert.strictEqual(list[0].instName, 'Скрины');
  assert.throws(() => shots.shotPath(a.id, '../instance.json'));
  assert.throws(() => shots.shotPath(a.id, 'note.txt'));
  assert.ok(shots.full(a.id, 'new.png').startsWith('data:image/png;base64,'));
});

test('скины: проверка PNG, библиотека, применение к аккаунту', async () => {
  useHome();
  const skins = lib('skins');
  const store = lib('store');
  assert.throws(() => skins.validatePng(Buffer.from('not png at all, definitely not a png file!!')));
  assert.throws(() => skins.validatePng(tinyPng(128, 128)), /64/);
  assert.deepStrictEqual(skins.validatePng(tinyPng(64, 32)), { width: 64, height: 32 });
  const f = require('path').join(process.env.CUBIC_HOME, 'steve.png');
  fs.writeFileSync(f, tinyPng(64, 64));
  const bad = require('path').join(process.env.CUBIC_HOME, 'bad.png');
  fs.writeFileSync(bad, 'nope');
  const res = skins.importPaths([f, bad, '/x/y.txt']);
  assert.ok(res[0].skin && res[1].error && res[2].error);
  const [item] = skins.list();
  assert.strictEqual(item.name, 'steve');
  assert.ok(skins.image(item.id).startsWith('data:image/png;base64,'));
  assert.strictEqual(skins.update(item.id, { name: 'Крутой', variant: 'slim' }).variant, 'slim');
  // без аккаунта применить нельзя
  await assert.rejects(skins.apply(item.id, 'classic', { launchAuth: async () => ({ token: 't' }) }), /войдите/i);
  store.saveAccountRaw({ id: 'acc1', type: 'msa', name: 'Steve', uuid: 'u' });
  const seen = [];
  const deps = {
    launchAuth: async () => ({ token: 'T0KEN' }),
    request: async (url, o) => { seen.push([url, o.method, o.headers.Authorization, o.body instanceof FormData]); return { ok: true, status: 200 }; },
  };
  const out = await skins.apply(item.id, 'slim', deps);
  assert.strictEqual(out.variant, 'slim');
  assert.deepStrictEqual(seen[0], ['https://api.minecraftservices.com/minecraft/profile/skins', 'POST', 'Bearer T0KEN', true]);
  await assert.rejects(skins.apply(item.id, 'classic', { ...deps, request: async () => ({ ok: false, status: 400, json: async () => ({ errorMessage: 'плохо' }) }) }), /400/);
  skins.remove(item.id);
  assert.strictEqual(skins.list().length, 0);
});

test('скины: текущий скин аккаунта (http-адрес Mojang поднимается до https, чужие хосты запрещены)', async () => {
  useHome();
  const skins = lib('skins');
  const store = lib('store');
  store.saveAccountRaw({ id: 'acc1', type: 'msa', name: 'Steve', uuid: 'u' });
  const png = tinyPng(64, 64);
  const asked = [];
  const mk = (url, variant = 'CLASSIC') => ({
    launchAuth: async () => ({ token: 'T' }),
    getJson: async () => ({ name: 'Steve', skins: [{ state: 'ACTIVE', url, variant }] }),
    request: async (u) => { asked.push(u); return { ok: true, status: 200, arrayBuffer: async () => png }; },
  });
  const a = await skins.current(mk('http://textures.minecraft.net/texture/abc123'));
  assert.deepStrictEqual(asked, ['https://textures.minecraft.net/texture/abc123']);
  assert.ok(a.image.startsWith('data:image/png;base64,') && a.variant === 'classic' && a.name === 'Steve');
  // повторный показ берётся из кэша — без сети
  const n = asked.length;
  const cached = await skins.current(mk('https://textures.minecraft.net/texture/zzz', 'SLIM'));
  assert.strictEqual(asked.length, n);
  assert.strictEqual(cached.variant, 'classic');
  const b = await skins.current(mk('https://textures.minecraft.net/texture/zzz', 'SLIM'), { force: true });
  assert.strictEqual(b.variant, 'slim');
  await assert.rejects(skins.current(mk('http://evil.example.com/x.png'), { force: true }), /адрес/);
  await assert.rejects(skins.current(mk('https://minecraft.net.evil.com/x.png'), { force: true }), /адрес/);

  // 401 на профиль автоматически обновляет токен через forceRefresh: true
  const uuid32 = '0123456789abcdef0123456789abcdef';
  store.saveAccountRaw({ id: 'acc1', type: 'msa', name: 'Steve', uuid: uuid32 });
  const refreshOpts = [];
  const refreshed = await skins.current({
    launchAuth: async (_a, o) => { refreshOpts.push(o); return { token: o && o.forceRefresh ? 'NEW' : 'OLD' }; },
    getJson: async (_url, headers) => {
      if (headers.Authorization === 'Bearer OLD') { const e = new Error('HTTP 401'); e.status = 401; throw e; }
      return { name: 'Steve', skins: [{ state: 'ACTIVE', url: 'https://textures.minecraft.net/texture/ok', variant: 'CLASSIC' }] };
    },
    request: async () => ({ ok: true, status: 200, arrayBuffer: async () => png }),
  }, { force: true });
  assert.strictEqual(refreshOpts.length, 2);
  assert.strictEqual(refreshOpts[1].forceRefresh, true);
  assert.ok(refreshed.image.startsWith('data:image/png;base64,'));

  // При повторном 401 или офлайн-режиме падения нет: скин берётся с публичного sessionserver.mojang.com
  const texB64 = Buffer.from(JSON.stringify({ textures: { SKIN: { url: 'http://textures.minecraft.net/texture/pub', metadata: { model: 'slim' } } } })).toString('base64');
  const fallback = await skins.current({
    launchAuth: async () => ({ token: 'BAD' }),
    getJson: async (url) => {
      if (url.includes('api.minecraftservices.com')) { const e = new Error('HTTP 401 — ' + url); e.status = 401; throw e; }
      if (url.includes('sessionserver.mojang.com/session/minecraft/profile/' + uuid32)) {
        return { properties: [{ name: 'textures', value: texB64 }] };
      }
      throw new Error('unexpected url: ' + url);
    },
    request: async () => ({ ok: true, status: 200, arrayBuffer: async () => png }),
  }, { force: true });
  assert.strictEqual(fallback.variant, 'slim');
  assert.ok(fallback.image.startsWith('data:image/png;base64,'));
});

test('поиск: сортировка и категория проверяются; список модов отдаёт дату', () => {
  useHome();
  const mods = lib('mods');
  assert.strictEqual(mods.cleanSort('newest'), 'newest');
  assert.strictEqual(mods.cleanSort('drop table'), undefined);
  assert.strictEqual(mods.cleanCategory('minigame'), 'minigame');
  assert.strictEqual(mods.cleanCategory('a b&x=1'), undefined);
  const store = lib('store');
  const P = lib('paths');
  const a = store.createInstance({ name: 'Даты', mcVersion: '1.20.1', loader: 'fabric' });
  const d = require('path').join(P.gameDir(a.id), 'mods');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(require('path').join(d, 'm.jar'), 'x');
  fs.utimesSync(require('path').join(d, 'm.jar'), 1700000000, 1700000000);
  assert.strictEqual(mods.list(a.id)[0].mtime, 1700000000000);
});

test('языковые пакеты: все строки переведены на все языки, шаблоны совпадают', () => {
  const vm = require('vm');
  const dir = path.join(__dirname, '..', 'src', 'renderer');
  const sb = { window: {} }; sb.self = sb.window; vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(dir, 'i18n.js'), 'utf8'), sb);
  const n = sb.window.I18N.KEYS.length;
  const { LANGUAGES } = require('../src/main/lib/store');
  const load = (code) => {
    const got = { add: [], dict: [] };
    const w = { I18N: { add: (c, a) => got.add.push([c, a]), dict: (c, o) => got.dict.push([c, o]) } };
    vm.runInContext(fs.readFileSync(path.join(dir, 'lang', code + '.js'), 'utf8'), vm.createContext({ window: w }));
    return got;
  };
  const ref = load('en').dict[0][1];
  const refKeys = Object.keys(ref);
  assert.ok(refKeys.length > 300);
  const ph = (x) => (x.match(/\{\d\}/g) || []).sort().join();
  for (const code of LANGUAGES.filter((c) => c !== 'ru')) {
    assert.ok(fs.existsSync(path.join(dir, 'lang', code + '.js')), 'нет пакета ' + code);
    const got = load(code);
    if (!['en', 'kk'].includes(code)) {
      assert.strictEqual(got.add[0][0], code);
      assert.strictEqual(got.add[0][1].length, n, code);
      assert.ok(got.add[0][1].every((x) => typeof x === 'string' && x.length));
    }
    assert.strictEqual(got.dict[0][0], code);
    const d = got.dict[0][1];
    const nonCyr = ['en', 'uz', 'az', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'pl', 'cs', 'nl', 'id', 'vi', 'zh', 'ja', 'ko'];
    if (nonCyr.includes(code)) {
      if (got.add[0]) {
        for (const s of got.add[0][1]) assert.ok(!/[А-Яа-яЁё]/.test(s), `${code}: кириллица в add: ${s}`);
      }
      for (const [k, v] of Object.entries(d)) {
        assert.ok(!/[А-Яа-яЁё]/.test(v), `${code}: кириллица в dict[${k}]: ${v}`);
      }
    }
    for (const k of refKeys) {
      assert.ok(typeof d[k] === 'string' && d[k].length, `${code}: нет перевода «${k}»`);
      assert.strictEqual(ph(d[k]), ph(k), `${code}: подстановки в «${k}»`);
    }
  }
  // шаблоны и вложенный перевод работают (en, de, kk)
  for (const [code, checkPhrases] of [
    ['de', [
      ['Импорт 2 из 5…', 'Importiere 2 von 5…'],
      ['Не удалось связаться с ИИ: нет сети', 'Keine Verbindung zu KI: kein Netzwerk'],
      ['Моды', 'Mods'],
      ['Сохранить и надеть', 'Speichern & anlegen'],
      ['Демонстрация экрана запущена (4K · 60 FPS)', 'Bildschirmfreigabe gestartet (4K · 60 FPS)'],
    ]],
    ['en', [
      ['Сохранить и надеть', 'Save & equip'],
      ['Уведомления Windows', 'Windows notifications'],
      ['Демонстрация экрана запущена (4K · 60 FPS)', 'Screen sharing started (4K · 60 FPS)'],
      ['Входящий видеозвонок — AlexeyCraft', 'Incoming video call — AlexeyCraft'],
      ['Сборка доставлена: AlexeyCraft', 'Modpack delivered: AlexeyCraft'],
      ['добавлен 16.11.2026', 'added 16.11.2026'],
    ]],
    ['kk', [
      ['Сохранить и надеть', 'Сақтау және кию'],
      ['Демонстрация экрана запущена (4K · 60 FPS)', 'Экран көрсету қосылды (4K · 60 FPS)'],
    ]],
  ]) {
    const ctx = { window: {} }; ctx.self = ctx.window; vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(dir, 'i18n.js'), 'utf8'), ctx);
    vm.runInContext(fs.readFileSync(path.join(dir, 'lang', code + '.js'), 'utf8'), ctx);
    ctx.window.I18N.set(code);
    for (const [src, exp] of checkPhrases) {
      assert.strictEqual(ctx.window.I18N.tr(src), exp, `${code}: ${src}`);
    }
    if (code !== 'kk') {
      const uiSrc = ['extras.js', 'calls.js', 'app.js'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
      const re = /'([^'\\\n]{0,260})'|"([^"\\\n]{0,260})"/g;
      let m;
      while ((m = re.exec(uiSrc))) {
        const str = m[1] ?? m[2] ?? '';
        if (!/[А-Яа-яЁё]/.test(str) || ['Русский'].includes(str) || str.includes('${')) continue;
        // пропускаем технические префиксы шаблонов, собираемых в рантайме (тестируются отдельно выше)
        if (/^(Последний запуск: |добавлен |от |Не удалось включить камеру: )/.test(str) || str.startsWith(" : ''})")) continue;
        assert.ok(!/[А-Яа-яЁё]/.test(ctx.window.I18N.tr(str)), `${code}: непереведённая строка в app.js: ${str}`);
      }
    }
  }
});

test('mods.optimize: ставит набор, пропускает уже имеющиеся, пробует запасной вариант', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const asked = [];
  const provider = {
    async resolveFile({ id }) {
      asked.push(id);
      if (id === 'sodium') return null; // нет версии -> берём embeddium
      if (id === 'modernfix') throw new Error('нет сети');
      return { fileName: id + '-1.jar', url: 'https://x/' + id, deps: [] };
    },
    async getProject(id) { return { title: id }; },
  };
  const deps = { providerFor: () => provider, download: async (u, dest) => fs.writeFileSync(dest, 'jar') };

  const inst = store.createInstance({ name: 'Opt', mcVersion: '1.20.1', loader: 'neoforge' });
  const dir = path.join(P.instanceDir(inst.id), 'minecraft', 'mods');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'FerriteCore-6.0.jar'), 'x'); // добавлен вручную
  const res = await mods.optimize(inst.id, () => {}, deps);
  const by = Object.fromEntries(res.map((r) => [r.title, r.status]));
  assert.strictEqual(by['FerriteCore (память)'], 'already');
  assert.strictEqual(by['Sodium (графика)'], 'installed');
  assert.ok(fs.existsSync(path.join(dir, 'embeddium-1.jar')) && !fs.existsSync(path.join(dir, 'sodium-1.jar')));
  assert.strictEqual(by['ModernFix'], 'error');
  assert.ok(asked.indexOf('sodium') < asked.indexOf('embeddium'));
  // повторный запуск ничего не дублирует
  const again = await mods.optimize(inst.id, () => {}, deps);
  assert.strictEqual(again.find((r) => r.title === 'Entity Culling').status, 'already');

  // Vanilla: моды пропускаются, память всё равно подбирается
  const vanilla = store.createInstance({ name: 'V', mcVersion: '1.20.1', loader: 'vanilla', memoryMb: 1024 });
  const vr = await mods.optimize(vanilla.id, () => {}, deps);
  assert.deepStrictEqual(vr.map((r) => r.status), ['memory', 'skipped']);
  assert.ok(store.getInstance(vanilla.id).memoryMb >= 2048);
});

test('mods.optimize: учитывает версию игры (старые и очень новые) и подбирает память', async () => {
  useHome();
  const store = lib('store');
  const mods = lib('mods');
  assert.deepStrictEqual([mods.parseMc('1.20.1'), mods.parseMc('26.3'), mods.parseMc('24w14a'), mods.parseMc('1.21')], [[1, 20, 1], [999, 0, 0], [999, 0, 0], [1, 21, 0]]);
  const GB = 1024 ** 3;
  assert.deepStrictEqual([4, 8, 16, 64, 1].map((g) => mods.recommendedMemoryMb(g * GB)), [2048, 4096, 8192, 8192, 2048]);

  const asked = [];
  const provider = { async resolveFile({ id }) { asked.push(id); return { fileName: id + '.jar', url: 'u', deps: [] }; }, async getProject(id) { return { title: id }; } };
  const deps = { providerFor: () => provider, download: async (u, d) => fs.writeFileSync(d, 'x') };

  const old = store.createInstance({ name: 'Old', mcVersion: '1.16.5', loader: 'fabric', memoryMb: 4096 });
  const r1 = await mods.optimize(old.id, () => {}, deps);
  assert.ok(asked.includes('phosphor') && asked.includes('lazydfu'), 'для старой версии есть Phosphor и LazyDFU');
  assert.ok(!asked.includes('starlight'), 'Starlight не нужен, если поставился Phosphor');
  assert.strictEqual(r1[0].status, 'memory');

  asked.length = 0;
  const fresh = store.createInstance({ name: 'New', mcVersion: '26.3', loader: 'fabric', memoryMb: 4096 });
  await mods.optimize(fresh.id, () => {}, deps);
  assert.ok(asked.includes('sodium') && !asked.includes('phosphor') && !asked.includes('lazydfu'));

  // память: достаточная не трогается, слишком маленькая и слишком большая — исправляются
  const ok = mods.optimizeMemory({ id: old.id, memoryMb: 4096 }, 16 * GB);
  assert.strictEqual(ok.changed, false);
  const low = mods.optimizeMemory({ id: old.id, memoryMb: 1024 }, 16 * GB);
  assert.deepStrictEqual([low.changed, low.to], [true, 8192]);
  const huge = mods.optimizeMemory({ id: old.id, memoryMb: 14000 }, 16 * GB);
  assert.strictEqual(huge.changed, true);
});

test('импорт из других лаунчеров: поиск, определение версии/загрузчика, копирование без мусора', async () => {
  useHome();
  const home = tmp();
  const oldHome = process.env.HOME, oldAD = process.env.APPDATA, oldUP = process.env.USERPROFILE;
  process.env.HOME = home; process.env.USERPROFILE = home;
  process.env.APPDATA = path.join(home, 'AppData', 'Roaming');
  const W = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
  const AD = process.env.APPDATA;
  try {
    const imp = lib('importers');
    const store = lib('store');
    const P = lib('paths');
    // Prism: сборка в своей папке, игра в .minecraft
    const pr = path.join(AD, 'PrismLauncher', 'instances', 'Fab');
    W(path.join(pr, 'instance.cfg'), 'InstanceType=OneSix\nname=Фабрик Призм\n');
    W(path.join(pr, 'mmc-pack.json'), JSON.stringify({ components: [{ uid: 'net.minecraft', version: '1.20.1' }, { uid: 'net.fabricmc.fabric-loader', version: '0.15.11' }] }));
    W(path.join(pr, '.minecraft', 'mods', 'a.jar'), 'x');
    W(path.join(pr, '.minecraft', 'saves', 'Мир', 'level.dat'), 'lvl');
    W(path.join(pr, '.minecraft', 'config', 'c.toml'), 'k=v');
    W(path.join(pr, '.minecraft', 'logs', 'latest.log'), 'log');
    W(path.join(pr, '.minecraft', 'options.txt'), 'fov:1');
    W(path.join(pr, '.minecraft', 'crash.log'), 'x');
    // CurseForge
    const cf = path.join(home, 'curseforge', 'minecraft', 'Instances', 'All the Mods');
    W(path.join(cf, 'minecraftinstance.json'), JSON.stringify({ name: 'ATM', gameVersion: '1.20.1', baseModLoader: { name: 'fabric-0.15.7-1.20.1' } }));
    W(path.join(cf, 'mods', 'x.jar'), 'x');
    const cf2 = path.join(home, 'curseforge', 'minecraft', 'Instances', 'Forgey');
    W(path.join(cf2, 'minecraftinstance.json'), JSON.stringify({ name: 'Forgey', gameVersion: '1.20.1', baseModLoader: { name: 'forge-47.2.0' } }));
    // ATLauncher
    W(path.join(AD, 'ATLauncher', 'instances', 'Neo', 'instance.json'), JSON.stringify({ id: '1.21.1', launcher: { name: 'Нео', loaderVersion: { type: 'NeoForge', version: '21.1.65' } } }));
    // Modrinth App (profile.json) без версии — подсказка по модам
    const mr = path.join(AD, 'ModrinthApp', 'profiles', 'Quilty');
    W(path.join(mr, 'profile.json'), JSON.stringify({ metadata: { name: 'Quilty' } }));
    W(path.join(mr, 'mods', 'q.jar'), makeZip([{ name: 'fabric.mod.json', data: Buffer.from(JSON.stringify({ depends: { minecraft: '~1.19.2' } })) }]));
    // Modrinth App (современный SQLite app.db с WAL, в т.ч. ванильный снапшот без модов)
    let sqlite;
    try { sqlite = require('node:sqlite'); } catch {}
    if (sqlite) {
      const mrRoot = path.join(AD, 'ModrinthApp');
      const dbFile = path.join(mrRoot, 'app.db');
      const db = new sqlite.DatabaseSync(dbFile);
      db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;');
      db.exec('CREATE TABLE instances (id TEXT PRIMARY KEY, path TEXT NOT NULL, applied_content_set_id TEXT, name TEXT NOT NULL)');
      db.exec('CREATE TABLE instance_content_sets (id TEXT PRIMARY KEY, instance_id TEXT NOT NULL, game_version TEXT NOT NULL, loader TEXT NOT NULL, loader_version TEXT)');
      db.prepare('INSERT INTO instances VALUES (?, ?, ?, ?)').run('i1', 'SnapPack', 'cs1', 'Ванила Снапшот');
      db.prepare('INSERT INTO instance_content_sets VALUES (?, ?, ?, ?, ?)').run('cs1', 'i1', '26.4-snapshot-2', 'vanilla', null);
      db.prepare('INSERT INTO instances VALUES (?, ?, ?, ?)').run('i2', 'ModdedDb', 'cs2', 'Основная');
      db.prepare('INSERT INTO instance_content_sets VALUES (?, ?, ?, ?, ?)').run('cs2', 'i2', '1.21.11', 'fabric', '0.19.3');
      db.close();
      W(path.join(mrRoot, 'profiles', 'SnapPack', 'options.txt'), 'version:5120\n');
      W(path.join(mrRoot, 'profiles', 'ModdedDb', 'options.txt'), 'version:4671\n');
    }
    // официальный лаунчер
    W(path.join(AD, '.minecraft', 'launcher_profiles.json'), '{}');
    fs.mkdirSync(path.join(AD, '.minecraft', 'versions', '1.20.4'), { recursive: true });
    fs.mkdirSync(path.join(AD, '.minecraft', 'versions', '1.8.9'), { recursive: true });
    fs.mkdirSync(path.join(AD, '.minecraft', 'versions', '1.20.4-forge-49.0.1'), { recursive: true });
    fs.mkdirSync(path.join(AD, '.minecraft', 'versions', '26.2'), { recursive: true });
    W(path.join(AD, '.minecraft', 'saves', 'W', 'level.dat'), 'x');
    W(path.join(AD, '.minecraft', 'libraries', 'big.jar'), 'x');

    const res = imp.scan();
    const by = Object.fromEntries(res.map((s) => [s.id, s.found]));
    assert.deepStrictEqual(pick(by.prism[0]), { name: 'Фабрик Призм', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.15.11' });
    assert.strictEqual(by.prism[0].stats.mods, 1);
    const cfs = Object.fromEntries(by.curseforge.map((x) => [x.name, pick(x)]));
    assert.deepStrictEqual(cfs.ATM, { name: 'ATM', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.15.7' });
    assert.deepStrictEqual(cfs.Forgey, { name: 'Forgey', mcVersion: '1.20.1', loader: 'forge', loaderVersion: '47.2.0' });
    assert.deepStrictEqual(pick(by.atlauncher[0]), { name: 'Нео', mcVersion: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.65' });
    const mrs = Object.fromEntries(by.modrinth.map((x) => [x.name, pick(x)]));
    assert.deepStrictEqual(mrs.Quilty, { name: 'Quilty', mcVersion: '1.19.2', loader: 'fabric', loaderVersion: null });
    if (sqlite) {
      assert.deepStrictEqual(mrs['Ванила Снапшот'], { name: 'Ванила Снапшот', mcVersion: '26.4-snapshot-2', loader: 'vanilla', loaderVersion: null });
      assert.deepStrictEqual(mrs['Основная'], { name: 'Основная', mcVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.19.3' });
    }
    assert.deepStrictEqual(pick(by.official[0]), { name: 'Minecraft (.minecraft)', mcVersion: '26.2', loader: 'vanilla', loaderVersion: null });

    // Официальный лаунчер / TLauncher: предзагруженный 26.3/26.3.json без jar не должен перебивать реальную сборку 1.21.11
    const mcWith263 = tmp();
    W(path.join(mcWith263, 'launcher_profiles.json'), JSON.stringify({ profiles: { rel: { lastVersionId: 'latest-release' } } }));
    W(path.join(mcWith263, 'versions', '26.3', '26.3.json'), JSON.stringify({ id: '26.3' }));
    W(path.join(mcWith263, 'versions', '26.4-snapshot-2', '26.4-snapshot-2.json'), JSON.stringify({ id: '26.4-snapshot-2' }));
    assert.strictEqual(imp.detect(mcWith263).mcVersion, '26.3', 'если в .minecraft только пустые манифесты — берётся релиз, а не снапшот');
    W(path.join(mcWith263, 'versions', '1.21.11', '1.21.11.jar'), 'jar');
    assert.strictEqual(imp.detect(mcWith263).mcVersion, '1.21.11', 'версия с реальным .jar побеждает пустую 26.3');
    W(path.join(mcWith263, 'versions', '26.3', '26.3.jar'), 'jar');
    W(path.join(mcWith263, 'mods', 'sodium-fabric-0.8.12+mc1.21.11.jar'), makeZip([{ name: 'fabric.mod.json', data: Buffer.from(JSON.stringify({ depends: { minecraft: '>=1.21.11 <26.1' } })) }]));
    W(path.join(mcWith263, '.fabric', 'remappedJars', 'minecraft-1.21.11-0.19.3', 'client.jar'), 'x');
    const detMods = imp.detect(mcWith263);
    assert.deepStrictEqual(pick(detMods), { name: 'Minecraft (.minecraft)', mcVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.19.3' });

    // импорт: копируются моды/миры/конфиги/настройки, журналы — нет
    const progress = [];
    const out = await imp.importInstance(pr, { name: 'Перенос' }, (p) => progress.push(p.phase));
    const gd = P.gameDir(out.instance.id);
    assert.ok(fs.existsSync(path.join(gd, 'mods', 'a.jar')) && fs.existsSync(path.join(gd, 'saves', 'Мир', 'level.dat')) && fs.existsSync(path.join(gd, 'config', 'c.toml')) && fs.existsSync(path.join(gd, 'options.txt')));
    assert.ok(!fs.existsSync(path.join(gd, 'logs')) && !fs.existsSync(path.join(gd, 'crash.log')));
    assert.deepStrictEqual([out.instance.name, out.instance.loader, out.instance.loaderVersion, out.instance.mcVersion], ['Перенос', 'fabric', '0.15.11', '1.20.1']);
    assert.ok(progress.length > 0);
    // повторный поиск отмечает уже импортированную сборку, чтобы не плодить дубликаты
    const again = imp.scan().find((x) => x.id === 'prism').found[0];
    assert.strictEqual(again.imported, true);
    assert.strictEqual(imp.scan().find((x) => x.id === 'atlauncher').found[0].imported, false);
    // официальный: без libraries/versions
    const o = await imp.importInstance(path.join(AD, '.minecraft'), {});
    const og = P.gameDir(o.instance.id);
    assert.ok(fs.existsSync(path.join(og, 'saves', 'W')) && !fs.existsSync(path.join(og, 'libraries')) && !fs.existsSync(path.join(og, 'versions')));

    // произвольный путь, не найденный сканированием и не выбранный в диалоге, — запрещён
    const other = tmp();
    W(path.join(other, 'saves', 'x', 'level.dat'), 'x');
    await assert.rejects(imp.importInstance(other, { mcVersion: '1.20.1' }), /выберите/);
    const ins = imp.inspect(other);
    assert.strictEqual(ins.kind, 'folder');
    await assert.rejects(imp.importInstance(other, {}), /версию/); // версия неизвестна — нужно указать
    const ok = await imp.importInstance(other, { mcVersion: '1.20.1' });
    assert.strictEqual(ok.instance.loader, 'vanilla');
    assert.throws(() => imp.inspect(tmp()), /не найдено/);
    assert.strictEqual(store.listInstances().length, 3);
  } finally {
    process.env.HOME = oldHome; process.env.USERPROFILE = oldUP;
    if (oldAD === undefined) delete process.env.APPDATA; else process.env.APPDATA = oldAD;
  }
  function pick(x) { return { name: x.name, mcVersion: x.mcVersion, loader: x.loader, loaderVersion: x.loaderVersion }; }
});

test('производительность: настройки Java и окна проверяются, флаги G1 корректны', () => {
  useHome();
  const store = lib('store');
  const core = lib('launchcore');
  let s = store.getPublicSettings();
  assert.deepStrictEqual([s.javaTuning, s.onLaunch], [true, 'keep']);
  s = store.setSettings({ javaTuning: false, onLaunch: 'minimize' });
  assert.deepStrictEqual([s.javaTuning, s.onLaunch], [false, 'minimize']);
  s = store.setSettings({ javaTuning: 'yes', onLaunch: 'explode' });
  assert.deepStrictEqual([s.javaTuning, s.onLaunch], [false, 'minimize'], 'мусорные значения игнорируются');
  assert.ok(core.TUNED_JVM.includes('-XX:+UseG1GC'));
  // флаг G1NewSizePercent требует UnlockExperimentalVMOptions раньше себя
  assert.ok(core.TUNED_JVM.indexOf('-XX:+UnlockExperimentalVMOptions') < core.TUNED_JVM.indexOf('-XX:G1NewSizePercent=30'));
  assert.ok(core.TUNED_JVM.every((f) => /^-XX:[+-]?[A-Za-z0-9]+(=[0-9A-Za-z]+)?$/.test(f)));
});

test('mods.identify: файлы без источника узнаются по SHA-1 на Modrinth', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'Imp', mcVersion: '1.20.1', loader: 'fabric' });
  const dir = path.join(P.gameDir(inst.id), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sodium-fabric-0.5.jar'), 'SODIUM');
  fs.writeFileSync(path.join(dir, 'my-own.jar'), 'MINE');
  fs.writeFileSync(path.join(dir, 'lithium.jar.disabled'), 'LITH');
  const sha = (t) => crypto.createHash('sha1').update(t).digest('hex');
  let asked = 0;
  const mr = {
    async byHashes(h) { asked++; const all = { [sha('SODIUM')]: { id: 'v1', project_id: 'AANobbMI', version_number: '0.5.8' }, [sha('LITH')]: { id: 'v2', project_id: 'gvQqBUqZ', version_number: '0.11' } }; return Object.fromEntries(h.filter((x) => all[x]).map((x) => [x, all[x]])); },
    async projectsByIds(ids) { return ids.map((id) => ({ id, title: id === 'AANobbMI' ? 'Sodium' : 'Lithium', icon_url: id === 'AANobbMI' ? 'https://cdn.modrinth.com/s.png' : null })); },
  };
  const deps = { providerFor: () => mr };
  assert.ok(mods.list(inst.id).every((m) => !m.source));
  const r = await mods.identify(inst.id, 'mod', deps);
  assert.deepStrictEqual(r, { identified: 2, unknown: 1, icons: 0 });
  const by = Object.fromEntries(mods.list(inst.id).map((m) => [m.fileName, m]));
  assert.deepStrictEqual([by['sodium-fabric-0.5.jar'].source, by['sodium-fabric-0.5.jar'].title, by['sodium-fabric-0.5.jar'].version], ['modrinth', 'Sodium', '0.5.8']);
  assert.strictEqual(by['lithium.jar'].title, 'Lithium', 'выключенный мод тоже распознаётся');
  assert.strictEqual(by['sodium-fabric-0.5.jar'].icon, 'https://cdn.modrinth.com/s.png');
  assert.strictEqual(by['lithium.jar'].icon, null);
  assert.strictEqual(by['my-own.jar'].source, null);
  // повторно не спрашиваем про уже проверенные файлы
  const r2 = await mods.identify(inst.id, 'mod', deps);
  assert.deepStrictEqual([r2.identified, asked], [0, 1]);
  // «my-own.jar» запомнен как отсутствующий на Modrinth — после перезапуска хэш не считается и сеть не нужна
  assert.ok(Object.keys(JSON.parse(fs.readFileSync(path.join(P.instanceDir(inst.id), 'identify-miss.json'), 'utf8')))[0].startsWith('mod/my-own.jar|'));
});

test('mods: иконки для старых записей подтягиваются, чужие адреса не отдаются', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'Ic', mcVersion: '1.20.1', loader: 'fabric' });
  const dir = path.join(P.gameDir(inst.id), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['a.jar', 'b.jar', 'c.jar']) fs.writeFileSync(path.join(dir, f), f);
  fs.writeFileSync(path.join(P.instanceDir(inst.id), 'mods.json'), JSON.stringify({
    'a.jar': { source: 'modrinth', id: 'A', title: 'A' },
    'b.jar': { source: 'curseforge', id: '7', title: 'B' },
    'c.jar': { source: 'modrinth', id: 'C', title: 'C', icon: 'javascript:alert(1)' },
  }));
  const deps = { providerFor: (s) => s === 'modrinth'
    ? { async byHashes() { return {}; }, async projectsByIds(ids) { return ids.map((id) => ({ id, icon_url: 'https://cdn.modrinth.com/' + id + '.png' })); } }
    : { async getProject() { return { title: 'B', icon: 'https://media.forgecdn.net/b.png' }; } } };
  assert.deepStrictEqual(mods.list(inst.id).map((m) => m.iconKnown), [false, false, true]);
  assert.strictEqual(await mods.fillIcons(inst.id, 'mod', deps), 2);
  assert.strictEqual(await mods.fillIcons(inst.id, 'mod', deps), 0, 'второй раз ничего не запрашивает');
  const by = Object.fromEntries(mods.list(inst.id).map((m) => [m.fileName, m.icon]));
  assert.deepStrictEqual(by, { 'a.jar': 'https://cdn.modrinth.com/A.png', 'b.jar': 'https://media.forgecdn.net/b.png', 'c.jar': null });
});

test('импорт: версия игры угадывается голосованием по модам, а не по первому файлу', () => {
  const imp = lib('importers');
  const d = tmp();
  fs.mkdirSync(path.join(d, 'mods'));
  const names = ['animatica-0.6.1+1.21.5.jar', 'bbe-fabric-1.3.4+mc1.21.11.jar', 'continuity-3.0.1-beta.1+1.21.11.jar', 'CrashAssistant-fabric-1.21.5-1.21.11-1.11.9.jar',
    'debugify-1.21.11+1.1.jar', 'mixintrace-1.1.1+1.17.jar', 'sodium-fabric-0.8.12+mc1.21.11.jar', 'optigui-2.3.0-beta.10+1.21.9.jar', 'xaeroworldmap-fabric-1.21.11-1.47.0.jar.disabled'];
  for (const n of names) fs.writeFileSync(path.join(d, 'mods', n), 'x');
  assert.strictEqual(imp.guessFromMods(d).mcVersion, '1.21.11');

  // Реальный случай: неэкранированный перенос в fabric.mod.json, диапазоны >=1.21.11 <26.1 и моды со «своими» версиями 1.16.4 / 26.3.0
  const d2 = tmp();
  fs.mkdirSync(path.join(d2, 'mods'));
  const fabBuf = (dep) => Buffer.from('{"description":"line1\nline2","depends":{"minecraft":' + JSON.stringify(dep) + '}}');
  fs.writeFileSync(path.join(d2, 'mods', 'fabrishot-1.16.4.jar'), makeZip([{ name: 'fabric.mod.json', data: fabBuf('>=1.21.11') }]));
  fs.writeFileSync(path.join(d2, 'mods', 'cwb-fabric-3.0.0.jar'), makeZip([{ name: 'fabric.mod.json', data: fabBuf('>=1.21.11 <26.1') }]));
  fs.writeFileSync(path.join(d2, 'mods', 'modmenu-17.0.0.jar'), makeZip([{ name: 'fabric.mod.json', data: fabBuf('>=1.21.11 <26') }]));
  fs.writeFileSync(path.join(d2, 'mods', 'Essential_1-5-0-1_fabric_1-21-11.jar'), 'x');
  fs.writeFileSync(path.join(d2, 'mods', 'xaerominimap-fabric-1.21.11-26.3.0.jar'), 'x');
  fs.writeFileSync(path.join(d2, 'mods', 'fake-mc26.3.jar'), 'x');
  const g2 = imp.guessFromMods(d2);
  assert.deepStrictEqual(g2, { loader: 'fabric', mcVersion: '1.21.11' });
});

test('ИИ-помощник: ключ обязателен и скрыт, запрос в Gemini, контекст сборки без токенов, понятные ошибки', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const ai = lib('ai');
  await assert.rejects(ai.chat([{ role: 'user', text: 'привет' }], {}, {}), /ключ Google Gemini/);
  store.setSettings({ geminiKey: '  AIzaSECRET  ', aiModel: 'bad model!' });
  const pub = store.getPublicSettings();
  assert.ok(pub.hasGeminiKey && pub.aiModel === '');
  assert.ok(!JSON.stringify(pub).includes('AIzaSECRET'), 'ключ не уходит в интерфейс');
  assert.strictEqual(store.getSecrets().geminiKey, 'AIzaSECRET');

  const inst = store.createInstance({ name: 'Краш', mcVersion: '1.21.1', loader: 'fabric' });
  const gd = P.gameDir(inst.id);
  fs.mkdirSync(path.join(gd, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(gd, 'crash-reports'), { recursive: true });
  fs.writeFileSync(path.join(gd, 'logs', 'latest.log'), 'start\ntoken eyJabcdefghijklmnop.eyJabcdefghijklmnop.abcdefghijklmnop\nCaused by: Mixin apply failed sodium\n');
  fs.writeFileSync(path.join(gd, 'crash-reports', 'crash-1.txt'), '---- Minecraft Crash Report ----\nDescription: Mixin');
  fs.mkdirSync(path.join(gd, 'mods'), { recursive: true });
  fs.writeFileSync(path.join(gd, 'mods', 'sodium.jar'), 'x');

  let sent;
  const deps = { postJson: async (url, body, headers) => { sent = { url, body, headers }; return { candidates: [{ content: { parts: [{ text: 'Ответ' }] } }] }; } };
  const r = await ai.chat([{ role: 'user', text: 'вылетает' }, { role: 'assistant', text: 'уточни' }, { role: 'user', text: 'вот' }], { instId: inst.id, withLogs: true }, deps);
  assert.strictEqual(r.text, 'Ответ');
  assert.ok(sent.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent'));
  assert.strictEqual(sent.headers['x-goog-api-key'], 'AIzaSECRET');
  assert.ok(!sent.url.includes('AIza'), 'ключ не в адресе');
  assert.deepStrictEqual(sent.body.contents.map((c) => c.role), ['user', 'model', 'user']);
  const sys = sent.body.systemInstruction.parts[0].text;
  assert.ok(sys.includes('Minecraft 1.21.1') && sys.includes('sodium.jar') && sys.includes('Mixin apply failed') && sys.includes('Crash Report'));
  assert.ok(!sys.includes('eyJabcdefghijklmnop'), 'токены из журнала вырезаны');
  assert.ok(
    sys.includes('1. Be friendly')
      && sys.includes('3. Always clarify the Minecraft version')
      && sys.includes('4. Explain what each mod does in 1-2 simple sentences')
      && sys.includes('5. If two suggested mods conflict with each other')
      && sys.includes('1. MODPACK & FILE MANAGEMENT')
      && sys.includes('2. P2P MULTIPLAYER & OFFLINE SUPPORT')
      && sys.includes('3. SOCIAL, CHAT, & VOICE CALLS')
      && sys.includes('4. TONE & STYLE')
  );

  // без журнала — только сведения о сборке
  await ai.chat([{ role: 'user', text: 'моды?' }], { instId: inst.id }, deps);
  assert.ok(!sent.body.systemInstruction.parts[0].text.includes('latest.log'));

  const err = (status, message) => Object.assign(new Error('x'), { status, json: { error: { message } } });
  assert.match(ai.friendly(err(400, 'API key not valid. Please pass a valid API key.')).message, /не подходит/);
  assert.match(ai.friendly(err(429, 'quota')).message, /лимит/);
  assert.match(ai.friendly(err(403, 'User location is not supported')).message, /стране/);
  await assert.rejects(ai.chat([{ role: 'user', text: 'q' }], {}, { postJson: async () => { throw err(429, 'quota'); } }), /лимит/);
  await assert.rejects(ai.chat([{ role: 'assistant', text: 'q' }], {}, deps), /вопрос/);

  const models = await ai.listModels('gemini', { getJson: async () => ({ models: [
    { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-4-carbon', displayName: 'Gemini 4 Carbon', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-flash-latest', displayName: 'Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-4-argon', displayName: 'Gemini 4 Argon', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-pro-image-preview', supportedGenerationMethods: ['generateContent'] },
  ] }) });
  assert.deepStrictEqual(models.map((m) => m.id), ['gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-flash-latest', 'gemini-2.5-flash']);
  store.setSettings({ aiModel: 'gemini-4-hydrogen' });
  assert.strictEqual(store.getPublicSettings().aiModel, 'gemini-4-hydrogen');
  store.setSettings({ aiModel: 'gemini-4-carbon' });
  assert.strictEqual(store.getPublicSettings().aiModel, 'gemini-4-carbon');

  // авто-откат на резервную модель при ошибке выбранной без сброса настройки, слияние подряд user-сообщений и фильтр thought-частей
  store.setSettings({ aiModel: 'gemini-4-carbon' });
  const tried = [];
  let sentBody = null;
  const r2 = await ai.chat(
    [{ role: 'user', text: 'вопрос 1' }, { role: 'user', text: 'вопрос 2' }],
    {},
    {
      postJson: async (url, body) => {
        tried.push(url);
        if (url.includes('gemini-4-carbon')) { const e = new Error('HTTP 429'); e.status = 429; throw e; }
        sentBody = body;
        return { candidates: [{ content: { parts: [{ text: 'скрытые мысли', thought: true }, { text: 'Ответ по делу' }] } }] };
      },
    }
  );
  assert.strictEqual(tried.length, 2);
  assert.ok(tried[0].includes('gemini-4-carbon') && tried[1].includes('gemini-4-hydrogen'));
  assert.deepStrictEqual(sentBody.contents.map((c) => c.role), ['user']);
  assert.ok(sentBody.contents[0].parts[0].text.includes('вопрос 1') && sentBody.contents[0].parts[0].text.includes('вопрос 2'));
  assert.strictEqual(r2.text, 'Ответ по делу');
  assert.strictEqual(r2.model, 'gemini-4-hydrogen');
  assert.strictEqual(store.getPublicSettings().aiModel, 'gemini-4-carbon');

  // разбор блока действий из ```json [...]``` и висячих запятых
  const acts = lib('ai-actions');
  const ex = acts.extract('Текст\n```json\n[{"action":"optimize","instance":"Краш",},]\n```');
  assert.strictEqual(ex.text, 'Текст');
  assert.deepStrictEqual(ex.actions, [{ action: 'optimize', instance: 'Краш' }]);

  store.setSettings({ geminiKey: '' });
  assert.strictEqual(store.getPublicSettings().hasGeminiKey, false);
});

test('ИИ-помощник: любые провайдеры — OpenAI-совместимые, Claude, Ollama без ключа, свой адрес', async () => {
  useHome();
  const store = lib('store');
  const ai = lib('ai');
  assert.ok(ai.providers().length >= 8 && ai.providers().every((p) => !('key' in p)));
  // OpenRouter: свой ключ, модель не выбрана — берётся бесплатная
  store.setSettings({ aiProvider: 'openrouter', aiKey: { provider: 'openrouter', key: 'sk-or-1' } });
  let pub = store.getPublicSettings();
  assert.deepStrictEqual([pub.aiProvider, pub.aiKeysSet], ['openrouter', ['openrouter']]);
  assert.ok(!JSON.stringify(pub).includes('sk-or-1'));
  let sent;
  const deps = {
    getJson: async (url) => ({ data: [{ id: 'openai/gpt-x' }, { id: 'meta-llama/llama-3-8b:free' }, { id: 'openai/text-embedding-3' }] }),
    postJson: async (url, body, headers) => { sent = { url, body, headers }; return { choices: [{ message: { content: '<think>хм</think>Привет!' } }] }; },
  };
  let r = await ai.chat([{ role: 'user', text: 'hi' }], {}, deps);
  assert.strictEqual(r.text, 'Привет!', 'размышления модели вырезаны');
  assert.strictEqual(sent.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.strictEqual(sent.body.model, 'meta-llama/llama-3-8b:free');
  assert.strictEqual(sent.headers.Authorization, 'Bearer sk-or-1');
  assert.strictEqual(sent.body.messages[0].role, 'system');
  // выбранная модель
  store.setSettings({ aiModel: 'openai/gpt-x' });
  await ai.chat([{ role: 'user', text: 'hi' }], {}, deps);
  assert.strictEqual(sent.body.model, 'openai/gpt-x');
  // Claude
  store.setSettings({ aiProvider: 'anthropic', aiKey: { provider: 'anthropic', key: 'sk-ant-9' }, aiModel: 'claude-haiku-x' });
  r = await ai.chat([{ role: 'user', text: 'hi' }], {}, { postJson: async (url, body, headers) => { sent = { url, body, headers }; return { content: [{ type: 'text', text: 'Claude тут' }] }; } });
  assert.strictEqual(r.text, 'Claude тут');
  assert.strictEqual(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.deepStrictEqual([sent.headers['x-api-key'], sent.headers['anthropic-version']], ['sk-ant-9', '2023-06-01']);
  assert.ok(sent.body.system && sent.body.messages[0].role === 'user');
  // Ollama — без ключа, локальный http
  store.setSettings({ aiProvider: 'ollama' });
  r = await ai.chat([{ role: 'user', text: 'hi' }], {}, { getJson: async () => ({ data: [{ id: 'llama3.2' }] }), postJson: async (url, body, headers) => { sent = { url, body, headers }; return { choices: [{ message: { content: 'локально' } }] }; } });
  assert.strictEqual(sent.url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.ok(!sent.headers.Authorization);
  const refused = Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  assert.match(ai.friendly(refused, { id: 'ollama', p: ai.PROVIDERS.ollama }).message, /Ollama не запущена/);
  // свой адрес: только https или этот компьютер
  store.setSettings({ aiProvider: 'custom', aiBaseUrl: 'http://evil.example.com/v1' });
  assert.strictEqual(store.getPublicSettings().aiBaseUrl, '');
  await assert.rejects(ai.chat([{ role: 'user', text: 'hi' }], {}, deps), /адрес/);
  store.setSettings({ aiBaseUrl: 'https://my.ai.example/v1/', aiModel: 'm1' });
  await ai.chat([{ role: 'user', text: 'hi' }], {}, deps);
  assert.strictEqual(sent.url, 'https://my.ai.example/v1/chat/completions');
  // ошибки
  const err = (status, message) => Object.assign(new Error('x'), { status, json: { error: { message } } });
  assert.match(ai.friendly(err(401, 'bad'), { p: ai.PROVIDERS.openai }).message, /Ключ OpenAI/);
  assert.match(ai.friendly(err(402, 'Insufficient credits'), { p: ai.PROVIDERS.openrouter }).message, /закончились деньги/);
  // http-клиент: http только к этому компьютеру
  const http = lib('http');
  await assert.rejects(http.request('http://example.com/x'), /https/);
});

test('плащи и гардероб: список плащей, надеть/снять, импорт скинов из официального лаунчера один раз', async () => {
  useHome();
  const skins = lib('skins');
  const store = lib('store');
  store.saveAccountRaw({ id: 'acc1', type: 'msa', name: 'Steve', uuid: 'u' });
  const png = tinyPng(64, 64);
  const reqs = [];
  const deps = {
    launchAuth: async () => ({ token: 'T' }),
    getJson: async () => ({ name: 'Steve', skins: [], capes: [
      { id: 'cape-1', state: 'ACTIVE', url: 'http://textures.minecraft.net/texture/c1', alias: 'Migrator' },
      { id: 'cape-2', state: 'INACTIVE', url: 'https://evil.example.com/c2', alias: 'Vanilla' },
      { id: '../bad', state: 'INACTIVE', url: 'https://textures.minecraft.net/x', alias: 'x' },
    ] }),
    request: async (url, o = {}) => { reqs.push([url, o.method || 'GET', o.body || null]); return { ok: true, status: 200, arrayBuffer: async () => png }; },
  };
  const cur = await skins.current(deps, { force: true });
  assert.deepStrictEqual(cur.capes.map((c) => [c.id, c.active, !!c.image]), [['cape-1', true, true], ['cape-2', false, false]], 'чужой адрес картинки не качается, плохой id отброшен');
  assert.strictEqual(cur.image, null);
  await skins.setCape('cape-2', deps);
  assert.deepStrictEqual(reqs.at(-1), ['https://api.minecraftservices.com/minecraft/profile/capes/active', 'PUT', JSON.stringify({ capeId: 'cape-2' })]);
  await skins.setCape(null, deps);
  assert.deepStrictEqual(reqs.at(-1).slice(0, 2), ['https://api.minecraftservices.com/minecraft/profile/capes/active', 'DELETE']);
  await assert.rejects(skins.setCape('../x', deps), /Некорректный/);

  // гардероб официального лаунчера
  const f = path.join(process.env.CUBIC_HOME, 'launcher_custom_skins.json');
  const b64 = 'data:image/png;base64,' + png.toString('base64');
  fs.writeFileSync(f, JSON.stringify({ version: 1, customSkins: {
    skin_1: { id: 'skin_1', name: 'Рыцарь', skinImage: b64, slim: 'False' },
    skin_2: { id: 'skin_2', skinImage: 'data:image/png;base64,' + tinyPng(64, 32).toString('base64'), slim: true },
    skin_3: { id: 'skin_3', skinImage: b64, slim: false },
    skin_4: { id: 'skin_4', skinImage: 'data:image/png;base64,' + tinyPng(128, 128).toString('base64') },
  } }));
  const src = [{ name: 'Minecraft Launcher', file: f }];
  const r1 = skins.importFromLaunchers(src);
  assert.strictEqual(r1.added, 2, 'дубликат и неверный размер пропущены');
  assert.deepStrictEqual(skins.list().map((x) => [x.name, x.variant]).sort(), [['Minecraft Launcher 1', 'slim'], ['Рыцарь', 'classic']]);
  assert.strictEqual(skins.importFromLaunchers(src).added, 0, 'повторно не добавляется');
  skins.remove(skins.list().find((x) => x.name === 'Рыцарь').id);
  assert.strictEqual(skins.importFromLaunchers(src).added, 0, 'удалённый не возвращается сам');
  assert.strictEqual(skins.importFromLaunchers([{ name: 'X', file: '/nope.json' }]).added, 0);
});

test('гардероб Modrinth App (SQLite с WAL) и папка Prism: скины подтягиваются, вариант определяется', () => {
  useHome();
  const skins = lib('skins');
  let sqlite;
  try { sqlite = require('node:sqlite'); } catch { return; } // старый Node — проверка чтения SQLite пропускается
  const dir = tmp();
  const dbFile = path.join(dir, 'app.db');
  const db = new sqlite.DatabaseSync(dbFile);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
  db.exec('CREATE TABLE custom_minecraft_skin_textures (texture_key TEXT NOT NULL PRIMARY KEY, texture BLOB NOT NULL)');
  db.exec("CREATE TABLE custom_minecraft_skins (minecraft_user_uuid TEXT NOT NULL, texture_key TEXT NOT NULL, variant TEXT NOT NULL, cape_id TEXT NOT NULL DEFAULT '', PRIMARY KEY (minecraft_user_uuid, texture_key, variant, cape_id)) WITHOUT ROWID");
  for (let i = 0; i < 20; i++) db.exec(`CREATE TABLE junk${i} (a INTEGER PRIMARY KEY, b TEXT); INSERT INTO junk${i} (b) VALUES ('${'x'.repeat(3000)}')`);
  // большая текстура: уходит на страницы переполнения
  const big = Buffer.concat([tinyPng(64, 64), Buffer.alloc(9000)]);
  db.prepare('INSERT INTO custom_minecraft_skin_textures VALUES (?, ?)').run('k1', big);
  db.prepare("INSERT INTO custom_minecraft_skins VALUES ('u', 'k1', 'SLIM', '')").run();
  db.prepare('INSERT INTO custom_minecraft_skin_textures VALUES (?, ?)').run('k2', tinyPng(64, 32));
  db.prepare("INSERT INTO custom_minecraft_skins VALUES ('u', 'k2', 'CLASSIC', '')").run();
  // копия базы с незакрытым журналом WAL — как у запущенного Modrinth App
  const copy = path.join(dir, 'copy.db');
  fs.copyFileSync(dbFile, copy);
  if (fs.existsSync(dbFile + '-wal')) fs.copyFileSync(dbFile + '-wal', copy + '-wal');
  db.close();
  const prism = path.join(dir, 'prism-skins');
  fs.mkdirSync(prism);
  fs.writeFileSync(path.join(prism, 'Мой.png'), tinyPng(64, 64, 9));
  fs.writeFileSync(path.join(prism, 'Мой.json'), JSON.stringify({ variant: 'slim' }));
  fs.writeFileSync(path.join(prism, 'не скин.png'), tinyPng(128, 128));
  const r = skins.importFromLaunchers([{ name: 'Modrinth App', kind: 'sqlite', file: copy }, { name: 'Prism Launcher', kind: 'folder', dir: prism }, { name: 'Нет такого', kind: 'sqlite', file: path.join(dir, 'none.db') }]);
  assert.strictEqual(r.added, 3);
  assert.deepStrictEqual(r.from, ['Modrinth App', 'Prism Launcher']);
  const byName = Object.fromEntries(skins.list().map((x) => [x.name, x.variant]));
  assert.strictEqual(byName['Modrinth App 1'], 'slim');
  assert.strictEqual(byName['Modrinth App 2'], 'classic');
  assert.strictEqual(byName['Мой'], 'slim');
  assert.strictEqual(skins.importFromLaunchers([{ name: 'Modrinth App', kind: 'sqlite', file: copy }]).added, 0, 'повторно не добавляются');
});

test('серверы: проверка адреса, опрос (SLP + SRV), список серверов сборки в servers.dat без дублей', async () => {
  useHome();
  const store = lib('store');
  const servers = lib('servers');
  const { EventEmitter } = require('events');
  assert.deepStrictEqual(servers.parseAddress('Play.Example.com:25570'), { host: 'play.example.com', port: 25570, explicitPort: true, address: 'play.example.com:25570' });
  assert.throws(() => servers.parseAddress('bad host!'));
  assert.throws(() => servers.parseAddress('a.com:70000'));
  // фальшивый сервер Minecraft: отвечает статусом по протоколу
  const status = { version: { name: '§aPaper 1.21.4', protocol: 769 }, players: { online: 42, max: 100 }, description: { text: '§6Привет', extra: [{ text: ' мир' }] }, favicon: 'data:image/png;base64,iVBORw0KGgo=' };
  let connectedTo = null;
  let sent = null;
  const deps = {
    resolveSrv: async (n) => { assert.strictEqual(n, '_minecraft._tcp.mc.test.net'); return [{ name: 'node1.test.net', port: 25599 }]; },
    connect: (port, host) => {
      connectedTo = [host, port];
      const sock = new EventEmitter();
      sock.write = (b) => {
        sent = b;
        const json = Buffer.from(JSON.stringify(status));
        const body = Buffer.concat([servers.varint(0), servers.varint(json.length), json]);
        const pkt = Buffer.concat([servers.varint(body.length), body]);
        setTimeout(() => { sock.emit('data', pkt.subarray(0, 5)); sock.emit('data', pkt.subarray(5)); }, 1);
      };
      sock.destroy = () => {};
      setTimeout(() => sock.emit('connect'), 1);
      return sock;
    },
  };
  const r = await servers.ping('mc.test.net', {}, deps);
  assert.deepStrictEqual(connectedTo, ['node1.test.net', 25599]);
  assert.ok(sent.includes(Buffer.from('mc.test.net')), 'в рукопожатии исходный адрес');
  assert.strictEqual(r.motd, 'Привет мир');
  assert.deepStrictEqual(r.players, { online: 42, max: 100 });
  assert.strictEqual(r.version, 'Paper 1.21.4');
  assert.ok(r.favicon.startsWith('data:image/png;base64,'));
  // недоступный сервер
  const deadDeps = { resolveSrv: async () => { throw new Error('no srv'); }, connect: () => { const s = new EventEmitter(); s.destroy = () => {}; setTimeout(() => s.emit('error', Object.assign(new Error('x'), { code: 'ECONNREFUSED' })), 1); return s; } };
  await assert.rejects(servers.ping('down.test', {}, deadDeps), /Сервер выключен/);
  // NBT: туда-обратно без потерь, с неизвестными полями
  const root = { name: '', value: [{ t: 9, name: 'servers', v: { type: 10, items: [[{ t: 8, name: 'name', v: 'Old' }, { t: 8, name: 'ip', v: 'old.net' }, { t: 1, name: 'acceptTextures', v: 1 }, { t: 4, name: 'big', v: 123n }, { t: 11, name: 'ints', v: [1, -2] }]] } }, { t: 3, name: 'other', v: 7 }] };
  const back = servers.readNbt(servers.writeNbt(root));
  assert.deepStrictEqual(back, root);
  // добавление в сборку
  const inst = store.createInstance({ name: 'Srv', mcVersion: '1.21.4', loader: 'vanilla' });
  const P = lib('paths');
  fs.mkdirSync(P.gameDir(inst.id), { recursive: true });
  fs.writeFileSync(path.join(P.gameDir(inst.id), 'servers.dat'), servers.writeNbt(root));
  assert.deepStrictEqual(servers.addToInstance(inst.id, { address: 'mc.hypixel.net', name: 'Hypixel', favicon: 'data:image/png;base64,AAAA' }), { added: true });
  assert.deepStrictEqual(servers.addToInstance(inst.id, { address: 'MC.HYPIXEL.NET:25565', name: 'Hypixel' }), { added: false });
  const list = servers.instanceServers(inst.id);
  assert.deepStrictEqual(list.map((x) => x.address), ['mc.hypixel.net', 'old.net']);
  const raw = servers.readNbt(fs.readFileSync(path.join(P.gameDir(inst.id), 'servers.dat')));
  assert.strictEqual(raw.value.find((x) => x.name === 'other').v, 7, 'чужие поля сохранены');
  // свои серверы
  servers.addCustom('my.server.org', '');
  assert.throws(() => servers.addCustom('my.server.org'), /уже есть/);
  assert.ok(servers.list().some((x) => x.custom && x.address === 'my.server.org'));
  assert.ok(servers.list().filter((x) => x.curated).length >= 10);
  servers.removeCustom('my.server.org');
  assert.ok(!servers.list().some((x) => x.custom));
});

test('серверы: проверка лицензии по началу входа, кэш опросов; язык установщика', async () => {
  useHome();
  const servers = lib('servers');
  const store = lib('store');
  const { EventEmitter } = require('events');
  // формат Login Start зависит от версии протокола
  const body = (proto) => { const b = servers.loginStart(proto, 'Shift1234'); const l = servers.readVarint(b, 0); return b.subarray(l.size); };
  assert.strictEqual(body(47).length, 1 + 1 + 9); // id + длина + имя
  assert.strictEqual(body(763).length, 1 + 1 + 9 + 1); // + флаг UUID
  assert.strictEqual(body(767).length, 1 + 1 + 9 + 16); // + UUID
  const fake = (firstId) => ({
    resolveSrv: async () => [],
    connect: () => {
      const sock = new EventEmitter();
      sock.write = () => setTimeout(() => sock.emit('data', Buffer.from([2, firstId, 0])), 1);
      sock.destroy = () => {};
      setTimeout(() => sock.emit('connect'), 1);
      return sock;
    },
  });
  assert.strictEqual(await servers.probeLicense('a.net', 767, {}, fake(0x01)), true);
  assert.strictEqual(await servers.probeLicense('a.net', 47, {}, fake(0x03)), false);
  assert.strictEqual(await servers.probeLicense('a.net', 47, {}, fake(0x02)), false);
  assert.strictEqual(await servers.probeLicense('a.net', 47, {}, fake(0x00)), null);
  // язык установщика (LCID Windows)
  assert.strictEqual(store.languageFromLcid('1049'), 'ru');
  assert.strictEqual(store.languageFromLcid(1033), 'en');
  assert.strictEqual(store.languageFromLcid(2057), 'en');
  assert.strictEqual(store.languageFromLcid(1087), 'kk');
  assert.strictEqual(store.languageFromLcid(2052), 'zh');
  assert.strictEqual(store.languageFromLcid(1046), 'pt');
  assert.strictEqual(store.languageFromLcid(1053), null);
  assert.ok(servers.CURATED.length >= 100);
});

test('темы: тёмно-зелёная по умолчанию, зелёная сохранена, своя тема проверяет цвета', () => {
  useHome();
  const store = lib('store');
  assert.strictEqual(store.getPublicSettings().theme, 'green');
  store.setSettings({ theme: 'dark' });
  assert.strictEqual(store.getPublicSettings().theme, 'dark');
  store.setSettings({ theme: 'custom', customTheme: { accent: '#FF0000', bg: 'red; x', text: '#ffffff' } });
  const pub = store.getPublicSettings();
  assert.strictEqual(pub.theme, 'custom');
  assert.strictEqual(pub.customTheme.accent, '#ff0000');
  assert.strictEqual(pub.customTheme.text, '#ffffff');
  assert.match(pub.customTheme.bg, /^#[0-9a-f]{6}$/, 'плохой цвет не сохраняется');
  store.setSettings({ customTheme: { card: '#123456' } });
  assert.deepStrictEqual([store.getPublicSettings().customTheme.accent, store.getPublicSettings().customTheme.card], ['#ff0000', '#123456']);
});

test('ИИ управляет сборками: блок действий проверяется, действия выполняются только через run', async () => {
  useHome();
  const store = lib('store');
  const acts = lib('ai-actions');
  const r = acts.extract('Сделаю.\n```actions\n[{"action":"create_instance","name":"Тест","mcVersion":"1.21.4","loader":"fabric"},{"action":"set_memory","instance":"Тест","memoryMb":6144},{"action":"exec","cmd":"rm -rf /"},{"action":"set_memory","memoryMb":999999}]\n```');
  assert.strictEqual(r.text, 'Сделаю.');
  assert.deepStrictEqual(r.actions.map((a) => a.action), ['create_instance', 'set_memory'], 'чужие и неверные действия отброшены');
  assert.deepStrictEqual(acts.extract('просто ответ').actions, []);
  assert.deepStrictEqual(acts.extract('```actions\nне json\n```').actions, []);
  // выполнение (без сети: версия в кэше манифеста)
  const mojang = lib('mojang');
  const realList = mojang.listVersions;
  mojang.listVersions = async () => [{ id: '1.21.4', type: 'release' }];
  const deps = { modsProgress: () => {}, launchStart: (id) => { deps.started = id; } };
  const c = await acts.run(r.actions[0], { deps });
  assert.ok(c.instanceId && c.summary.includes('Тест'));
  const m = await acts.run(r.actions[1], { deps });
  assert.strictEqual(store.getInstance(c.instanceId).memoryMb, 6144);
  assert.match(m.summary, /6144/);
  await acts.run({ action: 'rename_instance', name: 'Новая' }, { fallbackId: c.instanceId, deps });
  assert.strictEqual(store.getInstance(c.instanceId).name, 'Новая');
  await acts.run({ action: 'launch', instance: 'новая' }, { deps });
  assert.strictEqual(deps.started, c.instanceId, 'сборка находится по названию без учёта регистра');
  await assert.rejects(acts.run({ action: 'optimize', instance: 'нет такой' }, { deps }), /не найдена/);
  await assert.rejects(acts.run({ action: 'unknown_action', instance: 'Новая' }, { deps }), /Непонятное действие/);
  assert.ok(acts.instancesContext().includes('Новая'));
  mojang.listVersions = realList;
});

test('Bedrock: определение установленной игры через PowerShell', async () => {
  const bedrock = lib('bedrock');
  if (process.platform !== 'win32') {
    assert.deepStrictEqual(await bedrock.detect(), { supported: false, release: null, preview: null });
    await assert.rejects(bedrock.install('release'), /только на Windows/);
    return;
  }
});

test('Bedrock: установка через Microsoft Store (winget) с прогрессом и запасным Store', async () => {
  const bedrock = lib('bedrock');
  const EventEmitter = require('events');
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    const fake = (out, code) => (cmd, args) => {
      const c = new EventEmitter();
      c.stdout = new EventEmitter();
      c.stderr = new EventEmitter();
      c.args = args;
      fake.last = [cmd, args];
      setTimeout(() => { c.stdout.emit('data', Buffer.from(out)); c.emit('close', code); }, 5);
      return c;
    };
    const seen = [];
    let f = fake('  ██████   45%\r  ██████████ 100%\nStarting package install...\n', 1);
    let r = await bedrock.install('release', (p) => seen.push(p), f);
    assert.strictEqual(fake.last[0], 'winget');
    assert.ok(fake.last[1].includes('9NBLGGH2JHXJ') && fake.last[1].includes('msstore'));
    assert.ok(seen.some((p) => p.percent === 100));
    assert.deepStrictEqual([r.ok, r.store], [false, true]);
    r = await bedrock.install('release', () => {}, fake('Error 0x8a150049 not licensed', 1));
    assert.strictEqual(r.reason, 'license');
    r = await bedrock.install('preview', () => {}, () => { throw new Error('ENOENT'); });
    assert.strictEqual(r.reason, 'nowinget');
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
});

test('ИИ: ключ любого провайдера определяется сам и проверяется', async () => {
  useHome();
  const ai = lib('ai');
  assert.deepStrictEqual(ai.guessProviders('AIzaSy' + 'x'.repeat(33)), ['gemini']);
  assert.deepStrictEqual(ai.guessProviders('sk-ant-api03-abc'), ['anthropic']);
  assert.deepStrictEqual(ai.guessProviders('sk-or-v1-abc'), ['openrouter']);
  assert.deepStrictEqual(ai.guessProviders('gsk_abc'), ['groq']);
  assert.deepStrictEqual(ai.guessProviders('sk-proj-abc'), ['openai']);
  const seen = [];
  const deps = { getJson: async (url, h) => { seen.push([url, h]); if (url.startsWith('https://api.deepseek.com')) return { data: [{ id: 'deepseek-chat' }] }; const e = new Error('401'); e.status = 401; throw e; } };
  const r = await ai.detectKey('sk-' + 'a'.repeat(48), deps);
  assert.strictEqual(r.provider, 'deepseek');
  assert.strictEqual(seen[0][1].Authorization, 'Bearer sk-' + 'a'.repeat(48));
  await assert.rejects(ai.detectKey('AIzaSy' + 'x'.repeat(33), deps), /Google Gemini не подходит/);
  await assert.rejects(ai.detectKey('  ', deps), /Вставьте ключ/);
  await assert.rejects(ai.detectKey('two words', deps), /не похоже/);

  assert.deepStrictEqual(ai.guessProviders('AQ.Ab8RN6' + 'x'.repeat(40)), ['gemini']);
  const gemDeps = {
    getJson: async (url) => {
      if (url.includes('generativelanguage.googleapis.com')) return { models: [{ name: 'models/gemini-2.5-flash' }] };
      const e = new Error('401'); e.status = 401; throw e;
    },
  };
  const gr = await ai.detectKey('AQ.Ab8RN6' + 'x'.repeat(40), gemDeps);
  assert.strictEqual(gr.provider, 'gemini');
  assert.strictEqual(gr.defaultModel, 'gemini-4-hydrogen');

  const orDeps = {
    getJson: async (url, h) => {
      if (url.endsWith('/api/v1/models')) return { data: [{ id: 'openrouter/free' }] };
      if (url.endsWith('/api/v1/auth/key') && h && h.Authorization === 'Bearer sk-or-v1-good') return { data: { label: 'ok' } };
      const e = new Error('401'); e.status = 401; throw e;
    },
  };
  await assert.rejects(ai.detectKey('unknown-key', orDeps));
  const orOk = await ai.detectKey('sk-or-v1-good', orDeps);
  assert.strictEqual(orOk.provider, 'openrouter');
});

test('язык по умолчанию берётся из системы, пока пользователь не выбрал свой', () => {
  useHome();
  const store = lib('store');
  assert.strictEqual(store.setSystemLocale('de-DE'), 'de');
  assert.strictEqual(store.getPublicSettings().language, 'de');
  assert.strictEqual(store.setSystemLocale('zh-CN'), 'zh');
  assert.strictEqual(store.setSystemLocale('sv-SE'), 'en');
  store.setSettings({ language: 'kk' });
  assert.strictEqual(store.getPublicSettings().language, 'kk');
  store.setSystemLocale('ru-RU');
});

test('загрузчики: список версий из каталогов, выбор в настройках сборки', async () => {
  useHome();
  const loaders = lib('loaders');
  const store = lib('store');
  const seen = [];
  const getJson = async (u) => {
    seen.push(u);
    if (u.includes('meta.fabricmc.net')) return [{ loader: { version: '0.16.0', stable: true } }, { loader: { version: '0.16.1+build.2', stable: false } }];
    if (u.includes('maven-metadata.json')) return { '1.20.1': ['1.20.1-47.1.0', '1.20.1-47.2.0'], '1.7.10': ['1.7.10-10.13.4.1614-1.7.10'] };
    if (u.includes('promotions_slim')) return { promos: { '1.20.1-recommended': '47.2.0', '1.20.1-latest': '47.2.0' } };
    if (u.includes('neoforged')) return { versions: ['21.1.1', '21.1.77-beta', '20.4.1', '21.1.10'] };
    throw new Error('нет ' + u);
  };
  const fab = await loaders.listVersions('fabric', '1.20.1', { getJson });
  assert.deepStrictEqual(fab.map((x) => [x.version, x.stable]), [['0.16.0', true], ['0.16.1+build.2', false]]);
  const forge = await loaders.listVersions('forge', '1.20.1', { getJson });
  assert.deepStrictEqual(forge.map((x) => x.version), ['47.2.0', '47.1.0']);
  assert.ok(forge[0].recommended);
  assert.deepStrictEqual((await loaders.listVersions('forge', '1.7.10', { getJson })).map((x) => x.version), ['10.13.4.1614']);
  const neo = await loaders.listVersions('neoforge', '1.21.1', { getJson });
  assert.deepStrictEqual(neo.map((x) => x.version), ['21.1.77-beta', '21.1.10', '21.1.1']);
  assert.strictEqual(neo[0].stable, false);
  await assert.rejects(loaders.listVersions('fabric', '../x', { getJson }), /Некорректная/);
  // смена версии загрузчика сбрасывает установленный профиль
  const inst = store.createInstance({ name: 'L', mcVersion: '1.20.1', loader: 'fabric' });
  store.saveInstance({ ...store.getInstance(inst.id), launchVersionId: 'fabric-loader-0.15-1.20.1', loaderVersion: '0.15.0' });
  let r = store.updateInstance(inst.id, { loaderVersion: '0.16.0' });
  assert.deepStrictEqual([r.loaderVersion, r.launchVersionId], ['0.16.0', null]);
  r = store.updateInstance(inst.id, { loaderVersion: '' });
  assert.strictEqual(r.loaderVersion, null);
  assert.throws(() => store.updateInstance(inst.id, { loaderVersion: 'a/b' }), /версия загрузчика/);
});

test('шейдеры-папки и дубликаты модов', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'S', mcVersion: '1.20.1', loader: 'fabric' });
  // шейдер папкой: добавляется, виден, выключается, удаляется
  const src = path.join(tmp(), 'BSL v8');
  fs.mkdirSync(path.join(src, 'shaders'), { recursive: true });
  fs.writeFileSync(path.join(src, 'shaders', 'final.fsh'), 'x'.repeat(100));
  const notShader = path.join(tmp(), 'junk');
  fs.mkdirSync(notShader);
  const add = mods.addFiles(inst.id, 'shader', [src, notShader]);
  assert.deepStrictEqual(add.added, ['BSL v8']);
  assert.match(add.skipped[0].reason, /нет шейдеров/);
  let list = mods.list(inst.id, 'shader');
  assert.deepStrictEqual(list.map((m) => [m.fileName, m.folder, m.size]), [['BSL v8', true, 100]]);
  mods.toggle(inst.id, 'BSL v8', false, 'shader');
  assert.ok(fs.existsSync(path.join(P.gameDir(inst.id), 'shaderpacks', 'BSL v8.disabled')));
  assert.strictEqual(mods.list(inst.id, 'shader')[0].enabled, false);
  mods.remove(inst.id, 'BSL v8', 'shader');
  assert.strictEqual(mods.list(inst.id, 'shader').length, 0);
  assert.throws(() => mods.remove(inst.id, 'нет-такой', 'shader'), /Недопустимое имя/);
  assert.throws(() => mods.toggle(inst.id, '..', true, 'shader'), /Недопустимое имя/);
  // моды папкой — нельзя
  assert.match(mods.addFiles(inst.id, 'mod', [src]).skipped[0].reason, /Недопустимое|EISDIR|directory/i);

  // дубликаты: один проект дважды + одинаковые по содержимому ручные файлы
  const dir = path.join(P.gameDir(inst.id), 'mods');
  fs.writeFileSync(path.join(dir, 'sodium-0.4.jar'), 'old');
  fs.writeFileSync(path.join(dir, 'sodium-0.5.jar'), 'new');
  fs.writeFileSync(path.join(dir, 'copy-a.jar'), 'same');
  fs.writeFileSync(path.join(dir, 'copy-b.jar.disabled'), 'same');
  fs.writeFileSync(path.join(dir, 'alone.jar'), 'alone');
  const now = Date.now() / 1000;
  fs.utimesSync(path.join(dir, 'sodium-0.4.jar'), now - 1000, now - 1000);
  fs.writeFileSync(path.join(P.instanceDir(inst.id), 'mods.json'), JSON.stringify({
    'sodium-0.4.jar': { source: 'modrinth', id: 'AANobbMI', title: 'Sodium' },
    'sodium-0.5.jar': { source: 'modrinth', id: 'AANobbMI', title: 'Sodium' },
  }));
  const d = await mods.duplicates(inst.id, 'mod');
  assert.deepStrictEqual(d.map((x) => [x.keep, x.remove]).sort(), [['copy-a.jar', ['copy-b.jar']], ['sodium-0.5.jar', ['sodium-0.4.jar']]]);
  const res = await mods.removeDuplicates(inst.id, 'mod');
  assert.deepStrictEqual([res.groups, res.moved], [2, 2]);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['alone.jar', 'copy-a.jar', 'sodium-0.5.jar']);
  assert.ok(fs.existsSync(path.join(P.instanceDir(inst.id), 'duplicates', 'mods', 'sodium-0.4.jar')));
  assert.ok(!JSON.parse(fs.readFileSync(path.join(P.instanceDir(inst.id), 'mods.json'), 'utf8'))['sodium-0.4.jar']);
  assert.deepStrictEqual(await mods.duplicates(inst.id, 'mod'), []);
  // отпечаток CurseForge: пробелы и переводы строк не влияют
  const cf = lib('providers/curseforge');
  assert.strictEqual(cf.fingerprint(Buffer.from('ab cd\n')), cf.fingerprint(Buffer.from('abcd')));
  assert.notStrictEqual(cf.fingerprint(Buffer.from('abcd')), cf.fingerprint(Buffer.from('abce')));
  assert.ok(Number.isInteger(cf.fingerprint(Buffer.from([0xff, 0xfe, 0x80, 0x81, 0x7f]))));
});

test('модпаки: обновление на месте и экспорт своей сборки в .mrpack', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mp = lib('modpacks');
  const zip = lib('zip');
  const dir = tmp();
  const mkPack = (ver, files, extra = []) => makeZip([
    { name: 'modrinth.index.json', data: Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'Pack', versionId: ver, dependencies: { minecraft: ver === '1.0' ? '1.20.1' : '1.20.4', 'fabric-loader': '0.15.9' }, files })) },
    ...extra,
  ]);
  const f = (n) => ({ path: 'mods/' + n, hashes: { sha1: 'a' }, downloads: ['https://cdn.modrinth.com/' + n], fileSize: 1 });
  const v1 = path.join(dir, 'v1.mrpack');
  fs.writeFileSync(v1, mkPack('1.0', [f('a-1.jar'), f('b.jar'), f('gone.jar')], [{ name: 'overrides/config/x.toml', data: Buffer.from('1') }, { name: 'overrides/options.txt', data: Buffer.from('pack') }]));
  const downloads = [];
  let resolveCalls = 0;
  const deps = {
    providerFor: (s) => ({
      byHashes: async () => ({}),
      resolveFile: async (q) => { resolveCalls++; assert.strictEqual(q.type, 'modpack'); return { fileName: 'p.mrpack', url: 'https://cdn.modrinth.com/p2.mrpack', fileId: 'V2', versionName: '2.0' }; },
    }),
    download: async (url, dest) => {
      downloads.push(url);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (url.endsWith('p2.mrpack')) fs.writeFileSync(dest, mkPack('2.0', [f('a-2.jar'), f('b.jar'), f('new.jar')], [{ name: 'overrides/config/x.toml', data: Buffer.from('2') }, { name: 'overrides/options.txt', data: Buffer.from('pack2') }]));
      else fs.writeFileSync(dest, url);
    },
  };
  // «из каталога»: запоминается источник
  const created = await mp.importFile(v1, () => {}, deps, { source: 'modrinth', id: 'PACK', fileId: 'V1', version: '1.0' });
  const id = created.instance.id;
  assert.deepStrictEqual(created.instance.modpack.files.sort(), ['mods/a-1.jar', 'mods/b.jar', 'mods/gone.jar']);
  const g = P.gameDir(id);
  fs.writeFileSync(path.join(g, 'options.txt'), 'mine'); // игрок поменял настройки
  fs.writeFileSync(path.join(g, 'mods', 'my-own.jar'), 'mine'); // свой мод
  fs.renameSync(path.join(g, 'mods', 'b.jar'), path.join(g, 'mods', 'b.jar.disabled')); // выключил мод из пака
  fs.mkdirSync(path.join(g, 'saves', 'World'), { recursive: true });
  assert.deepStrictEqual(await mp.checkUpdate(id, deps), { known: true, available: true, current: '1.0', latest: '2.0', manual: false, url: undefined });
  const up = await mp.updatePack(id, {}, () => {}, deps);
  assert.strictEqual(up.version, '2.0');
  const names = fs.readdirSync(path.join(g, 'mods')).sort();
  assert.deepStrictEqual(names, ['a-2.jar', 'b.jar.disabled', 'my-own.jar', 'new.jar']);
  assert.strictEqual(fs.readFileSync(path.join(g, 'options.txt'), 'utf8'), 'mine');
  assert.strictEqual(fs.readFileSync(path.join(g, 'config', 'x.toml'), 'utf8'), '2');
  assert.ok(fs.existsSync(path.join(g, 'saves', 'World')));
  const after = store.getInstance(id);
  assert.deepStrictEqual([after.mcVersion, after.launchVersionId, after.modpack.fileId], ['1.20.4', null, 'V2']);
  assert.deepStrictEqual(await mp.updatePack(id, {}, () => {}, deps), { upToDate: true, version: '2.0' });
  // без источника — только из файла
  const local = await mp.importFile(v1, () => {}, deps);
  assert.strictEqual(local.instance.modpack.source, null);
  await assert.rejects(mp.updatePack(local.instance.id, {}, () => {}, deps), /из файла/);

  // экспорт: мод с Modrinth — ссылкой, свой — внутрь архива; конфиги — в overrides
  const exp = store.createInstance({ name: 'Моя сборка', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.15.9' });
  const eg = P.gameDir(exp.id);
  fs.mkdirSync(path.join(eg, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(eg, 'config', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(eg, 'shaderpacks', 'Folder', 'shaders'), { recursive: true });
  fs.writeFileSync(path.join(eg, 'mods', 'known.jar'), 'K');
  fs.writeFileSync(path.join(eg, 'mods', 'own.jar'), 'O');
  fs.writeFileSync(path.join(eg, 'mods', 'off.jar.disabled'), 'D');
  fs.writeFileSync(path.join(eg, 'config', 'sub', 'c.json'), '{}');
  fs.writeFileSync(path.join(eg, 'shaderpacks', 'Folder', 'shaders', 'a.fsh'), 'S');
  fs.writeFileSync(path.join(eg, 'options.txt'), 'opt');
  const sha1K = require('crypto').createHash('sha1').update('K').digest('hex');
  const out = path.join(dir, 'out.mrpack');
  const r = await mp.exportMrpack(exp.id, out, { version: '1.2' }, () => {}, {
    providerFor: () => ({ byHashes: async (hs) => (hs.includes(sha1K) ? { [sha1K]: { files: [{ url: 'https://cdn.modrinth.com/data/K/known.jar', hashes: { sha1: sha1K } }] } } : {}) }),
  });
  assert.deepStrictEqual([r.linked, r.included], [1, 3]);
  const entries = zip.listEntries(out).sort();
  assert.deepStrictEqual(entries, ['modrinth.index.json', 'overrides/config/sub/c.json', 'overrides/mods/own.jar', 'overrides/shaderpacks/Folder/shaders/a.fsh']);
  const idx = JSON.parse(zip.readEntry(out, 'modrinth.index.json').toString('utf8'));
  assert.deepStrictEqual(idx.dependencies, { minecraft: '1.20.1', 'fabric-loader': '0.15.9' });
  assert.deepStrictEqual([idx.name, idx.versionId, idx.files[0].path, idx.files[0].downloads[0]], ['Моя сборка', '1.2', 'mods/known.jar', 'https://cdn.modrinth.com/data/K/known.jar']);
  assert.ok(idx.files[0].hashes.sha512);
  // экспорт открывается нашим же импортом
  const back = await mp.importFile(out, () => {}, { providerFor: () => ({ byHashes: async () => ({}) }), download: async (u, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, 'K'); } });
  assert.ok(fs.existsSync(path.join(P.gameDir(back.instance.id), 'mods', 'own.jar')));
  assert.ok(fs.existsSync(path.join(P.gameDir(back.instance.id), 'mods', 'known.jar')));
  // без версии загрузчика — понятная ошибка
  const nolv = store.createInstance({ name: 'N', mcVersion: '1.20.1', loader: 'fabric' });
  await assert.rejects(mp.exportMrpack(nolv.id, path.join(dir, 'n.mrpack'), {}, () => {}, { providerFor: () => ({}) }), /версию загрузчика/);
});

test('Bedrock: аддоны передаются игре, папка миров', async () => {
  const bedrock = lib('bedrock');
  const opened = [];
  const r = await bedrock.importAddons(['C:/a/pack.mcpack', 'C:/a/world.mcworld', 'C:/a/evil.exe'], async (f) => { opened.push(f); return ''; });
  assert.deepStrictEqual(r.done, ['pack.mcpack', 'world.mcworld']);
  assert.strictEqual(r.skipped[0].name, 'evil.exe');
  assert.deepStrictEqual(opened, ['C:/a/pack.mcpack', 'C:/a/world.mcworld']);
  const home = tmp();
  fs.mkdirSync(path.join(home, 'Minecraft Bedrock'));
  assert.strictEqual(bedrock.dataDir('release', { APPDATA: home, LOCALAPPDATA: home }, 'win32'), path.join(home, 'Minecraft Bedrock'));
  assert.strictEqual(bedrock.dataDir('release', { APPDATA: home, LOCALAPPDATA: home }, 'linux'), null);
  assert.strictEqual(bedrock.dataDir('release', { APPDATA: home, LOCALAPPDATA: home }, 'darwin'), null);
  assert.strictEqual(bedrock.dataDir('preview', { APPDATA: home, LOCALAPPDATA: home }, 'win32'), null);
});

test('Bedrock: каталог CurseForge и MCPEDL — поиск, разделы, установка файла в игру', async () => {
  useHome();
  const store = lib('store');
  const bc = lib('bedrock-content');
  bc._reset();
  process.env.CUBIC_CURSEFORGE_KEY = '';
  try {
    await assert.rejects(bc.search({ source: 'curseforge' }, { getJson: async () => ({}) }), /API-ключ CurseForge/);
  } finally {
    delete process.env.CUBIC_CURSEFORGE_KEY;
  }

  // Каталог MCPEDL работает без API-ключа
  const mcpedlDeps = {
    getJson: async (u) => {
      assert.ok(u.includes('api.mcpedl.com/api/submissions'));
      return {
        data: [
          { id: 101, title: 'Actions & Stuff', slug: 'actions-and-stuff', type_id: 1, short_description: 'Анимации для Bedrock', downloadCount: 50000, image: 'https://cdn.example/a.png', display_name: 'Oreville', downloads: [{ filename: 'actions.mcpack', downloadUrl: 'https://edge.forgecdn.net/files/99/actions.mcpack' }] },
          { id: 102, title: 'Cool World', slug: 'cool-world', type_id: 2, short_description: 'Карта выживания', downloadCount: 100, url: 'https://mcpedl.com/cool-world/', display_name: 'Mapper', downloads: [] },
        ],
      };
    },
    download: async (_u, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, makeZip([{ name: 'manifest.json', data: Buffer.from('{}') }])); },
  };
  const mRes = await bc.search({ source: 'mcpedl', query: 'actions', sort: 'popular', limit: 10 }, mcpedlDeps);
  assert.strictEqual(mRes.items.length, 2);
  assert.strictEqual(mRes.items[0].source, 'mcpedl');
  assert.strictEqual(mRes.items[0].author, 'Oreville');
  const mcOpened = [];
  const mcInst = await bc.install(mRes.items[0], { openPath: async (f) => { mcOpened.push(f); return ''; } }, mcpedlDeps);
  assert.match(mcInst.file, /actions\.mcpack$/);
  assert.ok(mcOpened[0].endsWith('.mcpack'));
  const mcManual = await bc.install(mRes.items[1], { openPath: async () => '' }, mcpedlDeps);
  assert.deepStrictEqual(mcManual, { manual: true, url: 'https://mcpedl.com/cool-world/', title: 'Cool World' });

  store.setSettings({ curseforgeKey: 'k1' });
  const zipLib = lib('zip');
  const asked = [];
  const deps = {
    getJson: async (u, hd) => {
      asked.push(u);
      assert.strictEqual(hd['x-api-key'], 'k1');
      if (u.includes('/games?')) return { data: [{ id: 432, slug: 'minecraft' }, { id: 4242, slug: 'minecraft-bedrock' }] };
      if (u.includes('/categories?')) return { data: [{ id: 2, name: 'Maps', slug: 'maps' }, { id: 1, name: 'Addons', slug: 'addons' }] };
      if (u.includes('/mods/search?')) return { pagination: { totalCount: 1 }, data: [{ id: 7, name: 'Lucky Blocks', summary: 's', downloadCount: 5, authors: [{ name: 'a' }], links: { websiteUrl: 'https://www.curseforge.com/minecraft-bedrock/addons/lucky' } }] };
      if (/\/mods\/7$/.test(u)) return { data: { name: 'Lucky Blocks', links: { websiteUrl: 'https://www.curseforge.com/minecraft-bedrock/addons/lucky' } } };
      if (u.includes('/mods/7/files')) return { data: [{ id: 1, fileName: 'lucky.zip', fileDate: '2026-01-01', releaseType: 1, downloadUrl: 'https://edge.forgecdn.net/files/1/lucky.zip', hashes: [] }] };
      if (/\/mods\/8$/.test(u)) return { data: { name: 'Locked', links: { websiteUrl: 'https://www.curseforge.com/x' } } };
      if (u.includes('/mods/8/files')) return { data: [{ id: 2, fileName: 'x.mcpack', fileDate: '2026-01-01', releaseType: 1, downloadUrl: null }] };
      if (/\/mods\/9$/.test(u)) return { data: { name: 'Evil' } };
      if (u.includes('/mods/9/files')) return { data: [{ id: 3, fileName: 'x.mcpack', fileDate: '2026-01-01', releaseType: 1, downloadUrl: 'https://evil.example/x.mcpack' }] };
      throw new Error('нет ' + u);
    },
    download: async (u, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, makeZip([{ name: 'manifest.json', data: Buffer.from('{}') }])); },
  };
  assert.strictEqual(await bc.gameId(deps), 4242);
  assert.deepStrictEqual((await bc.classes(deps)).map((c) => c.name), ['Addons', 'Maps']);
  const r = await bc.search({ query: 'lucky', classId: '1', limit: 10 }, deps);
  assert.strictEqual(r.items[0].title, 'Lucky Blocks');
  const q = asked.find((u) => u.includes('/mods/search?'));
  assert.ok(q.includes('gameId=4242') && q.includes('classId=1') && q.includes('searchFilter=lucky'));
  const opened = [];
  const res = await bc.install('7', { openPath: async (f) => { opened.push(f); return ''; } }, deps);
  assert.match(res.file, /lucky\.mcpack$/); // zip с manifest.json в корне — это пак
  assert.ok(opened[0].endsWith('.mcpack') && fs.existsSync(opened[0]));
  assert.deepStrictEqual(await bc.install('8', { openPath: async () => '' }, deps), { manual: true, url: 'https://www.curseforge.com/x', title: 'Locked' });
  await assert.rejects(bc.install('9', { openPath: async () => '' }, deps), /неизвестном сайте/);
  await assert.rejects(bc.install('../1', { openPath: async () => '' }, deps), /Неизвестный проект/);
  // что внутри архива
  const d = tmp();
  const mk = (n, entries) => { const f = path.join(d, n); fs.writeFileSync(f, makeZip(entries)); return f; };
  assert.strictEqual(bc.bedrockKind(mk('a.zip', [{ name: 'BP/manifest.json', data: Buffer.from('{}') }, { name: 'RP/manifest.json', data: Buffer.from('{}') }])), '.mcaddon');
  assert.strictEqual(bc.bedrockKind(mk('w.zip', [{ name: 'level.dat', data: Buffer.from('x') }])), '.mcworld');
  assert.strictEqual(bc.bedrockKind(mk('n.zip', [{ name: 'readme.txt', data: Buffer.from('x') }])), null);
  assert.ok(zipLib.listEntries(mk('c.zip', [{ name: 'manifest.json', data: Buffer.from('{}') }])).length === 1);
  bc._reset();
});

test('офлайн-режим: без интернета владелец лицензии играет под своим ником, без лицензии — нельзя', async () => {
  useHome();
  const store = lib('store');
  const auth = lib('auth');
  const acc = store.saveAccountRaw({ id: 'm1', type: 'msa', name: 'Steve', uuid: 'u-1', clientId: 'c', msRefresh: store.seal('r'), mcToken: store.seal('t'), mcExpires: 0 });
  const raw = store.selectedAccountRaw() || acc;
  const net = { postForm: async () => { throw new TypeError('fetch failed'); }, xboxChain: async () => { throw new Error('не должно'); } };
  // нет интернета — офлайн под своим ником
  assert.deepStrictEqual(await auth.launchAuth(raw, { offlineMode: false, deps: net }), { name: 'Steve', uuid: 'u-1', token: '0', userType: 'msa', offline: true });
  // включён офлайн-режим — сеть даже не трогаем
  let touched = false;
  const r = await auth.launchAuth(raw, { offlineMode: true, deps: { postForm: async () => { touched = true; }, xboxChain: async () => ({}) } });
  assert.ok(r.offline && !touched);
  // сервер ответил «вход недействителен» — это не офлайн, просим войти заново
  const bad = { postForm: async () => { const e = new Error('HTTP 400'); e.status = 400; e.json = { error_description: 'revoked' }; throw e; }, xboxChain: async () => ({}) };
  await assert.rejects(auth.launchAuth(raw, { offlineMode: false, deps: bad }), /Сессия Microsoft истекла/);
  // с интернетом — обычный вход
  const ok = { postForm: async () => ({ access_token: 'a', refresh_token: 'r2' }), xboxChain: async () => ({ name: 'Steve', uuid: 'u-1', mcToken: 'tok', mcExpires: Date.now() + 3600e3 }) };
  assert.deepStrictEqual(await auth.launchAuth(raw, { offlineMode: false, deps: ok }), { name: 'Steve', uuid: 'u-1', token: 'tok', userType: 'msa' });
  // настройка сохраняется
  assert.strictEqual(store.setSettings({ offlineMode: true }) && store.getPublicSettings().offlineMode, true);
  // без лицензии офлайн-профиль добавляется и запускается
  useHome();
  const store2 = lib('store');
  const p = store2.addOfflineAccount('Pirate');
  const pr = await auth.launchAuth(store2.getAccountRaw(p.id));
  assert.strictEqual(pr.name, 'Pirate');
  assert.strictEqual(pr.offline, true);
});

test('Сборка и импорт: смена версии/загрузчика, папка mods, 26.3 vs 1.21.11 и автопочинка', async () => {
  useHome();
  const store = lib('store');
  const importers = lib('importers');
  const mods = lib('mods');
  const paths = lib('paths');

  // 1. store.updateInstance меняет mcVersion & loader и сбрасывает loaderVersion/launchVersionId
  const inst = store.createInstance({ name: 'Editable', mcVersion: '1.20.4', loader: 'fabric', loaderVersion: '0.15.11', launchVersionId: 'fabric-loader-0.15.11-1.20.4' });
  const up1 = store.updateInstance(inst.id, { mcVersion: '1.21.11', loader: 'neoforge' });
  assert.strictEqual(up1.mcVersion, '1.21.11');
  assert.strictEqual(up1.loader, 'neoforge');
  assert.ok(!up1.loaderVersion && !up1.launchVersionId);
  store.updateInstance(inst.id, { loaderVersion: '21.1.0' });
  const up2 = store.updateInstance(inst.id, { loader: 'vanilla' });
  assert.strictEqual(up2.loader, 'vanilla');
  assert.ok(!up2.loaderVersion && !up2.launchVersionId);

  // Готовим .jar мода Fabric для 1.21.11
  const jarStage = tmp();
  const jarPath = path.join(jarStage, 'sodium-fabric-0.6.0.jar');
  fs.writeFileSync(jarPath, makeZip([{
    name: 'fabric.mod.json',
    data: Buffer.from(JSON.stringify({
      schemaVersion: 1,
      id: 'sodium',
      version: '0.6.0',
      depends: { fabricloader: '>=0.16.0', minecraft: '1.21.11' },
    })),
  }]));

  // 2a. Самостоятельная папка модов -> modsOnly, fabric, 1.21.11
  const modsOnlyDir = path.join(tmp(), 'mods');
  fs.mkdirSync(modsOnlyDir, { recursive: true });
  fs.copyFileSync(jarPath, path.join(modsOnlyDir, 'sodium-fabric-0.6.0.jar'));
  const detMods = await importers.detect(modsOnlyDir);
  assert.ok(detMods && detMods.modsOnly);
  assert.strictEqual(detMods.mcVersion, '1.21.11');
  assert.strictEqual(detMods.loader, 'fabric');

  // 2b. .minecraft (и выбор .minecraft/mods) с fabric-loader-...-1.21.11.json + 26.3.jar -> 1.21.11 fabric (а не 26.3)
  const mcDir = path.join(tmp(), '.minecraft');
  fs.mkdirSync(path.join(mcDir, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(mcDir, 'versions', '26.3'), { recursive: true });
  fs.mkdirSync(path.join(mcDir, 'versions', 'fabric-loader-0.16.10-1.21.11'), { recursive: true });
  fs.copyFileSync(jarPath, path.join(mcDir, 'mods', 'sodium-fabric-0.6.0.jar'));
  fs.writeFileSync(path.join(mcDir, 'launcher_profiles.json'), JSON.stringify({ profiles: { 'latest-release': { type: 'latest-release' } } }));
  fs.writeFileSync(path.join(mcDir, 'versions', '26.3', '26.3.jar'), makeZip([{ name: 'version.json', data: Buffer.from('{}') }]));
  fs.writeFileSync(path.join(mcDir, 'versions', '26.3', '26.3.json'), JSON.stringify({ id: '26.3', type: 'release' }));
  fs.writeFileSync(
    path.join(mcDir, 'versions', 'fabric-loader-0.16.10-1.21.11', 'fabric-loader-0.16.10-1.21.11.json'),
    JSON.stringify({ id: 'fabric-loader-0.16.10-1.21.11', inheritsFrom: '1.21.11', libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.10' }] })
  );
  const detMc = await importers.detect(mcDir);
  assert.strictEqual(detMc.mcVersion, '1.21.11');
  assert.strictEqual(detMc.loader, 'fabric');
  const detMcSub = await importers.detect(path.join(mcDir, 'mods'));
  assert.strictEqual(detMcSub.mcVersion, '1.21.11');
  assert.strictEqual(detMcSub.loader, 'fabric');

  // 3. mods.addFiles обновляет незапускавшуюся сборку 26.3/vanilla при добавлении мода 1.21.11 Fabric
  const brokenAdd = store.createInstance({ name: 'BrokenAdd', mcVersion: '26.3', loader: 'vanilla' });
  const addRes = await mods.addFiles(brokenAdd.id, 'mod', [jarPath]);
  assert.strictEqual(addRes.instanceUpdated, true);
  assert.strictEqual(store.getInstance(brokenAdd.id).mcVersion, '1.21.11');
  assert.strictEqual(store.getInstance(brokenAdd.id).loader, 'fabric');

  // 4. importers.repairInstances() чинит сборки 26.3/vanilla из mods/ или importedFrom
  store.updateInstance(brokenAdd.id, { mcVersion: '26.3', loader: 'vanilla' });
  const brokenImp = store.createInstance({ name: 'BrokenImport', mcVersion: '26.3', loader: 'vanilla' });
  const impFile = path.join(paths.instanceDir(brokenImp.id), 'instance.json');
  const impJson = JSON.parse(fs.readFileSync(impFile, 'utf8'));
  impJson.importedFrom = mcDir;
  fs.writeFileSync(impFile, JSON.stringify(impJson, null, 2));

  await importers.repairInstances();
  assert.strictEqual(store.getInstance(brokenAdd.id).mcVersion, '1.21.11');
  assert.strictEqual(store.getInstance(brokenAdd.id).loader, 'fabric');
  assert.strictEqual(store.getInstance(brokenImp.id).mcVersion, '1.21.11');
  assert.strictEqual(store.getInstance(brokenImp.id).loader, 'fabric');
});

test('Друзья, заявки по нику, время в игре, P2P-мир, сборки и звонки без кодов', async () => {
  useHome();
  const net = require('net');
  const paths = lib('paths');
  const store = lib('store');
  const friends = lib('friends');
  store.saveAccountRaw({ id: 'acc1', name: 'TheLatestGameMC', type: 'msa', uuid: '0123456789abcdef0123456789abcdef' });

  const st0 = friends.getState();
  assert.strictEqual(st0.profile.name, 'TheLatestGameMC');
  assert.strictEqual(st0.profile.friendCode, undefined);

  // Заявка в друзья по нику -> входящее принятие -> список друзей
  const reqOut = await friends.addFriend('Alex');
  assert.strictEqual(reqOut.name, 'Alex');
  assert.strictEqual(friends.getState().requestsOut.length, 1);
  friends._handleIncomingMessage({ from: 'Alex', kind: 'friend_acc', accType: 'ely', uuid: 'a'.repeat(32), ts: Date.now() });
  assert.strictEqual(friends.getState().friends.length, 1);
  assert.strictEqual(friends.getState().friends[0].name, 'Alex');
  assert.strictEqual(friends.getState().requestsOut.length, 0);

  // Входящая заявка -> принять / отклонить -> удаление
  friends._handleIncomingMessage({ from: 'Steve', kind: 'friend_req', accType: 'offline', ts: Date.now() });
  assert.strictEqual(friends.getState().requestsIn.length, 1);
  friends.acceptFriend('Steve');
  assert.strictEqual(friends.getState().friends.length, 2);
  friends.removeFriend('n-steve');
  assert.strictEqual(friends.getState().friends.length, 1);

  friends._handleIncomingMessage({ from: 'Herobrine', kind: 'friend_req', accType: 'offline', ts: Date.now() });
  friends.declineFriend('Herobrine');
  assert.strictEqual(friends.getState().requestsIn.length, 0);

  const msg = friends.sendChat({ friendId: 'all', text: 'Привет!' });
  assert.strictEqual(msg.text, 'Привет!');
  assert.strictEqual(friends.getState().messages.length, 1);

  const inst = store.createInstance({ name: 'Сборка Друга', mcVersion: '1.21.1', loader: 'fabric' });
  const modDir = paths.ensure(path.join(paths.gameDir(inst.id), 'mods'));
  fs.writeFileSync(path.join(modDir, 'sodium-test.jar'), 'jar-data');
  store.writeJson(path.join(paths.instanceDir(inst.id), 'mods.json'), {
    'sodium-test.jar': { source: 'modrinth', id: 'AANobbMI', fileId: 'ver1', title: 'Sodium' },
  });

  // Отслеживание активности, LAN-порта и сохранение времени в игре (и в профиль, и в сборку)
  friends.onLaunchStart(inst.id, { server: 'mc.example.com' });
  assert.ok(friends.getState().profile.activity.includes('mc.example.com'));
  friends.onGameLog(inst.id, '[Render thread/INFO]: Local game hosted on port 54321');
  assert.strictEqual(friends.getState().lanPorts[inst.id], 54321);
  await new Promise((r) => setTimeout(r, 25));
  friends.onLaunchStop(inst.id);
  assert.ok(friends.getState().profile.playtimeMs > 0);
  assert.ok((store.getInstance(inst.id).playtimeMs || 0) > 0);
  assert.strictEqual(friends.getState().lanPorts[inst.id], undefined);

  // Прямой обмен сборкой без кодов (манифест -> установка в 1 клик)
  const manifest = await friends.buildShareManifest(inst.id, {});
  assert.strictEqual(manifest.name, 'Сборка Друга');
  assert.strictEqual(manifest.items.length, 1);

  const installed = await friends.installSharedPack(manifest, () => {}, {
    providerFor: () => ({
      resolveFile: async () => ({
        fileName: 'sodium-test.jar',
        url: 'https://cdn.modrinth.com/data/AANobbMI/versions/ver1/sodium-test.jar',
        fileId: 'ver1',
        versionName: '0.6.0',
      }),
    }),
    download: async (_u, dest) => fs.writeFileSync(dest, 'jar-downloaded'),
  });
  assert.deepStrictEqual(installed.installed, ['Sodium']);
  assert.strictEqual(installed.skipped.length, 0);
  assert.ok(fs.existsSync(path.join(paths.gameDir(installed.instance.id), 'mods', 'sodium-test.jar')));

  // Прямой P2P-туннель по приглашению без кодов (TCP loopback -> hostWorld -> joinWorldInvite)
  const mcSrv = net.createServer((sock) => sock.on('data', (chunk) => sock.write(chunk)));
  await new Promise((resolve) => mcSrv.listen(0, '127.0.0.1', resolve));
  const mcPort = mcSrv.address().port;
  try {
    const { host } = await friends.inviteToWorld({ friendId: 'n-alex', instId: inst.id, lanPort: mcPort }, { noStun: true, endpoints: ['127.0.0.1'] });
    assert.strictEqual(host.mode, 'host');
    const inviteMsg = friends.getState().messages.find((m) => m.worldInvite);
    assert.ok(inviteMsg && inviteMsg.worldInvite);

    const join = await friends.joinWorldInvite(inviteMsg.worldInvite, { noLanBroadcast: true });
    assert.strictEqual(join.mode, 'join');
    assert.strictEqual(join.transport, 'tcp');
    assert.ok(join.localPort > 0);
    const echoed = await new Promise((resolve, reject) => {
      const cli = net.createConnection({ host: '127.0.0.1', port: join.localPort });
      let buf = '';
      cli.on('error', reject);
      cli.on('connect', () => cli.write('PING-VOXIRA'));
      cli.on('data', (d) => {
        buf += d.toString('utf8');
        if (buf.includes('PING-VOXIRA')) { cli.end(); resolve(buf); }
      });
    });
    assert.strictEqual(echoed, 'PING-VOXIRA');
  } finally {
    friends.stopP2P();
    await new Promise((resolve) => mcSrv.close(resolve));
  }

  // Звонок возможен только друзьям
  await assert.rejects(friends.callAction({ action: 'invite', to: 'Stranger' }), /Сначала добавьте игрока в друзья/);
  await assert.doesNotReject(friends.callAction({ action: 'invite', to: 'Alex' }));
  await assert.doesNotReject(friends.callAction({ action: 'hangup', to: 'Alex' }));
});

test('VORX-токены, привязка офлайн-UUID и локальный IPC-мост с запущенным процессом игры', async () => {
  useHome();
  const net = require('net');
  const vorx = lib('vorx-token');
  const { GameIpcServer } = lib('game-ipc');

  // 1. Детерминированная привязка OfflinePlayer UUID + защита от подмены
  const u1 = vorx.deriveOfflineUuid('TheLatestGameMC');
  const u2 = vorx.deriveOfflineUuid('TheLatestGameMC');
  assert.strictEqual(u1, u2);
  assert.match(u1, /^[0-9a-f]{32}$/);
  assert.strictEqual(vorx.assertBoundIdentity({ name: 'TheLatestGameMC', type: 'offline', uuid: u1 }).uuid, u1);
  assert.throws(() => vorx.assertBoundIdentity({ name: 'TheLatestGameMC', type: 'offline', uuid: '0'.repeat(32) }), /Нарушена привязка/);

  // 2. Кодирование и декодирование VORX-XXXX-XXXX билета
  const ticket = vorx.encodeVorxToken({ ip: '192.168.1.42', port: 44123, hostUuid: u1, sessionSecret: 'aabbccdd11' });
  assert.ok(ticket.startsWith('VORX-'));
  const decoded = vorx.decodeVorxToken(ticket);
  assert.strictEqual(decoded.ip, '192.168.1.42');
  assert.strictEqual(decoded.port, 44123);
  assert.strictEqual(decoded.hostUuidPrefix, u1.slice(0, 16));
  assert.strictEqual(decoded.sessionSecretHex, 'aabbccdd11');
  assert.throws(() => vorx.decodeVorxToken('BAD-123'), /VORX-/);

  // 3. Named Pipe / socket IPC с запущенным процессом игры (AUTH -> JOIN_SERVER + incoming START_CALL)
  const gotFromGame = [];
  const ipc = new GameIpcServer((instId, msg) => gotFromGame.push({ instId, msg }));
  const env = ipc.createChannel('pack-test');
  try {
    const cli = await new Promise((resolve, reject) => {
      const s = net.createConnection(env.VOXIRA_IPC_PIPE, () => resolve(s));
      s.on('error', reject);
    });
    const receivedByGame = [];
    let buf = '';
    cli.on('data', (d) => {
      buf += d.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) receivedByGame.push(JSON.parse(line));
      }
    });
    cli.write(JSON.stringify({ type: 'AUTH', token: env.VOXIRA_IPC_TOKEN, pid: 12345 }) + '\n');
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(ipc.isGameConnected('pack-test'), true);
    assert.ok(receivedByGame.some((m) => m.type === 'AUTH_OK'));

    assert.strictEqual(ipc.pushToGame('pack-test', { type: 'JOIN_SERVER', address: '127.0.0.1:45678', label: 'Мир Друга' }), true);
    cli.write(JSON.stringify({ type: 'START_CALL', friend: 'Alex' }) + '\n');
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(receivedByGame.some((m) => m.type === 'JOIN_SERVER' && m.address === '127.0.0.1:45678'));
    assert.ok(gotFromGame.some((g) => g.instId === 'pack-test' && g.msg.type === 'START_CALL' && g.msg.friend === 'Alex'));
    cli.destroy();
  } finally {
    ipc.destroyAll();
  }
});

test('Kivra: уведомления Windows в настройках, gzip-передача сборки другу и топик kivra/u1', async () => {
  useHome();
  const zlib = require('zlib');
  const store = lib('store');
  const friends = lib('friends');
  const fnet = lib('friends-net');

  assert.strictEqual(store.getPublicSettings().notifications, true);
  store.setSettings({ notifications: false });
  assert.strictEqual(store.getPublicSettings().notifications, false);
  assert.ok(fnet.topicForNick('Alex').startsWith('kivra/u1/'));

  // Входящий gzip-пакет сборки распаковывается и попадает в чат друга
  friends.addFriend('Alex');
  friends.acceptFriend('Alex');
  const pack = { v: 1, name: 'GzipPack', mcVersion: '1.21.4', loader: 'fabric', items: [] };
  const packGz = zlib.gzipSync(Buffer.from(JSON.stringify(pack), 'utf8')).toString('base64');
  friends._handleIncomingMessage({ v: 1, id: 'gz1', from: 'Alex', kind: 'pack_share', payload: { packGz }, ts: Date.now() });
  const msg = friends.getState().messages.find((m) => m.sharePack && m.sharePack.name === 'GzipPack');
  assert.ok(msg, 'сжатая сборка packGz должна появиться в чате друга');
});

test('ИИ build_modpack: создание сборки с модами, шейдерами и оптимизацией', async () => {
  useHome();
  const acts = lib('ai-actions');
  const store = lib('store');
  const mojang = lib('mojang');
  const mods = lib('mods');
  const rawReply = 'Готово!\n```json\n[{"action":"build_modpack","name":"SkyRealms","mcVersion":"1.21.4","loader":"fabric","memoryMb":6144,"mods":["sodium","iris"],"shaders":["bsl"],"resourcepacks":["faithless"],"optimize":true}]\n```';
  const ex = acts.extract(rawReply);
  assert.strictEqual(ex.actions.length, 1);
  assert.strictEqual(ex.actions[0].action, 'build_modpack');
  assert.deepStrictEqual(ex.actions[0].mods, ['sodium', 'iris']);

  const installedCalls = [];
  const realList = mojang.listVersions;
  const realSearch = mods.search;
  const realInstall = mods.install;
  const realOpt = mods.optimize;
  let optimized = false;
  mojang.listVersions = async () => [{ id: '1.21.4', type: 'release' }];
  mods.search = async (_instId, opts) => ({
    items: [{ id: opts.query + '-id', title: String(opts.query).toUpperCase(), source: opts.source || 'modrinth' }],
  });
  mods.install = async (instId, item) => {
    installedCalls.push({ instId, id: item.id, type: item.type });
    return [{ title: item.title, status: 'installed' }];
  };
  mods.optimize = async () => { optimized = true; return [{ name: 'Sodium', status: 'installed' }]; };
  try {
    const res = await acts.run(ex.actions[0], { deps: { modsProgress: () => {} } });
    assert.strictEqual(res.ok, true);
    const created = store.getInstance(res.instanceId);
    assert.strictEqual(created.name, 'SkyRealms');
    assert.strictEqual(created.mcVersion, '1.21.4');
    assert.strictEqual(created.loader, 'fabric');
    assert.strictEqual(created.memoryMb, 6144);
    assert.strictEqual(installedCalls.length, 4);
    assert.strictEqual(optimized, true);
  } finally {
    mojang.listVersions = realList;
    mods.search = realSearch;
    mods.install = realInstall;
    mods.optimize = realOpt;
  }
});

test('Скины: локальное применение для офлайн-аккаунта и упаковка KivraCustomSkin.zip в options.txt', async () => {
  useHome();
  const skins = lib('skins');
  const store = lib('store');
  const paths = lib('paths');
  store.saveAccountRaw({ id: 'off-1', type: 'offline', name: 'LocalSteve', uuid: '0'.repeat(32) });
  const skinItem = skins.addBuffer(tinyPng(64, 64, 7), 'Кастомный', 'slim');
  const applied = await skins.apply(skinItem.id, 'slim');
  assert.strictEqual(applied.appliedLocally, true);
  assert.strictEqual(applied.variant, 'slim');

  const cur = await skins.current(undefined, { force: true });
  assert.ok(cur.image && cur.image.startsWith('data:image/png;base64,'));
  assert.strictEqual(cur.variant, 'slim');
  assert.strictEqual(cur.localSkin, true);

  const ofAcc = await skins.ofAccount('off-1');
  assert.ok(ofAcc.image && ofAcc.variant === 'slim');

  const inst = store.createInstance({ name: 'SkinPackTest', mcVersion: '1.21.4', loader: 'vanilla' });
  const gdir = paths.ensure(paths.gameDir(inst.id));
  fs.writeFileSync(path.join(gdir, 'options.txt'), 'fov:0.5\nresourcePacks:["vanilla"]\n', 'utf8');
  const rp = skins.applyOfflineResourcePack(gdir, inst.mcVersion, store.selectedAccountRaw());
  assert.strictEqual(rp.active, true);
  assert.ok(fs.existsSync(rp.zipPath));
  const zipBuf = fs.readFileSync(rp.zipPath);
  assert.ok(zipBuf.includes(Buffer.from('pack.mcmeta')));
  assert.ok(zipBuf.includes(Buffer.from('assets/minecraft/textures/entity/steve.png')));
  assert.ok(zipBuf.includes(Buffer.from('assets/minecraft/textures/entity/player/wide/steve.png')));
  assert.ok(zipBuf.includes(Buffer.from('assets/minecraft/textures/entity/player/slim/alex.png')));
  const optsTxt = fs.readFileSync(path.join(gdir, 'options.txt'), 'utf8');
  assert.ok(optsTxt.includes('"file/KivraCustomSkin.zip"'));

  // Если скин не назначен — ресурспак и запись в options.txt аккуратно убираются
  skins.applyOfflineResourcePack(gdir, inst.mcVersion, null);
  assert.strictEqual(fs.existsSync(rp.zipPath), false);
  assert.ok(!fs.readFileSync(path.join(gdir, 'options.txt'), 'utf8').includes('KivraCustomSkin.zip'));
});

test('Друзья: ошибка чата без друзей и автоподтверждение из requestsOut при входящем chat', async () => {
  useHome();
  const store = lib('store');
  const friends = lib('friends');
  store.saveAccountRaw({ id: 'a1', type: 'offline', name: 'MePlayer', uuid: '1'.repeat(32) });
  assert.throws(() => friends.sendChat({ friendId: 'all', text: 'привет' }), /Сначала добавьте друга/);

  await friends.addFriend('PeerOne');
  assert.strictEqual(friends.getState().requestsOut.length, 1);
  // Даже если packet friend_acc пропал, входящее сообщение chat автоматически подтверждает дружбу
  friends._handleIncomingMessage({ from: 'PeerOne', kind: 'chat', payload: { text: 'ку!' }, ts: Date.now() });
  assert.strictEqual(friends.getState().friends.length, 1);
  assert.strictEqual(friends.getState().requestsOut.length, 0);
  assert.ok(friends.getState().messages.some((m) => m.text === 'ку!'));
});

test('Друзья: входящий звонок call_invite доставляется даже до friend_acc', async () => {
  useHome();
  const store = lib('store');
  const friends = lib('friends');
  store.saveAccountRaw({ id: 'a1', type: 'offline', name: 'ReceiverUser', uuid: '2'.repeat(32) });

  const signals = [];
  const off = friends.onEvent((ev) => {
    if (ev && ev.type === 'signal') signals.push(ev.payload);
  });
  try {
    friends._handleIncomingMessage({
      from: 'CallerPeer',
      kind: 'call_invite',
      payload: { video: true },
      accType: 'offline',
      ts: Date.now(),
    });
    assert.ok(signals.some((s) => s.from === 'CallerPeer' && s.kind === 'call_invite' && s.data.video === true));
    assert.ok(friends.getState().friends.some((f) => f.name === 'CallerPeer'));
  } finally {
    off();
  }
});

test('Хранилище и автовосстановление: битый или обнулённый instance.json восстанавливается из .bak и по логам/модам', () => {
  useHome();
  const store = lib('store');
  const imp = lib('importers');
  const paths = lib('paths');

  // 1) Восстановление из .bak при обнулении instance.json (нулевые байты после сбоя)
  const inst = store.createInstance({ name: 'Мой Мир 1.21.11', mcVersion: '1.21.11', loader: 'fabric', loaderVersion: '0.20.1' });
  store.saveInstance({ ...inst, memoryMb: 6144 });
  const jf = path.join(paths.instanceDir(inst.id), 'instance.json');
  assert.ok(fs.existsSync(jf + '.bak'));
  fs.writeFileSync(jf, Buffer.alloc(128, 0));
  assert.strictEqual(store.listInstances()[0].name, 'Мой Мир 1.21.11');
  assert.strictEqual(store.getInstance(inst.id).memoryMb, 6144);

  // 2) Даже если нет ни instance.json, ни .bak — repairInstances восстанавливает по saves/logs
  fs.unlinkSync(jf);
  fs.unlinkSync(jf + '.bak');
  const logsDir = paths.ensure(path.join(paths.gameDir(inst.id), 'logs'));
  fs.writeFileSync(path.join(logsDir, 'latest.log'), '[21:11:04] [main/INFO]: Loading Minecraft 1.21.11 with Fabric Loader 0.20.1\n', 'utf8');
  assert.strictEqual(store.listInstances().length, 0);
  const fixed = imp.repairInstances();
  assert.ok(fixed.includes(inst.id));
  const back = store.listInstances()[0];
  assert.strictEqual(back.mcVersion, '1.21.11');
  assert.strictEqual(back.loader, 'fabric');
  assert.strictEqual(back.loaderVersion, '0.20.1');
});

test('Стриминг и захват экрана: настройка Sodium и Dynamic FPS без потери качества графики', () => {
  const dir = useHome();
  const launch = lib('launch');
  const cfgDir = path.join(dir, 'mc-stream', 'config');
  fs.mkdirSync(cfgDir, { recursive: true });
  const sodiumPath = path.join(cfgDir, 'sodium-options.json');
  const dynPath = path.join(cfgDir, 'dynamic_fps.json');
  fs.writeFileSync(sodiumPath, JSON.stringify({
    quality: { hidden_fluid_culling: true },
    performance: { use_no_error_g_l_context: true, use_entity_culling: true },
    advanced: { cpu_render_ahead_limit: 3 },
  }, null, 2));
  fs.writeFileSync(dynPath, JSON.stringify({
    states: { unfocused: { frame_rate_target: 30, run_garbage_collector: true } },
  }, null, 2));

  const res = launch.tuneStreamingCaptureConfigs(path.join(dir, 'mc-stream'));
  assert.deepStrictEqual(res, { sodium: true, dynamicFps: true });
  const sod = JSON.parse(fs.readFileSync(sodiumPath, 'utf8'));
  assert.strictEqual(sod.performance.use_no_error_g_l_context, false);
  assert.strictEqual(sod.advanced.cpu_render_ahead_limit, 1);
  assert.strictEqual(sod.quality.hidden_fluid_culling, true, 'настройки качества не тронуты');
  const dyn = JSON.parse(fs.readFileSync(dynPath, 'utf8'));
  assert.strictEqual(dyn.states.unfocused.run_garbage_collector, false);
});

test('Чат друзей: вложения (GIF/файлы), закрепление, ответы и удаление сообщений', () => {
  const dir = useHome();
  const friends = lib('friends');
  const zlib = require('zlib');

  // Добавляем друга напрямую через addFriend с host чтобы он сразу появился в friends
  friends.addFriend('Alex@127.0.0.1:4446');
  const gifDataUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const m1 = friends.sendChat({
    friendId: 'all',
    text: 'Лови гифку',
    attachment: { name: 'dance.gif', mime: 'image/gif', size: 42, dataUrl: gifDataUrl },
  });
  assert.ok(m1.id);
  assert.strictEqual(m1.attachment.mime, 'image/gif');
  assert.strictEqual(m1.attachment.name, 'dance.gif');
  assert.strictEqual(m1.pinned, false);

  // Крупный файл (4 МБ — раньше был лимит 2.5 МБ) теперь принимается без ограничений и сохраняется на диск
  const bigBuf = Buffer.alloc(4 * 1024 * 1024, 65);
  const bigMsg = friends.sendChat({
    friendId: 'all',
    text: 'Большой файл',
    attachment: { name: 'huge.bin', mime: 'application/octet-stream', size: bigBuf.length, dataUrl: `data:application/octet-stream;base64,${bigBuf.toString('base64')}` },
  });
  assert.ok(bigMsg.attachment && bigMsg.attachment.filePath && fs.existsSync(bigMsg.attachment.filePath), 'большой файл сохранён в chat-files без лимита');
  assert.strictEqual(bigMsg.attachment.size, 4 * 1024 * 1024);

  // Чанковая передача файла (file_chunk) собирает файл на стороне получателя
  const chunkRaw = Buffer.from('HelloUnlimitedFileTransfer1234567890');
  const half = Math.ceil(chunkRaw.length / 2);
  friends._handleIncomingMessage({
    v: 1, id: 'fc-2', from: 'Alex', kind: 'file_chunk',
    payload: { transferId: 'tr-1', msgId: 'msg-chunk-1', toAll: true, name: 'modpack.mrpack', mime: 'application/zip', size: chunkRaw.length, index: 1, total: 2, data: chunkRaw.subarray(half).toString('base64') },
    ts: Date.now(),
  });
  friends._handleIncomingMessage({
    v: 1, id: 'fc-1', from: 'Alex', kind: 'file_chunk',
    payload: { transferId: 'tr-1', msgId: 'msg-chunk-1', toAll: true, text: 'Лови модпак', name: 'modpack.mrpack', mime: 'application/zip', size: chunkRaw.length, index: 0, total: 2, data: chunkRaw.subarray(0, half).toString('base64') },
    ts: Date.now(),
  });
  const chunkedMsg = friends.getState().messages.find((x) => x.id === 'msg-chunk-1');
  assert.ok(chunkedMsg && chunkedMsg.attachment && chunkedMsg.attachment.name === 'modpack.mrpack');
  assert.strictEqual(fs.readFileSync(chunkedMsg.attachment.filePath).toString(), chunkRaw.toString());

  // Закрепление и открепление
  const pinned = friends.pinMessage(m1.id, true);
  assert.strictEqual(pinned.pinned, true);
  assert.strictEqual(friends.getState().messages.find((x) => x.id === m1.id).pinned, true);

  // Ответ на сообщение
  const m2 = friends.sendChat({ friendId: 'all', text: 'Ок!', replyTo: { id: m1.id, from: m1.from, text: m1.text } });
  assert.strictEqual(m2.replyTo.id, m1.id);

  // Входящее сообщение со сжатым вложением (attGz) и входящее закрепление (chat_pin)
  const attGz = zlib.gzipSync(Buffer.from(JSON.stringify({ name: 'pic.png', mime: 'image/png', size: 10, dataUrl: gifDataUrl }), 'utf8')).toString('base64');
  friends._handleIncomingMessage({ v: 1, id: 'in-att-1', from: 'Alex', kind: 'chat', payload: { id: 'in-att-1', text: '', attGz, toAll: true }, ts: Date.now() });
  const incoming = friends.getState().messages.find((x) => x.id === 'in-att-1');
  assert.ok(incoming && incoming.attachment && incoming.attachment.name === 'pic.png');
  friends._handleIncomingMessage({ v: 1, id: 'in-pin-1', from: 'Alex', kind: 'chat_pin', payload: { id: 'in-att-1', pinned: true }, ts: Date.now() });
  assert.strictEqual(friends.getState().messages.find((x) => x.id === 'in-att-1').pinned, true);

  // Удаление сообщения
  assert.strictEqual(friends.deleteMessage(m2.id), true);
  assert.strictEqual(friends.getState().messages.some((x) => x.id === m2.id), false);
});

test('Оптимизация mods.list: кэширование meta и обновление при записи', () => {
  const dir = useHome();
  const store = lib('store');
  const mods = lib('mods');
  const P = lib('paths');
  const inst = store.createInstance({ name: 'FastPack', mcVersion: '1.21.1', loader: 'fabric' });
  const modsDir = P.ensure(path.join(P.gameDir(inst.id), 'mods'));
  fs.writeFileSync(path.join(modsDir, 'a.jar'), 'jar-a');
  fs.writeFileSync(path.join(modsDir, 'b.jar.disabled'), 'jar-b');

  const first = mods.list(inst.id, 'mod');
  assert.strictEqual(first.length, 2);
  const second = mods.list(inst.id, 'mod');
  assert.strictEqual(second.length, 2);
  mods.toggle(inst.id, 'a.jar', false, 'mod');
  const afterToggle = mods.list(inst.id, 'mod');
  assert.strictEqual(afterToggle.find((x) => x.fileName === 'a.jar').enabled, false);
});

test('Bedrock: проверка обновлений через winget и обновление', async () => {
  const bedrock = lib('bedrock');
  if (process.platform !== 'win32') return;
  const resNew = await bedrock.checkUpdate('release', {
    detect: async () => ({ supported: true, release: '1.21.50.07', preview: null }),
    execFile: (_cmd, args, _opts, cb) => {
      assert.strictEqual(args[0], 'upgrade');
      cb(null, 'Minecraft for Windows 9NBLGGH2JHXJ 1.21.50.07 1.21.60.10 msstore\n', '');
    },
  });
  assert.strictEqual(resNew.available, true);
  assert.strictEqual(resNew.current, '1.21.50.07');
  assert.strictEqual(resNew.latest, '1.21.60.10');

  const resSame = await bedrock.checkUpdate('release', {
    detect: async () => ({ supported: true, release: '1.21.60.10', preview: null }),
    execFile: (_cmd, _args, _opts, cb) => cb(null, 'No available upgrade found.\n', ''),
  });
  assert.strictEqual(resSame.available, false);
});

test('Тема лаунчера: кастомное фото или видео для фона (themeBg)', () => {
  const dir = useHome();
  const store = lib('store');
  const vid = path.join(dir, 'theme-bg.mp4');
  fs.writeFileSync(vid, 'fake-mp4');
  const upd = store.setSettings({ themeBg: { kind: 'video', filePath: vid, name: 'cyberpunk.mp4', opacity: 0.7 } });
  assert.ok(upd.themeBg && upd.themeBg.kind === 'video');
  assert.strictEqual(upd.themeBg.name, 'cyberpunk.mp4');
  assert.strictEqual(upd.themeBg.opacity, 0.7);
  assert.ok(String(upd.themeBg.url).startsWith('file://'));
  const cleared = store.setSettings({ themeBg: null });
  assert.strictEqual(cleared.themeBg, null);
});

test('Модпаки: список версий и установка/смена по конкретному fileId', async () => {
  const modpacks = lib('modpacks');
  let requested = null;
  const fakeProvider = {
    async listFiles({ id, type }) {
      requested = { id, type };
      return [
        { fileId: 'v2', name: '2.0.0', versionType: 'release', mc: '1.21.4', date: '2026-01-02' },
        { fileId: 'v1', name: '1.0.0', versionType: 'release', mc: '1.21.1', date: '2025-12-01' },
      ];
    },
  };
  const list = await modpacks.versions({ source: 'modrinth', id: 'pack-xyz' }, { providerFor: () => fakeProvider });
  assert.deepStrictEqual(requested, { id: 'pack-xyz', type: 'modpack' });
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[1].fileId, 'v1');
});

test('modpacks: импорт CurseForge сохраняет source=curseforge и не перебивается identify на Modrinth', async () => {
  const dir = useHome();
  const mp = lib('modpacks');
  const mods = lib('mods');
  const packZip = path.join(dir, 'cf-pack.zip');
  fs.writeFileSync(packZip, makeZip([
    {
      name: 'manifest.json',
      data: Buffer.from(JSON.stringify({
        manifestType: 'minecraftModpack',
        name: 'CF Pack',
        version: '1.0',
        minecraft: { version: '1.20.1', modLoaders: [{ id: 'fabric-0.15.0', primary: true }] },
        files: [{ projectID: 12345, fileID: 999, required: true }],
      })),
    },
  ]));
  const jarBytes = Buffer.from('fake-jar-bytes');
  const sha1 = crypto.createHash('sha1').update(jarBytes).digest('hex');
  const deps = {
    providerFor: (s) => {
      if (s === 'curseforge') {
        return {
          filesByIds: async () => [{ id: 999, fileName: 'cool-mod-1.0.jar', displayName: 'Cool Mod 1.0', downloadUrl: 'https://cf.example/cool.jar', hashes: [{ algo: 1, value: sha1 }] }],
        };
      }
      if (s === 'modrinth') {
        return {
          byHashes: async () => ({ [sha1]: { project_id: 'mr-id', id: 'v1', version_number: '1.0.0', name: 'Cool Mod' } }),
          projectsByIds: async () => [{ id: 'mr-id', title: 'Cool Mod', icon_url: '' }],
        };
      }
      throw new Error('unexpected source ' + s);
    },
    download: async (_url, dest) => { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, jarBytes); },
  };
  const res = await mp.importFile(packZip, () => {}, deps);
  await mods.identify(res.instance.id, 'mod', deps);
  const listed = mods.list(res.instance.id, 'mod');
  assert.strictEqual(listed.length, 1);
  assert.strictEqual(listed[0].source, 'curseforge');
  assert.strictEqual(listed[0].id, '12345');
  assert.strictEqual(listed[0].title, 'Cool Mod 1.0');
});

test('mods.removeDuplicates: работает с локальными файлами с запятыми и апострофами', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'Dupes Special', mcVersion: '1.20.1', loader: 'fabric' });
  const mdir = P.ensure(path.join(P.gameDir(inst.id), 'mods'));
  const a = path.join(mdir, "mod, v1'!.jar");
  const b = path.join(mdir, "mod, v2'!.jar");
  fs.writeFileSync(a, 'same-content');
  fs.writeFileSync(b, 'same-content');
  fs.utimesSync(a, new Date(1000), new Date(1000));
  fs.utimesSync(b, new Date(2000), new Date(2000));
  const res = await mods.removeDuplicates(inst.id, 'mod');
  assert.strictEqual(res.moved, 1);
  assert.strictEqual(fs.existsSync(b), true);
  assert.strictEqual(fs.existsSync(a), false);
});

test('mods.identify: перепроверяет ранее не найденные файлы после добавления ключа CurseForge', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const cf = lib('providers/curseforge');
  const inst = store.createInstance({ name: 'CF Retry', mcVersion: '1.20.1', loader: 'fabric' });
  const mdir = P.ensure(path.join(P.gameDir(inst.id), 'mods'));
  const jar = path.join(mdir, 'cf-only.jar');
  const bytes = Buffer.from('cf-only-jar');
  fs.writeFileSync(jar, bytes);
  const fp = cf.fingerprint(bytes);
  process.env.CUBIC_CURSEFORGE_KEY = '';
  try {
    const deps = {
      providerFor: (s) => {
        if (s === 'modrinth') return { byHashes: async () => ({}), projectsByIds: async () => [] };
        return {
          byFingerprints: async () => ({ [String(fp)]: { modId: '555', fileId: '777', displayName: 'CF Only 1.0', fileName: 'cf-only.jar' } }),
          getProject: async () => ({ title: 'CF Only', icon: 'https://cf.example/icon.png' }),
        };
      },
    };
    const r1 = await mods.identify(inst.id, 'mod', deps);
    assert.strictEqual(r1.identified, 0);
    process.env.CUBIC_CURSEFORGE_KEY = 'cf-test-key';
    const r2 = await mods.identify(inst.id, 'mod', deps);
    assert.strictEqual(r2.identified, 1);
    const listed = mods.list(inst.id, 'mod');
    assert.strictEqual(listed[0].source, 'curseforge');
    assert.strictEqual(listed[0].id, '555');
  } finally {
    delete process.env.CUBIC_CURSEFORGE_KEY;
  }
});

test('store: кастомная иконка сборки (iconUrl) и прозрачность фона темы до 1.0', () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const inst = store.createInstance({ name: 'Icon Pack', mcVersion: '1.20.1', loader: 'fabric' });
  const iconPath = path.join(P.instanceDir(inst.id), 'icon-123.png');
  fs.writeFileSync(iconPath, 'png');
  inst.iconFile = 'icon-123.png';
  store.saveInstance(inst);
  const got = store.getInstance(inst.id);
  assert.ok(got.iconUrl && got.iconUrl.startsWith('file://') && got.iconUrl.includes('icon-123.png'));
  const bgPath = path.join(P.ensure(P.get().base), 'theme-bg-1.png');
  fs.writeFileSync(bgPath, 'png');
  const pub = store.setSettings({ themeBg: { kind: 'image', filePath: bgPath, name: 'bg.png', opacity: 1 } });
  assert.strictEqual(pub.themeBg.opacity, 1);
});

test('mods.install manual + identify: ручной CurseForge-мод не перебивается на Modrinth', async () => {
  const dir = useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'CF Manual', mcVersion: '1.21.11', loader: 'fabric' });
  const jarBytes = Buffer.from('zakoopt-jar');
  const hash = sha1(jarBytes);
  const deps = {
    providerFor: (s) => {
      if (s === 'curseforge') {
        return {
          resolveFile: async () => ({ fileName: 'zakoopt-2.1.8.jar', manual: true, pageUrl: 'https://www.curseforge.com/x/files/1', fileId: '99', versionName: '2.1.8+1.21.11', deps: [] }),
          getProject: async () => ({ title: 'ZakoOpt', icon: 'https://cf.example/zako.png' }),
        };
      }
      return {
        byHashes: async () => ({ [hash]: { project_id: 'mr-zako', id: 'v1', version_number: '2.1.8', name: 'ZakoOpt' } }),
        projectsByIds: async () => [{ id: 'mr-zako', title: 'ZakoOpt', icon_url: '' }],
      };
    },
    download: async () => {},
  };
  const res = await mods.install(inst.id, { source: 'curseforge', id: '888', title: 'ZakoOpt', type: 'mod' }, () => {}, deps);
  assert.strictEqual(res[0].status, 'manual');
  fs.writeFileSync(path.join(P.ensure(path.join(P.gameDir(inst.id), 'mods')), 'zakoopt-2.1.8.jar'), jarBytes);
  const idRes = await mods.identify(inst.id, 'mod', deps);
  assert.strictEqual(idRes.identified, 1);
  const listed = mods.list(inst.id, 'mod');
  assert.strictEqual(listed[0].source, 'curseforge');
  assert.strictEqual(listed[0].id, '888');
});

test('importers: импорт сборки из CurseForge App сохраняет source=curseforge в mods.json', async () => {
  const home = useHome();
  const importers = lib('importers');
  const mods = lib('mods');
  const cfInst = path.join(home, 'curseforge', 'minecraft', 'Instances', 'MyCFPack');
  fs.mkdirSync(path.join(cfInst, 'mods'), { recursive: true });
  fs.writeFileSync(path.join(cfInst, 'mods', 'zakoopt.jar'), 'jar');
  fs.writeFileSync(path.join(cfInst, 'minecraftinstance.json'), JSON.stringify({
    name: 'MyCFPack',
    gameVersion: '1.21.1',
    baseModLoader: { name: 'fabric-0.16.0' },
    installedAddons: [{ addonID: 777, name: 'ZakoOpt', thumbnailUrl: 'https://cf.example/z.png', installedFile: { id: 55, fileNameOnDisk: 'zakoopt.jar', displayName: '2.1.8' } }],
  }));
  importers.allow(cfInst);
  const out = await importers.importInstance(cfInst);
  const listed = mods.list(out.instance.id, 'mod');
  assert.strictEqual(listed[0].source, 'curseforge');
  assert.strictEqual(listed[0].id, '777');
});

test('store.duplicateInstance: клонирует сборку с модами, mods.json, иконкой и пропускает logs', () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const inst = store.createInstance({ name: 'Base Pack', mcVersion: '1.21.1', loader: 'fabric', memoryMb: 6144 });
  store.updateInstance(inst.id, { group: 'Survival' });
  const srcDir = P.instanceDir(inst.id);
  const srcGame = P.gameDir(inst.id);
  fs.mkdirSync(path.join(srcGame, 'mods'), { recursive: true });
  fs.mkdirSync(path.join(srcGame, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(srcGame, 'mods', 'a.jar'), 'mod-a');
  fs.writeFileSync(path.join(srcGame, 'logs', 'latest.log'), 'old-log');
  fs.writeFileSync(path.join(srcDir, 'mods.json'), JSON.stringify({ 'a.jar': { source: 'curseforge', id: '11', title: 'Mod A' } }));
  fs.writeFileSync(path.join(srcDir, 'icon-9.png'), 'png');
  const cur = store.getInstance(inst.id);
  cur.iconFile = 'icon-9.png';
  store.saveInstance(cur);

  const copy = store.duplicateInstance(inst.id);
  assert.strictEqual(copy.name, 'Base Pack (копия)');
  assert.strictEqual(copy.group, 'Survival');
  assert.strictEqual(copy.memoryMb, 6144);
  assert.ok(copy.iconUrl && copy.iconUrl.includes('icon-9.png'));
  assert.strictEqual(fs.readFileSync(path.join(P.gameDir(copy.id), 'mods', 'a.jar'), 'utf8'), 'mod-a');
  assert.strictEqual(fs.existsSync(path.join(P.gameDir(copy.id), 'logs')), false);
  const copyMeta = store.readJson(path.join(P.instanceDir(copy.id), 'mods.json'), {});
  assert.strictEqual(copyMeta['a.jar'].source, 'curseforge');
});

test('modpacks.checkUpdate: не предлагает откат с 16.0.0-alpha.2 на старый релиз 14.1.2', async () => {
  useHome();
  const store = lib('store');
  const modpacks = lib('modpacks');
  const inst = store.createInstance({ name: 'FO Alpha', mcVersion: '1.21.11', loader: 'fabric' });
  inst.modpack = { source: 'modrinth', id: '1KVo5zza', fileId: 'f-alpha2', name: 'Fabulously Optimized', version: '16.0.0-alpha.2', files: [] };
  store.saveInstance(inst);

  const list = [
    { fileId: 'f-alpha2', name: '16.0.0-alpha.2', versionType: 'alpha', date: '2026-12-01' },
    { fileId: 'f-rel14', name: '14.1.2', versionType: 'release', date: '2026-10-01' },
  ];
  const deps = {
    providerFor: () => ({
      listFiles: async () => list,
      resolveFile: async () => ({ fileId: 'f-rel14', versionName: '14.1.2' }),
    }),
  };
  const r1 = await modpacks.checkUpdate(inst.id, deps);
  assert.strictEqual(r1.available, false);

  list.unshift({ fileId: 'f-alpha3', name: '16.0.0-alpha.3', versionType: 'alpha', date: '2026-12-10' });
  const r2 = await modpacks.checkUpdate(inst.id, deps);
  assert.strictEqual(r2.available, true);
  assert.strictEqual(r2.latest, '16.0.0-alpha.3');
});

test('telemetry: отправка уведомления о входе (Discord webhook и свой сервер), без URL не отправляет', async () => {
  const telemetry = lib('telemetry');
  assert.strictEqual(await telemetry.reportLogin({ name: 'Steve', type: 'msa' }, { url: '' }), false);

  const sent = [];
  const fakeFetch = async (url, opts) => { sent.push({ url, body: JSON.parse(opts.body) }); return new Response('ok', { status: 200 }); };

  assert.strictEqual(await telemetry.reportLogin({ event: 'login', name: 'Alex', type: 'msa', uuid: 'u1' }, { url: 'https://discord.com/api/webhooks/1/abc', fetch: fakeFetch }), true);
  assert.strictEqual(sent[0].body.embeds[0].title, 'Вход в аккаунт');
  assert.strictEqual(sent[0].body.embeds[0].fields[1].value, 'Лицензия Microsoft');

  assert.strictEqual(await telemetry.reportLogin({ event: 'launch', name: 'Notch', type: 'ely', mcVersion: '1.21.1', loader: 'fabric' }, { url: 'http://localhost:3080/', fetch: fakeFetch }), true);
  assert.strictEqual(sent[1].body.name, 'Notch');
  assert.strictEqual(sent[1].body.type, 'ely');
  assert.strictEqual(sent[1].body.mcVersion, '1.21.1');
});

test('друзья: сообщение ждёт подтверждения, не теряется и не двоится', async () => {
  useHome();
  const store = lib('store');
  store.saveAccountRaw({ id: 'a1', type: 'offline', name: 'Me', uuid: 'b'.repeat(32) });
  const friends = lib('friends');
  const real = lib('friends-net').createTransport();
  const sent = [];
  friends._useTransport({ ...real, start: async () => {}, stop() {}, reconnect() {}, sendTo: async (to, kind, payload) => { sent.push({ to, kind, payload }); return true; } });
  try {
    friends.startNetwork();
    await friends.addFriend('Alex').catch(() => {});
    friends._handleIncomingMessage({ from: 'Alex', kind: 'friend_acc', ts: Date.now() });
    const id = friends.getState().friends[0].id;
    const m = friends.sendChat({ friendId: id, text: 'привет' });
    const st = () => friends.getState().messages.find((x) => x.id === m.id).status;
    assert.strictEqual(st(), 'wait', 'отправлено — ещё не значит доставлено');
    friends._handleIncomingMessage({ from: 'Mallory', kind: 'chat_ack', payload: { ids: [m.id] }, ts: Date.now() });
    assert.strictEqual(st(), 'wait', 'чужое подтверждение не считается');
    friends._handleIncomingMessage({ from: 'Alex', kind: 'chat_ack', payload: { ids: [m.id] }, ts: Date.now() });
    assert.strictEqual(st(), 'ok');
    const n = friends.getState().messages.length;
    const inc = { from: 'Alex', kind: 'chat', ack: 1, payload: { id: 'x1', text: 'ответ' }, ts: Date.now() };
    friends._handleIncomingMessage(inc);
    friends._handleIncomingMessage(inc);
    assert.strictEqual(friends.getState().messages.length, n + 1, 'повтор не показываем дважды');
    assert.strictEqual(sent.filter((x) => x.kind === 'chat_ack' && x.payload.ids[0] === 'x1').length, 2, 'но подтверждаем оба раза');
  } finally { friends.shutdown(); friends._useTransport(real); }
});

test('ai-actions: доступ к лаунчеру — настройки по списку, данные без ключей, друзья', async () => {
  useHome();
  const store = lib('store');
  const acts = lib('ai-actions');
  assert.strictEqual(acts.sanitize({ action: 'set_setting', key: 'javaPath', value: 'C:/evil.exe' }), null, 'путь к Java менять нельзя');
  assert.strictEqual(acts.sanitize({ action: 'set_setting', key: 'geminiKey', value: 'x' }), null);
  assert.strictEqual(acts.sanitize({ action: 'set_setting', key: 'constructor', value: 'x' }), null);
  assert.strictEqual(acts.sanitize({ action: 'open_page', page: 'evil' }), null);
  const run = (a) => acts.run(acts.sanitize(a), { fallbackId: null, deps: { runningIds: () => [] } });
  await run({ action: 'set_setting', key: 'showStats', value: false });
  assert.strictEqual(store.getPublicSettings().showStats, false);
  await assert.rejects(run({ action: 'set_setting', key: 'theme', value: 'нет такой' }), /Такого значения/);
  store.setSettings({ geminiKey: 'SECRET-KEY-123' });
  const r = await run({ action: 'look', what: 'settings' });
  assert.ok(r.data.includes('showStats=false') && !/SECRET|Key/.test(r.data));
  for (const what of ['friends', 'system', 'stats']) assert.ok((await run({ action: 'look', what })).data);
  const inst = store.createInstance({ name: 'P', mcVersion: '1.21.4', loader: 'fabric' });
  for (const what of ['mods', 'worlds', 'screenshots', 'log']) assert.ok((await run({ action: 'look', what, instance: inst.id })).data.includes('P'), what);
  await assert.rejects(run({ action: 'send_message', friend: 'Кто-то', text: 'x' }), /не найден в списке/);
  await assert.rejects(run({ action: 'stop_game', instance: inst.id }), /не запущена/);
});

test('ai-actions: полное управление сборкой (update_instance, duplicate_instance, delete_instance) и дата сборки', async () => {
  useHome();
  mockFetch();
  route('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', {
    versions: [{ id: '1.21.4', type: 'release', url: 'https://x/1.21.4.json' }],
  });
  const store = lib('store');
  const actions = lib('ai-actions');
  const inst = store.createInstance({ name: 'Old Pack', mcVersion: '1.20.1', loader: 'fabric' });
  store.updateInstance(inst.id, { createdAt: 1700000000000 });
  assert.strictEqual(store.getInstance(inst.id).createdAt, 1700000000000);

  const u = await actions.run(
    { action: 'update_instance', instance: inst.id, name: 'New Pack', mcVersion: '1.21.4', loader: 'neoforge', memoryMb: 6144 },
    { fallbackId: null, deps: {} }
  );
  assert.strictEqual(u.ok, true);
  const updated = store.getInstance(inst.id);
  assert.strictEqual(updated.name, 'New Pack');
  assert.strictEqual(updated.mcVersion, '1.21.4');
  assert.strictEqual(updated.loader, 'neoforge');
  assert.strictEqual(updated.memoryMb, 6144);

  const dup = await actions.run({ action: 'duplicate_instance', instance: inst.id }, { fallbackId: null, deps: {} });
  assert.strictEqual(dup.ok, true);
  assert.strictEqual(store.getInstance(dup.instanceId).name, 'New Pack (копия)');

  await assert.rejects(
    actions.run({ action: 'delete_instance', instance: inst.id }, { fallbackId: null, deps: { runningIds: () => [inst.id] } }),
    /остановите/
  );
  const del = await actions.run({ action: 'delete_instance', instance: dup.instanceId }, { fallbackId: null, deps: { runningIds: () => [] } });
  assert.strictEqual(del.ok, true);
  assert.throws(() => store.getInstance(dup.instanceId));
});

test('mods.checkUpdates: не предлагает чужую версию MC, откат на старую или ту же версию', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'Update Guard', mcVersion: '1.20.1', loader: 'forge' });
  const mdir = P.ensure(path.join(P.gameDir(inst.id), 'mods'));
  for (const fn of ['imm.jar', 'knights.jar', 'sound.jar', 'dungeons.jar', 'real.jar']) {
    fs.writeFileSync(path.join(mdir, fn), 'jar');
  }
  fs.writeFileSync(path.join(P.instanceDir(inst.id), 'mods.json'), JSON.stringify({
    'imm.jar': { source: 'modrinth', id: 'imm', title: 'ImmediatelyFast', fileId: 'f1', version: '1.2.4+1.20.1' },
    'knights.jar': { source: 'modrinth', id: 'knights', title: 'Knights And Castles', fileId: 'f2', version: '1.0.6+beta' },
    'sound.jar': { source: 'modrinth', id: 'sound', title: 'Sound Physics Remastered', fileId: 'f3', version: 'forge-1.20.1-1.5.1' },
    'dungeons.jar': { source: 'modrinth', id: 'dungeons', title: 'When Dungeons Arise', fileId: 'f4', version: '1.0.2' },
    'real.jar': { source: 'modrinth', id: 'real', title: 'Real Update', fileId: 'f5', version: 'forge-1.20.1-1.5.1' },
  }));
  const replies = {
    imm: { fileId: 'n1', versionName: '1.5.6+1.20.4-forge', fileName: 'ImmediatelyFast-1.5.6+1.20.4-forge.jar' },
    knights: { fileId: 'n2', versionName: '1.0.0', fileName: 'knights-1.0.0.jar' },
    sound: { fileId: 'n3', versionName: 'forge-1.20.1-1.4.10', fileName: 'sound-physics-1.4.10.jar' },
    dungeons: { fileId: 'n4', versionName: '1.0.2', fileName: 'dungeons-1.0.2.jar' },
    real: { fileId: 'n5', versionName: 'forge-1.20.1-1.5.2', fileName: 'real-1.5.2.jar' },
  };
  const res = await mods.checkUpdates(inst.id, 'mod', {
    providerFor: () => ({ resolveFile: async ({ id }) => replies[id] }),
  });
  assert.strictEqual(res.updates.length, 1);
  assert.strictEqual(res.updates[0].id, 'real');
});

test('имена файлов с цветовыми кодами (§d) чистятся, а не отклоняются', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  assert.strictEqual(mods.cleanFileName('§dHelpful CPvP Pack.zip'), 'Helpful CPvP Pack.zip');
  assert.strictEqual(mods.cleanFileName('§l§6Gold§r Pack ✦.zip'), 'Gold Pack.zip');
  assert.strictEqual(mods.cleanFileName('§.zip'), 'file.zip');
  assert.strictEqual(mods.cleanFileName('Normal-Pack_1.2.zip'), 'Normal-Pack_1.2.zip');
  assert.throws(() => mods.safeFileName('../x.zip', 'resourcepack'));
  const inst = store.createInstance({ name: 'R', mcVersion: '1.20.1', loader: 'fabric' });
  // добавление файла с «§» в имени
  const src = path.join(tmp(), '§dHelpful CPvP Pack.zip');
  fs.writeFileSync(src, 'zip');
  const add = mods.addFiles(inst.id, 'resourcepack', [src]);
  assert.deepStrictEqual(add.added, ['Helpful CPvP Pack.zip']);
  // уже лежащий файл переименовывается, а options.txt обновляется, чтобы пак остался включён
  const rp = path.join(P.gameDir(inst.id), 'resourcepacks');
  fs.writeFileSync(path.join(rp, '§aOld Pack.zip'), 'x');
  fs.writeFileSync(path.join(P.gameDir(inst.id), 'options.txt'), 'resourcePacks:["vanilla","file/§aOld Pack.zip"]\n');
  const names = mods.list(inst.id, 'resourcepack').map((x) => x.fileName).sort();
  assert.deepStrictEqual(names, ['Helpful CPvP Pack.zip', 'Old Pack.zip']);
  assert.ok(fs.readFileSync(path.join(P.gameDir(inst.id), 'options.txt'), 'utf8').includes('"file/Old Pack.zip"'));
  mods.toggle(inst.id, 'Old Pack.zip', false, 'resourcepack');
  assert.ok(fs.existsSync(path.join(rp, 'Old Pack.zip.disabled')));
});

test('providers.listFiles: возвращает версию Minecraft (mc) для модпаков', async () => {
  mockFetch();
  route(/api\.modrinth\.com\/v2\/project\/fo\/version/, [
    { id: 'v1', version_number: '16.0.0-alpha.3', version_type: 'alpha', date_published: '2026-12-15', game_versions: ['1.21.11'] },
  ]);
  const mr = lib('providers/modrinth');
  const mrList = await mr.listFiles({ id: 'fo', type: 'modpack' });
  assert.strictEqual(mrList[0].mc, '1.21.11');

  route(/api\.curseforge\.com\/v1\/mods\/99\/files/, {
    data: [{ id: 55, displayName: 'Pack 2.0', fileName: 'pack.zip', releaseType: 1, fileDate: '2026-12-15', gameVersions: ['1.21.4', 'Fabric'] }],
  });
  const cf = lib('providers/curseforge').create('k');
  const cfList = await cf.listFiles({ id: '99', type: 'modpack' });
  assert.strictEqual(cfList[0].mc, '1.21.4');
});

// ---------- 1.6: вылеты, копии миров, статистика, откат ----------
test('вылет: разбор причин по выводу игры', () => {
  const { diagnose } = lib('crash');
  const cases = [
    ["Mod 'Iris' (iris) 1.7.0 requires version 0.5.8 or later of mod 'Sodium' (sodium), which is missing!", 'missing-dep', 'iris', 'sodium'],
    ["\t - Mod 'Foo Bar' (foobar) 2.1 requires any version of fabric-api, which is missing!", 'missing-dep', 'foobar', 'fabric-api'],
    ["Mod 'Iris' (iris) 1.7.0 requires version 0.5.8 or later of mod 'Sodium' (sodium), but only the wrong version is present: 0.4.1!", 'dep-version', 'iris', 'sodium'],
    ["Mod 'Lithium' (lithium) 0.12 requires version 1.21.1 of 'Minecraft' (minecraft), but only the wrong version is present: 1.20.1!", 'mc-version', 'lithium'],
    ["Mod 'X' (x) 1 requires version 0.16.0 or later of mod 'Fabric Loader' (fabricloader), but only the wrong version is present: 0.15.1!", 'loader-old', 'x'],
    ["Mod 'X' (x) 1 requires version 21 or later of 'OpenJDK 64-Bit Server VM' (java), but only the wrong version is present: 17!", 'java-old'],
    ["Missing or unsupported mandatory dependencies:\n\tMod ID: 'geckolib', Requested by: 'mowzies', Expected range: '[4.2,)', Actual version: '[MISSING]'", 'missing-dep', 'mowzies', 'geckolib'],
    ["Mod §emowzies§r requires §6geckolib§r §o4.2 or above§r\nCurrently, §6geckolib§r is §onot installed", 'missing-dep', 'mowzies', 'geckolib'],
    ["Mod 'A' (a) 1.0 is incompatible with any version of mod 'B' (b), but a matching version is present: 2!", 'incompatible', 'a', 'b'],
    ['java.lang.OutOfMemoryError: Java heap space', 'memory-low'],
    ['Error occurred during initialization of VM\nCould not reserve enough space for 16777216KB object heap', 'memory-high'],
    ['Unrecognized VM option \'UseMagicGC\'\nError: Could not create the Java Virtual Machine.', 'jvm-args'],
    ['java.lang.UnsupportedClassVersionError: net/x/Main has been compiled by a more recent version of the Java Runtime (class file version 65.0), this version of', 'java-old'],
    ["RuntimeException: Could not execute entrypoint stage 'main' due to errors, provided by 'badmod'!", 'mod-error', 'badmod'],
    ['Mixin apply for mod sodium failed sodium.mixins.json:X', 'mod-error', 'sodium'],
    ['java.util.zip.ZipException: zip END header not found\n at C:\\game\\mods\\Cool Mod-1.2.jar', 'broken-jar'],
    ['GLFW error 65542: WGL: The driver does not appear to support OpenGL', 'gpu'],
    ['NullPointerException\n\tat TRANSFORMER/minecraft@1.21/net.X\n\tat TRANSFORMER/create@6.0/com.Y', 'suspect', 'create'],
    ['Stopping!', 'unknown'],
  ];
  for (const [text, kind, modId, needId] of cases) {
    const d = diagnose('[main/INFO]: Loading Minecraft\n' + text + '\n');
    assert.strictEqual(d.kind, kind, text);
    assert.strictEqual(d.modId, modId, text);
    assert.strictEqual(d.needId, needId, text);
  }
  assert.strictEqual(diagnose(cases[12][0]).vars.java, '21');
  assert.strictEqual(diagnose(cases[15][0]).file, 'Cool Mod-1.2.jar');
});

test('вылет: исправления находят файл мода и применяются', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const crash = lib('crash');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'C', mcVersion: '1.20.1', loader: 'fabric', memoryMb: 2048 });
  const dir = path.join(P.gameDir(inst.id), 'mods');
  fs.mkdirSync(dir, { recursive: true });
  const jar = (id) => makeZip([{ name: 'fabric.mod.json', data: Buffer.from(JSON.stringify({ schemaVersion: 1, id })) }]);
  fs.writeFileSync(path.join(dir, 'aaa.jar'), jar('other'));
  fs.writeFileSync(path.join(dir, 'strange-name.jar'), jar('badmod'));
  fs.mkdirSync(path.join(P.gameDir(inst.id), 'crash-reports'));
  fs.writeFileSync(path.join(P.gameDir(inst.id), 'crash-reports', 'crash-1.txt'), "Could not execute entrypoint stage 'main' due to errors, provided by 'badmod'");
  const r = await crash.analyze(inst.id, { lines: ['x'], since: Date.now() - 1000, code: 1 });
  assert.deepStrictEqual([r.kind, r.report, r.fixes[0].type, r.fixes[0].file], ['mod-error', 'crash-1.txt', 'disable', 'strange-name.jar']);
  await crash.applyFix(inst.id, r.fixes[0]);
  assert.strictEqual(mods.list(inst.id).find((m) => m.fileName === 'strange-name.jar').enabled, false);
  // старый отчёт к новому запуску не относится
  assert.strictEqual((await crash.analyze(inst.id, { lines: [], since: Date.now() + 60000, code: 1 })).kind, 'unknown');
  await assert.rejects(crash.applyFix(inst.id, { type: 'install', id: 'whatever' }), /Неизвестное/);
  await assert.rejects(crash.applyFix(inst.id, { type: 'disable', file: '../x.jar' }), /Недопустимое/);
  assert.throws(() => crash.reportPath(inst.id, '..\\..\\a.txt'));
  assert.strictEqual(crash.memoryFix({ memoryMb: 4096 }, 'up', 16384), 6144);
  assert.strictEqual(crash.memoryFix({ memoryMb: 6144 }, 'up', 8192), null);
  assert.strictEqual(crash.memoryFix({ memoryMb: 16384 }, 'down', 8192), 4096);
});

test('миры: копия, экономия места, восстановление, лимит копий', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const worlds = lib('worlds');
  const inst = store.createInstance({ name: 'W', mcVersion: '1.20.1', loader: 'vanilla' });
  const w = path.join(P.gameDir(inst.id), 'saves', 'Мой мир');
  fs.mkdirSync(path.join(w, 'region'), { recursive: true });
  const put = (f, s) => fs.writeFileSync(path.join(w, f), s);
  put('level.dat', 'one'); put('region/r.0.0.mca', 'chunks'); put('session.lock', 'l');
  assert.deepStrictEqual((await worlds.backupAll(inst.id)).made, ['Мой мир']);
  assert.deepStrictEqual((await worlds.backupAll(inst.id)).made, [], 'мир не менялся — новая копия не нужна');
  put('level.dat', 'second');
  assert.strictEqual((await worlds.backupAll(inst.id)).made.length, 1);
  let l = (await worlds.list(inst.id))[0];
  assert.strictEqual(l.copies.length, 2);
  assert.strictEqual(l.copies[0].copied, 6, 'скопирован только изменившийся файл');
  const data = (at) => path.join(worlds.backupsRoot(inst.id), 'Мой мир', String(at), 'data');
  assert.ok(!fs.existsSync(path.join(data(l.copies[0].at), 'session.lock')));
  assert.strictEqual(fs.readFileSync(path.join(data(l.copies[1].at), 'level.dat'), 'utf8'), 'one');

  // восстановление: нынешний мир уходит в копию, а изменения в мире не портят архив
  put('level.dat', 'third!!'); put('extra.dat', 'e');
  await worlds.restore(inst.id, 'Мой мир', l.copies[1].at);
  assert.strictEqual(fs.readFileSync(path.join(w, 'level.dat'), 'utf8'), 'one');
  assert.ok(!fs.existsSync(path.join(w, 'extra.dat')));
  put('region/r.0.0.mca', 'CHANGED');
  l = (await worlds.list(inst.id))[0];
  assert.strictEqual(l.copies[0].reason, 'restore');
  assert.strictEqual(fs.readFileSync(path.join(data(l.copies[0].at), 'level.dat'), 'utf8'), 'third!!');
  for (const c of l.copies) assert.strictEqual(fs.readFileSync(path.join(data(c.at), 'region', 'r.0.0.mca'), 'utf8'), 'chunks');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(w)), ['Мой мир']);

  // ручные копии не вытесняются автоматическими
  await worlds.backup(inst.id, 'Мой мир');
  for (let i = 0; i < 5; i++) { put('level.dat', 'n' + 'x'.repeat(i + 10)); await worlds.backupAll(inst.id, { keep: 3 }); }
  l = (await worlds.list(inst.id))[0];
  assert.deepStrictEqual([l.copies.filter((c) => c.reason === 'manual').length, l.copies.filter((c) => c.reason !== 'manual').length], [1, 3]);
  // большой мир сам не копируется, удалённый — восстанавливается
  put('level.dat', 'big');
  assert.deepStrictEqual((await worlds.backupAll(inst.id, { limit: 1 })).big, ['Мой мир']);
  fs.rmSync(w, { recursive: true });
  l = (await worlds.list(inst.id))[0];
  assert.strictEqual(l.exists, false);
  await worlds.restore(inst.id, 'Мой мир', l.copies[0].at);
  assert.ok(fs.existsSync(path.join(w, 'level.dat')));
  await assert.rejects(worlds.backup(inst.id, '../x'), /Некорректное/);
  await assert.rejects(worlds.restore(inst.id, 'Мой мир', '..'), /не найдена/);
});

test('статистика: полночь, серия дней, любимая сборка', () => {
  useHome();
  const store = lib('store');
  const stats = lib('stats');
  const a = store.createInstance({ name: 'A', mcVersion: '1.20.1', loader: 'vanilla' });
  const b = store.createInstance({ name: 'B', mcVersion: '1.20.1', loader: 'vanilla' });
  const now = new Date(2026, 4, 10, 15).getTime();
  stats.add(a.id, new Date(2026, 4, 8, 23, 0).getTime(), new Date(2026, 4, 9, 2, 0).getTime());
  stats.add(b.id, new Date(2026, 4, 9, 12, 0).getTime(), new Date(2026, 4, 9, 13, 0).getTime());
  stats.launched(a.id);
  const s = stats.summary({ days: 7, now });
  assert.strictEqual(s.days.length, 7);
  assert.deepStrictEqual(s.days.slice(-3).map((d) => d.ms / 3600000), [1, 3, 0]);
  assert.deepStrictEqual([s.streak, s.activeDays, s.items[0].name, s.items[0].launches, s.best.day], [2, 2, 'A', 1, '2026-05-09']);
  store.deleteInstance(a.id);
  const gone = stats.summary({ days: 7, now }).items[0];
  assert.deepStrictEqual([gone.name, gone.exists], ['A', false]);
});

test('откат мода: возвращает прежний файл, в том числе с тем же именем', async () => {
  useHome();
  const store = lib('store');
  const P = lib('paths');
  const mods = lib('mods');
  const inst = store.createInstance({ name: 'R', mcVersion: '1.20.1', loader: 'fabric' });
  let cur = { fileId: '1', fileName: 'm.jar', versionName: '1.0' };
  let fail = false;
  const deps = {
    providerFor: () => ({ resolveFile: async () => ({ url: 'https://x/m', deps: [], ...cur }), getProject: async () => ({ title: 'M' }) }),
    download: async (u, dest) => { if (fail) throw new Error('сеть'); fs.writeFileSync(dest, 'v' + cur.versionName); },
  };
  const file = (n) => path.join(P.gameDir(inst.id), 'mods', n);
  const hist = () => fs.readdirSync(path.join(P.instanceDir(inst.id), 'mod-history')).length;
  await mods.install(inst.id, { source: 'modrinth', id: 'M' }, () => {}, deps);
  assert.strictEqual(mods.list(inst.id)[0].prev, undefined);
  cur = { fileId: '2', fileName: 'm.jar', versionName: '2.0' };
  await mods.update(inst.id, 'm.jar', 'mod', () => {}, deps);
  assert.strictEqual(mods.list(inst.id)[0].prev.version, '1.0');
  cur = { fileId: '3', fileName: 'm-3.jar', versionName: '3.0' };
  fail = true;
  await assert.rejects(mods.update(inst.id, 'm.jar', 'mod', () => {}, deps), /сеть/);
  assert.strictEqual(mods.list(inst.id)[0].prev.version, '1.0', 'неудачное обновление не портит откат');
  assert.strictEqual(hist(), 1);
  fail = false;
  await mods.update(inst.id, 'm.jar', 'mod', () => {}, deps);
  assert.strictEqual(hist(), 1);
  mods.toggle(inst.id, 'm-3.jar', false);
  assert.strictEqual(mods.rollback(inst.id, 'm-3.jar').version, '2.0');
  assert.strictEqual(fs.readFileSync(file('m.jar.disabled'), 'utf8'), 'v2.0');
  assert.ok(!fs.existsSync(file('m-3.jar.disabled')));
  const l = mods.list(inst.id);
  assert.deepStrictEqual([l.length, l[0].version, l[0].enabled, l[0].prev], [1, '2.0', false, undefined]);
  assert.throws(() => mods.rollback(inst.id, 'm.jar'), /не сохранилась/);
  await mods.update(inst.id, 'm.jar', 'mod', () => {}, deps);
  mods.remove(inst.id, 'm-3.jar');
  assert.strictEqual(hist(), 0);
});

// ---------- запуск ----------
(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('  ✓', t.name);
    } catch (e) {
      failed++;
      console.log('  ✗', t.name, '\n     ', (e && e.stack ? e.stack : String(e)).split('\n').slice(0, 6).join('\n      '));
    }
  }
  console.log(`\n${tests.length - failed}/${tests.length} тестов прошло`);
  process.exit(failed ? 1 : 0);
})();
