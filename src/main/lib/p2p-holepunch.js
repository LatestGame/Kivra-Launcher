'use strict';
// STUN-обнаружение внешнего адреса, одновременный UDP NAT hole-punching и аутентификация TCP-потока к LAN-миру.
const dgram = require('dgram');
const net = require('net');
const crypto = require('crypto');

const STUN_MAGIC = 0x2112a442;

class NatPuncher {
  constructor() {
    this.sock = null;
    this.publicEndpoint = null;
  }

  /** Открывает UDP-сокет и запрашивает внешний ip:port через STUN, удерживая маппинг NAT активным. */
  async bindAndDiscover(stunHost = 'stun.l.google.com', stunPort = 19302, timeoutMs = 900) {
    this.close();
    this.sock = dgram.createSocket('udp4');
    this.sock.on('error', () => {});
    await new Promise((resolve, reject) => {
      this.sock.once('error', reject);
      this.sock.bind(0, '0.0.0.0', resolve);
    });

    const txId = crypto.randomBytes(12);
    const req = Buffer.alloc(20);
    req.writeUInt16BE(0x0001, 0);
    req.writeUInt16BE(0, 2);
    req.writeUInt32BE(STUN_MAGIC, 4);
    txId.copy(req, 8);

    this.publicEndpoint = await new Promise((resolve) => {
      let done = false;
      const finish = (ep) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (this.sock) this.sock.removeListener('message', onMsg);
        resolve(ep);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      const onMsg = (msg) => {
        if (msg.length < 20 || !msg.subarray(8, 20).equals(txId)) return;
        let off = 20;
        while (off + 4 <= msg.length) {
          const type = msg.readUInt16BE(off);
          const len = msg.readUInt16BE(off + 2);
          const val = msg.subarray(off + 4, off + 4 + len);
          if ((type === 0x0020 || type === 0x0001) && val.length >= 8 && val[1] === 0x01) {
            const port = type === 0x0020 ? (val.readUInt16BE(2) ^ (STUN_MAGIC >>> 16)) : val.readUInt16BE(2);
            const ip = type === 0x0020
              ? [val[4] ^ ((STUN_MAGIC >>> 24) & 0xff), val[5] ^ ((STUN_MAGIC >>> 16) & 0xff), val[6] ^ ((STUN_MAGIC >>> 8) & 0xff), val[7] ^ (STUN_MAGIC & 0xff)].join('.')
              : `${val[4]}.${val[5]}.${val[6]}.${val[7]}`;
            return finish({ ip, port });
          }
          off += 4 + Math.ceil(len / 4) * 4;
        }
        finish(null);
      };
      this.sock.on('message', onMsg);
      try { this.sock.send(req, stunPort, stunHost, () => {}); } catch { finish(null); }
    });

    return this.publicEndpoint;
  }

  /** Одновременное UDP-пробитие NAT (до перехода на WebRTC+TURN при симметричном NAT). */
  async punchPeer({ ip, port, sessionSecretHex, timeoutMs = 2000 }) {
    if (!this.sock) throw new Error('UDP-сокет не инициализирован');
    const magic = Buffer.from(`VORXPUNCH:${sessionSecretHex}`, 'utf8');
    const ack = Buffer.from(`VORXACK:${sessionSecretHex}`, 'utf8');

    return new Promise((resolve) => {
      let finished = false;
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        clearInterval(burst);
        clearTimeout(timer);
        if (this.sock) this.sock.removeListener('message', onMsg);
        resolve(ok);
      };
      const onMsg = (msg, rinfo) => {
        if (rinfo.address !== ip) return;
        if (msg.equals(magic)) {
          try { this.sock.send(ack, port, ip, () => {}); } catch {}
          finish(true);
        } else if (msg.equals(ack)) {
          finish(true);
        }
      };
      this.sock.on('message', onMsg);
      const sendBurst = () => { try { this.sock.send(magic, port, ip, () => {}); } catch {} };
      sendBurst();
      const burst = setInterval(sendBurst, 200);
      const timer = setTimeout(() => finish(false), timeoutMs);
    });
  }

  close() {
    if (this.sock) {
      try { this.sock.close(); } catch {}
      this.sock = null;
    }
    this.publicEndpoint = null;
  }
}

/**
 * Аутентифицирует входящее TCP-подключение перед пробросом байтов в локальный LAN-порт Minecraft.
 * Поддерживает handshake "VORX <peerUuid> <token>\n" и совместимый "VXP2P <token>\n".
 */
function verifyHostHandshake(sock, expectedToken, localLanPort, bag, wireFn, onConnected) {
  let buf = Buffer.alloc(0);
  let handedOff = false;
  const timeout = setTimeout(() => { if (!handedOff) sock.destroy(); }, 4000);
  sock.on('error', () => { clearTimeout(timeout); bag.delete(sock); sock.destroy(); });

  const onData = (chunk) => {
    if (handedOff) return;
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > 512) { clearTimeout(timeout); return sock.destroy(); }
    const nl = buf.indexOf(10);
    if (nl < 0) return;

    clearTimeout(timeout);
    const line = buf.subarray(0, nl).toString('utf8').trim();
    const rest = buf.subarray(nl + 1);
    const vorxMatch = /^VORX\s+([0-9a-f]{32})\s+([0-9a-zA-Z_-]{6,64})$/i.exec(line);
    const legacyMatch = /^VXP2P\s+([0-9a-zA-Z_-]{6,64})$/i.exec(line);
    const gotToken = vorxMatch ? vorxMatch[2] : (legacyMatch ? legacyMatch[1] : null);

    if (!gotToken || gotToken !== expectedToken) {
      return sock.destroy();
    }

    handedOff = true;
    sock.pause();
    sock.removeListener('data', onData);
    const local = net.createConnection({ host: '127.0.0.1', port: localLanPort });
    local.on('error', () => { bag.delete(sock); sock.destroy(); });
    local.on('connect', () => {
      wireFn(sock, local, bag, rest);
      sock.resume();
      if (onConnected) onConnected({ peerUuid: vorxMatch ? vorxMatch[1] : null });
    });
  };
  sock.on('data', onData);
}

module.exports = { NatPuncher, verifyHostHandshake };
