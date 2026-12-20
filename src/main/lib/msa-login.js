'use strict';
// Встроенное окно входа Microsoft с authorization code flow и PKCE.
const crypto = require('crypto');
const { BrowserWindow } = require('electron');

const REDIRECT_URI = 'https://login.microsoftonline.com/common/oauth2/nativeclient';
const AUTHORIZE = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize';
const SCOPE = 'XboxLive.signin offline_access';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Открывает Microsoft в отдельной сессии и возвращает код авторизации с PKCE. */
function authorize(clientId, parentWindow, signal) {
  return new Promise((resolve, reject) => {
    if (!clientId) return reject(new Error('Не задан Client ID приложения Microsoft.'));
    if (signal && signal.aborted) return reject(new Error('Вход отменён.'));

    const codeVerifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = b64url(crypto.randomBytes(16));
    const partition = `msa-auth-${crypto.randomBytes(12).toString('hex')}`;
    const authWindow = new BrowserWindow({
      width: 500,
      height: 650,
      parent: parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined,
      modal: !!(parentWindow && !parentWindow.isDestroyed()),
      show: false,
      resizable: false,
      title: require('./i18n-main').tr('Авторизация Microsoft'),
      autoHideMenuBar: true,
      webPreferences: {
        partition,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    let done = false;
    const authSession = authWindow.webContents.session;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      authSession.webRequest.onBeforeRequest(null);
      if (!authWindow.isDestroyed()) authWindow.destroy();
      if (err) reject(err);
      else resolve(value);
    };
    const onAbort = () => finish(new Error('Вход отменён.'));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const startUrl = new URL(AUTHORIZE);
    startUrl.search = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: REDIRECT_URI,
      scope: SCOPE,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      prompt: 'select_account',
    }).toString();

    authSession.webRequest.onBeforeRequest(
      { urls: [REDIRECT_URI + '*'] },
      (details, callback) => {
        if (!details.url.startsWith(REDIRECT_URI)) {
          callback({});
          return;
        }
        callback({ cancel: true });
        let response;
        try {
          response = new URL(details.url);
        } catch {
          finish(new Error('Некорректный ответ Microsoft.'));
          return;
        }
        if (response.searchParams.get('state') !== state) {
          finish(new Error('Ответ Microsoft не прошёл проверку (state).'));
          return;
        }
        const code = response.searchParams.get('code');
        const error = response.searchParams.get('error');
        if (code) finish(null, { code, codeVerifier, redirectUri: REDIRECT_URI });
        else if (error) {
          finish(new Error('Ошибка Microsoft: ' + (response.searchParams.get('error_description') || error)));
        } else {
          finish(new Error('Авторизация была прервана или отменена.'));
        }
      }
    );

    authWindow.once('ready-to-show', () => {
      if (!authWindow.isDestroyed()) authWindow.show();
    });
    authWindow.once('closed', () => finish(new Error('Окно авторизации было закрыто.')));
    authWindow.loadURL(startUrl.toString()).catch(finish);
  });
}

module.exports = { authorize };
