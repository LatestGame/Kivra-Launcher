'use strict';
// Вход только через Microsoft (device code flow). Никаких сторонних серверов — только Microsoft/Xbox/Mojang.
const crypto = require('crypto');
const { getJson, postJson, postForm, sleep } = require('./http');
const store = require('./store');

const MS_DEVICE = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const MS_TOKEN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const SCOPE = 'XboxLive.signin offline_access';
const ELY_AUTH = 'https://authserver.ely.by/auth';

const XERR = {
  2148916233: 'У этой учётной записи Microsoft нет профиля Xbox. Создайте его на xbox.com и попробуйте снова.',
  2148916235: 'Xbox Live недоступен в вашей стране.',
  2148916238: 'Детской учётной записи нужно разрешение взрослого в семейной группе Microsoft.',
};

function newId() {
  return crypto.randomBytes(6).toString('hex');
}

function requireClientId(clientId) {
  if (!clientId) {
    throw new Error('Не задан Client ID Microsoft. Укажите свой ID через переменную CUBIC_MS_CLIENT_ID или свойство msClientId в src/main/builtin.json.');
  }
}

async function deviceStart(clientId) {
  requireClientId(clientId);
  return postForm(MS_DEVICE, { client_id: clientId, scope: SCOPE });
}

async function devicePoll(clientId, dc, signal) {
  let interval = (dc.interval || 5) * 1000;
  const deadline = Date.now() + (dc.expires_in || 900) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval, signal);
    try {
      return await postForm(MS_TOKEN, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: clientId,
        device_code: dc.device_code,
      });
    } catch (e) {
      const code = e.json && e.json.error;
      if (code === 'authorization_pending') continue;
      if (code === 'slow_down') {
        interval += 5000;
        continue;
      }
      throw new Error((e.json && e.json.error_description) || e.message);
    }
  }
  throw new Error('Время ожидания входа истекло');
}

/** Токен Microsoft -> Xbox Live -> XSTS -> токен Minecraft -> профиль. */
async function xboxChain(msAccessToken) {
  const xbl = await postJson('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: 'd=' + msAccessToken },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT',
  });

  let xsts;
  try {
    xsts = await postJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    });
  } catch (e) {
    const msg = e.json && XERR[e.json.XErr];
    if (msg) throw new Error(msg);
    throw e;
  }
  const uhs = xsts.DisplayClaims.xui[0].uhs;

  let mc;
  try {
    mc = await postJson('https://api.minecraftservices.com/authentication/login_with_xbox', {
      identityToken: `XBL3.0 x=${uhs};${xsts.Token}`,
    });
  } catch (e) {
    if (e.status === 403) {
      throw new Error('Minecraft Services отказал в доступе (403) при обмене токена. Убедитесь, что указан ваш Client ID приложения, одобренного для Minecraft Services.');
    }
    throw e;
  }

  let profile;
  try {
    profile = await getJson('https://api.minecraftservices.com/minecraft/profile', {
      Authorization: 'Bearer ' + mc.access_token,
    });
  } catch (e) {
    if (e.status === 404) throw new Error('На этой учётной записи не куплен Minecraft: Java Edition.');
    if (e.status === 403) {
      throw new Error('Minecraft Services отказал в доступе к профилю (403). Проверьте одобрение приложения для Minecraft Services и лицензию Minecraft: Java Edition.');
    }
    throw e;
  }
  return {
    name: profile.name,
    uuid: profile.id,
    mcToken: mc.access_token,
    mcExpires: Date.now() + (mc.expires_in || 86400) * 1000,
  };
}

/** Вход через встроенное окно: code + PKCE -> токены Microsoft -> аккаунт. */
async function webviewLogin(clientId, parent, signal) {
  requireClientId(clientId);
  const { authorize } = require('./msa-login');
  const { code, codeVerifier, redirectUri } = await authorize(clientId, parent, signal);
  const tokens = await postForm(MS_TOKEN, {
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
    scope: SCOPE,
  }).catch((e) => {
    throw new Error((e.json && e.json.error_description) || e.message);
  });
  return completeMicrosoftLogin(clientId, tokens);
}

async function completeMicrosoftLogin(clientId, msTokens) {
  const chain = await xboxChain(msTokens.access_token);
  const existing = store.listAccounts().list.find((a) => a.type === 'msa' && a.uuid === chain.uuid);
  return store.saveAccountRaw({
    id: existing ? existing.id : newId(),
    type: 'msa',
    name: chain.name,
    uuid: chain.uuid,
    clientId,
    mcToken: store.seal(chain.mcToken),
    mcExpires: chain.mcExpires,
    msRefresh: store.seal(msTokens.refresh_token),
  });
}

/** Ошибка сети (нет интернета, DNS, таймаут), а не ответ сервера «вход недействителен». */
const isNetworkError = (e) => !!e && !e.status && !e.json && !/истекла/.test(String(e.message));

/**
 * Офлайн-режим для владельца игры: тот же ник и UUID лицензионного аккаунта, без проверки на серверах Mojang.
 * Работает одиночная игра и LAN; лицензионные сетевые серверы такой вход не примут.
 */
function offlineLicensed(acc) {
  if (!acc.name || !acc.uuid) throw new Error('Для офлайн-режима нужно хотя бы раз войти в аккаунт Microsoft с интернетом');
  return { name: acc.name, uuid: acc.uuid, token: '0', userType: 'msa', offline: true };
}

/** Вход в аккаунт Ely.by (логин/почта + пароль, при 2FA добавляется код через двоеточие). */
async function elyLogin(username, password, totp = '', deps = { postJson }) {
  const u = String(username || '').trim();
  const p = String(password || '');
  const code = String(totp || '').trim();
  if (!u || !p) throw new Error('Введите логин (или почту) и пароль Ely.by');
  const clientToken = crypto.randomUUID().replace(/-/g, '');
  let res;
  try {
    res = await deps.postJson(ELY_AUTH + '/authenticate', {
      username: u,
      password: code ? `${p}:${code}` : p,
      clientToken,
      requestUser: true,
    });
  } catch (e) {
    const msg = String((e && e.json && e.json.errorMessage) || '');
    if (/two factor/i.test(msg)) {
      const err = new Error('Аккаунт защищён двухфакторной аутентификацией — введите код 2FA');
      err.need2fa = true;
      throw err;
    }
    if (e && (e.status === 401 || e.status === 403)) {
      throw new Error('Неверный логин, пароль или код 2FA Ely.by');
    }
    throw e;
  }
  const prof = res && res.selectedProfile;
  if (!prof || !prof.id || !prof.name || !res.accessToken) throw new Error('Не удалось получить профиль Ely.by');
  const uuid = String(prof.id).replace(/-/g, '');
  const existing = store.listAccounts().list.find((a) => a.type === 'ely' && a.uuid === uuid);
  const id = existing ? existing.id : newId();
  const acc = store.saveAccountRaw({
    id,
    type: 'ely',
    name: prof.name,
    uuid,
    elyToken: store.seal(res.accessToken),
    clientToken: store.seal(res.clientToken || clientToken),
    obtainedAt: Date.now(),
  });
  store.selectAccount(id);
  return acc;
}

/** Данные для запуска; при необходимости обновляет токен Microsoft или Ely.by. Без интернета — офлайн-режим. */
async function launchAuth(acc, { offlineMode = store.getSecrets().offlineMode === true, forceRefresh = false, forApi = false, deps = { postForm, postJson, xboxChain } } = {}) {
  if (!acc) throw new Error('Добавьте аккаунт (раздел «Аккаунты») перед запуском');
  if (acc.type === 'offline') {
    return { name: acc.name, uuid: acc.uuid, token: '0', userType: 'legacy', offline: true };
  }
  if (acc.type === 'ely') {
    const accessToken = store.unseal(acc.elyToken);
    const clientToken = store.unseal(acc.clientToken);
    if (offlineMode) return { name: acc.name, uuid: acc.uuid, token: accessToken || '0', userType: 'msa', offline: true, ely: true };
    try {
      const post = deps.postJson || postJson;
      const ref = await post(ELY_AUTH + '/refresh', { accessToken, clientToken, requestUser: true });
      const nextName = (ref.selectedProfile && ref.selectedProfile.name) || acc.name;
      const nextToken = ref.accessToken || accessToken;
      acc = { ...acc, name: nextName, elyToken: store.seal(nextToken), obtainedAt: Date.now() };
      store.saveAccountRaw(acc);
      return { name: acc.name, uuid: acc.uuid, token: nextToken, userType: 'msa', ely: true };
    } catch (e) {
      if (isNetworkError(e) && accessToken) {
        return { name: acc.name, uuid: acc.uuid, token: accessToken, userType: 'msa', offline: true, ely: true };
      }
      if (e && (e.status === 401 || e.status === 403)) {
        throw new Error('Сессия Ely.by истекла — войдите заново в разделе «Аккаунты»');
      }
      throw e;
    }
  }
  if (acc.type !== 'msa') throw new Error('Войдите через аккаунт Microsoft в разделе «Аккаунты»');
  if (offlineMode) {
    if (forApi) throw new Error('Включён офлайн-режим — для изменения скина или плаща отключите его в «Настройках»');
    return offlineLicensed(acc);
  }
  if (forceRefresh || !acc.mcExpires || acc.mcExpires - Date.now() < 120000) {
    let tok;
    let chain;
    try {
      tok = await deps.postForm(MS_TOKEN, {
        grant_type: 'refresh_token',
        client_id: acc.clientId,
        refresh_token: store.unseal(acc.msRefresh),
        scope: SCOPE,
      }).catch((e) => {
        if (isNetworkError(e)) throw e;
        throw new Error('Сессия Microsoft истекла — войдите в аккаунт заново. ' + ((e.json && e.json.error_description) || ''));
      });
      chain = await deps.xboxChain(tok.access_token);
    } catch (e) {
      if (!forApi && isNetworkError(e)) return offlineLicensed(acc); // нет интернета — играем офлайн
      throw e;
    }
    acc = {
      ...acc,
      name: chain.name,
      uuid: chain.uuid,
      mcToken: store.seal(chain.mcToken),
      mcExpires: chain.mcExpires,
      msRefresh: store.seal(tok.refresh_token || store.unseal(acc.msRefresh)),
    };
    store.saveAccountRaw(acc);
  }
  return { name: acc.name, uuid: acc.uuid, token: store.unseal(acc.mcToken), userType: 'msa' };
}

module.exports = { deviceStart, devicePoll, webviewLogin, xboxChain, completeMicrosoftLogin, elyLogin, launchAuth, isNetworkError };
