'use strict';
// Действия ИИ-помощника над сборками. ИИ не выполняет ничего сам: в ответе он предлагает список
// действий (блок ```actions [...]```), лаунчер показывает его игроку, и только после нажатия
// «Выполнить» действия по одному проверяются и выполняются здесь.
const store = require('./store');
const mods = require('./mods');
const mojang = require('./mojang');

const TYPES = ['mod', 'resourcepack', 'shader'];
const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];
const MAX_ACTIONS = 20;

/** Описание для системной подсказки ИИ. */
const PROMPT = [
  'Ты можешь САМ управлять сборками и СОБИРАТЬ ГОТОВЫЕ МОДПАКИ. Когда игрок просит собрать модпак или что-то сделать с модами/сборкой, в конце ответа добавь блок:',
  '```actions',
  '[{"action":"build_modpack","name":"Название модпака","mcVersion":"1.20.1","loader":"forge","mods":["create","jei","xaeros-minimap"],"shaders":["complementary-reimagined"],"optimize":true,"memoryMb":6144}]',
  '```',
  'Доступные действия (поле instance — id или название сборки; можно не указывать, если сборка выбрана сверху):',
  '- build_modpack {name, mcVersion, loader: fabric|forge|neoforge|quilt|vanilla, mods: string[], resourcepacks?: string[], shaders?: string[], optimize?: boolean, memoryMb?: number} — создаёт полноценный модпак за один шаг, ищет и ставит все моды (с зависимостями из Modrinth и CurseForge), шейдеры/паки и оптимизирует FPS',
  '- create_instance {name, mcVersion, loader: vanilla|fabric|quilt|forge|neoforge}',
  '- update_instance {instance, name?, mcVersion?, loader?, loaderVersion?, memoryMb?, group?} — меняет версию игры, загрузчик, версию загрузчика, название, память или группу у существующей сборки',
  '- duplicate_instance {instance} — создаёт копию сборки со всеми модами и настройками',
  '- delete_instance {instance} — удаляет сборку (единственное действие, требующее подтверждения игрока)',
  '- install_mod {instance, query, type?: mod|resourcepack|shader} — ищется на Modrinth/CurseForge и ставится вместе с зависимостями',
  '- remove_mod {instance, name, type?: mod|resourcepack|shader}',
  '- toggle_mod {instance, name, enabled: true|false, type?: mod|resourcepack|shader}',
  '- set_memory {instance, memoryMb}',
  '- rename_instance {instance, name}',
  '- optimize {instance} — моды оптимизации и память под компьютер',
  '- launch {instance, server?}',
  'Если пользователь просит «собери модпак / сборку» (про магию, техно, RPG, хоррор, выживание, ванилу+), используй build_modpack с 6–20 подходящими совместимыми модами под выбранный загрузчик и версию!',
  'Пиши только нужные действия, не больше 20. Все действия кроме delete_instance выполняются сразу автоматически; для delete_instance игрок нажмёт подтверждение.',
].join('\n');

/** Список сборок для контекста ИИ. */
function instancesContext() {
  const list = store.listInstances().slice(0, 40);
  if (!list.length) return 'Сборок пока нет.';
  return 'Сборки игрока:\n' + list.map((i) => `- id=${i.id}; «${i.name}»; Minecraft ${i.mcVersion}; ${i.loader}; память ${i.memoryMb} МБ`).join('\n');
}

const str = (v, n = 100) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');

/** Достаёт из ответа ИИ блок действий и проверяет его. Возвращает { text, actions }. */
function extract(text) {
  const s = String(text || '');
  const reAct = /```actions\s*([\s\S]*?)```/i;
  const reJson = /```(?:json)?\s*(\[\s*\{\s*"action"\s*:[\s\S]*?\])\s*```/i;
  const re = reAct.test(s) ? reAct : reJson;
  const m = re.exec(s);
  if (!m) return { text, actions: [] };
  let raw;
  try {
    raw = JSON.parse(m[1].trim().replace(/,\s*([}\]])/g, '$1'));
  } catch {
    return { text: s.replace(re, '').trim(), actions: [] };
  }
  const arr = Array.isArray(raw) ? raw : [raw];
  const actions = [];
  for (const a of arr.slice(0, MAX_ACTIONS)) {
    const clean = sanitize(a);
    if (clean) actions.push(clean);
  }
  return { text: s.replace(re, '').trim(), actions };
}

function cleanQueryList(arr, max = 30) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const x of arr.slice(0, max)) {
    const q = str(String(x || ''), 80);
    if (q && !out.some((k) => k.toLowerCase() === q.toLowerCase())) out.push(q);
  }
  return out;
}

function sanitize(a) {
  if (!a || typeof a !== 'object') return null;
  const action = str(a.action, 40);
  const instance = str(a.instance, 80) || null;
  switch (action) {
    case 'build_modpack': {
      const loader = LOADERS.includes(a.loader) ? a.loader : 'fabric';
      const mcVersion = str(a.mcVersion, 32) || '1.21.4';
      if (!/^[0-9A-Za-z._-]{1,32}$/.test(mcVersion)) return null;
      const modsList = cleanQueryList(a.mods, 35);
      const resourcepacks = cleanQueryList(a.resourcepacks, 10);
      const shaders = cleanQueryList(a.shaders, 6);
      if (!modsList.length && !resourcepacks.length && !shaders.length && a.optimize === false) return null;
      const mb = Number(a.memoryMb);
      const memoryMb = Number.isFinite(mb) && mb >= 1024 && mb <= 65536 ? Math.round(mb) : null;
      return { action, name: str(a.name, 48) || `Модпак ${mcVersion}`, mcVersion, loader, mods: modsList, resourcepacks, shaders, optimize: a.optimize !== false, memoryMb };
    }
    case 'create_instance': {
      const loader = LOADERS.includes(a.loader) ? a.loader : 'fabric';
      const mcVersion = str(a.mcVersion, 32);
      if (!/^[0-9A-Za-z._-]{1,32}$/.test(mcVersion)) return null;
      return { action, name: str(a.name, 48), mcVersion, loader };
    }
    case 'install_mod': {
      const query = str(a.query, 80);
      if (!query) return null;
      return { action, instance, query, type: TYPES.includes(a.type) ? a.type : 'mod' };
    }
    case 'remove_mod':
    case 'toggle_mod': {
      const name = str(a.name, 100);
      if (!name) return null;
      const type = TYPES.includes(a.type) ? a.type : 'mod';
      return action === 'toggle_mod' ? { action, instance, name, type, enabled: a.enabled !== false } : { action, instance, name, type };
    }
    case 'set_memory': {
      const mb = Math.round(Number(a.memoryMb));
      if (!Number.isFinite(mb) || mb < 1024 || mb > 65536) return null;
      return { action, instance, memoryMb: mb };
    }
    case 'rename_instance': {
      const name = str(a.name, 48);
      return name ? { action, instance, name } : null;
    }
    case 'set_version':
    case 'change_version':
    case 'set_loader':
    case 'change_loader':
    case 'update_instance': {
      const out = { action: 'update_instance', instance };
      let has = false;
      const name = str(a.name, 48);
      if (name) { out.name = name; has = true; }
      const mc = str(a.mcVersion || a.version, 32);
      if (mc) {
        if (!/^[0-9A-Za-z._-]{1,32}$/.test(mc)) return null;
        out.mcVersion = mc;
        has = true;
      }
      if (a.loader !== undefined) {
        if (!LOADERS.includes(a.loader)) return null;
        out.loader = a.loader;
        has = true;
      }
      if (a.loaderVersion !== undefined) {
        const lv = a.loaderVersion === null ? '' : str(a.loaderVersion, 40);
        if (lv && !/^[0-9A-Za-z._+-]{1,40}$/.test(lv)) return null;
        out.loaderVersion = lv || null;
        has = true;
      }
      if (a.memoryMb !== undefined) {
        const mb = Math.round(Number(a.memoryMb));
        if (!Number.isFinite(mb) || mb < 1024 || mb > 65536) return null;
        out.memoryMb = mb;
        has = true;
      }
      if (typeof a.group === 'string') {
        out.group = str(a.group, 32);
        has = true;
      }
      return has ? out : null;
    }
    case 'duplicate_instance':
      return { action, instance };
    case 'delete_instance':
      return { action, instance };
    case 'optimize':
      return { action, instance };
    case 'launch':
      return { action, instance, server: str(a.server, 255) || null };
    default:
      return null;
  }
}

/** Находит сборку по id или названию (без учёта регистра); иначе — выбранная сверху. */
function findInstance(ref, fallbackId) {
  const list = store.listInstances();
  const r = String(ref || '').trim().toLowerCase();
  if (r) {
    const hit = list.find((i) => i.id === ref) || list.find((i) => i.name.toLowerCase() === r) || list.find((i) => i.name.toLowerCase().includes(r));
    if (hit) return hit;
  }
  if (fallbackId) {
    const f = list.find((i) => i.id === fallbackId);
    if (f) return f;
  }
  throw new Error(r ? `Сборка «${ref}» не найдена` : 'Выберите сборку сверху');
}

function findMod(instId, name, type = 'mod') {
  const n = String(name).toLowerCase();
  const list = mods.list(instId, type);
  const hit = list.find((m) => m.fileName.toLowerCase() === n) || list.find((m) => String(m.title || '').toLowerCase() === n)
    || list.find((m) => String(m.title || '').toLowerCase().includes(n) || m.fileName.toLowerCase().includes(n));
  if (!hit) throw new Error(`Мод «${name}» не найден в сборке`);
  return hit;
}

async function searchAndInstallOne(instId, query, type, modsProgress) {
  const sources = store.getSecrets().curseforgeKey ? ['modrinth', 'curseforge'] : ['modrinth'];
  for (const source of sources) {
    try {
      const found = await mods.search(instId, { source, query, type, limit: 10 });
      const items = found.items || [];
      if (!items.length) continue;
      const q = query.toLowerCase();
      const pick = items.find((m) => String(m.title).toLowerCase() === q) || items[0];
      const res = await mods.install(instId, { source: pick.source, id: String(pick.id), title: pick.title, type }, modsProgress);
      const main = res.find((r) => !r.dep) || res[0] || {};
      const extra = res.filter((r) => r.dep && r.status === 'installed').length;
      return { ok: main.status !== 'manual', title: pick.title, status: main.status, extra };
    } catch { /* пробуем следующий источник */ }
  }
  return { ok: false, title: query, status: 'not_found', extra: 0 };
}

/**
 * Выполняет одно действие. deps: { launchStart(instId, server), modsProgress(p) }.
 * Возвращает короткий итог для показа игроку.
 */
async function run(a, { fallbackId, deps }) {
  const action = sanitize(a);
  if (!action) throw new Error('Непонятное действие');
  switch (action.action) {
    case 'build_modpack': {
      const versions = await mojang.listVersions();
      let mcVersion = action.mcVersion;
      if (!versions.some((v) => v.id === mcVersion)) {
        const rel = versions.find((v) => v.type === 'release');
        if (!rel) throw new Error('Не найдена версия Minecraft');
        mcVersion = rel.id;
      }
      const inst = store.createInstance({
        name: action.name,
        mcVersion,
        loader: action.loader,
        ...(action.memoryMb ? { memoryMb: action.memoryMb } : {}),
      });
      const plan = [
        ...(inst.loader === 'vanilla' ? [] : action.mods.map((q) => ({ q, type: 'mod' }))),
        ...action.resourcepacks.map((q) => ({ q, type: 'resourcepack' })),
        ...action.shaders.map((q) => ({ q, type: 'shader' })),
      ];
      let installed = 0;
      let failed = 0;
      let idx = 0;
      for (const item of plan) {
        idx++;
        if (deps && deps.modsProgress) {
          deps.modsProgress({ phase: `Модпак: ${item.q}`, done: idx, total: plan.length, title: item.q });
        }
        const r = await searchAndInstallOne(inst.id, item.q, item.type, deps.modsProgress);
        if (r.ok) installed++;
        else failed++;
      }
      if (action.optimize && inst.loader !== 'vanilla') {
        try { await mods.optimize(inst.id, deps.modsProgress); } catch {}
      }
      return {
        ok: true,
        instanceId: inst.id,
        summary: `Модпак «${inst.name}» (${inst.mcVersion} ${inst.loader}) собран: установлено ${installed}` + (failed ? `, пропущено ${failed}` : ''),
      };
    }
    case 'create_instance': {
      const versions = await mojang.listVersions();
      if (!versions.some((v) => v.id === action.mcVersion)) throw new Error('Такой версии Minecraft нет');
      const inst = store.createInstance({ name: action.name, mcVersion: action.mcVersion, loader: action.loader });
      return { ok: true, instanceId: inst.id, summary: `Сборка «${inst.name}» создана` };
    }
    case 'install_mod': {
      const inst = findInstance(action.instance, fallbackId);
      const r = await searchAndInstallOne(inst.id, action.query, action.type, deps.modsProgress);
      if (r.status === 'not_found') throw new Error(`«${action.query}» не найден в каталогах для этой сборки`);
      if (r.status === 'already') return { ok: true, summary: `${r.title} — уже установлен` };
      if (r.status === 'manual') return { ok: false, summary: `${r.title} — нужно скачать вручную` };
      return { ok: true, summary: r.extra ? `${r.title} — установлен (+${r.extra})` : `${r.title} — установлен` };
    }
    case 'remove_mod': {
      const inst = findInstance(action.instance, fallbackId);
      const t = action.type || 'mod';
      const m = findMod(inst.id, action.name, t);
      mods.remove(inst.id, m.fileName, t);
      return { ok: true, summary: `${m.title || m.fileName} — удалён` };
    }
    case 'toggle_mod': {
      const inst = findInstance(action.instance, fallbackId);
      const t = action.type || 'mod';
      const m = findMod(inst.id, action.name, t);
      mods.toggle(inst.id, m.fileName, action.enabled, t);
      return { ok: true, summary: action.enabled ? `${m.title || m.fileName} — включён` : `${m.title || m.fileName} — выключен` };
    }
    case 'set_memory': {
      const inst = findInstance(action.instance, fallbackId);
      const r = store.updateInstance(inst.id, { memoryMb: action.memoryMb });
      return { ok: true, summary: `Память «${r.name}»: ${r.memoryMb} МБ` };
    }
    case 'rename_instance': {
      const inst = findInstance(action.instance, fallbackId);
      const r = store.updateInstance(inst.id, { name: action.name });
      return { ok: true, summary: `Сборка переименована: «${r.name}»` };
    }
    case 'update_instance': {
      const inst = findInstance(action.instance, fallbackId);
      const patch = {};
      if (action.name) patch.name = action.name;
      if (action.mcVersion) {
        const versions = await mojang.listVersions();
        if (!versions.some((v) => v.id === action.mcVersion)) throw new Error(`Версия Minecraft ${action.mcVersion} не найдена`);
        patch.mcVersion = action.mcVersion;
      }
      if (action.loader !== undefined) patch.loader = action.loader;
      if (action.loaderVersion !== undefined) patch.loaderVersion = action.loaderVersion;
      if (action.memoryMb !== undefined) patch.memoryMb = action.memoryMb;
      if (action.group !== undefined) patch.group = action.group;
      const r = store.updateInstance(inst.id, patch);
      return { ok: true, instanceId: r.id, summary: `«${r.name}»: Minecraft ${r.mcVersion}, ${r.loader}${r.loaderVersion ? ' ' + r.loaderVersion : ''}` };
    }
    case 'duplicate_instance': {
      const inst = findInstance(action.instance, fallbackId);
      const copy = store.duplicateInstance(inst.id);
      return { ok: true, instanceId: copy.id, summary: `Создана копия «${copy.name}»` };
    }
    case 'delete_instance': {
      const inst = findInstance(action.instance, fallbackId);
      if (deps && typeof deps.runningIds === 'function' && deps.runningIds().includes(inst.id)) {
        throw new Error('Сначала остановите игру');
      }
      store.deleteInstance(inst.id);
      return { ok: true, deletedId: inst.id, summary: `Сборка «${inst.name}» удалена` };
    }
    case 'optimize': {
      const inst = findInstance(action.instance, fallbackId);
      const r = await mods.optimize(inst.id, deps.modsProgress);
      const list = Array.isArray(r) ? r : (r && r.results) || [];
      const added = list.filter((x) => x && x.status === 'installed').length;
      return { ok: true, summary: added ? `«${inst.name}» оптимизирована (+${added})` : `«${inst.name}» оптимизирована` };
    }
    case 'launch': {
      const inst = findInstance(action.instance, fallbackId);
      deps.launchStart(inst.id, action.server);
      return { ok: true, summary: `Запускаю «${inst.name}»` };
    }
    default:
      throw new Error('Непонятное действие');
  }
}

module.exports = { PROMPT, instancesContext, extract, sanitize, run, findInstance };
