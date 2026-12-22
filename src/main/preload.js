'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Интерфейсу доступны только эти каналы — ничего лишнего из Node он не получает.
const CALLS = [
  'versions:list', 'loaders:versions',
  'instances:list',
  'instances:create',
  'instances:update', 'instances:duplicate', 'instances:pickIcon', 'instances:clearIcon',
  'instances:delete',
  'instances:openFolder',
  'mods:search',
  'mods:versions',
  'mods:install',
  'mods:categories',
  'mods:optimize',
  'mods:identify',
  'mods:icons',
  'ai:chat',
  'ai:models',
  'ai:providers', 'ai:connect', 'ai:runAction',
  'bedrock:detect', 'bedrock:launch', 'bedrock:store', 'bedrock:install', 'bedrock:checkUpdate', 'bedrock:update', 'bedrock:addons', 'bedrock:openData', 'bedrock:classes', 'bedrock:search', 'bedrock:installContent', 'bedrock:importPaths', 'window:minimize',
  'servers:list', 'servers:check', 'servers:cached', 'servers:ping', 'servers:addCustom', 'servers:removeCustom', 'servers:addToInstance', 'servers:ofInstance',
  'import:scan',
  'import:pickFolder',
  'import:instance',
  'screenshots:list',
  'screenshots:thumb', 'screenshots:wide',
  'screenshots:full',
  'screenshots:open',
  'screenshots:reveal',
  'screenshots:copy',
  'screenshots:remove',
  'screenshots:openFolder',
  'skins:list',
  'skins:image',
  'skins:import',
  'skins:importPaths',
  'skins:update',
  'skins:remove',
  'skins:current',
  'skins:saveCurrent',
  'skins:apply',
  'skins:setCape',
  'skins:importLaunchers',
  'mods:list',
  'mods:toggle',
  'mods:remove',
  'mods:addFiles', 'mods:addFolder', 'mods:addPaths', 'mods:duplicates', 'mods:removeDuplicates',
  'mods:checkUpdates',
  'mods:update', 'mods:rollback',
  'crash:fix', 'crash:open',
  'worlds:list', 'worlds:backup', 'worlds:restore', 'worlds:removeBackup', 'worlds:openFolder',
  'stats:summary',
  'modpacks:search', 'modpacks:versions', 'modpacks:checkUpdate', 'modpacks:update', 'modpacks:updateFromFile', 'modpacks:pickUpdateFile', 'mods:details', 'instances:setIconPng', 'system:info', 'system:openDataFolder', 'system:restart', 'modpacks:export',
  'modpacks:install',
  'modpacks:importFile',
  'modpacks:importPaths',
  'window:theme', 'theme:pickBg', 'theme:clearBg',
  'accounts:list',
  'accounts:select',
  'accounts:remove', 'accounts:addOffline', 'skins:ofAccount', 'skins:addImage',
  'accounts:msLogin',
  'accounts:msCancel',
  'accounts:elyLogin',
  'settings:get',
  'settings:set',
  'launch:start',
  'launch:stop',
  'launch:running',
  'friends:state', 'friends:add', 'friends:accept', 'friends:decline', 'friends:remove',
  'friends:chat', 'friends:pinMessage', 'friends:deleteMessage', 'friends:pickAttachment', 'friends:saveAttachment', 'friends:readAttachment', 'friends:saveRecording', 'friends:sharePack', 'friends:installPack',
  'friends:inviteWorld', 'friends:joinWorld', 'friends:joinAndConnect', 'friends:stopP2P', 'friends:callAction', 'friends:p2pBridge',
  'screen:sources', 'screen:pick', 'media:access', 'notify:show', 'clipboard:write', 'shell:openExternal',
];
const EVENTS = ['launch:progress', 'launch:log', 'launch:state', 'auth:code', 'mods:progress', 'modpack:progress', 'bedrock:progress', 'friends:event', 'notify:open'];

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  // Путь к перетащенному файлу (в новых Electron File.path недоступен).
  pathFor(file) {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  async call(channel, ...args) {
    if (!CALLS.includes(channel)) throw new Error('Неизвестный канал: ' + channel);
    const res = await ipcRenderer.invoke(channel, ...args);
    if (!res.ok) throw new Error(res.error);
    return res.data;
  },
  on(channel, cb) {
    if (!EVENTS.includes(channel)) return () => {};
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
