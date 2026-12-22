'use strict';
// Смоук-тест интерфейса: выполняет src/renderer/app.js на минимальной подделке DOM
// и проходит основные сценарии. Ловит ошибки выполнения (опечатки, undefined, неверные вызовы api).
// Это НЕ замена проверки в настоящем Electron — вёрстка и стили здесь не проверяются.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

class Node {}
class TextNode extends Node {
  constructor(t) { super(); this.nodeType = 3; this.textContent = String(t); }
}
class El extends Node {
  constructor(tag) {
    super();
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {};
    this.style = { cssText: '' }; this.className = ''; this.parent = null; this.hidden = false; this.dataset = {};
    this.open = false; this.disabled = false; this.value = ''; this.checked = false;
    this.scrollTop = 0; this.scrollHeight = 0; this.clientHeight = 0;
    this.classList = { toggle: (c, on) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); on ? s.add(c) : s.delete(c); this.className = [...s].join(' '); } };
  }
  append(...kids) {
    for (const k of kids) {
      const n = typeof k === 'string' ? new TextNode(k) : k; n.parent = this; this.children.push(n);
      // <script src="lang/xx.js"> — выполняем настоящий языковой файл, как браузер
      if (n.tagName === 'SCRIPT' && n.src && global.__loadScript) setTimeout(() => global.__loadScript(n), 0);
    }
  }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  before(...kids) { const p = this.parent; const i = p.children.indexOf(this); for (const k of kids) k.parent = p; p.children.splice(i, 0, ...kids); }
  get firstChild() { return this.children[0] || null; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  showModal() { this.open = true; }
  close() { this.open = false; for (const f of this.listeners.close || []) f(); }
  focus() {}
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = [new TextNode(v)]; }
  walk(fn) { for (const c of this.children) { if (c.nodeType === 1) { fn(c); c.walk(fn); } } }
  queryAll(sel) {
    const out = [];
    const test = sel.startsWith('#') ? (e) => e.attrs.id === sel.slice(1) : (e) => e.className.split(/\s+/).includes(sel.slice(1));
    this.walk((e) => test(e) && out.push(e));
    return out;
  }
  querySelector(sel) { return this.queryAll(sel)[0] || null; }
}

const body = new El('body');
const mk = (tag, attrs = {}) => { const e = new El(tag); Object.assign(e.attrs, attrs); e.className = attrs.class || ''; body.append(e); return e; };
for (const id of ['brand', 'history', 'route-title', 'run-chip', 'rail', 'main']) mk('div', { id });
mk('div', { id: 'statusbar' }).hidden = true;
mk('span', { id: 'status-text' });
mk('div', { id: 'status-fill' });
mk('div', { id: 'toasts' });

const document = {
  body,
  createElement: (t) => new El(t),
  createElementNS: (_ns, t) => new El(t),
  createTextNode: (t) => new TextNode(t),
  querySelector: (s) => body.querySelector(s),
  querySelectorAll: (s) => body.queryAll(s),
  documentElement: { dataset: {} },
};

// ---------- поддельное API основного процесса ----------
const calls = [];
const handlers = {};
let noAccounts = false;
let cfKeySaved = false;
let geminiSaved = false;
let lang = 'ru';
const inst = { id: 'pack-1a2b', name: 'Моя сборка', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.15.9', memoryMb: 4096, createdAt: 2, lastPlayed: 5, modpack: { name: 'Моя сборка', version: '1.0', source: 'modrinth', id: 'MP', fileId: 'mp-v1' } };
const vanilla = { id: 'van-0000', name: 'Чистая', mcVersion: '1.21', loader: 'vanilla', loaderVersion: null, memoryMb: 4096, createdAt: 1, lastPlayed: null };
const settings = () => ({ language: lang, hasGeminiKey: geminiSaved, aiProvider: 'gemini', aiKeysSet: geminiSaved ? ['gemini'] : [], aiModels: {}, aiBaseUrl: '', aiModel: '', hasCurseforgeKey: cfKeySaved, curseforgeBuiltin: false, hasMsClientId: true, msBuiltin: true, theme: "dark", searchLimit: 20, javaPath: '', defaultMemoryMb: 4096 });
  let accountState = null;
  const friendsMock = {
    profile: { name: 'Steve', type: 'msa', uuid: 'u', playtimeMs: 7200000, activity: 'В лаунчере', net: { globalOnline: true, lanPort: 4446 } },
    friends: [],
    requestsIn: [{ id: 'in-bob', name: 'Bob', type: 'offline', uuid: '', ts: 1 }],
    requestsOut: [],
    nearby: [{ name: 'NearbyGuy', type: 'offline', activity: 'В лаунчере', requested: false }],
    messages: [],
    p2p: null,
    lanPorts: { 'pack-1a2b': 51234 },
  };
  const api = {
    platform: 'win32',
    pathFor: (f) => f.path || '',
    async call(ch, ...args) {
      calls.push([ch, ...args]);
      switch (ch) {
        case 'instances:list': return [inst, vanilla];
        case 'accounts:list': return accountState || (noAccounts ? { selected: null, list: [] } : { selected: 'a1', list: [{ id: 'a1', type: 'msa', name: 'Steve', uuid: 'u' }] });
        case 'accounts:elyLogin': {
          if (!args[2]) throw new Error('Аккаунт защищён двухфакторной аутентификацией — введите код 2FA');
          accountState = { selected: 'e1', list: [{ id: 'a1', type: 'msa', name: 'Steve', uuid: 'u' }, { id: 'e1', type: 'ely', name: 'ElyPlayer', uuid: 'e'.repeat(32) }] };
          return accountState.list[1];
        }
      case 'theme:pickBg': {
        const bg = { kind: 'video', name: 'bg.mp4', opacity: 0.5, url: 'file:///C:/bg.mp4' };
        return { ...settings(), themeBg: bg };
      }
      case 'theme:clearBg': return { ...settings(), themeBg: null };
      case 'settings:get': return settings();
      case 'settings:set': if (typeof args[0].geminiKey === 'string') geminiSaved = !!args[0].geminiKey; if (args[0].aiKey) geminiSaved = !!args[0].aiKey.key; if (args[0].curseforgeKey) cfKeySaved = true; if (args[0].language) lang = args[0].language; return settings();
      case 'launch:running': return [];
      case 'launch:start': return null;
      case 'loaders:versions': return args[0] === 'fabric' ? [{ version: '0.16.0', stable: true }, { version: '0.15.8', stable: true }, { version: '0.17.0-beta.1', stable: false }] : [];
      case 'modpacks:checkUpdate': return { known: true, available: true, current: '1.0', latest: '2.0' };
      case 'modpacks:update': return { instance: inst, added: 5, removed: 1, skipped: [], version: '2.0' };
      case 'modpacks:export': return { file: 'x.mrpack', linked: 3, included: 2 };
      case 'mods:duplicates': return [];
      case 'bedrock:classes': return [{ id: '1', name: 'Addons' }, { id: '2', name: 'Maps' }];
      case 'bedrock:search': return args[0] && args[0].source === 'curseforge'
        ? { total: 1, items: [{ source: 'curseforge', id: '7', title: 'Lucky Blocks', description: 'd', downloads: 9, author: 'a', url: 'https://www.curseforge.com/minecraft-bedrock/addons/lucky' }] }
        : { total: 1, items: [{ source: 'mcpedl', id: 'mcpedl:101', title: 'Actions & Stuff', description: 'Анимации', downloads: 500, author: 'Oreville', url: 'https://mcpedl.com/actions-and-stuff/', downloadUrl: 'https://edge.forgecdn.net/files/1/actions.mcpack', fileName: 'actions.mcpack' }] };
      case 'bedrock:installContent': return { title: (args[0] && args[0].title) || 'Lucky Blocks', file: 'lucky.mcpack' };
      case 'bedrock:detect': return { supported: true, release: '1.21.120', preview: null };
      case 'bedrock:checkUpdate': return { supported: true, installed: true, available: true, current: '1.21.120', latest: '1.21.130' };
      case 'bedrock:update': return { ok: true, version: '1.21.130' };
      case 'versions:list': return [{ id: '1.20.1', type: 'release' }, { id: '24w01a', type: 'snapshot' }];
      case 'mods:list': return [
        { fileName: 'a-1.jar', enabled: true, title: 'Мод А', source: 'modrinth', version: '1.0', dep: false, size: 2097152 },
        { fileName: 'b-1.jar', enabled: false, title: 'Другой', source: null, version: null, dep: false, size: 1024 },
      ];
      case 'mods:checkUpdates': return { updates: [{ fileName: 'a-1.jar', title: 'Мод А', source: 'modrinth', id: 'A', current: '1.0', latest: '2.0' }], failed: 0, checked: 1 };
      case 'mods:update': return [{ title: 'Мод А', status: 'updated' }];
      case 'mods:addFiles': return { added: ['x.jar'], skipped: [{ name: 'y.txt', reason: 'Недопустимое имя файла' }] };
      case 'mods:search': return { total: 1, items: [{ source: args[1].source, id: 'P1', slug: 'p', title: 'Крутой мод', description: '<b>html?</b>', icon: null, downloads: 12345, author: 'me', url: 'https://modrinth.com/mod/p' }] };
      case 'mods:versions': return [{ fileId: 'v9', name: '9.0', versionType: 'release', date: '2024-05-01T00:00:00Z' }];
      case 'mods:install': return [{ title: 'Крутой мод', status: 'installed' }, { title: 'Зависимость', status: 'installed', dep: true }, { title: 'Ручной', status: 'manual', url: 'https://www.curseforge.com/x' }];
      case 'mods:categories': return [{ id: 'adventure', name: 'adventure' }, { id: 'minigame', name: 'minigame' }];
      case 'screenshots:list': return [
        { instId: 'pack-1a2b', instName: 'Моя сборка', mcVersion: '1.20.1', file: 'a.png', mtime: 2000000000000, size: 1000 },
        { instId: 'van-0000', instName: 'Чистая', mcVersion: '1.21', file: 'b.png', mtime: 1000000000000, size: 5000 },
      ];
      case 'stats:summary': return { days: Array.from({ length: args[0] }, (_, i) => ({ day: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, ms: i % 2 ? 3600000 : 0 })), items: [{ id: 'pack-1a2b', name: 'Моя сборка', exists: true, ms: 1, allMs: 7200000, launches: 2 }], streak: 1, periodMs: 3600000, allMs: 7200000, activeDays: 3, best: { day: '2026-01-02', ms: 3600000 }, launches: 2 };
      case 'worlds:list': return [{ name: 'Дом', exists: true, size: 5242880, played: 5, icon: null, copies: [{ at: '2026-01-02T03:04:05.000Z', reason: 'auto', size: 100, copied: 100 }] }];
      case 'worlds:backup': case 'worlds:restore': case 'mods:rollback': return { title: 'Мод А' };
      case 'crash:fix': return true;
      case 'screenshots:wide': case 'screenshots:thumb': return 'data:image/jpeg;base64,AAAA';
      case 'skins:list': return [{ id: 'aaaaaaaaaaaa', name: 'Мой скин', variant: 'classic', addedAt: 1 }];
      case 'skins:image': return 'data:image/png;base64,AAAA';
      case 'skins:current': return { name: 'Steve', variant: 'classic', image: null };
      case 'skins:apply': return { id: 'aaaaaaaaaaaa', variant: args[1] };
      case 'skins:update': return null;
      case 'mods:toggle': case 'mods:remove': case 'instances:update': return null;
      case 'ai:models': return [{ id: 'gemini-flash-latest', name: 'Gemini Flash' }];
      case 'ai:connect': if (!/^AIza/.test(args[0])) throw new Error('Ключ не подошёл ни одному ИИ.'); geminiSaved = true; return { provider: 'gemini', name: 'Google Gemini', models: 3, settings: settings() };
      case 'ai:providers': return [{ id: 'gemini', name: 'Google Gemini', free: true, keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…' }, { id: 'openai', name: 'OpenAI (ChatGPT)', keyUrl: 'https://platform.openai.com/api-keys' }, { id: 'ollama', name: 'Ollama', free: true, local: true, noKey: true }];
      case 'ai:chat': return { text: 'Причина — **Sodium** конфликтует с `OptiFine`.\n- Удалите OptiFine\n- Запустите снова', model: 'gemini-flash-latest' };
      case 'import:scan': return [
        { id: 'prism', name: 'Prism Launcher', found: [{ path: 'C:/p/Fab', kind: 'prism', name: 'Фабрик из Призма', mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.15.11', stats: { mods: 42, saves: 3, resourcepacks: 1, shaderpacks: 0 } }] },
        { id: 'modrinth', name: 'Modrinth App', found: [
          { path: 'C:/m/A', kind: 'modrinth', name: 'Альфа', mcVersion: '1.21.1', loader: 'fabric', loaderVersion: null, stats: { mods: 5, saves: 0, resourcepacks: 0, shaderpacks: 0 } },
          { path: 'C:/m/B', kind: 'modrinth', name: 'Бета', mcVersion: '1.20.1', loader: 'neoforge', loaderVersion: '20.4.1', stats: { mods: 9, saves: 1, resourcepacks: 0, shaderpacks: 0 } },
          { path: 'C:/m/C', kind: 'modrinth', name: 'Без версии', mcVersion: null, loader: 'vanilla', loaderVersion: null, stats: { mods: 0, saves: 1, resourcepacks: 0, shaderpacks: 0 } },
          { path: 'C:/m/D', kind: 'modrinth', name: 'Старая', mcVersion: '1.19.2', loader: 'forge', loaderVersion: null, imported: true, stats: { mods: 1, saves: 0, resourcepacks: 0, shaderpacks: 0 } }] },
        { id: 'curseforge', name: 'CurseForge', found: [] },
      ];
      case 'import:instance': return { instance: { ...inst, id: 'imp-3', name: args[1].name }, stats: { mods: 42, saves: 3, resourcepacks: 1, shaderpacks: 0 } };
      case 'import:pickFolder': return null;
      case 'modpacks:importFile': return [{ name: 'p.mrpack', result: { instance: { ...inst, id: 'imp-1', name: 'Импортированная' }, skipped: [{ title: 'locked.jar', reason: 'нельзя', url: 'https://www.curseforge.com/projects/2' }] } }];
      case 'modpacks:search': return { total: 1, items: [{ source: args[0].source, id: 'MP', title: 'Большой модпак', description: 'd', downloads: 5, author: 'x', url: 'https://modrinth.com/modpack/mp' }] };
      case 'modpacks:versions': return [
        { fileId: 'mp-v2', name: '2.0.0', versionType: 'release', mc: '1.21.4', date: '2026-01-02' },
        { fileId: 'mp-v1', name: '1.0.0', versionType: 'beta', mc: '1.21.1', date: '2025-12-01' },
      ];
      case 'modpacks:install': return { instance: { ...inst, id: 'imp-2', name: 'Из каталога' }, skipped: [] };
      case 'instances:create': return { ...inst, id: 'new-1' };
      case 'clipboard:write': return true;
      case 'friends:state': return JSON.parse(JSON.stringify(friendsMock));
      case 'friends:add': {
        const name = String(args[0] || '').trim();
        const item = { id: 'fr-' + (friendsMock.friends.length + 1), name, online: true, activity: 'В лаунчере', playtimeMs: 120000 };
        friendsMock.friends.unshift(item);
        return { request: item, autoAccepted: true };
      }
      case 'friends:accept': {
        const name = String(args[0] || '').trim();
        friendsMock.requestsIn = friendsMock.requestsIn.filter((r) => r.name !== name);
        const fr = { id: 'fr-' + name.toLowerCase(), name, online: true, activity: 'В лаунчере', playtimeMs: 0 };
        friendsMock.friends.unshift(fr);
        return fr;
      }
      case 'friends:decline': {
        const name = String(args[0] || '').trim();
        friendsMock.requestsIn = friendsMock.requestsIn.filter((r) => r.name !== name);
        friendsMock.requestsOut = friendsMock.requestsOut.filter((r) => r.name !== name);
        return true;
      }
      case 'friends:remove': friendsMock.friends = friendsMock.friends.filter((x) => x.id !== args[0]); return true;
      case 'friends:chat': {
        const msg = {
          id: 'm-' + (friendsMock.messages.length + 1),
          friendId: (args[0] && args[0].friendId) || 'all',
          from: 'Steve',
          me: true,
          text: (args[0] && args[0].text) || '',
          sharePack: (args[0] && args[0].sharePack) || null,
          worldInvite: (args[0] && args[0].worldInvite) || null,
          attachment: (args[0] && args[0].attachment) || null,
          replyTo: (args[0] && args[0].replyTo) || null,
          pinned: false,
          time: Date.now(),
        };
        friendsMock.messages.push(msg);
        return msg;
      }
      case 'friends:pinMessage': {
        const hit = friendsMock.messages.find((m) => m.id === (args[0] && args[0].id));
        if (hit) hit.pinned = args[0] && typeof args[0].pinned === 'boolean' ? args[0].pinned : !hit.pinned;
        return hit || null;
      }
      case 'friends:deleteMessage': {
        const id = args[0] && typeof args[0] === 'object' ? args[0].id : args[0];
        friendsMock.messages = friendsMock.messages.filter((m) => m.id !== id);
        return true;
      }
      case 'friends:pickAttachment': return { name: 'funny.gif', mime: 'image/gif', size: 42, dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' };
      case 'friends:saveAttachment': return { saved: true, path: 'C:\\Downloads\\funny.gif' };
      case 'friends:sharePack': {
        const pack = { v: 1, name: 'Моя сборка', mcVersion: '1.20.1', loader: 'fabric', items: [{ type: 'mod', fileName: 'a.jar', title: 'Мод А' }] };
        friendsMock.messages.push({ id: 'm-pack', friendId: (args[0] && args[0].friendId) || 'all', from: 'Steve', me: true, text: 'Поделился сборкой «Моя сборка»', sharePack: pack, time: Date.now() });
        return { pack, sentTo: ['Alex'] };
      }
      case 'friends:installPack': return { instance: { ...inst, id: 'imp-pack', name: 'Моя сборка' }, installed: ['Мод А'], skipped: [] };
      case 'friends:inviteWorld': {
        friendsMock.p2p = { mode: 'host', inviteId: 'inv-1', lanPort: 51234, instId: (args[0] && args[0].instId) || 'pack-1a2b', instanceName: 'Моя сборка', peers: 0 };
        const invite = { inviteId: 'inv-1', from: 'Steve', instanceName: 'Моя сборка', endpoints: ['127.0.0.1'], listenPort: 50000, token: 't' };
        friendsMock.messages.push({ id: 'm-inv', friendId: (args[0] && args[0].friendId) || 'all', from: 'Steve', me: true, text: 'Приглашает в мир «Моя сборка»', worldInvite: invite, time: Date.now() });
        return { host: friendsMock.p2p, sentTo: ['Alex'] };
      }
      case 'friends:joinWorld': friendsMock.p2p = { mode: 'join', inviteId: 'inv-1', from: 'Alex', transport: 'tcp', address: '127.0.0.1:45678', localPort: 45678, instanceName: 'Мир друга' }; return friendsMock.p2p;
      case 'friends:joinAndConnect': friendsMock.p2p = { mode: 'join', inviteId: 'inv-1', from: 'Alex', transport: 'tcp', address: '127.0.0.1:45678', localPort: 45678, instanceName: 'Мир друга', hotConnected: false }; return friendsMock.p2p;
      case 'friends:stopP2P': friendsMock.p2p = null; return true;
      case 'friends:callAction': return true;
      case 'friends:p2pBridge': return true;
      case 'shell:openExternal': return null;
      default: return null;
    }
  },
  on(ch, cb) { (handlers[ch] = handlers[ch] || []).push(cb); return () => {}; },
};

const rejections = [];
process.on('unhandledRejection', (e) => rejections.push(e));

const ctx = vm.createContext({
  document, window: { api, addEventListener() {} }, Node, console, setTimeout, clearTimeout, setInterval, clearInterval, confirm: () => true, Date, Object, Promise, Set, Number, String, Array, Map, JSON, Math,
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8'), ctx, { filename: 'i18n.js' });
global.__loadScript = (el) => {
  const f = path.join(__dirname, '..', 'src', 'renderer', String(el.src));
  if (!fs.existsSync(f)) return el.onerror && el.onerror();
  vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: el.src });
  if (el.onload) el.onload();
};
for (const f of ['extras.js', 'calls.js', 'app.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', f), 'utf8'), ctx, { filename: f });

// ---------- помощники ----------
const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const text = (el) => el.textContent;
const all = (root, pred) => { const out = []; root.walk((e) => pred(e) && out.push(e)); return out; };
const btn = (txt, root = body) => {
  const found = all(root, (e) => e.tagName === 'BUTTON' && text(e).trim() === txt);
  assert.ok(found.length, `нет кнопки «${txt}». Есть: ${all(root, (e) => e.tagName === 'BUTTON').map((b) => text(b) || b.attrs.title).join(' | ')}`);
  return found[0];
};
const byTitle = (t, root = body) => {
  const found = all(root, (e) => e.attrs.title === t);
  assert.ok(found.length, `нет элемента с подсказкой «${t}»`);
  return found[0];
};
const click = async (el, ev = { stopPropagation() {} }) => { for (const f of el.listeners.click || []) await f(ev); await tick(); };
const plain = (x) => JSON.parse(JSON.stringify(x));
const lastCall = (ch) => plain([...calls].reverse().find((c) => c[0] === ch));
const dialogs = () => all(body, (e) => e.tagName === 'DIALOG' && e.open);
const main = () => body.querySelector('#main');
const cards = () => all(main(), (e) => e.className === 'icard');
const run = (code) => vm.runInContext(code, ctx);

(async () => {
  await tick(30);
  const checks = [];
  const step = async (name, fn) => {
    try { await fn(); checks.push(['ok', name]); } catch (e) { checks.push(['FAIL', name, e.message]); }
    for (const d of dialogs()) d.close();
  };

  await step('библиотека: карточки, кнопки, значки SVG, чип запуска, поиск по названию', async () => {
    assert.ok(text(main()).includes('Моя сборка') && text(main()).includes('Чистая'));
    assert.ok(text(main()).includes('1.20.1 · 1.0'), 'версия модпака отображается на карточке сборки');
    assert.ok(!text(main()).includes('Как вас зовут'), 'при наличии аккаунта приветствия быть не должно');
    btn('Импорт'); btn('Новая сборка');
    assert.ok(text(body.querySelector('#run-chip')).includes('Нет активных сборок'));
    assert.ok(cards().length === 2);
    const q = all(main(), (e) => e.attrs.placeholder === 'Поиск по сборкам')[0];
    q.value = 'чист';
    for (const f of q.listeners.input) f();
    assert.strictEqual(cards().length, 1);
    q.value = '';
    for (const f of q.listeners.input) f();
    assert.strictEqual(cards().length, 2);
    // Проверка обновлений Bedrock прямо на карточке
    await click(byTitle('Проверить обновление Bedrock', main()));
    await tick(20);
    assert.ok(text(main()).includes('1.21.120 → 1.21.130'), 'отобразилась доступная новая версия Bedrock');
    await click(btn('Обновить', main()));
    await tick(20);
    assert.deepStrictEqual(lastCall('bedrock:update'), ['bedrock:update', 'release']);
  });

  await step('без аккаунта: есть быстрый офлайн-вход и кнопка Microsoft, без добавления запуск не стартует', async () => {
    noAccounts = true;
    run("state.accounts = { selected: null, list: [] }; render();");
    assert.ok(text(main()).includes('Выберите, как играть'));
    assert.ok(all(main(), (e) => String(e.attrs.placeholder || '').startsWith('Ник')).length === 1, 'в библиотеке есть поле офлайн-ника');
    assert.ok(text(main()).includes('Войти через Microsoft'));
    const before = calls.filter((c) => c[0] === 'launch:start').length;
    await run("play('pack-1a2b')");
    await tick();
    assert.strictEqual(calls.filter((c) => c[0] === 'launch:start').length, before, 'без аккаунта игра не запускается');
    assert.ok(text(body.querySelector('#toasts')).includes('Добавьте аккаунт'));
    assert.ok(text(main()).includes('Вход через Microsoft (лицензия) или офлайн-профиль по нику'));
    assert.ok(all(main(), (e) => String(e.attrs.placeholder || '').startsWith('Ник')).length === 1, 'в аккаунтах поле офлайн-ника доступно без лицензии');
    assert.strictEqual(run("state.accounts = { selected: 'o1', list: [{ id: 'o1', type: 'offline', name: 'Pirate', uuid: 'u' }] }; state.servers.licensedOnly = null; serversLicensedOnly()"), false, 'для офлайн-профиля фильтр лицензионных серверов по умолчанию выключен');
    assert.strictEqual(run("state.accounts = { selected: 'a1', list: [{ id: 'a1', type: 'msa', name: 'Steve', uuid: 'u' }] }; serversLicensedOnly()"), true, 'для лицензии фильтр лицензионных серверов по умолчанию включён');
    noAccounts = false;
    run("state.accounts = { selected: 'a1', list: [{ id: 'a1', type: 'msa', name: 'Steve', uuid: 'u' }] }; go({ name: 'library' });");
  });

  await step('главная, статистика, миры и разбор вылета', async () => {
    run("go({ name: 'library' })");
    await tick();
    assert.ok(text(main()).includes('За неделю') && text(main()).includes('Вся статистика'));
    await click(btn('Вся статистика'));
    assert.deepStrictEqual(lastCall('stats:summary').slice(1), [30]);
    assert.ok(text(main()).includes('Любимая сборка') && text(main()).includes('По дням'));
    await click(btn('3 месяца'));
    assert.deepStrictEqual(lastCall('stats:summary').slice(1), [90]);
    run("go({ name: 'instance', id: 'pack-1a2b', tab: 'worlds' })");
    await tick();
    assert.ok(text(main()).includes('Дом'));
    const more = btn('Ещё');
    await click(more, { currentTarget: more, stopPropagation() {} });
    assert.ok(text(body.querySelector('#chat-ctx-menu')).includes('Дублировать'));
    run('closeMenu()');
    await click(btn('Сделать копию'));
    assert.deepStrictEqual(lastCall('worlds:backup').slice(1), ['pack-1a2b', 'Дом']);
    await click(btn('Показать копии'));
    assert.ok(text(main()).includes('перед запуском'));
    const back = click(btn('Вернуть'));
    await tick();
    assert.ok(text(dialogs()[0]).includes('Мир «Дом» станет таким'));
    await click(btn('Вернуть', dialogs()[0]));
    await back;
    assert.strictEqual(lastCall('worlds:restore')[2], 'Дом');
    const fix = { type: 'install', id: 'sodium', title: 'Sodium' };
    handlers['launch:state'][0]({ id: 'pack-1a2b', state: 'stopped', code: 1, crash: { kind: 'missing-dep', vars: { mod: 'Iris', need: 'Sodium' }, fixes: [fix], report: null, code: 1, at: 1 } });
    await tick();
    const dlg = dialogs()[0];
    assert.ok(text(dlg).includes('Не хватает мода «Sodium»') && text(dlg).includes('Без него не работает «Iris»'));
    await click(btn('Установить «Sodium»', dlg));
    assert.deepStrictEqual(lastCall('crash:fix').slice(1), ['pack-1a2b', fix]);
    dlg.close();
    run("go({ name: 'library' })");
    await tick();
  });

  await step('страница сборки: содержимое, типы, фильтр, обновления, вкл/выкл, удаление', async () => {
    await click(cards().find((c) => text(c).includes('Моя сборка')));
    assert.deepStrictEqual(lastCall('mods:list').slice(1), ['pack-1a2b', 'mod']);
    assert.ok(text(main()).includes('Мод А') && text(main()).includes('Другой'));
    const f = all(main(), (e) => e.attrs.placeholder === 'Фильтр по названию')[0];
    f.value = 'друг';
    for (const l of f.listeners.input) l();
    assert.ok(!text(body.querySelector('#installed-list')).includes('Мод А'));
    f.value = '';
    for (const l of f.listeners.input) l();
    await click(btn('Ресурспаки'));
    assert.deepStrictEqual(lastCall('mods:list').slice(1), ['pack-1a2b', 'resourcepack']);
    await click(btn('Проверить обновления'));
    assert.deepStrictEqual(lastCall('mods:checkUpdates').slice(1), ['pack-1a2b', 'resourcepack']);
    assert.ok(text(main()).includes('Доступны обновления: 1') && text(main()).includes('1.0 → 2.0'));
    await click(btn('Обновить', body.querySelector('#updates-box')));
    assert.deepStrictEqual(lastCall('mods:update').slice(1), ['pack-1a2b', 'a-1.jar', 'resourcepack']);
    await click(byTitle('Выключить'));
    assert.deepStrictEqual(lastCall('mods:toggle').slice(1), ['pack-1a2b', 'a-1.jar', false, 'resourcepack']);
    await click(byTitle('Включить'));
    assert.deepStrictEqual(lastCall('mods:toggle').slice(1), ['pack-1a2b', 'b-1.jar', true, 'resourcepack']);
    // удаление спрашивает подтверждение в своём окне (не системном)
    const pending = click(byTitle('Удалить', body.querySelector('#installed-list')));
    await tick();
    const ask = dialogs()[0];
    assert.ok(ask && text(ask).includes('Удалить «') && text(ask).includes('Отмена'));
    await click(btn('Удалить', ask));
    await pending;
    assert.deepStrictEqual(lastCall('mods:remove').slice(1), ['pack-1a2b', 'a-1.jar', 'resourcepack']);
  });

  await step('«Добавить файлы» вручную (для модов, которых нет в каталоге)', async () => {
    await click(btn('Моды'));
    await click(btn('Добавить файлы'));
    assert.deepStrictEqual(lastCall('mods:addFiles').slice(1), ['pack-1a2b', 'mod']);
    const t = text(body.querySelector('#toasts'));
    assert.ok(t.includes('Добавлено: 1') && t.includes('y.txt'));
  });

  await step('«Найти ещё» → обзор: тип, источник, версии, установка', async () => {
    await click(btn('Ресурспаки'));
    await click(btn('Найти ещё'));
    await tick(30);
    const s1 = lastCall('mods:search');
    assert.deepStrictEqual([s1[1], s1[2].type, s1[2].source], ['pack-1a2b', 'resourcepack', 'modrinth']);
    assert.ok(text(main()).includes('Крутой мод'));
    assert.ok(text(main()).includes('<b>html?</b>'), 'описание должно показываться как обычный текст');
    await click(btn('Моды'));
    await tick(30);
    assert.strictEqual(lastCall('mods:search')[2].type, 'mod');
    await click(btn('Версии'));
    assert.deepStrictEqual(lastCall('mods:versions').slice(1), ['pack-1a2b', { source: 'modrinth', id: 'P1', type: 'mod' }]);
    const dlg = dialogs()[0];
    assert.ok(text(dlg).includes('9.0'));
    await click(btn('Установить', dlg));
    const ins = lastCall('mods:install');
    assert.deepStrictEqual([ins[2].id, ins[2].type, ins[2].fileId], ['P1', 'mod', 'v9']);
    assert.ok(text(body.querySelector('#toasts')).includes('Зависимость'));
    await click(btn('Установить', body.querySelector('#discover-results')));
    assert.strictEqual(lastCall('mods:install')[2].fileId, undefined);
  });

  await step('CurseForge без ключа: подсказка вместо ошибки, после сохранения ключа поиск работает', async () => {
    const before = calls.filter((c) => c[0] === 'mods:search').length;
    await click(btn('CurseForge'));
    await tick(30);
    assert.ok(text(main()).includes('CurseForge просит бесплатный ключ'));
    assert.strictEqual(calls.filter((c) => c[0] === 'mods:search').length, before, 'без ключа запросов быть не должно');
    const key = all(main(), (e) => e.attrs.placeholder === 'Вставьте ключ CurseForge')[0];
    key.value = 'secret-key';
    await click(btn('Сохранить'));
    await tick(30);
    assert.deepStrictEqual(lastCall('settings:set').slice(1), [{ curseforgeKey: 'secret-key' }]);
    assert.strictEqual(lastCall('mods:search')[2].source, 'curseforge');
    assert.ok(!text(main()).includes('просит бесплатный ключ'));
    await click(btn('Modrinth'));
  });

  await step('обзор: модпаки ставятся как новая сборка', async () => {
    await click(btn('Модпаки'));
    await tick(30);
    assert.ok(lastCall('modpacks:search')[1].query === '');
    assert.ok(text(main()).includes('Большой модпак'));
    await click(btn('Установить', body.querySelector('#discover-results')));
    assert.deepStrictEqual(lastCall('modpacks:install').slice(1), [{ source: 'modrinth', id: 'MP' }]);
    assert.ok(dialogs().some((d) => text(d).includes('Из каталога')));
  });

  await step('Vanilla: моды недоступны, ресурспаки доступны', async () => {
    await click(byTitle('Библиотека'));
    await click(cards().find((c) => text(c).includes('Чистая')));
    await click(btn('Моды'));
    assert.ok(text(main()).includes('В сборке Vanilla моды не работают'));
    await click(btn('Ресурспаки'));
    assert.deepStrictEqual(lastCall('mods:list').slice(1), ['van-0000', 'resourcepack']);
  });

  await step('история: назад и вперёд', async () => {
    await click(byTitle('Назад'));
    const backTitle = text(body.querySelector('#route-title'));
    assert.ok(backTitle !== 'Чистая', 'после «Назад» должна открыться другая страница, а не та же');
    await click(byTitle('Вперёд'));
    assert.strictEqual(text(body.querySelector('#route-title')), 'Чистая');
  });

  await step('импорт модпака из файла показывает итоги и пропущенные файлы', async () => {
    await click(byTitle('Библиотека'));
    await click(btn('Импорт'));
    await tick(30);
    const card = all(dialogs()[0], (e) => e.tagName === 'BUTTON' && text(e).startsWith('Файл модпака'))[0];
    assert.ok(card, 'в окне импорта есть «Файл модпака»');
    await click(card);
    const dlg = dialogs()[0];
    assert.ok(text(dlg).includes('Сборка создана') && text(dlg).includes('Импортированная') && text(dlg).includes('locked.jar'));
    await click(btn('Закрыть', dlg));
    assert.strictEqual(dialogs().length, 0);
  });

  await step('импорт из другого лаунчера: Prism находится, версия и загрузчик подставлены', async () => {
    await click(byTitle('Библиотека'));
    await click(btn('Импорт'));
    await tick(30);
    const dlg = dialogs()[0];
    const cards = all(dlg, (e) => e.tagName === 'BUTTON');
    const prism = cards.find((c) => text(c).startsWith('Prism Launcher'));
    const cf = cards.find((c) => text(c).startsWith('CurseForge'));
    assert.ok(prism && text(prism).includes('найдено: 1'), cards.map(text).join(' / ') + ' :: ' + text(dlg).slice(0, 300));
    assert.ok(cf && cf.disabled, 'пустой источник неактивен');
    assert.ok(cards.some((c) => text(c).startsWith('Выбрать папку вручную')));
    await click(prism);
    assert.ok(text(dlg).includes('Фабрик из Призма') && text(dlg).includes('модов: 42'));
    // одна кнопка — сразу импорт, без формы подтверждения
    await click(btn('Импортировать', dlg));
    await tick(30);
    const c = lastCall('import:instance');
    assert.strictEqual(c[1], 'C:/p/Fab');
    assert.deepStrictEqual([c[2].mcVersion, c[2].loader, c[2].loaderVersion], ['1.20.1', 'fabric', '0.15.11']);
    assert.strictEqual(dialogs().length, 0, 'после импорта одной сборки окно закрывается');
  });

  await step('импорт всех сборок из Modrinth App одной кнопкой', async () => {
    await click(byTitle('Библиотека'));
    await click(btn('Импорт'));
    await tick(30);
    const dlg = dialogs()[0];
    const mr = all(dlg, (e) => e.tagName === 'BUTTON').find((c) => text(c).startsWith('Modrinth App'));
    assert.ok(text(mr).includes('найдено: 4') && text(mr).includes('импортировано: 1'));
    await click(mr);
    assert.ok(text(dlg).includes('Уже импортирована'));
    const before = calls.filter((x) => x[0] === 'import:instance').length;
    await click(btn('Импортировать все (3)', dlg));
    await tick(60);
    const made = calls.filter((x) => x[0] === 'import:instance').slice(before);
    assert.deepStrictEqual(made.map((x) => x[1]), ['C:/m/A', 'C:/m/B'], 'импортированы все с известной версией, уже импортированная пропущена');
    assert.ok(text(body).includes('Без версии') || dialogs().length, 'сборка без версии не импортируется молча');
    while (dialogs().length) await click(btn('Закрыть', dialogs()[0]));
  });

  await step('ИИ-помощник: ввод своего ключа, вопрос по сборке с журналом, ответ с разметкой', async () => {
    run("go({ name: 'assistant' });");
    await tick(30);
    assert.ok(text(main()).includes('Вставьте API-ключ') && text(main()).includes('Google Gemini'), 'одно поле для ключа');
    const keyInput = all(main(), (e) => e.tagName === 'INPUT')[0];
    keyInput.value = 'bad-key';
    await click(btn('Подключить'));
    await tick(30);
    assert.ok(text(body.querySelector('#toasts')).includes('не подошёл'), 'неверный ключ — понятная ошибка');
    all(main(), (e) => e.tagName === 'INPUT')[0].value = 'AIzaTEST';
    await click(btn('Подключить'));
    await tick(30);
    assert.strictEqual(lastCall('ai:connect')[1], 'AIzaTEST');
    // «другие варианты» — выбор любого провайдера вручную
    run("state.ai.setupAdvanced = true;");
    assert.ok(text(main()).includes('Чем помочь?'));
    const sel = all(main(), (e) => e.tagName === 'SELECT')[0];
    sel.value = 'pack-1a2b';
    for (const f of sel.listeners.change || []) f({});
    await tick();
    await click(all(main(), (e) => e.tagName === 'BUTTON' && text(e) === 'Почему игра вылетает?')[0]);
    await tick(30);
    const c = lastCall('ai:chat');
    assert.strictEqual(c[1][0].text, 'Почему игра вылетает?');
    assert.deepStrictEqual(c[2], { instId: 'pack-1a2b', withLogs: true });
    const chat = body.querySelector('#ai-chat');
    assert.ok(text(chat).includes('Причина — Sodium конфликтует с OptiFine') && text(chat).includes('Удалите OptiFine'));
    assert.ok(all(chat, (e) => e.tagName === 'B').length && all(chat, (e) => e.tagName === 'LI').length === 2, 'жирный текст и список отрисованы');
    run("go({ name: 'library' });");
  });

  await step('новая сборка: версия загрузчика уходит в api', async () => {
    await click(btn('Новая сборка'));
    const dlg = dialogs()[0];
    const inputs = all(dlg, (e) => e.tagName === 'INPUT');
    inputs[0].value = 'Тест';
    await tick();
    const selects = () => all(dlg, (e) => e.tagName === 'SELECT');
    const verSel = selects().find((e) => all(e, (o) => o.tagName === 'OPTION').some((o) => o.value === '1.20.1'));
    verSel.value = '1.20.1'; // в настоящем браузере выбирается сам (первый пункт)
    for (const f of verSel.listeners.change || []) f();
    await tick(); await tick();
    const lvSel = selects().find((e) => all(e, (o) => o.tagName === 'OPTION').some((o) => o.value === '0.15.8'));
    assert.ok(lvSel, 'список версий загрузчика');
    assert.ok(text(lvSel).includes('тестовая'));
    lvSel.value = '0.15.8';
    await tick();
    await click(btn('Создать', dlg));
    const c = lastCall('instances:create')[1];
    assert.deepStrictEqual([c.name, c.loader, c.loaderVersion], ['Тест', 'fabric', '0.15.8']);
  });

  await step('аккаунты и настройки; встроенные ключи не просят ввода', async () => {
    await click(byTitle('Аккаунты'));
    assert.ok(text(main()).includes('Steve'));
    await click(byTitle('Настройки'));
    assert.ok(!text(main()).includes('Client ID') && text(main()).includes('Светлая'));
    run("state.settings = { ...state.settings, curseforgeBuiltin: true, msBuiltin: true, hasCurseforgeKey: true, hasMsClientId: true }; render();");
    assert.ok(true);
    await click(btn('Светлая'));
    assert.ok(calls.some((c) => c[0] === 'settings:set' && c[1].theme === 'light') && calls.some((c) => c[0] === 'window:theme' && c[1] === 'light'));
    assert.strictEqual(all(main(), (e) => e.attrs.type === 'password').length, 0);
  });

  await step('скриншоты: список по дням, сортировка по дате, просмотр', async () => {
    run("go({ name: 'screenshots' });");
    await tick(40);
    assert.ok(text(main()).includes('Скриншоты'));
    assert.strictEqual(all(main(), (e) => e.className === 'shot').length, 2);
    assert.ok(all(main(), (e) => e.className === 'daytitle').length === 2, 'заголовки дней');
    const sel = all(main(), (e) => e.tagName === 'SELECT' && e.attrs.title === 'Сортировка')[0];
    sel.value = 'old';
    for (const f of sel.listeners.change) f();
    assert.strictEqual(all(main(), (e) => e.className === 'shot')[0].attrs.title, 'b.png', 'сначала старые');
    await click(all(main(), (e) => e.className === 'shot')[0]);
    assert.ok(dialogs().length === 1 && lastCall('screenshots:full')[2] === 'b.png');
  });

  await step('скины: библиотека, применение к аккаунту', async () => {
    run("go({ name: 'skins' });");
    await tick(40);
    assert.ok(!text(main()).includes('Мой скин') && text(main()).includes('Steve'), 'названия скинов не показываются');
    await click(btn('Применить'));
    assert.deepStrictEqual(lastCall('skins:apply').slice(1), ['aaaaaaaaaaaa', 'classic']);
  });

  await step('Ely.by: вход через модальное окно, 2FA, фильтр серверов и каталог скинов', async () => {
    await click(byTitle('Аккаунты'));
    await click(btn('Войти через Ely.by'));
    const dlg = dialogs()[0];
    assert.ok(dlg && text(dlg).includes('Логин или почта Ely.by'));
    const inputs = all(dlg, (e) => e.tagName === 'INPUT');
    inputs[0].value = 'ElyPlayer';
    inputs[1].value = 'pass123';
    await click(btn('Войти', dlg));
    await tick(20);
    assert.ok(text(dlg).includes('2FA'), 'при запросе 2FA ошибка показывается в окне входа');
    inputs[2].value = '123456';
    await click(btn('Войти', dlg));
    await tick(30);
    assert.deepStrictEqual(lastCall('accounts:elyLogin').slice(1), ['ElyPlayer', 'pass123', '123456']);
    assert.ok(text(main()).includes('ElyPlayer') && text(main()).includes('Аккаунт Ely.by'));
    assert.strictEqual(run("state.servers.licensedOnly = null; serversLicensedOnly()"), false, 'для Ely.by фильтр лицензионных серверов выключен по умолчанию');
    await click(btn('Скин'));
    await tick(30);
    assert.ok(text(main()).includes('Открыть каталог скинов Ely.by'));
    await click(btn('Открыть каталог скинов Ely.by'));
    assert.ok(calls.some((c) => c[0] === 'shell:openExternal' && c[1] === 'https://ely.by/skins'));
    await click(btn('Применить'));
    await tick(30);
    assert.strictEqual(lastCall('skins:apply')[0], 'skins:apply');
    assert.ok(text(body.querySelector('#toasts')).includes('Скин надет'));
    accountState = null;
    run("state.accounts = { selected: 'a1', list: [{ id: 'a1', type: 'msa', name: 'Steve', uuid: 'u' }] }; state.servers.licensedOnly = null;");
  });

  await step('обзор: категории и сортировка уходят в поиск; группы в библиотеке', async () => {
    run("state.discover.cat = 'mod'; state.discover.source = 'modrinth'; state.discover.instId = 'pack-1a2b'; state.discover.items = []; go({ name: 'discover' });");
    await tick(40);
    const cat = all(main(), (e) => e.tagName === 'SELECT' && e.attrs.title === 'Категория')[0];
    assert.ok(all(cat, (e) => e.tagName === 'OPTION').length === 3, 'все + 2 категории');
    cat.value = 'minigame';
    for (const f of cat.listeners.change) f();
    await tick(30);
    const q = lastCall('mods:search')[2];
    assert.strictEqual(q.category, 'minigame');
    assert.strictEqual(q.sort, 'popular');
    run("state.instances = state.instances.map((i, n) => ({ ...i, group: n ? null : 'Выживание' })); go({ name: 'library' });");
    assert.ok(all(main(), (e) => e.tagName === 'SECTION').length === 2 && text(main()).includes('Выживание') && text(main()).includes('Без группы'));
  });

  await step('обзор Bedrock: MCPEDL без ключа и CurseForge с ключом', async () => {
    run("state.settings = { ...state.settings, hasCurseforgeKey: false }; state.bdisc.userPicked = false; state.discover.cat = 'bedrock'; go({ name: 'discover' });");
    await tick(); await tick(); await tick();
    assert.ok(text(main()).includes('Actions & Stuff'), 'результаты MCPEDL без ключа');
    const instMcpedlBtn = all(main(), (e) => e.tagName === 'BUTTON' && text(e).includes('Установить'))[0];
    await click(instMcpedlBtn);
    await tick();
    assert.ok(calls.some((c) => c[0] === 'bedrock:installContent' && c[1] && c[1].source === 'mcpedl'));

    assert.ok(!text(main()).includes('mcpedl.com:'), 'строки ссылок на mcpedl.com больше нет');

    run("state.settings = { ...state.settings, hasCurseforgeKey: true };");
    await click(btn('CurseForge'));
    await tick(); await tick();
    assert.ok(text(main()).includes('Lucky Blocks'), 'результаты Bedrock CurseForge');
    await click(btn('Установить'));
    await tick();
    assert.ok(calls.some((c) => c[0] === 'bedrock:installContent' && c[1] === '7'));
    run("state.discover.cat = 'mod';");
  });

  await step('язык: английский и казахский переключаются и сохраняются', async () => {
    run("go({ name: 'settings' });");
    await click(btn('English'));
    assert.ok(text(main()).includes('Settings') || text(main()).includes('Appearance'));
    assert.ok(text(main()).includes('Dark blue') && text(main()).includes('Light'));
    assert.strictEqual(lastCall('settings:set')[1].language, 'en');
    run("go({ name: 'library' });");
    assert.ok(text(main()).includes('Library') && text(main()).includes('Import') && !text(main()).includes('Импорт'));
    run("go({ name: 'settings' });");
    await click(btn('Қазақша'));
    run("go({ name: 'library' });");
    assert.ok(text(main()).includes('Кітапхана') && text(main()).includes('Импорттау'));
    run("go({ name: 'settings' });");
    await click(btn('Русский'));
    run("go({ name: 'library' });");
    assert.ok(text(main()).includes('Импорт'));
  });

  await step('события запуска: прогресс, журнал, статусы, чип', async () => {
    handlers['launch:progress'][0]({ id: 'pack-1a2b', phase: 'Библиотеки', done: 5, total: 10 });
    assert.ok(text(body.querySelector('#status-text')).includes('Библиотеки — 5/10'));
    assert.strictEqual(body.querySelector('#status-fill').style.width, '50%');
    handlers['modpack:progress'][0]({ phase: 'Файлы модпака', done: 1, total: 4 });
    assert.ok(text(body.querySelector('#status-text')).includes('Модпак'));
    handlers['launch:state'][0]({ id: 'pack-1a2b', state: 'running' });
    assert.ok(text(body.querySelector('#run-chip')).includes('Моя сборка — запущена'));
    handlers['launch:log'][0]({ id: 'pack-1a2b', line: 'строка журнала' });
    handlers['launch:state'][0]({ id: 'pack-1a2b', state: 'stopped', code: 1 });
    await tick(30);
    assert.ok(text(body.querySelector('#toasts')).includes('Игра завершилась с кодом 1'));
    assert.ok(text(body.querySelector('#run-chip')).includes('Нет активных сборок'));
  });

  await step('друзья, заявки, звонки, сборка и P2P-мир без кодов', async () => {
    await click(byTitle('Друзья и P2P-сеть'));
    await tick(30);
    assert.ok(text(main()).includes('Steve') && !text(main()).includes('VXF-'), 'показывается реальный ник без кодов друзей');
    assert.ok(text(main()).includes('Bob'), 'входящая заявка отображается');

    await click(btn('Принять', main()));
    await tick(30);
    assert.ok(text(main()).includes('Bob'), 'Bob принят в друзья');

    const frIn = all(main(), (e) => e.attrs.placeholder === 'Никнейм друга в Minecraft')[0];
    frIn.value = 'Alex';
    await click(btn('Добавить', main()));
    await tick(30);
    assert.ok(text(main()).includes('Alex'), 'друг добавлен');

    // Discord-звонок без кодов
    await click(btn('Позвонить', main()));
    await tick(30);
    assert.ok(text(main()).includes('Вызов: ждём ответа'));
    assert.ok(calls.some((c) => c[0] === 'friends:callAction' && c[1].action === 'invite'));
    await click(btn('Завершить', main()));
    await tick(30);

    // Сообщение + сборка + приглашение в мир без кодов
    const chatIn = body.querySelector('#f-chat-input');
    chatIn.value = 'Го в мир';
    await click(btn('Отправить', main()));
    await tick(30);
    assert.ok(text(main()).includes('Го в мир'), 'сообщение в чате');

    await click(btn('Отправить сборку', main()));
    await tick(30);
    assert.ok(calls.some((c) => c[0] === 'friends:sharePack'));

    await click(btn('Пригласить в мир', main()));
    await tick(30);
    assert.ok(text(main()).includes('Мир открыт для друзей'), 'режим хоста активен');

    await click(btn('Закрыть доступ', main()));
    await tick(30);

    await click(btn('Установить сборку «Моя сборка»', main()));
    await tick(30);
    assert.ok(calls.some((c) => c[0] === 'friends:installPack'));
    await click(byTitle('Друзья и P2P-сеть'));
    await tick(30);

    await click(btn('Войти в мир «Моя сборка»', main()));
    await tick(30);
    assert.ok(text(main()).includes('127.0.0.1:45678'));
    await click(btn('Копировать', main()));
    await tick(30);
    assert.ok(calls.some((c) => c[0] === 'clipboard:write' && c[1] === '127.0.0.1:45678'), 'кнопка копирования работает через IPC');
    await click(btn('Запустить и войти', main()));
    await tick(30);
    assert.deepStrictEqual(lastCall('launch:start'), ['launch:start', 'pack-1a2b', { server: '127.0.0.1:45678' }]);
    // Общий чат (все друзья) + просмотрщик стрима с зумом
    assert.ok(text(main()).includes('# Общий чат (все друзья)'), 'отображается общий чат как в Discord');
    run("openStreamViewer({ id: 'mock-stream' }, 'Alex', '4K', false);");
    await tick(20);
    const svDlg = dialogs()[0];
    assert.ok(svDlg && text(svDlg).includes('В эфире') && text(svDlg).includes('100%'), 'открыт просмотрщик стрима');
    await click(byTitle('Приблизить', svDlg));
    assert.ok(text(svDlg).includes('125%'), 'зум увеличивает масштаб до 125%');
    await click(byTitle('Сбросить масштаб', svDlg));
    assert.ok(text(svDlg).includes('100%'), 'сброс масштаба возвращает 100%');
    await click(btn('Закрыть', svDlg));
    await tick(10);

    await click(btn('Отключиться', main()));
    await tick(30);
  });

  await step('Pulse Visuals HUD полностью удалён и работает кастомный фон темы (фото/видео)', async () => {
    run("go({ name: 'settings' });");
    await tick(20);
    assert.ok(!text(main()).includes('Pulse Visuals'), 'раздел Pulse Visuals отсутствует в настройках');
    await click(btn('Выбрать фото / видео', main()));
    await tick(20);
    assert.ok(text(main()).includes('bg.mp4'), 'название выбранного видео фона отображается');
    const bgLayer = body.querySelector('#theme-bg-layer');
    assert.ok(bgLayer && all(bgLayer, (e) => e.tagName === 'VIDEO').length === 1, 'видео-фон добавлен в #theme-bg-layer');
    await click(btn('Убрать фон', main()));
    await tick(20);
    assert.ok(!body.querySelector('#theme-bg-layer'), 'фон темы удалён');
  });

  await step('звонок: чужое предложение не включает микрофон, отказ при занятости, карточка не пересобирается', async () => {
    run("rtcCleanup(); go({ name: 'friends' });");
    await tick(20);
    run("handleVoiceSignal({ from: 'Alex', kind: 'rtc_offer', data: { sdp: 'v=0' } });");
    await tick(10);
    assert.strictEqual(run('state.friends.rtc.pc'), null, 'без ответа на звонок соединение не создаётся');
    run("handleVoiceSignal({ from: 'Alex', kind: 'call_invite', data: {} });");
    await tick(10);
    assert.ok(text(main()).includes('Входящий звонок'));
    run("handleVoiceSignal({ from: 'Bob', kind: 'call_invite', data: {} });");
    await tick(10);
    assert.ok(calls.some((c) => c[0] === 'friends:callAction' && c[1].action === 'decline' && c[1].to === 'Bob' && c[1].data.busy), 'занято');
    run("handleVoiceSignal({ from: 'Alex', kind: 'call_hangup', data: {} });");
    await tick(10);
    assert.strictEqual(run('state.friends.rtc.status'), 'idle');
    run("Object.assign(state.friends.rtc, { status: 'connected', peer: 'Alex', startedAt: 1 }); rtcSync();");
    const card = main().querySelector('.call');
    const micBtn = btn('Микрофон вкл', card);
    await click(micBtn);
    assert.ok(text(card).includes('Микрофон выкл'));
    run('render();');
    assert.strictEqual(main().querySelector('.call'), card, 'перерисовка страницы не трогает карточку звонка');
    run("go({ name: 'library' });");
    assert.ok(body.querySelector('#global-call-bar'), 'на другой странице — плашка звонка');
    run("rtcCleanup(); go({ name: 'friends' });");
    assert.ok(!body.querySelector('#global-call-bar'));
    assert.strictEqual(JSON.stringify(run("iceOut({ candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } })")), '{"candidate":"candidate:1","sdpMid":"0","sdpMLineIndex":0}', 'адрес уходит обычным объектом');
  });

  await step('чат: вложения GIF/файлов и контекстное меню ПКМ (копировать, закрепить, ответить, удалить)', async () => {
    run("go({ name: 'friends' });");
    await tick(30);
    await click(byTitle('Прикрепить файл или GIF', main()));
    await tick(20);
    assert.ok(text(main()).includes('funny.gif'), 'превью прикреплённого GIF отобразилось');
    await click(btn('Отправить', main()));
    await tick(30);
    const imgs = all(main(), (e) => e.tagName === 'IMG' && String(e.attrs.src || '').startsWith('data:image/gif;base64,'));
    assert.ok(imgs.length >= 1, 'GIF отображается inline без потери анимации');

    const msgEls = all(main(), (e) => String(e.className || '').includes('chat-msg'));
    const lastMsg = msgEls[msgEls.length - 1];
    assert.ok(lastMsg && lastMsg.listeners.contextmenu && lastMsg.listeners.contextmenu.length, 'на сообщении висит обработчик ПКМ');
    lastMsg.listeners.contextmenu[0]({ preventDefault() {}, stopPropagation() {}, clientX: 150, clientY: 180 });
    await tick(15);
    const ctxMenu = body.querySelector('#chat-ctx-menu');
    assert.ok(ctxMenu, 'контекстное меню сообщения открылось по ПКМ');
    assert.ok(text(ctxMenu).includes('Копировать') && text(ctxMenu).includes('Закрепить') && text(ctxMenu).includes('Ответить') && text(ctxMenu).includes('Сохранить файл') && text(ctxMenu).includes('Удалить'));

    await click(btn('Копировать', ctxMenu));
    await tick(15);
    assert.strictEqual(lastCall('clipboard:write')[1], 'funny.gif', 'копирование из контекстного меню работает');

    // Закрепить
    lastMsg.listeners.contextmenu[0]({ preventDefault() {}, stopPropagation() {}, clientX: 150, clientY: 180 });
    await tick(15);
    await click(btn('Закрепить', body.querySelector('#chat-ctx-menu')));
    await tick(30);
    assert.ok(calls.some((c) => c[0] === 'friends:pinMessage'), 'закрепление вызвало IPC');
    assert.ok(text(main()).includes('Закреплено: 1'), 'панель закреплённых сообщений появилась над чатом');

    // Ответить
    const msgEls2 = all(main(), (e) => String(e.className || '').includes('chat-msg'));
    msgEls2[msgEls2.length - 1].listeners.contextmenu[0]({ preventDefault() {}, stopPropagation() {}, clientX: 150, clientY: 180 });
    await tick(15);
    await click(btn('Ответить', body.querySelector('#chat-ctx-menu')));
    await tick(20);
    assert.ok(text(main()).includes('Ответ Steve:'), 'панель ответа появилась над полем ввода');

    // Удалить
    const msgEls3 = all(main(), (e) => String(e.className || '').includes('chat-msg'));
    msgEls3[msgEls3.length - 1].listeners.contextmenu[0]({ preventDefault() {}, stopPropagation() {}, clientX: 150, clientY: 180 });
    await tick(15);
    await click(btn('Удалить', body.querySelector('#chat-ctx-menu')));
    await tick(30);
    assert.ok(calls.some((c) => c[0] === 'friends:deleteMessage'), 'удаление вызвало IPC');
  });

  await step('обзор: пометка «Установлено» для уже установленного мода', async () => {
    run("state.discover.cat = 'mod'; state.discover.source = 'modrinth'; state.discover.instId = 'pack-1a2b'; state.discover.items = []; go({ name: 'discover' });");
    await tick(40);
    assert.ok(text(main()).includes('Крутой мод'), 'результат поиска отобразился');
    run("state.discover.installedKeys = new Set(['modrinth:P1']); refreshDiscoverBody();");
    btn('Установлено', main());
    run("state.discover.installedKeys = new Set();");
    const qIn = all(main(), (e) => e.tagName === 'INPUT' && String(e.attrs.placeholder || '').startsWith('Поиск:'))[0];
    qIn.value = 'sodium';
    for (const f of qIn.listeners.input) f();
    await tick(320);
    assert.strictEqual(lastCall('mods:search')[2].query, 'sodium', 'поиск запускается сразу при вводе букв без Enter');
  });

  let failed = 0;
  for (const c of checks) { console.log(' ', c[0] === 'ok' ? '✓' : '✗', c[1], c[2] ? '\n     ' + c[2] : ''); if (c[0] !== 'ok') failed++; }
  if (rejections.length) { failed++; console.log('  ✗ необработанные ошибки:', rejections.map((e) => e && e.stack || e).join('\n')); }
  console.log(`\n${checks.length - (failed && !rejections.length ? failed : 0)}/${checks.length} сценариев интерфейса прошло${rejections.length ? ' (но есть необработанные ошибки)' : ''}`);
  process.exit(failed ? 1 : 0);
})();
