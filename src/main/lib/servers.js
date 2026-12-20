'use strict';
// Серверы: подборка популярных серверов для лицензионных аккаунтов, проверка онлайна
// (Server List Ping, как в меню «Сетевая игра») и добавление в список серверов сборки (servers.dat).
const fs = require('fs');
const path = require('path');
const net = require('net');
const dns = require('dns');
const P = require('./paths');
const store = require('./store');

// Подборка популярных Java-серверов. Пускает ли сервер только с лицензией (online-mode),
// лаунчер проверяет сам при опросе. Плюс каталог craftdex.net, если он доступен.
const CURATED = [
  { address: 'donutsmp.net', name: 'DonutSMP', tags: ['survival', 'pvp'], desc: 'Один из самых популярных серверов: выживание с PvP, экономикой и аукционом.' },
  { address: 'mcpvp.club', name: 'MCPVP Club', tags: ['pvp'], desc: 'PvP: дуэли, кристаллы, FFA.' },
  { address: 'mcpvp.com', name: 'MCPVP', tags: ['pvp', 'minigame'], desc: 'PvP-сервер: Hardcore Games, дуэли и мини-игры.' },
  { address: 'opsucht.net', name: 'OPSUCHT', tags: ['survival', 'skyblock'], desc: '' },
  { address: 'mc.hypixel.net', name: 'Hypixel', tags: ['minigame', 'skyblock', 'bedwars'], desc: 'Самый большой сервер: SkyBlock, BedWars, SkyWars, Murder Mystery и десятки мини-игр.' },
  { address: 'play.wynncraft.com', name: 'Wynncraft', tags: ['rpg'], desc: 'MMORPG в Minecraft: огромный мир, квесты, классы и подземелья.' },
  { address: 'play.cubecraft.net', name: 'CubeCraft', tags: ['minigame'], desc: 'Мини-игры: EggWars, SkyWars, Parkour, Lucky Islands.' },
  { address: 'play.mccisland.net', name: 'MCC Island', tags: ['minigame'], desc: 'Официальный сервер Minecraft Championship: соревновательные мини-игры.' },
  { address: 'minehut.com', name: 'Minehut', tags: ['hub'], desc: 'Тысячи серверов игроков в одном месте, можно создать свой бесплатно.' },
  { address: 'play.manacube.com', name: 'ManaCube', tags: ['skyblock', 'survival'], desc: 'SkyBlock, Parkour, Prison, выживание.' },
  { address: 'hub.mc-complex.com', name: 'Complex Gaming', tags: ['pixelmon', 'survival'], desc: 'Pixelmon, Towny, Prison, Factions.' },
  { address: 'play.originrealms.com', name: 'Origin Realms', tags: ['rpg', 'survival'], desc: 'Выживание с новыми мобами, предметами и регионами без модов.' },
  { address: 'minemen.club', name: 'Minemen Club', tags: ['pvp'], desc: 'Соревновательное PvP: дуэли, рейтинговые бои.' },
  { address: 'pvplegacy.net', name: 'PvP Legacy', tags: ['pvp'], desc: 'PvP-арена: кристаллы, дуэли, FFA.' },
  { address: 'lunar.gg', name: 'Lunar Network', tags: ['pvp', 'minigame'], desc: 'PvP и мини-игры от создателей Lunar Client.' },
  { address: 'purpleprison.org', name: 'Purple Prison', tags: ['prison'], desc: 'Классический Prison: шахты, банды, экономика.' },
  { address: 'emc.gs', name: 'Empire Minecraft', tags: ['survival'], desc: 'Дружелюбное выживание с личными участками и рынком.' },
  { address: '2b2t.org', name: '2b2t', tags: ['anarchy'], desc: 'Старейший анархический сервер: никаких правил, очередь на вход.' },
  // ниже — другие популярные серверы; лицензию лаунчер проверяет сам при опросе, выключенные скрываются
  { address: "play.jartexnetwork.com", name: "JartexNetwork", tags: ['minigame', 'skyblock'], desc: '' },
  { address: "play.pika-network.net", name: "PikaNetwork", tags: ['minigame', 'bedwars'], desc: '' },
  { address: "blocksmc.com", name: "BlocksMC", tags: ['minigame', 'bedwars'], desc: '' },
  { address: "mc.gamster.org", name: "Gamster", tags: ['minigame'], desc: '' },
  { address: "play.vortexnetwork.net", name: "Vortex Network", tags: ['minigame'], desc: '' },
  { address: "play.applemc.fun", name: "AppleMC", tags: ['survival'], desc: '' },
  { address: "play.fadecloud.com", name: "FadeCloud", tags: ['skyblock'], desc: '' },
  { address: "play.opblocks.com", name: "OPBlocks", tags: ['prison', 'skyblock'], desc: '' },
  { address: "mc.herobrine.org", name: "Herobrine.org", tags: ['survival', 'minigame'], desc: '' },
  { address: "play.blossomcraft.org", name: "BlossomCraft", tags: ['survival'], desc: '' },
  { address: "play.extremecraft.net", name: "ExtremeCraft", tags: ['survival', 'skyblock'], desc: '' },
  { address: "mc.pixelmonrealms.com", name: "Pixelmon Realms", tags: ['pixelmon'], desc: '' },
  { address: "hub.mineclub.com", name: "MineClub", tags: ['survival', 'minigame'], desc: '' },
  { address: "play.lemoncloud.net", name: "LemonCloud", tags: ['survival', 'skyblock'], desc: '' },
  { address: "play.minesuperior.com", name: "MineSuperior", tags: ['survival'], desc: '' },
  { address: "play.datblock.com", name: "DatBlock", tags: ['skyblock'], desc: '' },
  { address: "play.anubismc.com", name: "AnubisMC", tags: ['prison'], desc: '' },
  { address: "play.hoplite.gg", name: "Hoplite", tags: ['pvp'], desc: '' },
  { address: "play.cosmicpvp.com", name: "Cosmic PvP", tags: ['pvp'], desc: '' },
  { address: "play.saicopvp.com", name: "SaicoPvP", tags: ['pvp', 'skyblock'], desc: '' },
  { address: "play.akumamc.net", name: "AkumaMC", tags: ['pvp'], desc: '' },
  { address: "mc.advancius.net", name: "Advancius", tags: ['survival'], desc: '' },
  { address: "play.thearchon.net", name: "TheArchon", tags: ['pvp'], desc: '' },
  { address: "minewind.com", name: "Minewind", tags: ['anarchy'], desc: '' },
  { address: "play.6b6t.org", name: "6b6t", tags: ['anarchy'], desc: '' },
  { address: "constantiam.net", name: "Constantiam", tags: ['anarchy'], desc: '' },
  { address: "9b9t.com", name: "9b9t", tags: ['anarchy'], desc: '' },
  { address: "play.civmc.net", name: "CivMC", tags: ['survival'], desc: '' },
  { address: "play.minesaga.org", name: "MineSaga", tags: ['skyblock'], desc: '' },
  { address: "play.cubekrowd.net", name: "CubeKrowd", tags: ['minigame'], desc: '' },
  { address: "play.craftyourtown.com", name: "CraftYourTown", tags: ['survival'], desc: '' },
  { address: "play.earthmc.net", name: "EarthMC", tags: ['survival'], desc: '' },
  { address: "mc.craftersmc.net", name: "CraftersMC", tags: ['skyblock'], desc: '' },
  { address: "play.skyblock.net", name: "Skyblock.net", tags: ['skyblock'], desc: '' },
  { address: "play.pvpwars.net", name: "PvPWars", tags: ['pvp'], desc: '' },
  { address: "play.cosmicprisons.com", name: "Cosmic Prisons", tags: ['prison'], desc: '' },
  { address: "mc.loverfella.com", name: "LoverFella", tags: ['survival'], desc: '' },
  { address: "play.ecocitycraft.com", name: "EcoCityCraft", tags: ['survival'], desc: '' },
  { address: "play.dogecraft.net", name: "DogeCraft", tags: ['survival'], desc: '' },
  { address: "mc.mcbrawl.com", name: "MCBrawl", tags: ['minigame'], desc: '' },
  { address: "play.munchymc.com", name: "MunchyMC", tags: ['skyblock'], desc: '' },
  { address: "play.mccentral.org", name: "MC Central", tags: ['minigame', 'survival'], desc: '' },
  { address: "gommehd.net", name: "GommeHD", tags: ['minigame', 'bedwars'], desc: '' },
  { address: "timolia.de", name: "Timolia", tags: ['minigame', 'pvp'], desc: '' },
  { address: "griefergames.net", name: "GrieferGames", tags: ['survival'], desc: '' },
  { address: "mc.arkhamnetwork.org", name: "Arkham Network", tags: ['prison'], desc: '' },
  { address: "play.invadedlands.net", name: "InvadedLands", tags: ['pvp'], desc: '' },
  { address: "play.cavepvp.org", name: "CavePvP", tags: ['pvp'], desc: '' },
  { address: "play.minelc.com", name: "MineLC", tags: ['minigame'], desc: '' },
  { address: "play.universocraft.com", name: "UniversoCraft", tags: ['minigame'], desc: '' },
  { address: "mush.com.br", name: "Mush", tags: ['minigame', 'pvp'], desc: '' },
  { address: "mc.funtime.su", name: "FunTime", tags: ['survival', 'anarchy'], desc: '' },
  { address: "mc.holyworld.ru", name: "HolyWorld", tags: ['survival', 'anarchy'], desc: '' },
  { address: "play.reallyworld.ru", name: "ReallyWorld", tags: ['survival'], desc: '' },
  { address: "play.mineland.net", name: "MineLand", tags: ['minigame'], desc: '' },
  { address: "mc.minesucht.net", name: "Minesucht", tags: ['survival'], desc: '' },
  { address: "gommehd.net", name: "GommeHD", tags: ['minigame', 'bedwars'], desc: '' },
  { address: "play.griefergames.net", name: "GrieferGames", tags: ['survival'], desc: '' },
  { address: "hglabor.de", name: "HGLabor", tags: ['pvp'], desc: '' },
  { address: "play.rewinside.tv", name: "Rewinside", tags: ['minigame'], desc: '' },
  { address: "mc.timolia.de", name: "Timolia", tags: ['minigame'], desc: '' },
  { address: "mc.mineplex.com", name: "Mineplex", tags: ['minigame'], desc: '' },
  { address: "play.bedwarspractice.club", name: "Bedwars Practice", tags: ['bedwars', 'pvp'], desc: '' },
  { address: "play.stray.gg", name: "Stray", tags: ['pvp'], desc: '' },
  { address: "mc.ranked.gg", name: "Ranked.gg", tags: ['pvp'], desc: '' },
  { address: "play.coldpvp.com", name: "ColdPvP", tags: ['pvp'], desc: '' },
  { address: "play.pixelblock.net", name: "PixelBlock", tags: ['survival'], desc: '' },
  { address: "play.mc-gtm.net", name: "Grand Theft Minecart", tags: ['rpg'], desc: '' },
  { address: "play.mcprohosting.com", name: "MCProHosting", tags: ['hub'], desc: '' },
  { address: "play.wildnetwork.net", name: "Wild Network", tags: ['minigame'], desc: '' },
  { address: "play.minecraftonline.com", name: "MinecraftOnline", tags: ['survival'], desc: '' },
  { address: "play.havoc.games", name: "Havoc Games", tags: ['pvp'], desc: '' },
  { address: "play.zeqa.net", name: "Zeqa", tags: ['pvp'], desc: '' },
  { address: "play.skywars.com", name: "SkyWars.com", tags: ['minigame'], desc: '' },
  { address: "play.minegeek.net", name: "MineGeek", tags: ['survival'], desc: '' },
  { address: "play.minedeep.net", name: "MineDeep", tags: ['survival'], desc: '' },
  { address: "play.ftcplay.net", name: "FTCPlay", tags: ['survival'], desc: '' },
  { address: "play.eternalcraft.net", name: "EternalCraft", tags: ['survival'], desc: '' },
  { address: "play.nethergames.org", name: "NetherGames", tags: ['minigame'], desc: '' },
  { address: "play.mineberry.org", name: "MineBerry", tags: ['minigame'], desc: '' },
  { address: "play.cubeville.org", name: "Cubeville", tags: ['survival'], desc: '' },
  { address: "play.squidcraft.net", name: "SquidCraft", tags: ['survival'], desc: '' },
  { address: "play.toastmc.net", name: "ToastMC", tags: ['survival'], desc: '' },
  { address: "play.vanillarealms.net", name: "Vanilla Realms", tags: ['survival'], desc: '' },
  { address: "play.purityvanilla.com", name: "PurityVanilla", tags: ['survival'], desc: '' },
  { address: "mc.oldschoolminecraft.com", name: "Old School Minecraft", tags: ['survival'], desc: '' },
  { address: "play.drehmal.net", name: "Drehmal", tags: ['rpg'], desc: '' },
  { address: "play.kingdomsmc.net", name: "KingdomsMC", tags: ['survival'], desc: '' },
  { address: "play.towny.world", name: "TownyWorld", tags: ['survival'], desc: '' },
  { address: "play.minecraftparty.net", name: "MinecraftParty", tags: ['minigame'], desc: '' },
  { address: "play.mcdiamondfire.com", name: "DiamondFire", tags: ['hub'], desc: '' },
  { address: "play.bteam.net", name: "BuildTheEarth", tags: ['hub'], desc: '' },
  { address: "play.performium.net", name: "Performium", tags: ['survival'], desc: '' },
  { address: "play.mineverse.com", name: "Mineverse", tags: ['minigame'], desc: '' },
];

const MAX_CUSTOM = 100;
const customFile = () => path.join(P.get().base, 'servers.json');

/** Проверяет адрес вида host или host:port. */
function parseAddress(addr) {
  const s = String(addr || '').trim().toLowerCase();
  const m = /^([a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*|\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(s);
  if (!m || s.length > 255) throw new Error('Некорректный адрес сервера');
  const port = m[2] ? Number(m[2]) : 25565;
  if (port < 1 || port > 65535) throw new Error('Некорректный порт');
  return { host: m[1], port, explicitPort: !!m[2], address: m[2] ? `${m[1]}:${port}` : m[1] };
}

function listCustom() {
  const a = store.readJson(customFile(), []);
  return Array.isArray(a) ? a.filter((x) => x && typeof x.address === 'string').slice(0, MAX_CUSTOM) : [];
}

function list() {
  return [
    ...CURATED.map((s) => ({ ...s, curated: true })),
    ...listCustom().map((s) => ({ address: s.address, name: s.name || s.address, tags: [], desc: '', custom: true })),
  ];
}

function addCustom(address, name) {
  const a = parseAddress(address);
  const all = listCustom();
  if (CURATED.some((s) => s.address === a.address) || all.some((s) => s.address === a.address)) throw new Error('Этот сервер уже есть в списке');
  if (all.length >= MAX_CUSTOM) throw new Error('Слишком много своих серверов');
  const item = { address: a.address, name: String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || a.address };
  all.push(item);
  store.writeJson(customFile(), all);
  return item;
}

function removeCustom(address) {
  store.writeJson(customFile(), listCustom().filter((s) => s.address !== String(address)));
}

// ---------- Server List Ping ----------
function varint(n) {
  const out = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}

function readVarint(buf, off) {
  let n = 0;
  let shift = 0;
  for (let i = 0; i < 5; i++) {
    if (off + i >= buf.length) return null; // данных пока не хватает
    const b = buf[off + i];
    n |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return { value: n >>> 0, size: i + 1 };
    shift += 7;
  }
  throw new Error('Неверный ответ сервера');
}

const packet = (id, ...parts) => {
  const body = Buffer.concat([varint(id), ...parts]);
  return Buffer.concat([varint(body.length), body]);
};
const mcString = (s) => {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([varint(b.length), b]);
};

/** Текст MOTD из формата чата (объект/строка) — без кодов цвета. */
function flattenText(t) {
  if (t == null) return '';
  if (typeof t === 'string') return t;
  if (Array.isArray(t)) return t.map(flattenText).join('');
  let s = typeof t.text === 'string' ? t.text : '';
  if (typeof t.translate === 'string' && !s) s = t.translate;
  if (Array.isArray(t.extra)) s += t.extra.map(flattenText).join('');
  return s;
}
const stripCodes = (s) => String(s).replace(/§[0-9a-fk-orx]/gi, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '');

async function resolve(a, lookup) {
  if (a.explicitPort || /^\d/.test(a.host)) return { host: a.host, port: a.port };
  try {
    const srv = await lookup(`_minecraft._tcp.${a.host}`);
    if (srv && srv[0] && srv[0].name) return { host: srv[0].name, port: srv[0].port || 25565 };
  } catch {
    /* SRV-записи нет — подключаемся напрямую */
  }
  return { host: a.host, port: a.port };
}

const defaultDeps = { connect: (port, host) => net.connect(port, host), resolveSrv: (n) => dns.promises.resolveSrv(n) };

/** Опрашивает сервер: MOTD, игроки, версия, значок, пинг. */
async function ping(address, { timeout = 6000 } = {}, deps = defaultDeps) {
  const a = parseAddress(address);
  const target = await resolve(a, deps.resolveSrv);
  return new Promise((resolveP, reject) => {
    const sock = deps.connect(target.port, target.host);
    let buf = Buffer.alloc(0);
    let started = 0;
    let status = null;
    let done = false;
    const finish = (err, val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch {}
      if (err) reject(err);
      else resolveP(val);
    };
    const timer = setTimeout(() => finish(new Error('Сервер не ответил')), timeout);
    sock.on('error', (e) => finish(new Error(e.code === 'ENOTFOUND' ? 'Сервер не найден' : e.code === 'ECONNREFUSED' ? 'Сервер выключен' : 'Нет связи с сервером')));
    sock.on('connect', () => {
      started = Date.now();
      const port = Buffer.alloc(2);
      port.writeUInt16BE(a.port);
      sock.write(Buffer.concat([packet(0, varint(767), mcString(a.host), port, varint(1)), packet(0)]));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > 512 * 1024) return finish(new Error('Слишком большой ответ сервера'));
      try {
        const len = readVarint(buf, 0);
        if (!len || buf.length < len.size + len.value) return;
        const body = buf.subarray(len.size, len.size + len.value);
        buf = buf.subarray(len.size + len.value);
        const id = readVarint(body, 0);
        if (status == null) {
          if (id.value !== 0) throw new Error('Неверный ответ сервера');
          const sl = readVarint(body, id.size);
          status = JSON.parse(body.toString('utf8', id.size + sl.size, id.size + sl.size + sl.value));
          const latency = Date.now() - started;
          const fav = typeof status.favicon === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(status.favicon) && status.favicon.length < 200000 ? status.favicon.replace(/\s/g, '') : null;
          finish(null, {
            online: true,
            motd: stripCodes(flattenText(status.description)).trim().slice(0, 300),
            players: { online: Number((status.players && status.players.online) || 0), max: Number((status.players && status.players.max) || 0) },
            version: stripCodes(String((status.version && status.version.name) || '')).slice(0, 60),
            protocol: Number((status.version && status.version.protocol) || 0),
            favicon: fav,
            latency,
          });
        }
      } catch (e) {
        finish(e instanceof SyntaxError ? new Error('Неверный ответ сервера') : e);
      }
    });
  });
}

// ---------- проверка лицензии (online-mode) ----------
// Начинаем вход как обычный клиент: сервер с лицензией сразу просит шифрование (Encryption Request),
// пиратский — пускает без него (Set Compression / Login Success). Сразу после ответа отключаемся.
function loginStart(protocol, name) {
  const parts = [mcString(name)];
  const uuid = Buffer.alloc(16); // нулевой UUID — сервер всё равно проверяет имя через Mojang
  if (protocol >= 764) parts.push(uuid);
  else if (protocol >= 761) parts.push(Buffer.from([0]));
  else if (protocol === 760) parts.push(Buffer.from([0, 0]));
  else if (protocol === 759) parts.push(Buffer.from([0]));
  return packet(0, ...parts);
}

/** true — только лицензия, false — пускает без лицензии, null — не удалось понять. */
async function probeLicense(address, protocol, { timeout = 4000 } = {}, deps = defaultDeps) {
  const a = parseAddress(address);
  const target = await resolve(a, deps.resolveSrv);
  const proto = Number(protocol) > 0 ? Number(protocol) : 767;
  const name = 'Kivra' + Math.floor(1000 + Math.random() * 8999);
  return new Promise((resolveP) => {
    const sock = deps.connect(target.port, target.host);
    let buf = Buffer.alloc(0);
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch {}
      resolveP(v);
    };
    const timer = setTimeout(() => finish(null), timeout);
    sock.on('error', () => finish(null));
    sock.on('close', () => finish(null));
    sock.on('connect', () => {
      const port = Buffer.alloc(2);
      port.writeUInt16BE(a.port);
      sock.write(Buffer.concat([packet(0, varint(proto), mcString(a.host), port, varint(2)), loginStart(proto, name)]));
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        const len = readVarint(buf, 0);
        if (!len) return;
        const id = readVarint(buf, len.size);
        if (!id) return;
        if (id.value === 0x01) return finish(true); // просит шифрование — вход только с лицензией
        if (id.value === 0x02 || id.value === 0x03) return finish(false); // пустил без проверки
        return finish(null); // отказ (белый список, версия) или что-то необычное
      } catch {
        finish(null);
      }
    });
  });
}

// Кэш опросов: в памяти на 2 минуты и на диске — чтобы список показывался сразу.
const CHECK_TTL = 2 * 60 * 1000;
const checkCache = new Map();
const cacheFile = () => path.join(P.get().base, 'servers-cache.json');
let diskLoaded = false;
function loadDisk() {
  if (diskLoaded) return;
  diskLoaded = true;
  const d = store.readJson(cacheFile(), {});
  for (const [k, v] of Object.entries(d && typeof d === 'object' ? d : {})) if (v && v.at) checkCache.set(k, v);
}
let saveTimer = null;
function saveDisk() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const out = {};
    for (const [k, v] of checkCache) if (Date.now() - v.at < 7 * 86400000) out[k] = { ...v, data: v.data ? { ...v.data, favicon: v.data.favicon && v.data.favicon.length < 20000 ? v.data.favicon : null } : null };
    try { store.writeJson(cacheFile(), out); } catch {}
  }, 1500);
}

/** Последние известные результаты (для мгновенного показа). */
function cached() {
  loadDisk();
  return Object.fromEntries(checkCache);
}

/** Опрос + проверка лицензии. */
async function check(address, { force = false } = {}, deps = defaultDeps) {
  loadDisk();
  const key = parseAddress(address).address;
  const c = checkCache.get(key);
  if (!force && c && Date.now() - c.at < CHECK_TTL) return c;
  let res;
  try {
    const data = await ping(key, { timeout: 3500 }, deps);
    const licensed = await probeLicense(key, data.protocol, { timeout: 3500 }, deps).catch(() => null);
    res = { at: Date.now(), data, licensed };
  } catch (e) {
    res = { at: Date.now(), error: e.message, licensed: c ? c.licensed : null };
  }
  checkCache.set(key, res);
  saveDisk();
  return res;
}

// ---------- каталог craftdex.net (бесплатный, без ключа; просят ставить ссылку) ----------
let catalog = null;
async function fetchCatalog(getJson) {
  if (catalog && Date.now() - catalog.at < 6 * 3600000) return catalog.list;
  let list = [];
  try {
    const j = await getJson('https://craftdex.net/servers/servers.json', {}, { timeout: 8000 });
    const arr = Array.isArray(j) ? j : (j && (j.servers || j.data || j.items)) || [];
    for (const x of arr.slice(0, 1000)) {
      if (!x) continue;
      const addr = typeof x === 'string' ? x : x.ip || x.address || x.host || x.hostname;
      try {
        const a = parseAddress(addr);
        const nm = typeof x === 'object' && (x.name || x.title);
        list.push({ address: a.address, name: String(nm || a.address).replace(/[\u0000-\u001f]/g, '').slice(0, 40), tags: [], desc: '', catalog: true });
      } catch {}
    }
  } catch {
    list = [];
  }
  catalog = { at: Date.now(), list };
  return list;
}

/** Подборка + каталог + свои; без повторов. */
async function listAll(getJson = require('./http').getJson) {
  const seen = new Set();
  const out = [];
  for (const s of [...list(), ...(await fetchCatalog(getJson))]) {
    if (seen.has(s.address)) continue;
    seen.add(s.address);
    out.push(s);
  }
  return out;
}

// ---------- NBT (servers.dat, без сжатия) ----------
// Читаем и пишем все типы тегов, чтобы не потерять то, что туда записала игра или другие лаунчеры.
function readNbt(buf) {
  let o = 0;
  const need = (n) => { if (o + n > buf.length) throw new Error('Повреждённый servers.dat'); };
  const str = () => { need(2); const n = buf.readUInt16BE(o); o += 2; need(n); const s = buf.toString('utf8', o, o + n); o += n; return s; };
  const payload = (t, depth) => {
    if (depth > 64) throw new Error('Повреждённый servers.dat');
    switch (t) {
      case 1: need(1); return buf.readInt8(o++);
      case 2: need(2); o += 2; return buf.readInt16BE(o - 2);
      case 3: need(4); o += 4; return buf.readInt32BE(o - 4);
      case 4: need(8); o += 8; return buf.readBigInt64BE(o - 8);
      case 5: need(4); o += 4; return buf.readFloatBE(o - 4);
      case 6: need(8); o += 8; return buf.readDoubleBE(o - 8);
      case 7: { need(4); const n = buf.readInt32BE(o); o += 4; need(n); const b = Buffer.from(buf.subarray(o, o + n)); o += n; return b; }
      case 8: return str();
      case 9: {
        need(5);
        const et = buf.readUInt8(o); const n = buf.readInt32BE(o + 1); o += 5;
        if (n < 0 || n > 100000) throw new Error('Повреждённый servers.dat');
        const items = [];
        for (let i = 0; i < n; i++) items.push(payload(et, depth + 1));
        return { type: et, items };
      }
      case 10: {
        const obj = [];
        for (;;) {
          need(1);
          const tt = buf.readUInt8(o++);
          if (tt === 0) break;
          const name = str();
          obj.push({ t: tt, name, v: payload(tt, depth + 1) });
        }
        return obj;
      }
      case 11: case 12: {
        need(4); const n = buf.readInt32BE(o); o += 4;
        const size = t === 11 ? 4 : 8;
        need(n * size);
        const arr = [];
        for (let i = 0; i < n; i++) arr.push(t === 11 ? buf.readInt32BE(o + i * 4) : buf.readBigInt64BE(o + i * 8));
        o += n * size;
        return arr;
      }
      default: throw new Error('Повреждённый servers.dat');
    }
  };
  need(1);
  const t = buf.readUInt8(o++);
  if (t !== 10) throw new Error('Повреждённый servers.dat');
  const name = str();
  return { name, value: payload(10, 0) };
}

function writeNbt(root) {
  const parts = [];
  const u8 = (n) => { const b = Buffer.alloc(1); b.writeUInt8(n); parts.push(b); };
  const str = (s) => { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); parts.push(l, b); };
  const payload = (t, v) => {
    const b = Buffer.alloc(8);
    switch (t) {
      case 1: b.writeInt8(v); parts.push(b.subarray(0, 1)); break;
      case 2: b.writeInt16BE(v); parts.push(b.subarray(0, 2)); break;
      case 3: b.writeInt32BE(v); parts.push(b.subarray(0, 4)); break;
      case 4: b.writeBigInt64BE(BigInt(v)); parts.push(b); break;
      case 5: b.writeFloatBE(v); parts.push(b.subarray(0, 4)); break;
      case 6: b.writeDoubleBE(v); parts.push(b); break;
      case 7: { const l = Buffer.alloc(4); l.writeInt32BE(v.length); parts.push(l, Buffer.from(v)); break; }
      case 8: str(v); break;
      case 9: { const h = Buffer.alloc(5); h.writeUInt8(v.items.length ? v.type : (v.type || 0)); h.writeInt32BE(v.items.length, 1); parts.push(h); for (const it of v.items) payload(v.type, it); break; }
      case 10: for (const e of v) { u8(e.t); str(e.name); payload(e.t, e.v); } u8(0); break;
      case 11: case 12: {
        const l = Buffer.alloc(4); l.writeInt32BE(v.length); parts.push(l);
        for (const x of v) { const e = Buffer.alloc(t === 11 ? 4 : 8); if (t === 11) e.writeInt32BE(x); else e.writeBigInt64BE(BigInt(x)); parts.push(e); }
        break;
      }
      default: throw new Error('Неизвестный тег NBT');
    }
  };
  u8(10);
  str(root.name || '');
  payload(10, root.value);
  return Buffer.concat(parts);
}

const field = (comp, name) => { const e = comp.find((x) => x.name === name); return e ? e.v : undefined; };

/** Серверы из servers.dat сборки. */
function instanceServers(instId) {
  const file = path.join(P.gameDir(P.assertId(instId)), 'servers.dat');
  if (!fs.existsSync(file)) return [];
  const root = readNbt(fs.readFileSync(file));
  const l = field(root.value, 'servers');
  return l && l.type === 10 ? l.items.map((c) => ({ name: String(field(c, 'name') || ''), address: String(field(c, 'ip') || '') })) : [];
}

/** Добавляет сервер в список «Сетевая игра» сборки (если его там ещё нет). */
function addToInstance(instId, { address, name, favicon }) {
  const a = parseAddress(address);
  store.getInstance(instId); // проверка, что сборка существует
  const dir = P.ensure(P.gameDir(P.assertId(instId)));
  const file = path.join(dir, 'servers.dat');
  let root = { name: '', value: [] };
  if (fs.existsSync(file)) {
    try {
      root = readNbt(fs.readFileSync(file));
    } catch {
      fs.copyFileSync(file, file + '.broken'); // повреждённый файл не теряем
    }
  }
  let l = root.value.find((x) => x.name === 'servers');
  if (!l || l.t !== 9) {
    root.value = root.value.filter((x) => x.name !== 'servers');
    l = { t: 9, name: 'servers', v: { type: 10, items: [] } };
    root.value.push(l);
  }
  l.v.type = 10;
  const norm = (s) => String(s || '').toLowerCase().replace(/:25565$/, '');
  if (l.v.items.some((c) => norm(field(c, 'ip')) === norm(a.address))) return { added: false };
  const comp = [
    { t: 8, name: 'name', v: String(name || a.address).replace(/[\u0000-\u001f]/g, '').slice(0, 60) || a.address },
    { t: 8, name: 'ip', v: a.address },
  ];
  if (typeof favicon === 'string' && /^data:image\/png;base64,/.test(favicon) && favicon.length < 200000) comp.push({ t: 8, name: 'icon', v: favicon.split(',')[1] });
  l.v.items.unshift(comp); // наверх списка
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, writeNbt(root));
  fs.renameSync(tmp, file);
  return { added: true };
}

module.exports = { CURATED, list, listAll, check, cached, probeLicense, loginStart, addCustom, removeCustom, ping, parseAddress, readNbt, writeNbt, instanceServers, addToInstance, flattenText, varint, readVarint };
