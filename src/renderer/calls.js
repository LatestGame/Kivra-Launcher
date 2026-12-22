'use strict';
// Звонки: голос, камера и показ экрана (WebRTC). Сигналы ходят через friends:callAction.
//
// Звук и видео договариваются один раз, сразу «в обе стороны». Микрофон, камера и экран потом просто
// подставляются в готовый канал (replaceTrack) — заново согласовывать нечего, и ломаться по дороге нечему.

const RTC_CONFIG = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 2,
};
const SCREEN_TIERS = { '4K': [3840, 2160], '2K': [2560, 1440], '1080p': [1920, 1080], '720p': [1280, 720] };
const callPref = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem('call:' + k) || '';
    localStorage.setItem('call:' + k, v);
  } catch { /* запомнить негде */ }
  return v || '';
};
const rtcIs = (name) => {
  const p = state.friends.rtc.peer;
  return !!p && !!name && p.toLowerCase() === String(name).toLowerCase();
};
const rtcSend = (action, data = {}, to = state.friends.rtc.peer) => (to
  ? window.api.call('friends:callAction', { action, to, data }).catch(() => false)
  : Promise.resolve(false));

/**
 * Адрес для соединения — обычным объектом. RTCIceCandidate напрямую через мост в ядро не проходит:
 * другу приходило пустое {}, и звонок «шёл», но голоса и картинки не было.
 */
function iceOut(ev) {
  const c = ev && ev.candidate;
  if (!c || !c.candidate) return null;
  return { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment || undefined };
}
const iceOk = (c) => !!(c && typeof c.candidate === 'string' && c.candidate);

// ---------- таймеры звонка ----------
function rtcTimer(name, ms, fn, repeat = false) {
  const r = state.friends.rtc;
  r.timers = r.timers || {};
  rtcStop(name);
  const t = (repeat ? setInterval : setTimeout)(fn, ms);
  if (t && t.unref) t.unref();
  r.timers[name] = () => (repeat ? clearInterval : clearTimeout)(t);
}
function rtcStop(name) {
  const t = state.friends.rtc.timers;
  if (t && t[name]) { t[name](); delete t[name]; }
}

const stopTracks = (s) => { try { for (const t of (s ? s.getTracks() : [])) { t.onended = null; t.stop(); } } catch { /* уже остановлено */ } };

function rtcCleanup(resetPeer = true) {
  const r = state.friends.rtc;
  if (r.recorder) stopStreamRecording();
  for (const n of Object.keys(r.timers || {})) rtcStop(n);
  if (r.pc) {
    const pc = r.pc;
    r.pc = null;
    pc.onconnectionstatechange = pc.onicecandidate = pc.ontrack = null;
    try { pc.close(); } catch { /* уже закрыто */ }
  }
  for (const k of ['stream', 'videoStream', 'screenStream']) { stopTracks(r[k]); r[k] = null; }
  meterStop();
  if (r.audioEl) { try { r.audioEl.srcObject = null; } catch { /* не страшно */ } }
  for (const k of ['remoteVideoEl', 'localVideoEl']) {
    if (r[k]) { try { r[k].srcObject = null; } catch { /* не страшно */ } r[k] = null; }
  }
  Object.assign(r, {
    remoteVideoStream: null, remoteVideoTrack: null, remoteAudioTrack: null, remoteHasVideo: false, remoteScreenOn: false, remoteScreenQuality: '',
    remoteMuted: false, remoteDeafened: false, audioTr: null, videoTr: null, makingOffer: false, offerAgain: false, offerN: 0, lastOffer: null,
    lastAnswer: null, restarts: 0, link: '', pendingIce: [], startedAt: 0, muted: false, deafened: false, cameraOn: false, screenOn: false,
    screenQuality: '', caller: false, videoInfo: '',
  });
  if (resetPeer) { r.status = 'idle'; r.peer = ''; }
  rtcSync();
}

/** Обрыв или конец звонка: звук, уборка, объяснение. */
function rtcEnd(msg, isErr = false) {
  const was = state.friends.rtc.status;
  rtcCleanup();
  if (was !== 'idle') sfx('leave');
  if (msg) toast(msg, isErr, false);
}

// ---------- микрофон ----------
const MIC_ERRORS = {
  NotAllowedError: 'Доступ к микрофону запрещён. Разрешите его приложениям в настройках системы и нажмите кнопку микрофона.',
  NotFoundError: 'Микрофон не найден. Подключите его и нажмите кнопку микрофона.',
  NotReadableError: 'Микрофон занят другой программой. Закройте её и нажмите кнопку микрофона.',
};
async function openMic(loud = true) {
  const md = typeof navigator !== 'undefined' && navigator.mediaDevices;
  if (!md || !md.getUserMedia) return null;
  await window.api.call('media:access', 'microphone').catch(() => null); // macOS спрашивает разрешение отдельно
  const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const id = callPref('mic');
  let err = null;
  for (const audio of [id ? { ...base, deviceId: { exact: id } } : null, base, true]) {
    if (!audio) continue;
    try {
      const st = await md.getUserMedia({ audio });
      if (st.getAudioTracks().length) return st;
    } catch (e) { err = e; }
  }
  if (loud) toast(MIC_ERRORS[err && err.name] || MIC_ERRORS.NotFoundError, true);
  return null;
}

/** Ставит микрофон в звонок: при старте, после смены устройства и когда его выдернули и вернули. */
async function rtcUseMic(loud = true) {
  const r = state.friends.rtc;
  const pc = r.pc;
  const st = await openMic(loud);
  if (r.pc !== pc) { stopTracks(st); return false; } // пока открывали микрофон, звонок закончился
  stopTracks(r.stream);
  r.stream = st;
  const track = st ? st.getAudioTracks()[0] : null;
  if (track) {
    track.enabled = !r.muted;
    track.onended = () => { if (r.stream === st) rtcUseMic(true).then(rtcSync); };
  }
  if (r.audioTr) { try { await r.audioTr.sender.replaceTrack(track); } catch { /* канал закрыт */ } }
  meterStart();
  return !!track;
}

// ---------- соединение ----------
function rtcCreatePeer(peerName, isCaller) {
  if (typeof RTCPeerConnection === 'undefined') return null;
  const r = state.friends.rtc;
  if (r.pc) { try { r.pc.close(); } catch { /* уже закрыто */ } }
  const pc = new RTCPeerConnection(RTC_CONFIG);
  r.pc = pc;
  r.caller = !!isCaller;
  r.audioTr = r.videoTr = null;
  pc.onicecandidate = (ev) => {
    const c = iceOut(ev);
    if (c && r.pc === pc) rtcSend('ice', { candidate: c });
  };
  pc.ontrack = () => { if (r.pc === pc) rtcTakeRemote(); };
  pc.onconnectionstatechange = () => { if (r.pc === pc) rtcLinkChanged(pc.connectionState); };
  if (isCaller) {
    // один раз и сразу в обе стороны — даже если камеры и микрофона сейчас нет
    r.audioTr = pc.addTransceiver('audio', { direction: 'sendrecv' });
    r.videoTr = pc.addTransceiver('video', { direction: 'sendrecv' });
    preferVideoCodecs(r.videoTr);
  }
  rtcTimer('giveup', 45000, () => {
    if (r.pc !== pc || r.status !== 'connecting') return;
    rtcSend('hangup');
    rtcEnd('Не удалось соединиться напрямую: сеть одного из вас не пропускает звонки. Помогает другой Wi-Fi, раздача с телефона или общая сеть Radmin VPN.', true);
  });
  return pc;
}

function rtcLinkChanged(st) {
  const r = state.friends.rtc;
  if (st === 'connected') {
    for (const n of ['giveup', 'restart', 'lost']) rtcStop(n);
    r.restarts = 0;
    r.link = 'ok';
    if (r.status !== 'connected') {
      r.status = 'connected';
      r.startedAt = Date.now();
      sfx('join');
      rtcMeta();
      rtcStats();
    }
  } else if (st === 'disconnected' || st === 'failed') {
    r.link = 'lost';
    const again = () => {
      if (!r.pc || r.pc.connectionState === 'connected' || ++r.restarts > 5) return;
      rtcSendOffer({ iceRestart: true }).catch(() => {});
      rtcTimer('restart', 7000, again);
    };
    // первым восстанавливает тот, кто звонил; второй ждёт подольше, чтобы не мешать друг другу
    rtcTimer('restart', (st === 'failed' ? 200 : 3000) + (r.caller ? 0 : 5000), again);
    if (r.status === 'connected' && !(r.timers && r.timers.lost)) {
      rtcTimer('lost', 40000, () => { rtcSend('hangup'); rtcEnd('Связь прервалась', true); });
    }
  }
  rtcSync();
}

const rtcLocalVideoTrack = () => {
  const r = state.friends.rtc;
  const s = r.screenOn ? r.screenStream : r.cameraOn ? r.videoStream : null;
  return (s && s.getVideoTracks()[0]) || null;
};

/** Каналы звука и видео из согласованного описания; у ответившего они появляются только после предложения. */
async function rtcBindChannels() {
  const r = state.friends.rtc;
  const list = r.pc.getTransceivers().filter((t) => t.mid != null);
  const pick = (kind) => list.find((t) => t.receiver && t.receiver.track && t.receiver.track.kind === kind) || null;
  r.audioTr = pick('audio');
  r.videoTr = pick('video');
  const mic = r.stream && r.stream.getAudioTracks()[0];
  for (const [t, track] of [[r.audioTr, mic || null], [r.videoTr, rtcLocalVideoTrack()]]) {
    if (!t) continue;
    if (t.direction !== 'sendrecv') { try { t.direction = 'sendrecv'; } catch { /* канал остановлен */ } }
    if (t.sender && t.sender.track !== track) { try { await t.sender.replaceTrack(track); } catch { /* канал остановлен */ } }
  }
}

/** Звук и картинка друга — всегда из каналов соединения. */
function rtcTakeRemote() {
  const r = state.friends.rtc;
  if (!r.pc || typeof MediaStream === 'undefined') return;
  for (const t of r.pc.getTransceivers()) {
    const track = t.receiver && t.receiver.track;
    if (!track || track.readyState === 'ended') continue;
    if (track.kind === 'audio' && r.remoteAudioTrack !== track) {
      r.remoteAudioTrack = track;
      if (!r.audioEl) {
        r.audioEl = h('audio', { style: 'display:none' });
        r.audioEl.autoplay = true;
        document.body.append(r.audioEl);
      }
      r.audioEl.srcObject = new MediaStream([track]);
      r.audioEl.muted = !!r.deafened;
      r.audioEl.volume = r.volume != null ? r.volume : 1;
      rtcUseSpeaker();
      if (r.audioEl.play) r.audioEl.play().catch(() => {});
      meterStart();
    }
    if (track.kind === 'video' && r.remoteVideoTrack !== track) {
      r.remoteVideoTrack = track;
      r.remoteVideoStream = new MediaStream([track]);
      track.onunmute = () => {
        if (r.remoteVideoTrack !== track) return;
        r.remoteHasVideo = true;
        rtcSync();
        kickRemoteVideoPlay();
      };
    }
  }
}

function rtcUseSpeaker() {
  const el = state.friends.rtc.audioEl;
  if (el && typeof el.setSinkId === 'function') el.setSinkId(callPref('out')).catch(() => {});
}

/** Картинка с экрана стартует сразу чёткой: без подсказки браузер минуту разгоняется с мыла. */
function boostSdp(sdp) {
  const lines = String(sdp || '').split('\r\n');
  let video = false;
  const out = [];
  for (const l of lines) {
    if (l.startsWith('m=')) video = l.startsWith('m=video');
    out.push(l);
    const m = video && /^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\/90000/i.exec(l);
    if (!m) continue;
    const add = 'x-google-start-bitrate=3500;x-google-max-bitrate=16000';
    const at = lines.findIndex((x) => x.startsWith(`a=fmtp:${m[1]} `));
    if (at >= 0) lines[at] += ';' + add;
    else out.push(`a=fmtp:${m[1]} ${add}`);
  }
  return out.join('\r\n');
}

async function rtcSendOffer({ iceRestart = false } = {}) {
  const r = state.friends.rtc;
  const pc = r.pc;
  if (!pc || !r.peer) return;
  if (r.makingOffer || pc.signalingState !== 'stable') { r.offerAgain = true; return; }
  r.makingOffer = true;
  try {
    const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    if (r.pc !== pc || pc.signalingState !== 'stable') return;
    await pc.setLocalDescription(offer);
    r.offerN = (r.offerN || 0) + 1;
    const push = () => rtcSend('offer', { sdp: pc.localDescription.sdp, n: r.offerN, ...rtcMetaData() });
    push();
    let left = 6;
    // предложение могло потеряться в сети — повторяем, пока друг не ответит
    rtcTimer('offer', 3500, () => {
      if (r.pc !== pc || pc.signalingState !== 'have-local-offer' || left-- <= 0) return rtcStop('offer');
      push();
    }, true);
  } finally {
    r.makingOffer = false;
  }
}

const rtcMetaData = () => {
  const r = state.friends.rtc;
  const on = !!(r.cameraOn || r.screenOn);
  return { video: on, hasVideo: on, screenOn: !!r.screenOn, screenQuality: r.screenQuality || '', muted: !!r.muted, deafened: !!r.deafened };
};
/** Рассказываем другу, что у нас включено. Дважды: сигнал может потеряться. */
function rtcMeta() {
  rtcSend('meta', rtcMetaData());
  rtcTimer('meta', 1500, () => rtcSend('meta', rtcMetaData()));
}
function rtcApplyMeta(d) {
  const r = state.friends.rtc;
  const before = !!r.remoteHasVideo;
  if (typeof d.hasVideo === 'boolean') {
    r.remoteHasVideo = d.hasVideo;
    r.remoteScreenOn = d.hasVideo && !!d.screenOn;
    r.remoteScreenQuality = r.remoteScreenOn ? String(d.screenQuality || '').slice(0, 12) : '';
  }
  if (typeof d.muted === 'boolean') r.remoteMuted = d.muted;
  if (typeof d.deafened === 'boolean') r.remoteDeafened = d.deafened;
  rtcTakeRemote();
  if (r.remoteHasVideo !== before) sfx(r.remoteHasVideo ? 'shareon' : 'shareoff');
  rtcSync();
  kickRemoteVideoPlay();
}

// ---------- начать, ответить, закончить ----------
async function rtcStartCall(friendName, { video = false } = {}) {
  if (!friendName) return toast('Сначала добавьте друга в список', true);
  const r = state.friends.rtc;
  if (r.status !== 'idle') return;
  r.status = 'calling';
  r.peer = friendName;
  r.wantCamera = !!video;
  rtcSync();
  sfx('dial');
  rtcTimer('dial', 3200, () => sfx('dial'), true);
  try {
    await window.api.call('friends:callAction', { action: 'invite', to: friendName, data: { video: !!video } });
  } catch (e) {
    rtcCleanup();
    toast(e.message, true);
    return;
  }
  if (r.status !== 'calling' || !rtcIs(friendName)) return;
  let tries = 0;
  rtcTimer('invite', 3500, () => {
    if (r.status !== 'calling') return rtcStop('invite');
    if (++tries >= 11) {
      rtcSend('hangup');
      rtcEnd('Друг не отвечает', true);
      return;
    }
    rtcSend('invite', { video: !!video });
  }, true);
}

async function rtcAcceptCall(peerName, { video = false } = {}) {
  const r = state.friends.rtc;
  const target = peerName || r.peer;
  if (!target || r.status === 'connecting' || r.status === 'connected') return;
  for (const n of Object.keys(r.timers || {})) rtcStop(n);
  r.peer = target;
  r.status = 'connecting';
  r.wantCamera = !!video;
  const pc = rtcCreatePeer(target, false);
  if (!pc) return rtcCleanup();
  rtcSync();
  await rtcUseMic();
  if (r.pc !== pc) return;
  if (video) await rtcToggleCamera(true);
  if (r.pc !== pc) return;
  rtcSync();
  await rtcSend('accept', { video: !!video });
}

async function rtcDeclineCall(peerName) {
  const target = peerName || state.friends.rtc.peer;
  rtcEnd();
  if (target) await rtcSend('decline', {}, target);
}

async function rtcHangup() {
  const target = state.friends.rtc.peer;
  rtcEnd();
  if (target) await rtcSend('hangup', {}, target);
}

// ---------- кнопки ----------
const rtcHasMic = () => {
  const s = state.friends.rtc.stream;
  return !!(s && s.getAudioTracks().length);
};

async function rtcToggleMute() {
  const r = state.friends.rtc;
  if (r.pc && !rtcHasMic()) {
    // микрофона не было: кнопка пробует подключить его снова
    if (await rtcUseMic()) sfx('unmute');
    rtcSync();
    return;
  }
  r.muted = !r.muted;
  if (!r.muted && r.deafened) rtcSetDeafened(false);
  if (r.stream) for (const t of r.stream.getAudioTracks()) t.enabled = !r.muted;
  sfx(r.muted ? 'mute' : 'unmute');
  rtcMeta();
  rtcSync();
}

function rtcSetDeafened(on) {
  const r = state.friends.rtc;
  r.deafened = on;
  if (r.audioEl) r.audioEl.muted = on;
}
function rtcToggleDeafen() {
  const r = state.friends.rtc;
  rtcSetDeafened(!r.deafened);
  sfx(r.deafened ? 'deafen' : 'undeafen');
  rtcMeta();
  rtcSync();
}

function rtcSetVolume(v) {
  const r = state.friends.rtc;
  r.volume = Math.max(0, Math.min(1, Number(v)));
  if (r.audioEl) r.audioEl.volume = r.volume;
}

/** Подставляет камеру или экран (или ничего) в готовый видеоканал. */
async function rtcAttachLocalVideo(stream, tierId = '1080p', fps = 30) {
  const r = state.friends.rtc;
  const track = stream ? stream.getVideoTracks()[0] : null;
  const sharp = !!(r.screenOn && r.screenMode === 'text');
  if (track && 'contentHint' in track) { try { track.contentHint = sharp ? 'detail' : 'motion'; } catch { /* не поддерживается */ } }
  r.sendTier = [tierId, fps, sharp];
  const t = r.videoTr;
  if (r.pc && t && t.sender) {
    await t.sender.replaceTrack(track);
    if (track) await tuneVideoBitrate(t.sender, tierId, fps, sharp);
    // старые версии лаунчера могли согласовать канал только на приём
    if (track && t.currentDirection && !t.currentDirection.includes('send')) {
      try { t.direction = 'sendrecv'; } catch { /* канал остановлен */ }
      rtcSendOffer().catch(() => {});
    }
  }
  if (r.pc) rtcMeta();
}

async function tuneVideoBitrate(sender, tierId, fps = 30, sharp = false) {
  if (!sender || typeof sender.getParameters !== 'function') return;
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    const mbps = { '4K': 16, '2K': 12, '1080p': 8, '720p': 4 }[tierId] || 8;
    Object.assign(params.encodings[0], { maxBitrate: Math.round(mbps * (fps > 30 ? 1.4 : 1) * 1e6), maxFramerate: fps, priority: 'high', networkPriority: 'high' });
    // Игра: при слабой сети лучше чуть мягче картинка, чем рывки. Текст: наоборот.
    params.degradationPreference = sharp ? 'maintain-resolution' : 'maintain-framerate';
    await sender.setParameters(params);
  } catch { /* останутся значения по умолчанию */ }
}

const VIDEO_CODECS = ['video/vp8', 'video/h264', 'video/vp9', 'video/av1'];
function preferVideoCodecs(t) {
  try {
    const rank = (c) => { const i = VIDEO_CODECS.indexOf(c.mimeType.toLowerCase()); return i < 0 ? 9 : i; };
    t.setCodecPreferences([...RTCRtpReceiver.getCapabilities('video').codecs].sort((a, b) => rank(a) - rank(b)));
  } catch { /* порядок по умолчанию */ }
}

async function rtcToggleCamera(silent = false) {
  const r = state.friends.rtc;
  if (!r.pc) return;
  if (r.cameraOn) {
    stopTracks(r.videoStream);
    r.videoStream = null;
    r.cameraOn = false;
    if (!r.screenOn) await rtcAttachLocalVideo(null);
    sfx('shareoff');
    rtcSync();
    return;
  }
  const pc = r.pc;
  try {
    await window.api.call('media:access', 'camera').catch(() => null);
    const cam = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    if (r.pc !== pc) return stopTracks(cam);
    if (r.screenOn) await stopScreenShare(false);
    r.videoStream = cam;
    r.cameraOn = true;
    cam.getVideoTracks()[0].onended = () => { if (r.videoStream === cam && r.cameraOn) rtcToggleCamera(); };
    await rtcAttachLocalVideo(cam, '720p', 30);
    if (!silent) sfx('shareon');
  } catch (e) {
    toast(e && e.name === 'NotFoundError' ? 'Камера не найдена' : 'Не удалось включить камеру. Проверьте, что её не занимает другая программа и доступ разрешён.', true);
  }
  rtcSync();
}

// ---------- показ экрана ----------
const SCREEN_DENIED = 'Система не разрешила показ экрана. Разрешите запись экрана для Kivra Launcher в настройках.';

async function captureScreen(sourceId, tier = '1080p', fps = 30) {
  const [w, hgt] = SCREEN_TIERS[tier] || SCREEN_TIERS['1080p'];
  const md = navigator.mediaDevices;
  let st = null;
  let err = null;
  if (sourceId) {
    // Без нижней границы размера: из-за неё маленькие окна не захватывались и показывался не тот экран
    try {
      st = await md.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, maxWidth: w, maxHeight: hgt, maxFrameRate: fps } } });
    } catch (e) { err = e; }
  }
  if (!st) {
    await window.api.call('screen:pick', sourceId || '').catch(() => null); // запасной способ возьмёт именно выбранное
    try {
      st = await md.getDisplayMedia({ video: { width: { max: w }, height: { max: hgt }, frameRate: { ideal: fps, max: fps } }, audio: false });
    } catch (e) { err = e; }
  }
  const track = st && st.getVideoTracks()[0];
  if (!track || track.readyState === 'ended') {
    stopTracks(st);
    throw new Error(err && err.name === 'NotAllowedError' ? SCREEN_DENIED : 'Не удалось захватить это окно. Выберите другое или весь экран.');
  }
  return st;
}

/** Правда ли картинка чёрная: игры в полноэкранном режиме не отдают изображение окна. */
async function looksBlack(stream) {
  const v = document.createElement('video');
  v.muted = true;
  v.srcObject = stream;
  try {
    await v.play();
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 27;
    const g = c.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < 5; i++) {
      await new Promise((ok) => setTimeout(ok, 400));
      g.drawImage(v, 0, 0, 48, 27);
      const px = g.getImageData(0, 0, 48, 27).data;
      for (let k = 0; k < px.length; k += 4) if (px[k] > 10 || px[k + 1] > 10 || px[k + 2] > 10) return false;
    }
    return true;
  } catch { return false; } finally { v.srcObject = null; }
}

async function stopScreenShare(detach = true) {
  const r = state.friends.rtc;
  if (!r.screenOn) return;
  stopTracks(r.screenStream);
  r.screenStream = null;
  r.screenOn = false;
  r.screenQuality = '';
  if (detach) { await rtcAttachLocalVideo(null); sfx('shareoff'); }
  rtcSync();
}

async function startScreenShare(sourceId, { q = '1080p', fps = 30, mode = 'game' } = {}) {
  const r = state.friends.rtc;
  const pc = r.pc;
  const st = await captureScreen(sourceId, q, fps);
  if (!pc || r.pc !== pc) return stopTracks(st);
  if (r.cameraOn) { stopTracks(r.videoStream); r.videoStream = null; r.cameraOn = false; }
  const track = st.getVideoTracks()[0];
  const size = (track.getSettings && track.getSettings()) || {};
  Object.assign(r, { screenStream: st, screenOn: true, screenMode: mode === 'text' ? 'text' : 'game', screenQuality: size.height ? size.height + 'p' : q });
  track.onended = () => { if (r.screenStream === st) stopScreenShare().catch(() => {}); };
  sfx('shareon');
  rtcSync();
  await rtcAttachLocalVideo(st, q, fps);
  if (String(sourceId).startsWith('window:')) {
    looksBlack(st).then((black) => {
      if (black && r.screenStream === st) toast('Это окно отдаёт чёрную картинку: так бывает у игр в полноэкранном режиме. Нажмите F11 в Minecraft или покажите весь экран.', true);
    });
  }
}

async function openScreenSharePicker() {
  const r = state.friends.rtc;
  if (r.screenOn) return stopScreenShare();
  if (!r.pc) return toast('Сначала начните звонок с другом', true);
  if ((await window.api.call('media:access', 'screen').catch(() => null)) === 'denied') return toast(SCREEN_DENIED, true);
  let sources = [];
  try { sources = (await window.api.call('screen:sources')) || []; } catch { /* покажем системный выбор */ }
  const dlg = modal('720px');
  let picked = sources[0] ? sources[0].id : '';
  const opt = { q: callPref('q') || '1080p', fps: Number(callPref('fps')) || 30, mode: callPref('mode') || 'game' };
  const seg = (key, items) => {
    const box = h('div', { class: 'seg' });
    const draw = () => box.replaceChildren(...items.map(([v, label]) => h('button', {
      class: opt[key] === v ? 'active' : '',
      onclick: () => { opt[key] = v; callPref(key, String(v)); draw(); },
    }, label)));
    draw();
    return box;
  };
  const list = h('div', { class: 'src-pick-grid' });
  const drawList = (kind) => list.replaceChildren(...sources.filter((s) => s.kind === kind).map((s) =>
    h('button', { class: 'src-pick-card' + (s.id === picked ? ' active' : ''), onclick: () => { picked = s.id; drawList(kind); } },
      s.thumbnail ? h('img', { src: s.thumbnail, alt: '', loading: 'eager' }) : h('div', { class: 'src-ph' }, icon('monitor')),
      h('div', { class: 'src-name' }, s.name))));
  const kinds = h('div', { class: 'seg' });
  const drawKinds = (kind) => {
    kinds.replaceChildren(...[['screen', 'Весь экран'], ['window', 'Окно']].map(([k, label]) => h('button', {
      class: k === kind ? 'active' : '',
      onclick: () => {
        const first = sources.find((s) => s.kind === k);
        picked = first ? first.id : '';
        drawKinds(k);
      },
    }, label)));
    drawList(kind);
  };
  const start = h('button', { class: 'btn primary' }, icon('monitor'), 'Начать показ');
  start.addEventListener('click', async () => {
    start.disabled = true;
    try {
      await startScreenShare(picked, opt);
      dlg.close();
    } catch (e) {
      toast(e.message, true);
      start.disabled = false;
    }
  });
  dlg.append(
    h('h1', {}, 'Демонстрация экрана'),
    h('div', { class: 'row between', style: 'margin:10px 0' }, kinds, seg('mode', [['game', 'Игра: плавно'], ['text', 'Текст: чётко']])),
    list,
    h('div', { class: 'row', style: 'margin-top:14px;gap:14px' },
      seg('q', [['720p', '720p'], ['1080p', '1080p'], ['2K', '2K'], ['4K', '4K']]),
      seg('fps', [[30, '30 FPS'], [60, '60 FPS']])),
    closeRow(dlg, start));
  if (sources.length) drawKinds('screen');
  showModal(dlg);
}

function kickRemoteVideoPlay() {
  const r = state.friends.rtc;
  for (const [el, st] of [[r.remoteVideoEl, r.remoteVideoStream], [r.localVideoEl, r.screenStream || r.videoStream]]) {
    if (!el || !st) continue;
    el.muted = true;
    if (el.srcObject !== st) el.srcObject = st;
    if (el.paused !== false && typeof el.play === 'function') el.play().catch(() => {});
  }
}

/** Настоящие размер и частота кадров того, что пришло, — раз в две секунды. */
function rtcStats() {
  let prev = null;
  rtcTimer('stats', 2000, async () => {
    const r = state.friends.rtc;
    if (!r.pc || !r.pc.getStats) return;
    const rep = await r.pc.getStats().catch(() => null);
    if (!rep) return;
    let v = null;
    rep.forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === 'video') v = s; });
    let info = '';
    if (v && r.remoteHasVideo && v.frameHeight) {
      const fps = prev ? Math.round(((v.framesDecoded - prev.f) * 1000) / (v.timestamp - prev.t)) : Math.round(v.framesPerSecond || 0);
      info = `${v.frameHeight}p · ${Math.max(0, fps)} FPS`;
      prev = { f: v.framesDecoded, t: v.timestamp };
    }
    r.videoInfo = info;
    const el = $('#call-vinfo');
    if (el) el.textContent = info;
  }, true);
}

// ---------- кто говорит ----------
const meter = { ctx: null, timer: null, mic: null, peer: null };
function meterCtx() {
  if (!meter.ctx) meter.ctx = new AudioContext();
  if (meter.ctx.state === 'suspended') meter.ctx.resume().catch(() => {});
  return meter.ctx;
}
function meterNode(stream) {
  const src = meterCtx().createMediaStreamSource(stream);
  const an = meter.ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  return { src, an, buf: new Uint8Array(an.fftSize) };
}
function meterLevel(n) {
  if (!n) return 0;
  n.an.getByteTimeDomainData(n.buf);
  let sum = 0;
  for (const x of n.buf) sum += (x - 128) * (x - 128);
  return Math.min(1, (Math.sqrt(sum / n.buf.length) / 128) * 6);
}
function meterStart() {
  const r = state.friends.rtc;
  if (typeof AudioContext === 'undefined' || typeof document === 'undefined') return;
  meterStop();
  try {
    meter.mic = rtcHasMic() ? meterNode(r.stream) : null;
    meter.peer = r.audioEl && r.audioEl.srcObject ? meterNode(r.audioEl.srcObject) : null;
  } catch { return; }
  meter.timer = setInterval(() => {
    for (const [name, n, off] of [['me', meter.mic, r.muted], ['peer', meter.peer, false]]) {
      const lvl = off ? 0 : meterLevel(n);
      for (const el of document.querySelectorAll('.call-who.' + name)) {
        el.style.setProperty('--lvl', lvl.toFixed(2));
        el.classList.toggle('talk', lvl > 0.06);
      }
    }
  }, 90);
}
function meterStop() {
  clearInterval(meter.timer);
  meter.timer = null;
  for (const k of ['mic', 'peer']) {
    if (meter[k]) { try { meter[k].src.disconnect(); } catch { /* уже отключён */ } }
    meter[k] = null;
  }
}

// ---------- окно «Звук»: выбор устройств и проверка микрофона ----------
async function openSoundDialog() {
  const md = typeof navigator !== 'undefined' && navigator.mediaDevices;
  if (!md || !md.enumerateDevices) return toast('Микрофон недоступен на этом устройстве', true);
  const dlg = modal('520px');
  const bar = h('i');
  const note = h('div', { class: 'meta' }, 'Скажите что-нибудь — полоска должна двигаться.');
  let st = null;
  let node = null;
  let timer = null;
  let echo = null;
  let heard = false;
  const open = async () => {
    stopTracks(st);
    st = null;
    if (node) { node.src.disconnect(); node = null; }
    const got = await openMic();
    if (!dlg.open) return stopTracks(got);
    if (!got) { note.textContent = tr('Микрофон не отвечает. Выберите другой в списке.'); return; }
    st = got;
    node = meterNode(st);
    if (echo) echo.srcObject = st;
  };
  const pick = async (kind, key, apply) => {
    const sel = h('select', {}, h('option', { value: '' }, 'Как в системе'));
    const list = (await md.enumerateDevices().catch(() => [])).filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
    for (const d of list) sel.append(h('option', { value: d.deviceId }, d.label || d.deviceId.slice(0, 8)));
    sel.value = list.some((d) => d.deviceId === callPref(key)) ? callPref(key) : '';
    sel.addEventListener('change', async () => { callPref(key, sel.value); await apply(); });
    return sel;
  };
  const hear = h('button', { class: 'btn' }, icon('headphones'), 'Послушать себя');
  hear.addEventListener('click', () => {
    hear.classList.toggle('primary', !echo);
    if (echo) { echo.srcObject = null; echo = null; return; }
    echo = new Audio();
    if (echo.setSinkId) echo.setSinkId(callPref('out')).catch(() => {});
    echo.srcObject = st;
    echo.play().catch(() => {});
  });
  dlg.addEventListener('close', () => { clearInterval(timer); if (echo) echo.srcObject = null; if (node) node.src.disconnect(); stopTracks(st); });
  const body = h('div', {}, h('div', { class: 'meta' }, 'Открываю микрофон…'));
  dlg.append(h('h1', {}, 'Звук звонков'), body);
  showModal(dlg);
  await open();
  const mic = await pick('audioinput', 'mic', async () => { heard = false; await open(); if (state.friends.rtc.pc) { await rtcUseMic(); rtcSync(); } });
  const out = await pick('audiooutput', 'out', async () => { rtcUseSpeaker(); if (echo && echo.setSinkId) echo.setSinkId(callPref('out')).catch(() => {}); });
  if (!dlg.open) return;
  body.replaceChildren(
    h('label', { class: 'field' }, 'Микрофон', mic),
    h('div', { class: 'mic-test' }, bar), note,
    h('label', { class: 'field', style: 'margin-top:14px' }, 'Наушники или колонки', out),
    closeRow(dlg, hear));
  timer = setInterval(() => {
    const l = meterLevel(node);
    bar.style.transform = `scaleX(${Math.max(0.01, l).toFixed(3)})`;
    if (l > 0.12 && !heard) { heard = true; note.textContent = tr('Микрофон работает.'); }
  }, 60);
}

// ---------- вид ----------
// Карточка звонка живёт отдельно от перерисовок страницы: раньше видео вынималось и вставлялось заново
// при каждом сигнале друзей — отсюда чёрные вспышки и рывки.
const callUi = { root: null, mode: '', stageKey: '', btns: new Map(), stage: null, status: null, flags: null };

function callBtn(key, { ic, label, off = false, on = false, danger = false, onclick, title }) {
  let b = callUi.btns.get(key);
  if (!b) {
    b = { el: h('button', { class: 'call-btn', onclick: () => b.run() }), sig: '' };
    callUi.btns.set(key, b);
  }
  b.run = onclick;
  const sig = [ic, label, off, on].join('|');
  if (b.sig === sig) return b.el;
  const first = !b.sig;
  b.sig = sig;
  b.el.setAttribute('title', tr(title || label));
  b.el.replaceChildren(h('span', { class: 'call-ic' }, icon(ic)), h('span', { class: 'call-lb' }, label));
  for (const [c, v] of [['off', off], ['on', on], ['danger', danger]]) b.el.classList.toggle(c, v);
  if (!first) {
    b.el.classList.toggle('pop', false);
    void b.el.offsetWidth; // перезапускаем анимацию
    b.el.classList.toggle('pop', true);
  }
  return b.el;
}

function callFace(name, cls) {
  const all = (state.friends.data && state.friends.data.friends) || [];
  const f = cls === 'me' ? null : all.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  return h('div', { class: 'call-who ' + cls }, f && f.uuid ? accountAvatar(f, 52)
    : h('div', { class: 'avatar', style: 'width:52px;height:52px;font-size:20px' }, (name || '?')[0].toUpperCase()));
}

function callButtons() {
  const r = state.friends.rtc;
  const noMic = !!r.pc && !rtcHasMic();
  return [
    callBtn('mic', noMic
      ? { ic: 'micOff', label: 'Нет микрофона', off: true, onclick: rtcToggleMute, title: 'Подключить микрофон' }
      : { ic: r.muted ? 'micOff' : 'mic', label: r.muted ? 'Микрофон выкл' : 'Микрофон вкл', off: r.muted, onclick: rtcToggleMute }),
    callBtn('deaf', { ic: r.deafened ? 'headphonesOff' : 'headphones', label: r.deafened ? 'Звук выкл' : 'Звук вкл', off: r.deafened, onclick: rtcToggleDeafen }),
    callBtn('cam', { ic: 'video', label: r.cameraOn ? 'Камера вкл' : 'Камера', on: r.cameraOn, onclick: () => rtcToggleCamera() }),
    callBtn('screen', { ic: 'monitor', label: r.screenOn ? 'Остановить показ' : 'Экран', on: r.screenOn, onclick: () => openScreenSharePicker() }),
    callBtn('sound', { ic: 'sliders', label: 'Звук', title: 'Звук звонков', onclick: () => openSoundDialog() }),
    callBtn('end', { ic: 'phone', label: 'Завершить', danger: true, title: 'Завершить звонок', onclick: rtcHangup }),
  ];
}

function callStatusText() {
  const r = state.friends.rtc;
  if (r.status === 'calling') return 'Вызов: ждём ответа…';
  if (r.status === 'connecting') return 'Соединяю…';
  if (r.link === 'lost') return 'Связь прервалась, восстанавливаю…';
  return 'На связи';
}

function callStage() {
  const r = state.friends.rtc;
  const remote = !!(r.remoteHasVideo && r.remoteVideoStream);
  const local = r.screenOn ? r.screenStream : r.cameraOn ? r.videoStream : null;
  const key = [remote, local ? (local.id || 1) : '', r.screenOn, !!r.recorder].join('|');
  if (callUi.stageKey === key) return;
  callUi.stageKey = key;
  const tile = (elKey, stream, title, small) => {
    if (!r[elKey]) r[elKey] = h('video', { autoplay: true, muted: true, playsinline: true });
    const v = r[elKey];
    v.muted = true;
    if (v.srcObject !== stream) v.srcObject = stream;
    v.onloadedmetadata = kickRemoteVideoPlay;
    const open = () => openStreamViewer(stream, title, small ? '' : r.videoInfo, small);
    return h('div', { class: 'f-video-tile' + (small ? ' small' : ''), onclick: open }, v,
      h('span', { class: 'f-video-tag' }, small ? null : h('span', { class: 'f-live-pill' }, 'В эфире'), title, small ? null : h('span', { id: 'call-vinfo' }, r.videoInfo || '')),
      h('div', { class: 'f-tile-btns' },
        h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); toggleStreamRecording(stream, title); } }, icon('video'), r.recorder ? 'Стоп запись' : 'Записать видео'),
        h('button', { class: 'btn small primary', onclick: (e) => { e.stopPropagation(); open(); } }, icon('search'), 'Во весь экран')));
  };
  const tiles = [];
  if (remote) tiles.push(tile('remoteVideoEl', r.remoteVideoStream, r.peer, false));
  if (local) tiles.push(tile('localVideoEl', local, r.screenOn ? 'Ваш экран' : 'Ваша камера', true));
  callUi.stage.replaceChildren(...tiles);
  callUi.stage.className = 'f-video-stage' + (tiles.length ? '' : ' empty') + (remote && local ? ' pip' : '');
  kickRemoteVideoPlay();
}

/** Карточка звонка для страницы друзей: один и тот же элемент на все перерисовки. */
function rtcPanel() {
  if (!callUi.root) callUi.root = h('div', { class: 'call idle' });
  return callUi.root;
}

function callBuild() {
  const r = state.friends.rtc;
  const root = rtcPanel();
  callUi.stageKey = '';
  callUi.btns.clear();
  callUi.stage = h('div', { class: 'f-video-stage empty' });
  if (r.status === 'idle') return root.replaceChildren();
  if (r.status === 'incoming') {
    return root.replaceChildren(h('div', { class: 'call-top' }, callFace(r.peer, 'peer'),
      h('div', { class: 'call-info' }, h('div', { class: 'call-name' }, r.peer), h('div', { class: 'meta' }, r.wantCamera ? 'Входящий видеозвонок' : 'Входящий звонок')),
      h('div', { class: 'call-ctl' },
        callBtn('yes', { ic: 'phone', label: 'Ответить', on: true, onclick: () => rtcAcceptCall(r.peer) }),
        callBtn('yesv', { ic: 'video', label: 'С видео', onclick: () => rtcAcceptCall(r.peer, { video: true }) }),
        callBtn('no', { ic: 'phone', label: 'Отклонить', danger: true, onclick: () => rtcDeclineCall(r.peer) }))));
  }
  const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(r.volume != null ? r.volume : 1), class: 'range', title: 'Громкость друга' });
  const fill = () => { if (vol.style.setProperty) vol.style.setProperty('--pct', Math.round(vol.value * 100) + '%'); };
  fill();
  vol.addEventListener('input', () => { fill(); rtcSetVolume(vol.value); });
  callUi.status = h('span', {});
  callUi.flags = h('span', { class: 'call-flags' });
  const prof = state.friends.data && state.friends.data.profile;
  root.replaceChildren(
    h('div', { class: 'call-top' },
      callFace(r.peer, 'peer'), callFace((prof && prof.name) || '?', 'me'),
      h('div', { class: 'call-info' },
        h('div', { class: 'call-name' }, r.peer, callUi.flags),
        h('div', { class: 'meta' }, callUi.status, ' ', h('span', { id: 'f-call-timer' }))),
      h('label', { class: 'call-vol' }, icon('headphones'), vol)),
    h('div', { class: 'call-ctl' }, ...callButtons()),
    callUi.stage);
}

/** Приводит всё, что показывает звонок, к текущему состоянию. */
function rtcSync() {
  const r = state.friends.rtc;
  const root = rtcPanel();
  // вызов, соединение и разговор — одна карточка, она не пересобирается
  const kind = r.status === 'idle' || r.status === 'incoming' ? r.status : 'talk';
  const mode = kind + ':' + r.peer;
  if (callUi.mode !== mode) { callUi.mode = mode; callBuild(); }
  root.className = 'call ' + r.status + (r.link === 'lost' ? ' lost' : '');
  if (kind === 'talk') {
    callButtons();
    callUi.status.textContent = tr(callStatusText());
    callUi.flags.replaceChildren(
      r.remoteMuted ? h('span', { title: 'У друга выключен микрофон' }, icon('micOff')) : '',
      r.remoteDeafened ? h('span', { title: 'Друг выключил звук' }, icon('headphonesOff')) : '');
    callStage();
  }
  for (const b of document.querySelectorAll('.f-callbtn')) b.disabled = r.status !== 'idle';
  updateGlobalCallBar();
}

/** На других страницах — маленькая плашка: видно, что звонок идёт, и можно выключить микрофон. */
let callBarSig = '';
function updateGlobalCallBar() {
  const r = state.friends.rtc;
  const show = r.status !== 'idle' && route().name !== 'friends';
  const sig = show ? [r.status, r.peer, r.muted, r.remoteHasVideo, r.link, !!r.pc && !rtcHasMic()].join('|') : '';
  const old = $('#global-call-bar');
  if (sig === callBarSig && !!old === show) return;
  callBarSig = sig;
  if (old) old.remove();
  if (!show) return;
  const open = () => go({ name: 'friends' });
  const ib = (ic, title, onclick, cls = '') => h('button', { class: 'call-mini-btn ' + cls, title, onclick: (e) => { if (e && e.stopPropagation) e.stopPropagation(); onclick(); } }, icon(ic));
  const quiet_ = r.muted || (!!r.pc && !rtcHasMic());
  document.body.append(h('div', { id: 'global-call-bar', class: 'call-mini ' + r.status + (old ? ' still' : ''), onclick: open },
    callFace(r.peer, 'peer'),
    h('div', { class: 'call-info' }, h('div', { class: 'call-name' }, r.peer),
      h('div', { class: 'meta' }, r.status === 'incoming' ? (r.wantCamera ? 'Входящий видеозвонок' : 'Входящий звонок') : r.remoteHasVideo ? 'Показывает экран или камеру' : callStatusText())),
    ...(r.status === 'incoming'
      ? [ib('phone', 'Ответить', () => { open(); rtcAcceptCall(r.peer); }, 'on'), ib('phone', 'Отклонить', () => rtcDeclineCall(r.peer), 'danger')]
      : [ib(quiet_ ? 'micOff' : 'mic', quiet_ ? 'Включить микрофон' : 'Выключить микрофон', rtcToggleMute, quiet_ ? 'off' : ''), ib('phone', 'Завершить звонок', rtcHangup, 'danger')])));
}

// ---------- сигналы от друга ----------
async function handleVoiceSignal(sig) {
  if (!sig || !sig.from || !sig.kind) return;
  const r = state.friends.rtc;
  const data = sig.data || {};
  if (sig.kind === 'call_invite') {
    if (r.status === 'calling' && rtcIs(sig.from)) {
      // Позвонили друг другу одновременно: отвечает только один, иначе оба ждали бы предложения
      const me = String((state.friends.data && state.friends.data.profile && state.friends.data.profile.name) || '').toLowerCase();
      if (me < String(sig.from).toLowerCase()) return rtcAcceptCall(sig.from, { video: r.wantCamera });
      return;
    }
    if (r.status === 'connecting' && rtcIs(sig.from) && !r.caller) return rtcSend('accept', { video: r.wantCamera }); // наш ответ потерялся
    if (r.status !== 'idle' && !rtcIs(sig.from)) return rtcSend('decline', { busy: true }, sig.from);
    if (r.status !== 'idle' && r.status !== 'incoming') return;
    const fresh = r.status === 'idle';
    r.status = 'incoming';
    r.peer = sig.from;
    r.wantCamera = !!data.video;
    // друг повторяет вызов каждые 3,5 секунды; замолчал — значит, передумал
    rtcTimer('ringing', 13000, () => { if (r.status === 'incoming') rtcEnd(tpl('Пропущенный звонок: {name}', { name: r.peer })); });
    if (fresh) {
      sfx('ring');
      rtcTimer('ring', 2600, () => sfx('ring'), true);
    }
    rtcSync();
    return;
  }
  if (!rtcIs(sig.from)) return;
  if (sig.kind === 'call_accept') {
    if (r.status !== 'calling') return;
    rtcStop('invite');
    rtcStop('dial');
    r.status = 'connecting';
    const pc = rtcCreatePeer(sig.from, true);
    if (!pc) return rtcCleanup();
    rtcSync();
    await rtcUseMic();
    if (r.pc !== pc) return;
    if (r.wantCamera) await rtcToggleCamera(true);
    if (r.pc !== pc) return;
    rtcSync();
    await rtcSendOffer();
    return;
  }
  if (sig.kind === 'call_decline' || sig.kind === 'call_hangup') {
    if (r.status === 'idle') return;
    const name = r.peer;
    const missed = r.status === 'incoming';
    rtcEnd(data.busy ? tpl('{name} сейчас в другом звонке', { name })
      : missed ? tpl('Пропущенный звонок: {name}', { name })
        : sig.kind === 'call_decline' ? `${name} отклонил(а) звонок` : `${name} завершил(а) звонок`);
    return;
  }
  // Дальше — только для звонка, на который ответили: чужое предложение само микрофон не включает
  if (r.status !== 'connecting' && r.status !== 'connected') return;
  if (sig.kind === 'rtc_meta') return rtcApplyMeta(data);
  const pc = r.pc;
  if (!pc) return;
  const drainIce = async () => { for (const c of r.pendingIce.splice(0)) { try { await pc.addIceCandidate(c); } catch { /* от прошлой попытки */ } } };
  if (sig.kind === 'rtc_offer' && data.sdp) {
    if (r.lastOffer === data.sdp && r.lastAnswer && pc.signalingState === 'stable') { rtcSend('answer', r.lastAnswer); return; } // наш ответ потерялся
    const me = String((state.friends.data && state.friends.data.profile && state.friends.data.profile.name) || '').toLowerCase();
    const polite = me < String(sig.from).toLowerCase();
    if ((r.makingOffer || pc.signalingState !== 'stable') && !polite) return;
    try {
      if (pc.signalingState !== 'stable') await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
      await pc.setRemoteDescription({ type: 'offer', sdp: boostSdp(data.sdp) });
      await drainIce();
      await rtcBindChannels();
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      r.lastOffer = data.sdp;
      r.lastAnswer = { sdp: pc.localDescription.sdp, n: data.n, ...rtcMetaData() };
      rtcSend('answer', r.lastAnswer);
      rtcApplyMeta(data);
      if (rtcLocalVideoTrack()) tuneVideoBitrate(r.videoTr && r.videoTr.sender, ...(r.sendTier || []));
    } catch (e) { console.warn('call offer:', e && e.message); }
    return;
  }
  if (sig.kind === 'rtc_answer' && data.sdp) {
    if (pc.signalingState !== 'have-local-offer' || (data.n != null && data.n !== r.offerN)) return;
    try {
      await pc.setRemoteDescription({ type: 'answer', sdp: boostSdp(data.sdp) });
      rtcStop('offer');
      await drainIce();
      await rtcBindChannels();
      rtcApplyMeta(data);
    } catch (e) { console.warn('call answer:', e && e.message); }
    if (r.offerAgain) { r.offerAgain = false; rtcSendOffer().catch(() => {}); }
    return;
  }
  if (sig.kind === 'rtc_ice' && iceOk(data.candidate)) {
    if (pc.remoteDescription && pc.signalingState === 'stable') pc.addIceCandidate(data.candidate).catch(() => {});
    else r.pendingIce.push(data.candidate);
  }
}

if (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  // Подключили гарнитуру посреди звонка — берём её, если микрофона не было
  navigator.mediaDevices.addEventListener('devicechange', () => {
    const r = state.friends.rtc;
    if (r.pc && !(r.stream && r.stream.getAudioTracks().some((t) => t.readyState === 'live'))) rtcUseMic(false).then(rtcSync);
  });
}
