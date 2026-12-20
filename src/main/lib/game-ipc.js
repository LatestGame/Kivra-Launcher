'use strict';
// Локальный IPC-мост между лаунчером и запущенным процессом Minecraft (Named Pipe / Unix socket).
// Позволяет наживо отправлять JOIN_SERVER (подключение без перезапуска), FRIENDS_SYNC и CALL_STATE.
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

class GameIpcServer {
  constructor(onMessage = () => {}) {
    this.onMessage = onMessage;
    this.channels = new Map(); // instId -> { pipeName, token, server, sockets }
  }

  /** Создаёт защищённый случайным токеном канал для конкретного запуска сборки. */
  createChannel(instId) {
    this.destroyChannel(instId);
    const id = String(instId || '').trim();
    if (!id) throw new Error('Не указан ID сборки для IPC-канала');
    const token = crypto.randomBytes(16).toString('hex');
    const suffix = `${id.replace(/[^a-z0-9_-]/gi, '')}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
    const pipeName = process.platform === 'win32'
      ? `\\\\.\\pipe\\voxira-ipc-${suffix}`
      : path.join(os.tmpdir(), `voxira-ipc-${suffix}.sock`);

    const sockets = new Set();
    const server = net.createServer((sock) => {
      let authed = false;
      let buf = '';
      sockets.add(sock);

      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (buf.length > 65536) { sock.destroy(); return; }
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line) continue;
          let msg;
          try { msg = JSON.parse(line); } catch { sock.destroy(); return; }

          if (!authed) {
            if (msg && msg.type === 'AUTH' && msg.token === token) {
              authed = true;
              this._send(sock, { type: 'AUTH_OK' });
              this.onMessage(id, { type: 'GAME_CONNECTED', pid: msg.pid || null });
            } else {
              sock.destroy();
              return;
            }
            continue;
          }
          this.onMessage(id, msg);
        }
      });

      const drop = () => {
        if (!sockets.delete(sock)) return;
        if (authed) this.onMessage(id, { type: 'GAME_DISCONNECTED' });
      };
      sock.on('close', drop);
      sock.on('error', () => { drop(); sock.destroy(); });
    });

    server.on('error', () => {});
    server.listen(pipeName);
    this.channels.set(id, { pipeName, token, server, sockets });
    return { VOXIRA_IPC_PIPE: pipeName, VOXIRA_IPC_TOKEN: token };
  }

  _send(sock, payload) {
    try {
      if (sock && sock.writable) sock.write(JSON.stringify(payload) + '\n');
    } catch {}
  }

  isGameConnected(instId) {
    const ch = this.channels.get(String(instId || ''));
    return !!(ch && ch.sockets.size > 0);
  }

  connectedInstIds() {
    const out = [];
    for (const [id, ch] of this.channels.entries()) {
      if (ch.sockets.size > 0) out.push(id);
    }
    return out;
  }

  pushToGame(instId, payload) {
    const ch = this.channels.get(String(instId || ''));
    if (!ch || !ch.sockets.size) return false;
    for (const sock of ch.sockets) this._send(sock, payload);
    return true;
  }

  pushToAllGames(payload) {
    let sent = 0;
    for (const ch of this.channels.values()) {
      if (!ch.sockets.size) continue;
      for (const sock of ch.sockets) this._send(sock, payload);
      sent++;
    }
    return sent;
  }

  destroyChannel(instId) {
    const id = String(instId || '');
    const ch = this.channels.get(id);
    if (!ch) return;
    for (const s of ch.sockets) { try { s.destroy(); } catch {} }
    try { ch.server.close(); } catch {}
    this.channels.delete(id);
  }

  destroyAll() {
    for (const id of [...this.channels.keys()]) this.destroyChannel(id);
  }
}

module.exports = { GameIpcServer };
