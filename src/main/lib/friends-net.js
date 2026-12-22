'use strict';
// Сетевой транспорт друзей (без кодов):
// 1) Локальное автообнаружение LAN / Radmin VPN / ZeroTier (UDP 4446 + TCP RPC)
// 2) Интернет-сигналинг по нику поверх TLS MQTT 3.1.1 (broker.emqx.io / broker.hivemq.com / test.mosquitto.org)
const tls = require('tls');
const net = require('net');
const dgram = require('dgram');
const os = require('os');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');
const { EventEmitter } = require('events');

const LAN_DISCOVERY_PORT = 4446;
const LAN_MULTICAST = '239.255.77.88';
const BROKERS = [
  { host: 'broker.emqx.io', port: 8883 },
  { host: 'broker.hivemq.com', port: 8883 },
  { host: 'test.mosquitto.org', port: 8886 },
];

const topicForNick = (nick) => 'kivra/u1/' + crypto.createHash('sha256').update(String(nick || '').trim().toLowerCase()).digest('hex').slice(0, 32);
const legacyTopicForNick = (nick) => 'voxira/u1/' + crypto.createHash('sha256').update(String(nick || '').trim().toLowerCase()).digest('hex').slice(0, 32);

// Звонки и служебные ответы старым версиям (до 1.3) не дублируем — иначе серверы режут поток
const LIVE_KIND = /^(rtc_|p2p_|chat_ack|file_)/;

function encodeVarLen(n) {
  const bytes = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v > 0) b |= 0x80;
    bytes.push(b);
  } while (v > 0);
  return Buffer.from(bytes);
}

function mqttStr(s) {
  const b = Buffer.from(String(s || ''), 'utf8');
  const out = Buffer.allocUnsafe(2 + b.length);
  out.writeUInt16BE(b.length, 0);
  b.copy(out, 2);
  return out;
}

function mqttPacket(typeByte, body) {
  return Buffer.concat([Buffer.from([typeByte]), encodeVarLen(body.length), body]);
}

function broadcastTargets() {
  const targets = new Set(['255.255.255.255', LAN_MULTICAST]);
  const ifs = os.networkInterfaces();
  for (const list of Object.values(ifs)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || !a.netmask) continue;
      const ip = a.address.split('.').map(Number);
      const mask = a.netmask.split('.').map(Number);
      if (ip.length === 4 && mask.length === 4) {
        targets.add(ip.map((x, i) => (x | (~mask[i] & 0xff))).join('.'));
      }
    }
  }
  return [...targets];
}

function createTransport() {
  const bus = new EventEmitter();
  const seenIds = new Map(); // msgId -> ts
  const nearby = new Map(); // nickLower -> { name, type, uuid, ip, tcpPort, activity, playtimeMs, seenAt }

  let running = false;
  let profile = { name: 'Игрок', type: 'offline', uuid: '', activity: 'В лаунчере', playtimeMs: 0 };
  let udp = null;
  let tcpSrv = null;
  let tcpPort = 0;
  let beaconTimer = null;
  let currentTopic = '';
  let packetSeq = 1;

  const clientId = 'kv-' + crypto.randomBytes(6).toString('hex');

  function rememberMsg(id) {
    if (!id) return false;
    const now = Date.now();
    if (seenIds.has(id)) return false;
    seenIds.set(id, now);
    if (seenIds.size > 400) {
      for (const [k, t] of seenIds) {
        if (now - t > 120000) seenIds.delete(k);
      }
    }
    return true;
  }

  function handleEnvelope(env, remoteIp) {
    if (!env || env.v !== 1 || typeof env.kind !== 'string' || typeof env.from !== 'string') return;
    if (env.from.trim().toLowerCase() === String(profile.name || '').trim().toLowerCase()) return;
    if (env.id && !rememberMsg(env.id)) return;
    if (remoteIp && env.tcpPort && env.from) {
      nearby.set(env.from.trim().toLowerCase(), {
        name: env.from,
        type: env.accType || 'offline',
        uuid: env.uuid || '',
        ip: remoteIp,
        tcpPort: Number(env.tcpPort),
        activity: env.activity || 'В лаунчере',
        playtimeMs: Number(env.playtimeMs || 0),
        seenAt: Date.now(),
      });
    }
    if (env.kind === 'bye') nearby.delete(env.from.trim().toLowerCase());
    bus.emit('message', env, remoteIp || null);
  }

  // Подключаемся сразу ко ВСЕМ брокерам одновременно: раньше при сбое лаунчер переходил на запасной брокер,
  // и два друга могли оказаться на разных серверах — сообщения и звонки тогда просто не доходили.
  const conns = BROKERS.map((broker, i) => ({ broker, i, sock: null, ready: false, ping: null, retry: null, fails: 0, seen: 0, rx: Buffer.alloc(0), topics: new Set() }));

  function anyReady() { return conns.some((c) => c.ready); }

  function subscribeConn(c, topics) {
    if (!c.sock || !c.ready) return;
    for (const t of topics.filter(Boolean)) {
      if (c.topics.has(t)) continue;
      const pid = packetSeq = (packetSeq % 65000) + 1;
      const head = Buffer.allocUnsafe(2);
      head.writeUInt16BE(pid, 0);
      const body = Buffer.concat([head, mqttStr(t), Buffer.from([0])]);
      try { c.sock.write(mqttPacket(0x82, body)); c.topics.add(t); } catch {}
    }
  }

  function sendMqttSubscribe(topic, legacyTopic) {
    if (!topic) return;
    currentTopic = topic;
    for (const c of conns) subscribeConn(c, [topic, legacyTopic]);
  }

  /** single — только через один сервер (куски файлов): номер попытки выбирает, через какой. */
  function sendMqttPublish(topic, obj, single = null) {
    if (!topic) return false;
    let payload;
    try { payload = Buffer.from(JSON.stringify(obj), 'utf8'); } catch { return false; }
    if (payload.length > 3 * 1024 * 1024) return false;
    const pkt = mqttPacket(0x30, Buffer.concat([mqttStr(topic), payload]));
    let ok = false;
    let list = conns.filter((c) => c.sock && c.ready);
    if (single != null && list.length) list = [list[single % list.length]];
    for (const c of list) {
      try { c.sock.write(pkt); ok = true; } catch {}
    }
    return ok;
  }

  function parseConn(c) {
    while (c.rx.length >= 2) {
      const firstByte = c.rx[0];
      const type = firstByte >> 4;
      let mult = 1;
      let remLen = 0;
      let idx = 1;
      let complete = false;
      while (idx < c.rx.length && idx <= 4) {
        const b = c.rx[idx++];
        remLen += (b & 0x7f) * mult;
        if ((b & 0x80) === 0) { complete = true; break; }
        mult *= 128;
      }
      if (!complete) return;
      if (c.rx.length < idx + remLen) return;
      const body = c.rx.subarray(idx, idx + remLen);
      c.rx = c.rx.subarray(idx + remLen);

      if (type === 2) { // CONNACK
        if (body.length >= 2 && body[1] === 0) {
          c.ready = true;
          c.fails = 0;
          c.topics.clear();
          subscribeConn(c, [topicForNick(profile.name), legacyTopicForNick(profile.name)]);
          currentTopic = topicForNick(profile.name);
          bus.emit('status', getStatus());
        } else {
          try { c.sock && c.sock.destroy(); } catch {}
        }
      } else if (type === 3) { // PUBLISH
        const qos = (firstByte >> 1) & 3;
        if (body.length >= 2) {
          const tLen = body.readUInt16BE(0);
          const pStart = 2 + tLen + (qos > 0 ? 2 : 0);
          if (pStart <= body.length) {
            try { handleEnvelope(JSON.parse(body.subarray(pStart).toString('utf8')), null); } catch {}
          }
        }
      }
    }
  }

  function connectConn(c) {
    if (!running) return;
    clearTimeout(c.retry);
    if (c.sock) { try { c.sock.destroy(); } catch {} c.sock = null; }
    c.ready = false;
    c.rx = Buffer.alloc(0);
    c.seen = Date.now();
    c.topics.clear();
    const { host, port } = c.broker;
    const sock = tls.connect({ host, port, servername: host, timeout: 10000 }, () => {
      if (!running || c.sock !== sock) return;
      try { sock.setTimeout(0); } catch {}
      const vh = Buffer.concat([mqttStr('MQTT'), Buffer.from([4, 0x02, 0x00, 60])]);
      try { sock.write(mqttPacket(0x10, Buffer.concat([vh, mqttStr(clientId + '-' + c.i)]))); } catch {}
      clearInterval(c.ping);
      c.ping = setInterval(() => {
        if (c.sock !== sock) return;
        // После сна или смены Wi-Fi соединение умирает молча: на пинг нет ответа — подключаемся заново
        if (Date.now() - c.seen > 50000) { try { sock.destroy(); } catch {} return; }
        if (c.ready) { try { sock.write(Buffer.from([0xc0, 0x00])); } catch {} }
      }, 20000);
      if (c.ping.unref) c.ping.unref();
    });
    c.sock = sock;
    sock.on('data', (chunk) => {
      c.seen = Date.now();
      c.rx = Buffer.concat([c.rx, chunk]);
      parseConn(c);
    });
    const onClose = () => {
      if (c.sock !== sock) return;
      c.sock = null;
      const was = c.ready;
      c.ready = false;
      clearInterval(c.ping);
      if (was) bus.emit('status', getStatus());
      if (running) {
        c.fails++;
        c.retry = setTimeout(() => connectConn(c), Math.min(60000, 2500 * 2 ** Math.min(5, c.fails - 1)));
        if (c.retry.unref) c.retry.unref();
      }
    };
    sock.on('error', onClose);
    sock.on('close', onClose);
    sock.on('timeout', () => { try { sock.destroy(); } catch {} });
  }

  function connectMqtt() {
    for (const c of conns) connectConn(c);
  }

  function stopMqtt() {
    for (const c of conns) {
      clearTimeout(c.retry);
      clearInterval(c.ping);
      if (c.sock) { const s = c.sock; c.sock = null; try { s.end(); } catch {} } // end, а не destroy — чтобы прощание успело уйти
      c.ready = false;
      c.topics.clear();
    }
  }

  function sendLanBeacon() {
    if (!running || !udp || !profile.name) return;
    const pkt = Buffer.from(JSON.stringify({
      v: 1,
      app: 'kivra',
      from: profile.name,
      accType: profile.type || 'offline',
      uuid: profile.uuid || '',
      tcpPort,
      ack: 1,
      activity: profile.activity || 'В лаунчере',
      playtimeMs: Number(profile.playtimeMs || 0),
    }), 'utf8');
    for (const host of broadcastTargets()) {
      try { udp.send(pkt, LAN_DISCOVERY_PORT, host, () => {}); } catch {}
    }
  }

  function startLan() {
    tcpSrv = net.createServer((sock) => {
      let buf = '';
      const dec = new StringDecoder('utf8'); // русская буква может разорваться между двумя пакетами
      sock.on('error', () => sock.destroy());
      sock.on('data', (chunk) => {
        buf += dec.write(chunk);
        if (buf.length > 64 * 1024 * 1024) return sock.destroy();
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try { handleEnvelope(JSON.parse(line), sock.remoteAddress); } catch {}
        }
      });
    });
    tcpSrv.on('error', () => {});
    try {
      tcpSrv.listen(0, '0.0.0.0', () => {
        const addr = tcpSrv.address();
        tcpPort = addr && addr.port ? addr.port : 0;
      });
    } catch {}

    udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('error', () => {});
    udp.on('message', (msg, rinfo) => {
      try {
        const info = JSON.parse(msg.toString('utf8'));
        if (!info || (info.app !== 'kivra' && info.app !== 'voxira') || !info.from) return;
        const k = String(info.from).trim().toLowerCase();
        if (!k || k === String(profile.name || '').trim().toLowerCase()) return;
        const fresh = !nearby.has(k);
        nearby.set(k, {
          name: info.from,
          type: info.accType || 'offline',
          uuid: info.uuid || '',
          ip: rinfo.address,
          tcpPort: Number(info.tcpPort || 0),
          activity: info.activity || 'В лаунчере',
          playtimeMs: Number(info.playtimeMs || 0),
          seenAt: Date.now(),
        });
        bus.emit('presence', info, rinfo.address, fresh);
      } catch {}
    });
    try {
      udp.bind(LAN_DISCOVERY_PORT, () => {
        try { udp.setBroadcast(true); } catch {}
        try { udp.addMembership(LAN_MULTICAST); } catch {}
        sendLanBeacon();
      });
    } catch {}

    beaconTimer = setInterval(() => {
      const now = Date.now();
      for (const [k, p] of nearby) {
        if (now - p.seenAt > 20000) nearby.delete(k);
      }
      sendLanBeacon();
    }, 5000);
    if (beaconTimer.unref) beaconTimer.unref();
  }

  function sendDirectTcp(ip, port, env) {
    return new Promise((resolve) => {
      if (!ip || !port) return resolve(false);
      const sock = net.createConnection({ host: ip, port, timeout: 700 }, () => {
        sock.end(JSON.stringify(env) + '\n', () => resolve(true));
      });
      sock.on('error', () => resolve(false));
      sock.on('timeout', () => { sock.destroy(); resolve(false); });
    });
  }

  async function sendTo(targetNick, kind, payload = {}, directHost = null, { single = null } = {}) {
    const cleanTarget = String(targetNick || '').trim();
    if (!cleanTarget || !profile.name) return false;
    if (running && !anyReady()) {
      for (let w = 0; running && !anyReady() && w < 2000; w += 100) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const env = {
      v: 1,
      id: crypto.randomBytes(8).toString('hex'),
      from: profile.name,
      accType: profile.type || 'offline',
      uuid: profile.uuid || '',
      tcpPort,
      ack: 1, // этот лаунчер подтверждает получение сообщений
      activity: profile.activity || 'В лаунчере',
      playtimeMs: Number(profile.playtimeMs || 0),
      kind,
      payload,
      ts: Date.now(),
    };
    const peer = nearby.get(cleanTarget.toLowerCase());
    const directMatch = directHost ? /^([^:]+):(\d{1,5})$/.exec(String(directHost).trim()) : null;
    const tcpHost = (peer && peer.ip && peer.tcpPort) ? peer.ip : (directMatch ? directMatch[1] : null);
    const tcpTargetPort = (peer && peer.ip && peer.tcpPort) ? peer.tcpPort : (directMatch ? Number(directMatch[2]) : 0);
    const tcpPromise = (tcpHost && tcpTargetPort)
      ? sendDirectTcp(tcpHost, tcpTargetPort, env)
      : Promise.resolve(false);
    if (single != null) return (await tcpPromise) || sendMqttPublish(topicForNick(cleanTarget), env, single);
    const mqttPrimary = sendMqttPublish(topicForNick(cleanTarget), env);
    if (!LIVE_KIND.test(kind)) sendMqttPublish(legacyTopicForNick(cleanTarget), env);
    const tcpSent = await tcpPromise;
    return !!(tcpSent || mqttPrimary);
  }

  /** После сна компьютера: старые соединения мертвы, подключаемся сразу. */
  function reconnect() {
    if (!running) return;
    for (const c of conns) { c.fails = 0; connectConn(c); }
    sendLanBeacon();
  }

  function setProfile(p) {
    const prevName = String(profile.name || '').trim().toLowerCase();
    profile = { ...profile, ...p };
    const nextName = String(profile.name || '').trim().toLowerCase();
    if (running && nextName) {
      sendMqttSubscribe(topicForNick(profile.name), legacyTopicForNick(profile.name));
      if (nextName !== prevName) sendLanBeacon();
    }
  }

  function start(initialProfile) {
    if (initialProfile) setProfile(initialProfile);
    if (running) return;
    running = true;
    startLan();
    connectMqtt();
  }

  function stop() {
    running = false;
    clearInterval(beaconTimer);
    stopMqtt();
    if (udp) { try { udp.close(); } catch {} udp = null; }
    if (tcpSrv) { try { tcpSrv.close(); } catch {} tcpSrv = null; }
    tcpPort = 0;
  }

  function getNearby() {
    const now = Date.now();
    const out = [];
    for (const [k, p] of nearby) {
      if (now - p.seenAt > 20000) { nearby.delete(k); continue; }
      out.push({ name: p.name, type: p.type, uuid: p.uuid, ip: p.ip, activity: p.activity, playtimeMs: p.playtimeMs });
    }
    return out;
  }

  function getStatus() {
    const ready = anyReady();
    return {
      running,
      online: ready,
      globalOnline: ready,
      broker: conns.filter((c) => c.ready).map((c) => c.broker.host).join(', ') || null,
      brokers: conns.filter((c) => c.ready).length,
      nearbyCount: nearby.size,
      lanPort: tcpPort,
    };
  }

  return {
    start,
    stop,
    reconnect,
    setProfile,
    sendTo,
    sendLanBeacon,
    getNearby,
    getStatus,
    onMessage: (cb) => { bus.on('message', cb); return () => bus.removeListener('message', cb); },
    onPresence: (cb) => { bus.on('presence', cb); return () => bus.removeListener('presence', cb); },
    onStatus: (cb) => { bus.on('status', cb); return () => bus.removeListener('status', cb); },
    _topicForNick: topicForNick,
  };
}

module.exports = { createTransport, topicForNick };
