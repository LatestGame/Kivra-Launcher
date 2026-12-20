'use strict';
// Друзья, заявки по нику, реальная активность и время в игре,
// передача сборок другу без кода, P2P-приглашения в мир (TCP + WebRTC bridge) и голосовые звонки.
const fs = require('fs');
const net = require('net');
const dgram = require('dgram');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { EventEmitter } = require('events');
const P = require('./paths');
const store = require('./store');
const mods = require('./mods');
const { pMap } = require('./http');
const { createTransport } = require('./friends-net');
const vorxToken = require('./vorx-token');
const { NatPuncher, verifyHostHandshake } = require('./p2p-holepunch');
const { GameIpcServer } = require('./game-ipc');

const bus = new EventEmitter();
const transport = createTransport();
const sessions = new Map(); // instId -> { startedAt, server, name }
const lanPorts = Object.create(null); // instId -> port
const peerPresence = new Map(); // lowerNick -> { name, type, uuid, activity, playtimeMs, seenAt }
const bridgeSockets = new Map(); // connId -> net.Socket (host->local MC or guest->MC client)

let activeHost = null;
let activeJoin = null;
let natPuncher = null;
let inCallWith = null;
let flushTimer = null;
let presenceTimer = null;
let networkStarted = false;

const gameIpc = new GameIpcServer((instId, msg) => handleGameIpcCommand(instId, msg));

const SHARE_HOSTS = ['cdn.modrinth.com', 'edge.forgecdn.net', 'mediafilez.forgecdn.net', 'github.com', 'raw.githubusercontent.com'];
const STUN_MAGIC = 0x2112a442;
const LAN_MULTICAST = '224.0.2.60';
const LAN_PORT = 4445;
const TYPE_FOLDER = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const VALID_LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];

const normNick = (s) => String(s || '').trim().toLowerCase();

function dataFile() {
  return path.join(P.get().base, 'friends.json');
}

let friendsCache = null; // { file, mtimeMs, data }

function loadData() {
  const file = dataFile();
  let st = null;
  try { st = fs.statSync(file); } catch {}
  if (friendsCache && friendsCache.file === file && st && friendsCache.mtimeMs === st.mtimeMs) {
    return friendsCache.data;
  }
  let d = store.readJson(file, null);
  let dirty = false;
  if (!d || typeof d !== 'object') { d = {}; dirty = true; }
  if (!Number.isFinite(d.playtimeMs) || d.playtimeMs < 0) d.playtimeMs = 0;
  if (!Array.isArray(d.friends)) d.friends = [];
  if (!Array.isArray(d.requestsIn)) d.requestsIn = [];
  if (!Array.isArray(d.requestsOut)) d.requestsOut = [];
  if (!Array.isArray(d.messages)) d.messages = [];
  if (!Array.isArray(d.outbox)) d.outbox = [];
  if ('friendCode' in d) { delete d.friendCode; dirty = true; }
  // Миграция старых записей с «Друг XXXXXX» без настоящего ника
  const before = d.friends.length;
  d.friends = d.friends.filter((f) => f && f.name && !(f.code && /^Друг [0-9A-F]{6}$/.test(f.name)));
  if (d.friends.length !== before) dirty = true;
  if (dirty) {
    try { store.writeJson(file, d); } catch {}
  }
  try {
    const stAfter = fs.statSync(file);
    friendsCache = { file, mtimeMs: stAfter.mtimeMs, data: d };
  } catch {
    friendsCache = null;
  }
  return d;
}

function saveData(d) {
  const file = dataFile();
  store.writeJson(file, d);
  try {
    const st = fs.statSync(file);
    friendsCache = { file, mtimeMs: st.mtimeMs, data: d };
  } catch {
    friendsCache = null;
  }
}

function emitEvent(type, payload) {
  bus.emit('event', { type, payload });
  if (type === 'state' && payload) {
    gameIpc.pushToAllGames({
      type: 'FRIENDS_SYNC',
      profile: payload.profile,
      friends: payload.friends,
      requestsIn: payload.requestsIn,
    });
  }
}

function handleGameIpcCommand(instId, msg) {
  if (!msg || !msg.type) return;
  if (msg.type === 'GAME_CONNECTED' || msg.type === 'GAME_DISCONNECTED') {
    const st = getState();
    emitEvent('state', st);
    if (msg.type === 'GAME_CONNECTED') {
      gameIpc.pushToGame(instId, {
        type: 'CALL_STATE',
        active: !!inCallWith,
        peer: inCallWith || '',
        label: inCallWith ? `В звонке с ${inCallWith}` : 'Не в звонке',
      });
    }
    return;
  }
  const target = String(msg.friend || '').trim();
  if (!target) return;
  if (msg.type === 'START_CALL') {
    callAction({ action: 'invite', to: target }).catch(() => {});
  } else if (msg.type === 'INVITE_FRIEND') {
    inviteToWorld({ friendId: 'n-' + normNick(target), instId }).catch(() => {});
  } else if (msg.type === 'JOIN_FRIEND') {
    const d = loadData();
    const inv = [...(d.messages || [])].reverse().find((m) => m.worldInvite && normNick(m.from) === normNick(target));
    if (inv && inv.worldInvite) {
      joinWorldAndConnect({ invite: inv.worldInvite, instId }).catch(() => {});
    }
  }
}

function selectedAcc() {
  return store.selectedAccountRaw();
}

function currentActivity() {
  if (activeHost) return `Зовёт в мир «${activeHost.instanceName}»`;
  if (activeJoin) return `Играет в мире «${activeJoin.instanceName}»`;
  const live = [...sessions.entries()].pop();
  if (live) {
    const [, s] = live;
    if (s && s.server) return `Играет на сервере ${s.server}`;
    if (s && s.name) return `Играет в ${s.name}`;
    return 'В игре';
  }
  if (inCallWith) return `В звонке с ${inCallWith}`;
  return 'В лаунчере';
}

function totalLivePlaytime(d) {
  let ongoing = 0;
  const now = Date.now();
  for (const s of sessions.values()) ongoing += Math.max(0, now - s.startedAt);
  return (d.playtimeMs || 0) + ongoing;
}

function syncTransportProfile(d) {
  const acc = selectedAcc();
  transport.setProfile({
    name: acc ? acc.name : 'Игрок',
    type: acc ? acc.type : 'offline',
    uuid: acc ? acc.uuid : '',
    activity: currentActivity(),
    playtimeMs: totalLivePlaytime(d || loadData()),
  });
}

function flushPlaytime(now = Date.now()) {
  if (!sessions.size) return 0;
  let totalAdded = 0;
  const perInst = Object.create(null);
  for (const [instId, s] of sessions.entries()) {
    const delta = Math.max(0, now - s.startedAt);
    if (delta > 0) {
      s.startedAt = now;
      totalAdded += delta;
      perInst[instId] = (perInst[instId] || 0) + delta;
    }
  }
  if (!totalAdded) return 0;
  try {
    const d = loadData();
    d.playtimeMs = (d.playtimeMs || 0) + totalAdded;
    saveData(d);
  } catch {}
  for (const [instId, delta] of Object.entries(perInst)) {
    try {
      const inst = store.getInstance(instId);
      store.saveInstance({ ...inst, playtimeMs: (Number(inst.playtimeMs) || 0) + delta });
    } catch {}
  }
  return totalAdded;
}

function hostSummary() {
  if (!activeHost) return null;
  return {
    mode: 'host',
    inviteId: activeHost.inviteId,
    instId: activeHost.instId,
    instanceName: activeHost.instanceName,
    mcVersion: activeHost.mcVersion,
    loader: activeHost.loader,
    lanPort: activeHost.lanPort,
    listenPort: activeHost.listenPort,
    endpoints: activeHost.endpoints,
    peers: activeHost.sockets.size + bridgeSockets.size,
  };
}

function joinSummary() {
  if (!activeJoin) return null;
  return {
    mode: 'join',
    inviteId: activeJoin.inviteId,
    from: activeJoin.from,
    transport: activeJoin.transport,
    address: `127.0.0.1:${activeJoin.localPort}`,
    localPort: activeJoin.localPort,
    instanceName: activeJoin.instanceName,
    mcVersion: activeJoin.mcVersion,
    loader: activeJoin.loader,
  };
}

function p2pSummary() {
  return hostSummary() || joinSummary();
}

function getState() {
  const d = loadData();
  const acc = selectedAcc();
  const now = Date.now();
  const netNearby = transport.getNearby();
  const friendKeys = new Set(d.friends.map((f) => normNick(f.name)));
  const pendingOutKeys = new Set(d.requestsOut.map((r) => normNick(r.name)));

  const friends = d.friends.map((f) => {
    const k = normNick(f.name);
    const live = peerPresence.get(k) || netNearby.find((n) => normNick(n.name) === k);
    const online = !!(live && now - (live.seenAt || now) < 45000);
    return {
      ...f,
      type: (live && live.type) || f.type || 'offline',
      uuid: (live && live.uuid) || f.uuid || '',
      online,
      activity: online ? (live.activity || 'В лаунчере') : (f.host ? `Адрес: ${f.host}` : 'Не в сети'),
      playtimeMs: online && Number.isFinite(live.playtimeMs) ? live.playtimeMs : (f.playtimeMs || 0),
    };
  });

  const nearby = netNearby
    .filter((n) => !friendKeys.has(normNick(n.name)))
    .map((n) => ({ ...n, requested: pendingOutKeys.has(normNick(n.name)) }));

  const prof = {
    name: acc ? acc.name : 'Игрок',
    type: acc ? acc.type : 'offline',
    uuid: acc ? acc.uuid : '',
    playtimeMs: totalLivePlaytime(d),
    activity: currentActivity(),
    net: transport.getStatus(),
  };

  return {
    profile: prof,
    friends,
    requestsIn: d.requestsIn,
    requestsOut: d.requestsOut,
    nearby,
    messages: d.messages,
    p2p: p2pSummary(),
    lanPorts: { ...lanPorts },
    ipcConnected: gameIpc.connectedInstIds(),
  };
}

// ---------- друзья, заявки, присутствие и чат ----------
function parseFriendInput(raw) {
  const s = String(raw || '').trim();
  if (!s) throw new Error('Введите никнейм друга');
  const at = /^([^@\s]{2,32})@([a-z0-9.-]+(?::\d{1,5})?)$/i.exec(s);
  if (at) {
    return {
      id: `${at[1].toLowerCase()}-${crypto.createHash('sha1').update(s.toLowerCase()).digest('hex').slice(0, 6)}`,
      name: at[1],
      host: at[2],
    };
  }
  if (!/^[\p{L}\p{N}_.\- ]{2,32}$/u.test(s)) {
    throw new Error('Укажите корректный никнейм (2–32 символа) или ник@адрес');
  }
  return { id: 'n-' + normNick(s), name: s, host: null };
}

function upsertFriend(d, entry) {
  const k = normNick(entry.name);
  const idx = d.friends.findIndex((f) => normNick(f.name) === k && (f.host || null) === (entry.host || null));
  const merged = {
    id: idx >= 0 ? d.friends[idx].id : (entry.id || 'n-' + k),
    name: entry.name,
    type: entry.type || (idx >= 0 ? d.friends[idx].type : 'offline') || 'offline',
    uuid: entry.uuid || (idx >= 0 ? d.friends[idx].uuid : '') || '',
    host: entry.host || (idx >= 0 ? d.friends[idx].host : null) || null,
    addedAt: idx >= 0 ? d.friends[idx].addedAt : Date.now(),
    playtimeMs: entry.playtimeMs ?? (idx >= 0 ? d.friends[idx].playtimeMs : 0),
  };
  if (idx >= 0) d.friends[idx] = merged;
  else d.friends.unshift(merged);
  return merged;
}

async function sendPresenceToFriends() {
  if (!networkStarted) return;
  const d = loadData();
  syncTransportProfile(d);
  for (const f of d.friends) {
    transport.sendTo(f.name, 'presence', {}).catch(() => {});
  }
  // Повторно отправляем зависшие заявки и неотправленные сообщения
  for (const r of (d.requestsOut || []).slice(0, 10)) {
    if (r && r.name) transport.sendTo(r.name, 'friend_req', {}).catch(() => {});
  }
  if (d.outbox && d.outbox.length) flushOutbox().catch(() => {});
}

async function addFriend(raw) {
  const parsed = parseFriendInput(raw);
  const acc = selectedAcc();
  if (acc && normNick(parsed.name) === normNick(acc.name)) {
    throw new Error('Нельзя добавить самого себя');
  }
  const d = loadData();
  const k = normNick(parsed.name);

  // Если от этого игрока уже есть входящая заявка — сразу принимаем
  const incoming = d.requestsIn.find((r) => normNick(r.name) === k);
  if (incoming) return acceptFriend(incoming.name);

  if (d.friends.some((f) => normNick(f.name) === k)) {
    return d.friends.find((f) => normNick(f.name) === k);
  }

  // Прямой адрес nick@host — добавляем сразу и отправляем заявку
  if (parsed.host) {
    const entry = upsertFriend(d, parsed);
    saveData(d);
    if (networkStarted) {
      const ok = await transport.sendTo(parsed.name, 'friend_req', {}).catch(() => false);
      if (!ok) queueOutbox(parsed.name, 'friend_req', {});
    } else {
      queueOutbox(parsed.name, 'friend_req', {});
    }
    emitEvent('state', getState());
    return { status: 'added', friend: entry };
  }

  if (!d.requestsOut.some((r) => normNick(r.name) === k)) {
    d.requestsOut.unshift({ id: 'out-' + k, name: parsed.name, ts: Date.now() });
    saveData(d);
  }
  if (networkStarted) {
    syncTransportProfile(d);
    const ok = await transport.sendTo(parsed.name, 'friend_req', {}).catch(() => false);
    if (!ok) queueOutbox(parsed.name, 'friend_req', {});
  } else {
    queueOutbox(parsed.name, 'friend_req', {});
  }
  emitEvent('state', getState());
  return { status: 'requested', name: parsed.name };
}

function acceptFriend(nameOrId) {
  const key = normNick(String(nameOrId || '').replace(/^in-/, ''));
  const d = loadData();
  const req = d.requestsIn.find((r) => normNick(r.name) === key || normNick(r.id) === normNick(nameOrId));
  d.requestsIn = d.requestsIn.filter((r) => normNick(r.name) !== key && normNick(r.id) !== normNick(nameOrId));
  d.requestsOut = d.requestsOut.filter((r) => normNick(r.name) !== key);
  const entry = upsertFriend(d, {
    name: req ? req.name : String(nameOrId || '').trim(),
    type: req ? req.type : 'offline',
    uuid: req ? req.uuid : '',
  });
  saveData(d);
  if (networkStarted) {
    syncTransportProfile(d);
    transport.sendTo(entry.name, 'friend_acc', {}).then((ok) => {
      if (!ok) queueOutbox(entry.name, 'friend_acc', {});
    }).catch(() => queueOutbox(entry.name, 'friend_acc', {}));
    transport.sendTo(entry.name, 'presence', {}).catch(() => {});
  } else {
    queueOutbox(entry.name, 'friend_acc', {});
  }
  emitEvent('state', getState());
  return entry;
}

function declineFriend(nameOrId) {
  const raw = String(nameOrId || '');
  const key = normNick(raw.replace(/^(in|out)-/, ''));
  const d = loadData();
  const inReq = d.requestsIn.find((r) => normNick(r.name) === key || normNick(r.id) === normNick(raw));
  d.requestsIn = d.requestsIn.filter((r) => normNick(r.name) !== key && normNick(r.id) !== normNick(raw));
  d.requestsOut = d.requestsOut.filter((r) => normNick(r.name) !== key && normNick(r.id) !== normNick(raw));
  saveData(d);
  if (inReq && networkStarted) {
    transport.sendTo(inReq.name, 'friend_dec', {}).catch(() => {});
  }
  emitEvent('state', getState());
  return true;
}

function removeFriend(idOrName) {
  const key = normNick(String(idOrName || '').replace(/^n-/, ''));
  const d = loadData();
  d.friends = d.friends.filter((f) => f.id !== idOrName && normNick(f.name) !== key);
  saveData(d);
  emitEvent('state', getState());
  return true;
}

function pushMessage(d, msg) {
  d.messages.push(msg);
  if (d.messages.length > 250) d.messages = d.messages.slice(-250);
  saveData(d);
  emitEvent('chat', msg);
  emitEvent('state', getState());
}

function resolveRecipients(d, friendId) {
  if (!friendId || friendId === 'all') return d.friends.map((f) => f.name);
  const hit = d.friends.find((f) => f.id === friendId || normNick(f.name) === normNick(friendId));
  return hit ? [hit.name] : [];
}

function queueOutbox(target, kind, payload) {
  const d = loadData();
  d.outbox.push({ id: crypto.randomBytes(6).toString('hex'), to: target, kind, payload, ts: Date.now() });
  if (d.outbox.length > 100) d.outbox = d.outbox.slice(-100);
  saveData(d);
}

let flushingOutbox = false;
async function flushOutbox(onlyNick = null) {
  if (!networkStarted || flushingOutbox) return;
  const d = loadData();
  if (!d.outbox || !d.outbox.length) return;
  flushingOutbox = true;
  try {
    const keep = [];
    const filterKey = onlyNick ? normNick(onlyNick) : null;
    for (const item of d.outbox) {
      if (!item || !item.to || !item.kind) continue;
      const age = Date.now() - (item.ts || 0);
      if (item.kind === 'call_invite' && age > 45000) continue;
      if (age > 7 * 24 * 3600 * 1000) continue;
      if (filterKey && normNick(item.to) !== filterKey) { keep.push(item); continue; }
      const fObj = d.friends.find((x) => normNick(x.name) === normNick(item.to));
      const ok = await transport.sendTo(item.to, item.kind, item.payload, fObj && fObj.host).catch(() => false);
      if (!ok) keep.push(item);
    }
    const fresh = loadData();
    fresh.outbox = keep;
    saveData(fresh);
  } finally {
    flushingOutbox = false;
  }
}

const FILE_CHUNK_BYTES = 48 * 1024;
const INLINE_IMG_LIMIT = 8 * 1024 * 1024;
const incomingTransfers = new Map(); // transferId -> { chunks, received, total, meta, from, friendId, ts }

function chatFilesDir() {
  return P.ensure(path.join(P.get().base, 'chat-files'));
}

function safeAttName(rawName) {
  return path.basename(String(rawName || 'file').replace(/[\\/:*?"<>|\r\n]/g, '_')).slice(0, 120) || 'file';
}

function saveChatFileBuffer(attId, name, buf) {
  const safe = safeAttName(name);
  const fp = path.join(chatFilesDir(), `${attId}_${safe}`);
  fs.writeFileSync(fp, buf);
  return fp;
}

function cleanAttachment(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const attId = String(raw.id || crypto.randomBytes(6).toString('hex')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || crypto.randomBytes(6).toString('hex');
  const name = safeAttName(raw.name);
  let mime = String(raw.mime || 'application/octet-stream').toLowerCase().slice(0, 80);
  if (!/^[a-z0-9.+/-]{1,80}$/.test(mime)) mime = 'application/octet-stream';

  let filePath = (typeof raw.filePath === 'string' && raw.filePath && fs.existsSync(raw.filePath)) ? raw.filePath : '';
  let buf = null;

  if (typeof raw.sourcePath === 'string' && raw.sourcePath && fs.existsSync(raw.sourcePath)) {
    const dest = path.join(chatFilesDir(), `${attId}_${name}`);
    fs.copyFileSync(raw.sourcePath, dest);
    filePath = dest;
  } else if (typeof raw.dataUrl === 'string' && raw.dataUrl.trim()) {
    const m = /^data:([a-z0-9.+/-]{1,80});base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(raw.dataUrl.trim());
    if (!m) throw new Error('Некорректный формат файла');
    mime = m[1].toLowerCase();
    buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    filePath = saveChatFileBuffer(attId, name, buf);
  } else if (!filePath) {
    throw new Error('Некорректный формат файла');
  }

  let size = Number.isFinite(Number(raw.size)) && Number(raw.size) > 0 ? Math.round(Number(raw.size)) : 0;
  if (!size && filePath) {
    try { size = fs.statSync(filePath).size; } catch {}
  }
  if (!size && buf) size = buf.length;

  let dataUrl = '';
  if (mime.startsWith('image/') && size <= INLINE_IMG_LIMIT) {
    if (typeof raw.dataUrl === 'string' && raw.dataUrl.startsWith('data:')) {
      dataUrl = raw.dataUrl;
    } else {
      try {
        const b = buf || fs.readFileSync(filePath);
        dataUrl = `data:${mime};base64,${b.toString('base64')}`;
      } catch {}
    }
  }

  return {
    id: attId,
    name,
    mime,
    size,
    filePath,
    dataUrl,
  };
}

function resolveAttachmentBuffer(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Файл не найден');
  const name = safeAttName(raw.name);
  if (typeof raw.filePath === 'string' && raw.filePath && fs.existsSync(raw.filePath)) {
    return { name, filePath: raw.filePath, buffer: null };
  }
  if (typeof raw.dataUrl === 'string') {
    const idx = raw.dataUrl.indexOf(',');
    if (idx > 0) {
      return { name, filePath: '', buffer: Buffer.from(raw.dataUrl.slice(idx + 1), 'base64') };
    }
  }
  throw new Error('Файл не найден');
}

function readAttachmentDataUrl(raw) {
  const src = resolveAttachmentBuffer(raw);
  const mime = String((raw && raw.mime) || 'application/octet-stream');
  if (raw && typeof raw.dataUrl === 'string' && raw.dataUrl.startsWith('data:')) return raw.dataUrl;
  const buf = src.buffer || fs.readFileSync(src.filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function cleanReply(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  return {
    id: String(raw.id).slice(0, 40),
    from: String(raw.from || '').slice(0, 64),
    text: String(raw.text || '').slice(0, 160),
  };
}

async function sendChunkedAttachment(targets, d, msg, cleanAtt) {
  const src = resolveAttachmentBuffer(cleanAtt);
  const buf = src.buffer || fs.readFileSync(src.filePath);
  const total = Math.max(1, Math.ceil(buf.length / FILE_CHUNK_BYTES));
  const transferId = msg.id;

  // Небольшие файлы (до 48 КБ) отправляем сразу одним пакетом
  if (total === 1) {
    const payload = {
      id: msg.id,
      text: msg.text,
      toAll: msg.friendId === 'all',
      replyTo: msg.replyTo || undefined,
      attachment: {
        id: cleanAtt.id,
        name: cleanAtt.name,
        mime: cleanAtt.mime,
        size: buf.length,
        dataUrl: `data:${cleanAtt.mime};base64,${buf.toString('base64')}`,
      },
    };
    for (const target of targets) {
      const fObj = d.friends.find((x) => normNick(x.name) === normNick(target));
      transport.sendTo(target, 'chat', payload, fObj && fObj.host)
        .then((ok) => { if (!ok) queueOutbox(target, 'chat', payload); })
        .catch(() => queueOutbox(target, 'chat', payload));
    }
    return;
  }

  for (const target of targets) {
    const fObj = d.friends.find((x) => normNick(x.name) === normNick(target));
    const directHost = fObj && fObj.host;
    for (let i = 0; i < total; i++) {
      const slice = buf.subarray(i * FILE_CHUNK_BYTES, (i + 1) * FILE_CHUNK_BYTES);
      const chunkPayload = {
        transferId,
        msgId: msg.id,
        toAll: msg.friendId === 'all',
        text: i === 0 ? msg.text : '',
        replyTo: i === 0 ? (msg.replyTo || undefined) : undefined,
        name: cleanAtt.name,
        mime: cleanAtt.mime,
        size: buf.length,
        index: i,
        total,
        data: slice.toString('base64'),
      };
      await transport.sendTo(target, 'file_chunk', chunkPayload, directHost).catch(() => false);
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 15));
    }
  }
}

function sendChat({ friendId = 'all', text = '', sharePack = null, worldInvite = null, attachment = null, replyTo = null } = {}) {
  const cleanText = String(text || '').trim().slice(0, 1000);
  const cleanAtt = attachment ? cleanAttachment(attachment) : null;
  const cleanRep = replyTo ? cleanReply(replyTo) : null;
  if (!cleanText && !sharePack && !worldInvite && !cleanAtt) throw new Error('Напишите сообщение');
  const d = loadData();
  if (!sharePack && !worldInvite) {
    if (!d.friends.length) throw new Error('Сначала добавьте друга в список слева, чтобы отправлять сообщения');
    if (!resolveRecipients(d, friendId).length) throw new Error('Выбранный получатель не найден в списке друзей');
  }
  const acc = selectedAcc();
  const msg = {
    id: crypto.randomBytes(6).toString('hex'),
    friendId: String(friendId || 'all'),
    from: acc ? acc.name : 'Вы',
    me: true,
    text: cleanText,
    sharePack: sharePack || null,
    worldInvite: worldInvite || null,
    attachment: cleanAtt,
    replyTo: cleanRep,
    pinned: false,
    time: Date.now(),
  };
  pushMessage(d, msg);
  if (networkStarted && !sharePack && !worldInvite) {
    syncTransportProfile(d);
    const recipients = resolveRecipients(d, friendId);
    if (cleanAtt) {
      sendChunkedAttachment(recipients, d, msg, cleanAtt).catch(() => {});
    } else {
      const payload = { id: msg.id, text: cleanText, toAll: friendId === 'all' };
      if (cleanRep) payload.replyTo = cleanRep;
      for (const target of recipients) {
        const fObj = d.friends.find((x) => normNick(x.name) === normNick(target));
        transport.sendTo(target, 'chat', payload, fObj && fObj.host)
          .then((ok) => { if (!ok) queueOutbox(target, 'chat', payload); })
          .catch(() => queueOutbox(target, 'chat', payload));
      }
    }
  }
  return msg;
}

function pinMessage(msgId, pinned) {
  const id = String(msgId || '').trim();
  if (!id) throw new Error('Сообщение не найдено');
  const d = loadData();
  const hit = d.messages.find((m) => m && m.id === id);
  if (!hit) throw new Error('Сообщение не найдено');
  hit.pinned = typeof pinned === 'boolean' ? pinned : !hit.pinned;
  saveData(d);
  if (networkStarted) {
    for (const target of resolveRecipients(d, hit.friendId)) {
      const fObj = d.friends.find((x) => normNick(x.name) === normNick(target));
      transport.sendTo(target, 'chat_pin', { id: hit.id, pinned: hit.pinned }, fObj && fObj.host).catch(() => {});
    }
  }
  emitEvent('state', getState());
  return hit;
}

function deleteMessage(msgId) {
  const id = String(msgId || '').trim();
  if (!id) return false;
  const d = loadData();
  const before = d.messages.length;
  d.messages = d.messages.filter((m) => m && m.id !== id);
  if (d.messages.length !== before) {
    saveData(d);
    emitEvent('state', getState());
  }
  return d.messages.length !== before;
}

// ---------- отслеживание активности, времени в игре и LAN-порта ----------
function onLaunchStart(instId, { server = null } = {}) {
  let name = '';
  try { name = store.getInstance(instId).name || ''; } catch {}
  sessions.set(instId, { startedAt: Date.now(), server: server || null, name });
  delete lanPorts[instId];
  syncTransportProfile();
  sendPresenceToFriends();
  emitEvent('state', getState());
}

function onLaunchStop(instId) {
  flushPlaytime();
  sessions.delete(instId);
  delete lanPorts[instId];
  if (activeHost && activeHost.instId === instId) {
    try { stopHost(); } catch {}
  }
  syncTransportProfile();
  sendPresenceToFriends();
  emitEvent('state', getState());
}

function onAccountChanged() {
  const d = loadData();
  syncTransportProfile(d);
  sendPresenceToFriends();
  emitEvent('state', getState());
}

const LAN_PORT_RES = [
  /Local game hosted on port (\d{2,5})/i,
  /Started serving on (\d{2,5})/i,
  /Локальный сервер запущен на порту (\d{2,5})/i,
];

function onGameLog(instId, line) {
  const s = String(line || '');
  for (const re of LAN_PORT_RES) {
    const m = re.exec(s);
    if (!m) continue;
    const port = Number(m[1]);
    if (port >= 1024 && port <= 65535 && lanPorts[instId] !== port) {
      lanPorts[instId] = port;
      emitEvent('lan-detected', { instId, port });
      emitEvent('state', getState());
    }
    break;
  }
}

// ---------- прямой обмен сборками (без кодов) ----------
function allowedShareUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && SHARE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

async function buildShareManifest(instId, deps = mods.defaultDeps) {
  const inst = store.getInstance(instId);
  const gameDir = P.gameDir(instId);
  const meta = store.readJson(path.join(P.instanceDir(instId), 'mods.json'), {});
  const types = inst.loader === 'vanilla' ? ['resourcepack', 'shader'] : ['mod', 'resourcepack', 'shader'];

  const needHash = [];
  const rawEntries = [];
  for (const type of types) {
    let entries = [];
    try { entries = mods.list(instId, type); } catch { continue; }
    const folder = TYPE_FOLDER[type];
    for (const e of entries) {
      if (!e.enabled || e.folder) continue;
      const mk = type === 'mod' ? e.fileName : `${folder}/${e.fileName}`;
      const m = meta[mk] || {};
      const item = { type, fileName: e.fileName, source: m.source || e.source || null, id: m.id || null, fileId: m.fileId || null, title: e.title || e.fileName, url: null };
      if (!item.source || !item.id) {
        try {
          const sha1 = crypto.createHash('sha1').update(fs.readFileSync(path.join(gameDir, folder, e.fileName))).digest('hex');
          item._sha1 = sha1;
          needHash.push(sha1);
        } catch {}
      }
      rawEntries.push(item);
    }
  }

  if (needHash.length && deps && typeof deps.providerFor === 'function') {
    try {
      const found = await deps.providerFor('modrinth').byHashes([...new Set(needHash)]);
      for (const it of rawEntries) {
        const v = it._sha1 && found && found[it._sha1];
        if (!v || !v.project_id) continue;
        it.source = 'modrinth';
        it.id = String(v.project_id);
        it.fileId = String(v.id || '');
        const mf = (v.files || []).find((x) => x.hashes && x.hashes.sha1 === it._sha1) || (v.files || [])[0];
        if (mf && allowedShareUrl(mf.url)) it.url = mf.url;
      }
    } catch {}
  }

  return {
    v: 1,
    name: String(inst.name || 'Сборка').slice(0, 64),
    mcVersion: String(inst.mcVersion),
    loader: String(inst.loader || 'vanilla'),
    loaderVersion: inst.loaderVersion || null,
    memoryMb: Number(inst.memoryMb) || 4096,
    items: rawEntries.slice(0, 800).map((it) => ({
      type: it.type,
      fileName: it.fileName,
      title: String(it.title || it.fileName).slice(0, 120),
      source: it.source || null,
      id: it.id ? String(it.id) : null,
      fileId: it.fileId ? String(it.fileId) : null,
      url: it.url && allowedShareUrl(it.url) ? it.url : null,
    })),
  };
}

function validatePackManifest(pack) {
  if (!pack || typeof pack !== 'object' || typeof pack.name !== 'string' || typeof pack.mcVersion !== 'string' || !Array.isArray(pack.items)) {
    throw new Error('Некорректные данные сборки');
  }
  if (!VALID_LOADERS.includes(pack.loader)) {
    throw new Error('Неподдерживаемый загрузчик сборки');
  }
  return {
    name: pack.name.slice(0, 64),
    mcVersion: String(pack.mcVersion),
    loader: pack.loader,
    loaderVersion: typeof pack.loaderVersion === 'string' ? pack.loaderVersion : null,
    memoryMb: Number(pack.memoryMb) || 4096,
    items: pack.items.slice(0, 800).map((it) => {
      const type = TYPE_FOLDER[it.type] ? it.type : 'mod';
      const fileName = mods.safeFileName(String(it.fileName || ''), type);
      return {
        type,
        fileName,
        title: String(it.title || fileName).slice(0, 120),
        source: typeof it.source === 'string' && ['modrinth', 'curseforge'].includes(it.source) ? it.source : null,
        id: typeof it.id === 'string' ? it.id.slice(0, 64) : null,
        fileId: typeof it.fileId === 'string' ? it.fileId.slice(0, 64) : null,
        url: typeof it.url === 'string' && allowedShareUrl(it.url) ? it.url : null,
      };
    }),
  };
}

async function installSharedPack(rawPack, onProgress = () => {}, deps = mods.defaultDeps) {
  const pack = validatePackManifest(rawPack);
  const inst = store.createInstance({
    name: pack.name,
    mcVersion: pack.mcVersion,
    loader: pack.loader,
    loaderVersion: pack.loaderVersion,
    memoryMb: pack.memoryMb,
  });
  const gameDir = P.gameDir(inst.id);
  const metaFile = path.join(P.instanceDir(inst.id), 'mods.json');
  const meta = store.readJson(metaFile, {});
  const installed = [];
  const skipped = [];
  let done = 0;

  await pMap(pack.items, 4, async (it) => {
    const folder = TYPE_FOLDER[it.type];
    try {
      if (it.url) {
        const dest = P.safeJoin(P.ensure(path.join(gameDir, folder)), it.fileName);
        await deps.download(it.url, dest, {});
        const mk = it.type === 'mod' ? it.fileName : `${folder}/${it.fileName}`;
        if (it.source && it.id) meta[mk] = { source: it.source, id: it.id, title: it.title, fileId: it.fileId || null };
        installed.push(it.title);
      } else if (it.source && it.id && deps && typeof deps.providerFor === 'function') {
        const provider = deps.providerFor(it.source);
        const file = await provider.resolveFile({ id: it.id, fileId: it.fileId, mc: pack.mcVersion, loader: pack.loader, type: it.type });
        if (!file || file.manual) {
          skipped.push({ title: it.title, reason: file && file.manual ? 'Автор ограничил автозагрузку' : 'Нет подходящего файла', url: file && file.pageUrl });
        } else {
          const safeName = mods.safeFileName(file.fileName || it.fileName, it.type);
          const dest = P.safeJoin(P.ensure(path.join(gameDir, folder)), safeName);
          await deps.download(file.url, dest, { sha1: file.sha1, sha512: file.sha512 });
          const mk = it.type === 'mod' ? safeName : `${folder}/${safeName}`;
          meta[mk] = { source: it.source, id: it.id, title: it.title, fileId: file.fileId || it.fileId || null, version: file.versionName || null };
          installed.push(it.title);
        }
      } else {
        skipped.push({ title: it.title, reason: 'Файл добавлен вручную (без ссылки Modrinth/CurseForge)' });
      }
    } catch (e) {
      skipped.push({ title: it.title, reason: e.message });
    }
    onProgress({ phase: 'Файлы сборки друга', done: ++done, total: pack.items.length, instId: inst.id });
  });

  store.writeJson(metaFile, meta);
  return { instance: store.getInstance(inst.id), installed, skipped };
}

async function shareInstanceToFriend({ friendId = 'all', instId } = {}, deps = mods.defaultDeps) {
  const d = loadData();
  const recipients = resolveRecipients(d, friendId);
  if (!recipients.length) throw new Error('Сначала добавьте друга во вкладке «Друзья»');
  const pack = await buildShareManifest(instId, deps);
  const packGz = zlib.gzipSync(Buffer.from(JSON.stringify(pack), 'utf8')).toString('base64');
  const delivered = [];
  const queued = [];
  if (networkStarted) {
    for (const target of recipients) {
      const ok = await transport.sendTo(target, 'pack_share', { packGz }).catch(() => false);
      if (ok) delivered.push(target);
      else {
        queueOutbox(target, 'pack_share', { packGz });
        queued.push(target);
      }
    }
  }
  sendChat({ friendId, text: `Поделился сборкой «${pack.name}» (${pack.mcVersion}, файлов: ${pack.items.length})`, sharePack: pack });
  return { pack, sentTo: recipients, delivered, queued };
}

// ---------- P2P-туннель (TCP + WebRTC bridge, по приглашению без кодов) ----------
function collectLocalIps() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const list of Object.values(ifs)) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal && a.address) out.push(a.address);
    }
  }
  return out;
}

function queryStunIp(timeoutMs = 700) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const txId = crypto.randomBytes(12);
    const pkt = Buffer.alloc(20);
    pkt.writeUInt16BE(0x0001, 0);
    pkt.writeUInt16BE(0, 2);
    pkt.writeUInt32BE(STUN_MAGIC, 4);
    txId.copy(pkt, 8);
    let done = false;
    const finish = (ip) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.close(); } catch {}
      resolve(ip || null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    sock.on('error', () => finish(null));
    sock.on('message', (msg) => {
      if (msg.length < 20 || !msg.subarray(8, 20).equals(txId)) return;
      let off = 20;
      while (off + 4 <= msg.length) {
        const type = msg.readUInt16BE(off);
        const len = msg.readUInt16BE(off + 2);
        const val = msg.subarray(off + 4, off + 4 + len);
        if ((type === 0x0020 || type === 0x0001) && val.length >= 8 && val[1] === 0x01) {
          const b = type === 0x0020
            ? [val[4] ^ ((STUN_MAGIC >>> 24) & 0xff), val[5] ^ ((STUN_MAGIC >>> 16) & 0xff), val[6] ^ ((STUN_MAGIC >>> 8) & 0xff), val[7] ^ (STUN_MAGIC & 0xff)]
            : [val[4], val[5], val[6], val[7]];
          return finish(b.join('.'));
        }
        off += 4 + Math.ceil(len / 4) * 4;
      }
      finish(null);
    });
    try { sock.send(pkt, 19302, 'stun.l.google.com'); } catch { finish(null); }
  });
}

function wirePair(a, b, bag, initialForB) {
  bag.add(a);
  bag.add(b);
  const closeBoth = () => {
    bag.delete(a);
    bag.delete(b);
    a.destroy();
    b.destroy();
  };
  a.on('error', closeBoth);
  b.on('error', closeBoth);
  a.on('close', closeBoth);
  b.on('close', closeBoth);
  if (initialForB && initialForB.length) b.write(initialForB);
  a.pipe(b);
  b.pipe(a);
}

async function hostWorld({ instId = null, lanPort = null } = {}, deps = {}) {
  const resolvedPort = Number(lanPort || (instId && lanPorts[instId]) || 0);
  if (!Number.isInteger(resolvedPort) || resolvedPort < 1024 || resolvedPort > 65535) {
    throw new Error('Сначала откройте мир для сети (LAN) в Minecraft или укажите порт (1024–65535)');
  }
  stopHost();

  let inst = null;
  if (instId) { try { inst = store.getInstance(instId); } catch {} }
  const token = crypto.randomBytes(6).toString('hex');
  const inviteId = crypto.randomBytes(6).toString('hex');
  const sockets = new Set();

  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => { sockets.delete(sock); emitEvent('state', getState()); });
    verifyHostHandshake(sock, token, resolvedPort, sockets, wirePair, () => emitEvent('state', getState()));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(deps.listenPort || 0), '0.0.0.0', resolve);
  });

  const listenPort = server.address().port;
  let endpoints = Array.isArray(deps.endpoints) ? [...deps.endpoints] : null;
  let udpPunchPort = null;
  if (!endpoints) {
    const set = new Set(collectLocalIps());
    if (!deps.noStun) {
      try {
        natPuncher = new NatPuncher();
        const stunEp = await natPuncher.bindAndDiscover();
        if (stunEp && stunEp.ip) {
          set.add(stunEp.ip);
          udpPunchPort = stunEp.port;
        }
      } catch {
        const pub = await queryStunIp();
        if (pub) set.add(pub);
      }
    }
    if (!set.size) set.add('127.0.0.1');
    endpoints = [...set];
  }

  const acc = selectedAcc();
  let hostUuid = (acc && acc.uuid) || vorxToken.deriveOfflineUuid('KivraPlayer');
  try { if (acc) hostUuid = vorxToken.assertBoundIdentity(acc).uuid; } catch {}

  let sessionTicket = null;
  try {
    const ticketIp = endpoints[endpoints.length - 1] || endpoints[0];
    if (ticketIp) sessionTicket = vorxToken.encodeVorxToken({ ip: ticketIp, port: listenPort, hostUuid, sessionSecret: token });
  } catch {}

  activeHost = {
    mode: 'host',
    inviteId,
    from: acc ? acc.name : 'Игрок',
    hostUuid,
    vorxToken: sessionTicket,
    udpPunchPort,
    instId: instId || null,
    instanceName: (inst && inst.name) || (acc ? acc.name : 'Мир Kivra'),
    mcVersion: (inst && inst.mcVersion) || '',
    loader: (inst && inst.loader) || '',
    lanPort: resolvedPort,
    listenPort,
    endpoints,
    token,
    server,
    sockets,
  };
  syncTransportProfile();
  emitEvent('state', getState());
  return hostSummary();
}

function connectFirstEndpoint(endpoints, port, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const list = (endpoints || []).filter(Boolean);
    if (!list.length) return reject(new Error('Нет доступных адресов'));
    let settled = false;
    let pending = list.length;
    for (const host of list) {
      const sock = net.createConnection({ host, port, timeout: timeoutMs });
      sock.on('connect', () => {
        if (settled) return sock.destroy();
        settled = true;
        resolve(sock);
      });
      const fail = () => {
        sock.destroy();
        if (--pending === 0 && !settled) reject(new Error('Прямой TCP-туннель недоступен'));
      };
      sock.on('error', fail);
      sock.on('timeout', fail);
    }
  });
}

async function joinWorldInvite(invite, deps = {}) {
  if (typeof invite === 'string' && invite.trim().toUpperCase().startsWith('VORX-')) {
    const decoded = vorxToken.decodeVorxToken(invite);
    invite = {
      inviteId: decoded.hostUuidPrefix,
      from: 'Друг',
      instanceName: 'Мир друга',
      endpoints: [decoded.ip],
      listenPort: decoded.port,
      token: decoded.sessionSecretHex,
    };
  }
  if (!invite || typeof invite !== 'object' || !invite.inviteId) {
    throw new Error('Некорректное приглашение в мир');
  }
  stopJoin();

  const endpoints = Array.isArray(invite.endpoints) ? invite.endpoints.map(String) : [];
  const remotePort = Number(invite.listenPort || 0);
  const token = String(invite.token || '');

  // Проверяем прямой TCP-туннель (мгновенно работает на LAN / Radmin / ZeroTier / открытом порте)
  let useDirectTcp = false;
  if (endpoints.length && remotePort > 0 && token && !deps.forceWebRtc) {
    try {
      const probe = await connectFirstEndpoint(endpoints, remotePort, Number(deps.probeTimeoutMs || 900));
      probe.destroy();
      useDirectTcp = true;
    } catch {}
  }

  // Попытка одновременного UDP NAT hole-punching, если прямой TCP не пробился и есть STUN-порт хоста
  if (!useDirectTcp && invite.udpPunchPort && endpoints.length && !deps.noStun && !deps.forceWebRtc) {
    try {
      const puncher = new NatPuncher();
      await puncher.bindAndDiscover('stun.l.google.com', 19302, 500);
      await puncher.punchPeer({ ip: endpoints[endpoints.length - 1], port: invite.udpPunchPort, sessionSecretHex: token.slice(0, 10), timeoutMs: 700 });
      puncher.close();
    } catch {}
  }

  const acc = selectedAcc();
  let myUuid = (acc && acc.uuid) || vorxToken.deriveOfflineUuid('VoxiraGuest');
  try { if (acc) myUuid = vorxToken.assertBoundIdentity(acc).uuid; } catch {}

  let seq = 1;
  const server = net.createServer((mcSock) => {
    if (useDirectTcp) {
      mcSock.pause();
      activeJoin.sockets.add(mcSock);
      mcSock.on('close', () => activeJoin && activeJoin.sockets.delete(mcSock));
      mcSock.on('error', () => { activeJoin && activeJoin.sockets.delete(mcSock); mcSock.destroy(); });
      connectFirstEndpoint(endpoints, remotePort, 2500).then(
        (remote) => {
          remote.write(`VORX ${myUuid} ${token}\n`);
          wirePair(mcSock, remote, activeJoin.sockets, null);
          mcSock.resume();
        },
        () => { mcSock.destroy(); }
      );
      return;
    }

    // Через WebRTC DataChannel (автоматический проход через домашний NAT без кодов и портов)
    const connId = seq++;
    bridgeSockets.set(connId, mcSock);
    mcSock.on('data', (chunk) => emitEvent('p2p-bridge', { role: 'guest', op: 'data', connId, data: new Uint8Array(chunk) }));
    mcSock.on('close', () => {
      bridgeSockets.delete(connId);
      emitEvent('p2p-bridge', { role: 'guest', op: 'close', connId });
    });
    mcSock.on('error', () => {
      bridgeSockets.delete(connId);
      mcSock.destroy();
      emitEvent('p2p-bridge', { role: 'guest', op: 'close', connId });
    });
    emitEvent('p2p-bridge', { role: 'guest', op: 'open', connId });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const localPort = server.address().port;
  let udp = null;
  let lanTimer = null;
  if (!deps.noLanBroadcast) {
    try {
      udp = dgram.createSocket('udp4');
      udp.on('error', () => {});
      const msg = Buffer.from(`[MOTD]Мир ${String(invite.from || 'друга').slice(0, 24)} (${String(invite.instanceName || '').slice(0, 20)})[/MOTD][AD]${localPort}[/AD]`, 'utf8');
      const ping = () => { try { udp.send(msg, LAN_PORT, LAN_MULTICAST, () => {}); } catch {} };
      lanTimer = setInterval(ping, 1500);
      ping();
    } catch {}
  }

  activeJoin = {
    mode: 'join',
    inviteId: String(invite.inviteId),
    from: String(invite.from || 'Друг'),
    transport: useDirectTcp ? 'tcp' : 'webrtc',
    localPort,
    instanceName: String(invite.instanceName || 'Мир друга'),
    mcVersion: String(invite.mcVersion || ''),
    loader: String(invite.loader || ''),
    endpoints,
    server,
    sockets: new Set(),
    udp,
    lanTimer,
  };
  if (!useDirectTcp && !deps.noWebRtcEvent) {
    emitEvent('p2p-webrtc-connect', { from: activeJoin.from, inviteId: activeJoin.inviteId });
  }
  syncTransportProfile();
  emitEvent('state', getState());
  return joinSummary();
}

async function joinWorldAndConnect({ invite, instId = null } = {}, deps = {}) {
  const join = await joinWorldInvite(invite, deps);
  const connected = gameIpc.connectedInstIds();
  const targetInstId = (instId && gameIpc.isGameConnected(instId)) ? instId : (connected[0] || null);
  let hotConnected = false;
  if (targetInstId) {
    hotConnected = gameIpc.pushToGame(targetInstId, {
      type: 'JOIN_SERVER',
      address: join.address,
      label: join.instanceName || 'Мир друга',
    });
  }
  return { ...join, hotConnected, targetInstId };
}

async function inviteToWorld({ friendId = 'all', instId = null, lanPort = null } = {}, deps = {}) {
  const host = await hostWorld({ instId, lanPort }, deps);
  const d = loadData();
  const recipients = resolveRecipients(d, friendId);
  if (friendId !== 'all' && !recipients.length) throw new Error('Выберите друга');
  const invite = {
    inviteId: host.inviteId,
    from: activeHost.from,
    hostUuid: activeHost.hostUuid,
    vorxToken: activeHost.vorxToken || null,
    udpPunchPort: activeHost.udpPunchPort || null,
    instanceName: host.instanceName,
    mcVersion: host.mcVersion,
    loader: host.loader,
    endpoints: host.endpoints,
    listenPort: host.listenPort,
    token: activeHost.token,
  };
  if (networkStarted) {
    for (const target of recipients) {
      transport.sendTo(target, 'world_invite', { invite }).catch(() => {});
    }
  }
  sendChat({ friendId, text: `Приглашает в мир «${host.instanceName}»`, worldInvite: invite });
  return { host, sentTo: recipients };
}

// Обработка WebRTC DataChannel моста со стороны рендерера
function bridgeFromRenderer({ role, op, connId, data } = {}) {
  if (!op || !connId) return false;
  if (role === 'host') {
    if (!activeHost) return false;
    if (op === 'open') {
      const sock = net.createConnection({ host: '127.0.0.1', port: activeHost.lanPort });
      bridgeSockets.set(connId, sock);
      sock.on('data', (chunk) => emitEvent('p2p-bridge', { role: 'host', op: 'data', connId, data: new Uint8Array(chunk) }));
      sock.on('close', () => {
        bridgeSockets.delete(connId);
        emitEvent('p2p-bridge', { role: 'host', op: 'close', connId });
      });
      sock.on('error', () => {
        bridgeSockets.delete(connId);
        sock.destroy();
        emitEvent('p2p-bridge', { role: 'host', op: 'close', connId });
      });
      return true;
    }
    const sock = bridgeSockets.get(connId);
    if (!sock) return false;
    if (op === 'data' && data) { try { sock.write(Buffer.from(data)); } catch {} }
    else if (op === 'close') { bridgeSockets.delete(connId); try { sock.destroy(); } catch {} }
    return true;
  }

  // guest side
  const sock = bridgeSockets.get(connId);
  if (!sock) return false;
  if (op === 'data' && data) { try { sock.write(Buffer.from(data)); } catch {} }
  else if (op === 'close') { bridgeSockets.delete(connId); try { sock.destroy(); } catch {} }
  return true;
}

function stopHost() {
  if (natPuncher) {
    try { natPuncher.close(); } catch {}
    natPuncher = null;
  }
  if (!activeHost) return;
  for (const s of activeHost.sockets) { try { s.destroy(); } catch {} }
  for (const s of bridgeSockets.values()) { try { s.destroy(); } catch {} }
  bridgeSockets.clear();
  try { activeHost.server.close(); } catch {}
  activeHost = null;
}

function stopJoin() {
  if (!activeJoin) return;
  if (activeJoin.lanTimer) clearInterval(activeJoin.lanTimer);
  if (activeJoin.udp) { try { activeJoin.udp.close(); } catch {} }
  for (const s of activeJoin.sockets) { try { s.destroy(); } catch {} }
  for (const s of bridgeSockets.values()) { try { s.destroy(); } catch {} }
  bridgeSockets.clear();
  try { activeJoin.server.close(); } catch {}
  activeJoin = null;
}

function stopP2P() {
  stopHost();
  stopJoin();
  syncTransportProfile();
  emitEvent('state', getState());
  return true;
}

// ---------- звонки (Discord-style сигналинг без кодов) ----------
async function callAction({ action, to, data = {} } = {}) {
  const target = String(to || '').trim();
  if (!target) throw new Error('Не указан друг для звонка');
  const d = loadData();
  const isCall = ['invite', 'accept', 'decline', 'hangup', 'offer', 'answer', 'ice', 'meta'].includes(action);
  const friendObj = d.friends.find((f) => normNick(f.name) === normNick(target));
  if (isCall && !friendObj) {
    throw new Error('Сначала добавьте игрока в друзья');
  }
  if (action === 'accept' || action === 'invite') inCallWith = target;
  if (action === 'decline' || action === 'hangup') {
    if (inCallWith && normNick(inCallWith) === normNick(target)) inCallWith = null;
  }
  const kindMap = {
    invite: 'call_invite',
    accept: 'call_accept',
    decline: 'call_decline',
    hangup: 'call_hangup',
    offer: 'rtc_offer',
    answer: 'rtc_answer',
    ice: 'rtc_ice',
    meta: 'rtc_meta',
    p2p_offer: 'p2p_offer',
    p2p_answer: 'p2p_answer',
    p2p_ice: 'p2p_ice',
  };
  const kind = kindMap[action];
  if (!kind) throw new Error('Неизвестное действие звонка');
  syncTransportProfile(d);
  if (networkStarted) {
    const sent = await transport.sendTo(target, kind, data || {}, friendObj && friendObj.host).catch(() => false);
    if (action === 'invite' && !sent) queueOutbox(target, 'call_invite', data || {});
  }
  if (['invite', 'accept', 'decline', 'hangup'].includes(action)) {
    gameIpc.pushToAllGames({
      type: 'CALL_STATE',
      active: !!inCallWith,
      peer: inCallWith || '',
      label: inCallWith ? `В звонке с ${inCallWith}` : 'Не в звонке',
    });
  }
  emitEvent('state', getState());
  return true;
}

// ---------- входящие сетевые события ----------
function handleIncomingMessage(env) {
  const from = String(env.from || '').trim();
  if (!from) return;
  const k = normNick(from);
  peerPresence.set(k, {
    name: from,
    type: env.accType || 'offline',
    uuid: env.uuid || '',
    activity: env.activity || 'В лаунчере',
    playtimeMs: Number(env.playtimeMs || 0),
    seenAt: Date.now(),
  });

  const d = loadData();
  if (env.kind === 'friend_req') {
    if (d.friends.some((f) => normNick(f.name) === k)) {
      transport.sendTo(from, 'friend_acc', {}).catch(() => {});
      return;
    }
    if (!d.requestsIn.some((r) => normNick(r.name) === k)) {
      d.requestsIn.unshift({ id: 'in-' + k, name: from, type: env.accType || 'offline', uuid: env.uuid || '', ts: Date.now() });
      saveData(d);
      emitEvent('friend-request', { name: from, type: env.accType || 'offline', uuid: env.uuid || '' });
    }
    emitEvent('state', getState());
    return;
  }

  if (env.kind === 'friend_acc') {
    d.requestsOut = d.requestsOut.filter((r) => normNick(r.name) !== k);
    d.requestsIn = d.requestsIn.filter((r) => normNick(r.name) !== k);
    d.outbox = (d.outbox || []).filter((x) => !(normNick(x.to) === k && x.kind === 'friend_req'));
    upsertFriend(d, { name: from, type: env.accType || 'offline', uuid: env.uuid || '', playtimeMs: Number(env.playtimeMs || 0) });
    saveData(d);
    transport.sendTo(from, 'presence', {}).catch(() => {});
    flushOutbox(from).catch(() => {});
    emitEvent('friend-accepted', { name: from });
    emitEvent('state', getState());
    return;
  }

  if (env.kind === 'friend_dec') {
    d.requestsOut = d.requestsOut.filter((r) => normNick(r.name) !== k);
    saveData(d);
    emitEvent('state', getState());
    return;
  }

  let friend = d.friends.find((f) => normNick(f.name) === k);
  const directInteraction = (
    env.kind === 'chat' ||
    env.kind === 'file_chunk' ||
    env.kind === 'pack_share' ||
    env.kind === 'world_invite' ||
    env.kind.startsWith('call_') ||
    env.kind.startsWith('rtc_') ||
    env.kind.startsWith('p2p_')
  );
  if (!friend && directInteraction) {
    // В лаунчере звонить, писать в чат и отправлять сборки могут только добавленные друзья:
    // если у получателя собеседник ещё не числится в списке (потерянный friend_acc / переустановка),
    // автоматически добавляем его и подтверждаем дружбу, чтобы звонок или сообщение не пропали.
    d.requestsOut = d.requestsOut.filter((r) => normNick(r.name) !== k);
    d.requestsIn = d.requestsIn.filter((r) => normNick(r.name) !== k);
    friend = upsertFriend(d, { name: from, type: env.accType || 'offline', uuid: env.uuid || '', playtimeMs: Number(env.playtimeMs || 0) });
    saveData(d);
    if (networkStarted) transport.sendTo(from, 'friend_acc', {}).catch(() => {});
    emitEvent('state', getState());
  }
  if (env.kind === 'presence') {
    if (friend) {
      friend.type = env.accType || friend.type;
      friend.uuid = env.uuid || friend.uuid;
      friend.playtimeMs = Number(env.playtimeMs || friend.playtimeMs || 0);
      saveData(d);
      flushOutbox(from).catch(() => {});
    }
    emitEvent('state', getState());
    return;
  }

  if (!friend) return; // Принимаем чаты/сборки/приглашения/звонки только от друзей

  if (env.kind === 'chat' && env.payload && (typeof env.payload.text === 'string' || env.payload.attachment || env.payload.attGz)) {
    let attachment = null;
    try {
      let rawAtt = env.payload.attachment || null;
      if (!rawAtt && typeof env.payload.attGz === 'string') {
        rawAtt = JSON.parse(zlib.gunzipSync(Buffer.from(env.payload.attGz, 'base64')).toString('utf8'));
      }
      if (rawAtt) attachment = cleanAttachment(rawAtt);
    } catch {}
    const txt = typeof env.payload.text === 'string' ? env.payload.text.slice(0, 1000) : '';
    if (!txt && !attachment) return;
    pushMessage(d, {
      id: (typeof env.payload.id === 'string' && env.payload.id) || env.id || crypto.randomBytes(6).toString('hex'),
      friendId: env.payload.toAll ? 'all' : friend.id,
      from,
      me: false,
      text: txt,
      attachment,
      replyTo: cleanReply(env.payload.replyTo),
      pinned: false,
      time: env.ts || Date.now(),
    });
    return;
  }

  if (env.kind === 'file_chunk' && env.payload && typeof env.payload.transferId === 'string') {
    const p = env.payload;
    const total = Number(p.total);
    const index = Number(p.index);
    if (!Number.isInteger(total) || total < 1 || total > 50000 || !Number.isInteger(index) || index < 0 || index >= total) return;
    const key = `${k}:${p.transferId}`;
    let tr = incomingTransfers.get(key);
    if (!tr) {
      tr = {
        chunks: new Array(total),
        received: 0,
        total,
        msgId: String(p.msgId || p.transferId).slice(0, 40),
        toAll: !!p.toAll,
        text: '',
        replyTo: null,
        name: safeAttName(p.name),
        mime: String(p.mime || 'application/octet-stream'),
        size: Number(p.size || 0),
        ts: Date.now(),
      };
      incomingTransfers.set(key, tr);
      if (incomingTransfers.size > 32) {
        const oldest = incomingTransfers.keys().next().value;
        incomingTransfers.delete(oldest);
      }
    }
    if (index === 0) {
      if (typeof p.text === 'string') tr.text = p.text.slice(0, 1000);
      if (p.replyTo) tr.replyTo = cleanReply(p.replyTo);
    }
    if (!tr.chunks[index] && typeof p.data === 'string') {
      tr.chunks[index] = Buffer.from(p.data, 'base64');
      tr.received++;
    }
    if (tr.received === tr.total) {
      incomingTransfers.delete(key);
      const fullBuf = Buffer.concat(tr.chunks);
      const attId = tr.msgId.replace(/[^a-zA-Z0-9_-]/g, '') || crypto.randomBytes(6).toString('hex');
      const filePath = saveChatFileBuffer(attId, tr.name, fullBuf);
      const dataUrl = tr.mime.startsWith('image/') && fullBuf.length <= INLINE_IMG_LIMIT
        ? `data:${tr.mime};base64,${fullBuf.toString('base64')}` : '';
      pushMessage(d, {
        id: tr.msgId,
        friendId: tr.toAll ? 'all' : friend.id,
        from,
        me: false,
        text: tr.text,
        attachment: { id: attId, name: tr.name, mime: tr.mime, size: fullBuf.length, filePath, dataUrl },
        replyTo: tr.replyTo,
        pinned: false,
        time: env.ts || Date.now(),
      });
    }
    return;
  }

  if (env.kind === 'chat_pin' && env.payload && typeof env.payload.id === 'string') {
    const hit = d.messages.find((m) => m && m.id === env.payload.id);
    if (hit) {
      hit.pinned = !!env.payload.pinned;
      saveData(d);
      emitEvent('state', getState());
    }
    return;
  }

  if (env.kind === 'pack_share' && env.payload && (env.payload.pack || env.payload.packGz)) {
    let pack = env.payload.pack;
    if (!pack && typeof env.payload.packGz === 'string') {
      try { pack = JSON.parse(zlib.gunzipSync(Buffer.from(env.payload.packGz, 'base64')).toString('utf8')); } catch {}
    }
    if (!pack) return;
    pushMessage(d, {
      id: env.id || crypto.randomBytes(6).toString('hex'),
      friendId: friend.id,
      from,
      me: false,
      text: `Поделился сборкой «${String(pack.name || 'Сборка').slice(0, 64)}»`,
      sharePack: pack,
      time: env.ts || Date.now(),
    });
    emitEvent('pack-share', { from, pack });
    return;
  }

  if (env.kind === 'world_invite' && env.payload && env.payload.invite) {
    const invite = env.payload.invite;
    pushMessage(d, {
      id: env.id || crypto.randomBytes(6).toString('hex'),
      friendId: friend.id,
      from,
      me: false,
      text: `Приглашает в мир «${String(invite.instanceName || 'Мир').slice(0, 64)}»`,
      worldInvite: invite,
      time: env.ts || Date.now(),
    });
    emitEvent('world-invite', { from, invite });
    return;
  }

  if (env.kind.startsWith('call_') || env.kind.startsWith('rtc_') || env.kind.startsWith('p2p_')) {
    if (env.kind === 'call_hangup' || env.kind === 'call_decline') {
      if (inCallWith && normNick(inCallWith) === k) {
        inCallWith = null;
        gameIpc.pushToAllGames({ type: 'CALL_STATE', active: false, peer: '', label: 'Не в звонке' });
      }
    }
    emitEvent('signal', { from, kind: env.kind, data: env.payload || {}, type: env.accType || 'offline', uuid: env.uuid || '' });
  }
}

let netWired = false;
function startNetwork() {
  if (networkStarted) return;
  networkStarted = true;
  if (!netWired) {
    netWired = true;
    transport.onMessage(handleIncomingMessage);
    transport.onPresence((info) => {
      if (!info || !info.from) return;
      peerPresence.set(normNick(info.from), {
        name: info.from,
        type: info.accType || 'offline',
        uuid: info.uuid || '',
        activity: info.activity || 'В лаунчере',
        playtimeMs: Number(info.playtimeMs || 0),
        seenAt: Date.now(),
      });
      emitEvent('state', getState());
    });
    transport.onStatus((st) => {
      sendPresenceToFriends();
      if (st && st.online) flushOutbox().catch(() => {});
      emitEvent('state', getState());
    });
  }
  syncTransportProfile();
  transport.start();
  clearInterval(flushTimer);
  flushTimer = setInterval(() => {
    if (flushPlaytime() > 0) emitEvent('state', getState());
  }, 30000);
  if (flushTimer.unref) flushTimer.unref();

  clearInterval(presenceTimer);
  presenceTimer = setInterval(() => sendPresenceToFriends(), 20000);
  if (presenceTimer.unref) presenceTimer.unref();
}

function shutdown() {
  networkStarted = false;
  clearInterval(flushTimer);
  clearInterval(presenceTimer);
  flushPlaytime();
  stopP2P();
  gameIpc.destroyAll();
  transport.stop();
}

function onEvent(cb) {
  bus.on('event', cb);
  return () => bus.removeListener('event', cb);
}

module.exports = {
  getState,
  addFriend,
  acceptFriend,
  declineFriend,
  removeFriend,
  sendChat,
  pinMessage,
  deleteMessage,
  cleanAttachment,
  resolveAttachmentBuffer,
  readAttachmentDataUrl,
  onLaunchStart,
  onLaunchStop,
  onGameLog,
  onAccountChanged,
  flushPlaytime,
  startNetwork,
  shutdown,
  buildShareManifest,
  installSharedPack,
  shareInstanceToFriend,
  hostWorld,
  joinWorldInvite,
  joinWorldAndConnect,
  inviteToWorld,
  stopP2P,
  callAction,
  bridgeFromRenderer,
  gameIpc,
  vorxToken,
  NatPuncher,
  onEvent,
  _handleIncomingMessage: handleIncomingMessage,
};
