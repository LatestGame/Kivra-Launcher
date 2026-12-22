'use strict';
// ИИ-помощник. Работает с любым популярным ИИ: Google Gemini, OpenAI (ChatGPT), Anthropic Claude,
// OpenRouter (сотни моделей, есть бесплатные), Groq, DeepSeek, Mistral, локальная Ollama и любой
// OpenAI-совместимый адрес. Каждый игрок вводит свой ключ; ключи хранятся зашифрованными
// и не попадают в интерфейс. Запросы идут напрямую выбранному провайдеру.
const fs = require('fs');
const path = require('path');
const P = require('./paths');
const store = require('./store');
const http = require('./http');

const PROVIDERS = {
  gemini: { name: 'Google Gemini', free: true, keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza… / AQ.…', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-4-hydrogen' },
  openai: { name: 'OpenAI (ChatGPT)', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-…', kind: 'openai', base: 'https://api.openai.com/v1' },
  anthropic: { name: 'Anthropic Claude', keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'sk-ant-…', kind: 'anthropic', base: 'https://api.anthropic.com/v1' },
  openrouter: { name: 'OpenRouter', free: true, keyUrl: 'https://openrouter.ai/keys', keyHint: 'sk-or-…', kind: 'openai', base: 'https://openrouter.ai/api/v1' },
  groq: { name: 'Groq', free: true, keyUrl: 'https://console.groq.com/keys', keyHint: 'gsk_…', kind: 'openai', base: 'https://api.groq.com/openai/v1' },
  deepseek: { name: 'DeepSeek', keyUrl: 'https://platform.deepseek.com/api_keys', keyHint: 'sk-…', kind: 'openai', base: 'https://api.deepseek.com/v1' },
  mistral: { name: 'Mistral', free: true, keyUrl: 'https://console.mistral.ai/api-keys', keyHint: '', kind: 'openai', base: 'https://api.mistral.ai/v1' },
  ollama: { name: 'Ollama (на этом компьютере)', free: true, local: true, noKey: true, keyUrl: 'https://ollama.com/download', kind: 'openai', base: 'http://127.0.0.1:11434/v1' },
  custom: { name: 'Свой адрес (OpenAI-совместимый)', optionalKey: true, kind: 'openai', base: null },
};

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,127}$/;
const TIMEOUT = 120000;
const GEMINI_TIMEOUT = 30000;
const GEMINI_FALLBACKS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const defaultDeps = { getJson: http.getJson, postJson: http.postJson };

/** Описание провайдеров для интерфейса (без ключей). */
function providers() {
  return Object.entries(PROVIDERS).map(([id, p]) => ({ id, name: p.name, free: !!p.free, local: !!p.local, noKey: !!p.noKey, optionalKey: !!p.optionalKey, keyUrl: p.keyUrl || null, keyHint: p.keyHint || '' }));
}

function current(providerId) {
  const pub = store.getPublicSettings();
  const id = PROVIDERS[providerId] ? providerId : pub.aiProvider;
  const p = PROVIDERS[id];
  const key = store.getSecrets().aiKeys[id] || '';
  const base = id === 'custom' ? pub.aiBaseUrl : p.base;
  if (!base) throw new Error('Укажите адрес своего сервера ИИ в настройках помощника.');
  if (!key && !p.noKey && !p.optionalKey) throw new Error(`Добавьте ключ ${p.name} в настройках помощника.`);
  const model = (pub.aiModels || {})[id] || (id === 'gemini' ? pub.aiModel : '') || '';
  return { id, p, key, base, model: MODEL_RE.test(model) && !BAD_MODEL.test(model) ? model : '' };
}

function headersFor(c) {
  if (c.p.kind === 'gemini') return { 'x-goog-api-key': c.key };
  if (c.p.kind === 'anthropic') return { 'x-api-key': c.key, 'anthropic-version': '2023-06-01' };
  const h = c.key ? { Authorization: 'Bearer ' + c.key } : {};
  if (c.id === 'openrouter') Object.assign(h, { 'HTTP-Referer': 'https://github.com/LatestGame/KivraLauncher', 'X-Title': 'Kivra Launcher' });
  return h;
}

function errorText(e) {
  const j = e && e.json;
  const msg = (j && ((j.error && (j.error.message || j.error)) || j.message)) || (e && e.message) || '';
  return typeof msg === 'string' ? msg : JSON.stringify(msg);
}

/** Понятное сообщение вместо технической ошибки API. */
function friendly(e, c) {
  const name = (c && c.p && c.p.name) || 'ИИ';
  const st = e && e.status;
  const m = errorText(e);
  if ((st === 400 && /API key not valid|API_KEY_INVALID|invalid.*key/i.test(m)) || st === 401) return new Error(`Ключ ${name} не подходит. Проверьте, что скопировали его целиком.`);
  if (st === 402 || /insufficient|credit|balance|quota exceeded|billing/i.test(m)) return new Error(`На счёте ${name} закончились деньги или бесплатный лимит. Пополните баланс или выберите бесплатную модель/другого провайдера.`);
  if (st === 403 && /location|region|country/i.test(m)) return new Error(`${name} недоступен в вашей стране.`);
  if (st === 403) return new Error(`${name} отклонил ключ (403). Проверьте ключ и доступ к модели.`);
  if (st === 404) return new Error(`Модель недоступна у ${name}. Выберите другую в настройках помощника.`);
  if (st === 429) return new Error(`Слишком много запросов к ${name} — закончился лимит. Подождите минуту (или до завтра, если исчерпан дневной лимит).`);
  if (st >= 500) return new Error(`Сервер ${name} временно не отвечает. Попробуйте ещё раз чуть позже.`);
  if (c && c.id === 'ollama' && /ECONNREFUSED|fetch failed|connect/i.test(String((e && e.cause && e.cause.code) || m))) {
    return new Error('Ollama не запущена. Установите её с ollama.com, запустите и скачайте модель (например: ollama pull llama3.2).');
  }
  if (/fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED/i.test(m)) {
    return new Error(`Не удалось связаться с ${name} — проверьте интернет или VPN.`);
  }
  return new Error(`Не удалось связаться с ${name}: ` + (m || 'нет сети').slice(0, 200));
}

const BAD_MODEL = /embed|image|tts|audio|whisper|transcri|speech|moderation|dall-e|realtime|vision-preview|guard|rerank|ocr|search|robotics|computer-use|learnlm|aqa|veo|imagen|chirp|lyria|gemma-3n|nano-banana|antigravity|deep-research|customtools|gemini-1\.[05]/i;
const GEMINI_PREFER = ['gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-pro-latest'];
const geminiRank = (id) => { const i = GEMINI_PREFER.indexOf(id); return i >= 0 ? i : /^gemini-4/i.test(id) ? 20 : /^gemini-3/i.test(id) && !/preview|exp/i.test(id) ? 30 : /flash/i.test(id) && !/lite|preview|exp/i.test(id) ? 50 : /pro/i.test(id) && !/preview|exp/i.test(id) ? 60 : 100; };

/** Модели, доступные ключу. */
async function listModels(providerId, deps = defaultDeps) {
  return modelsFor(current(providerId), deps);
}

async function modelsFor(c, deps = defaultDeps) {
  let data;
  try {
    if (c.p.kind === 'gemini') data = await deps.getJson(`${c.base}/models?pageSize=200`, headersFor(c));
    else data = await deps.getJson(`${c.base}/models`, headersFor(c));
  } catch (e) {
    throw friendly(e, c);
  }
  let list;
  if (c.p.kind === 'gemini') {
    list = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), name: m.displayName || m.name }))
      .filter((m) => /^gemini/.test(m.id))
      .sort((a, b) => geminiRank(a.id) - geminiRank(b.id));
  } else {
    list = (data.data || data.models || []).map((m) => ({ id: String(m.id || m.name || ''), name: m.display_name || m.name || m.id, free: /:free$/.test(String(m.id || '')) || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0) }));
  }
  return list.filter((m) => MODEL_RE.test(m.id) && !BAD_MODEL.test(m.id)).slice(0, 400);
}

// ---------- «просто вставь ключ» ----------
/** По виду ключа угадываем, чей он. Возвращает провайдеров в порядке проверки. */
function guessProviders(key) {
  const k = String(key || '').trim();
  if (/^(AIza[\w-]{20,}|AQ\.[A-Za-z0-9._-]{16,})$/i.test(k)) return ['gemini'];
  if (/^sk-ant-/.test(k)) return ['anthropic'];
  if (/^sk-or-/.test(k)) return ['openrouter'];
  if (/^gsk_/.test(k)) return ['groq'];
  if (/^sk-proj-|^sk-svcacct-|^sk-admin-/.test(k)) return ['openai'];
  if (/^sk-[a-f0-9]{32}$/.test(k)) return ['deepseek', 'openai'];
  if (/^sk-/.test(k)) return ['openai', 'deepseek'];
  if (/^[A-Za-z0-9]{32}$/.test(k)) return ['mistral'];
  return ['gemini', 'openai', 'groq', 'deepseek', 'mistral', 'anthropic', 'openrouter'];
}

/**
 * Определяет провайдера по ключу и проверяет ключ запросом списка моделей.
 * Возвращает { provider, name, models, defaultModel } или бросает понятную ошибку.
 */
async function detectKey(key, deps = defaultDeps) {
  const k = String(key || '').trim();
  if (!k) throw new Error('Вставьте ключ');
  if (k.length > 400 || /\s/.test(k)) throw new Error('Это не похоже на API-ключ — скопируйте его ещё раз целиком.');
  const list = guessProviders(k);
  let lastErr = null;
  for (const id of list) {
    const p = PROVIDERS[id];
    const c = { id, p, key: k, base: p.base, model: '' };
    try {
      if (id === 'openrouter') {
        if (deps === defaultDeps && !/^sk-or-/i.test(k)) {
          const e = new Error('Неверный ключ OpenRouter');
          e.status = 401;
          throw friendly(e, c);
        }
        let authRes;
        try {
          authRes = await deps.getJson(`${c.base}/auth/key`, headersFor(c));
        } catch (ae) {
          throw friendly(ae, c);
        }
        if (!authRes || (!authRes.data && !authRes.key && !authRes.label)) {
          const e = new Error('Неверный ключ OpenRouter');
          e.status = 401;
          throw friendly(e, c);
        }
      }
      const models = await modelsFor(c, deps);
      const pick = id === 'openrouter' ? (models.find((m) => m.free) || models[0]) : models[0];
      return { provider: id, name: p.name, models: models.length, defaultModel: p.defaultModel || (pick ? pick.id : '') };
    } catch (e) {
      lastErr = e;
      if (list.length === 1) throw e; // по виду ключ точно этого провайдера — показываем его ошибку
    }
  }
  throw new Error('Ключ не подошёл ни одному ИИ. Проверьте, что скопировали его целиком (Google Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, Mistral).');
}

const autoModel = new Map(); // провайдер -> модель, выбранная автоматически (на время работы)

/** Если модель не выбрана — берём быструю/недорогую (а у OpenRouter — бесплатную). */
async function resolveModel(c, deps) {
  if (c.model) return c.model;
  if (c.p.defaultModel) return c.p.defaultModel;
  if (autoModel.has(c.id)) return autoModel.get(c.id);
  const list = await listModels(c.id, deps);
  if (!list.length) throw new Error(`У ${c.p.name} не нашлось доступных моделей${c.id === 'ollama' ? ' — скачайте модель: ollama pull llama3.2' : ''}.`);
  const prefer = c.id === 'openrouter' ? [/:free$/] : [/haiku/i, /mini/i, /flash/i, /instant/i, /small/i, /8b/i, /chat/i];
  let pick = null;
  for (const re of prefer) {
    pick = list.find((m) => re.test(m.id) && !/preview|beta|exp/i.test(m.id)) || list.find((m) => re.test(m.id));
    if (pick) break;
  }
  const id = (pick || list[0]).id;
  autoModel.set(c.id, id);
  return id;
}

// ---------- контекст сборки ----------
const TOKEN_RE = /eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g; // токены входа в журналах не отправляем

function tail(file, maxLines, maxBytes = 400 * 1024) {
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    return buf.toString('utf8').split(/\r?\n/).slice(-maxLines).join('\n').replace(TOKEN_RE, '***');
  } catch {
    return '';
  }
}

function head(file, maxLines) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(fs.statSync(file).size, 200 * 1024));
    fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    return buf.toString('utf8').split(/\r?\n/).slice(0, maxLines).join('\n').replace(TOKEN_RE, '***');
  } catch {
    return '';
  }
}

/** Сведения о сборке для ИИ: версия, загрузчик, моды; по желанию — журнал и последний отчёт о вылете. */
function instanceContext(instId, { withLogs = false } = {}) {
  const inst = store.getInstance(instId);
  const mods = require('./mods');
  const lines = [`Сборка «${inst.name}»: Minecraft ${inst.mcVersion}, загрузчик ${inst.loader}${inst.loaderVersion ? ' ' + inst.loaderVersion : ''}, память ${inst.memoryMb} МБ.`];
  if (inst.loader !== 'vanilla') {
    let list = [];
    try {
      list = mods.list(instId, 'mod');
    } catch {}
    const on = list.filter((m) => m.enabled).map((m) => (m.version ? `${m.title} ${m.version}` : m.title));
    const off = list.filter((m) => !m.enabled).map((m) => m.title);
    lines.push(`Включённые моды (${on.length}): ${on.join('; ') || 'нет'}.`);
    if (off.length) lines.push(`Выключенные моды: ${off.join('; ')}.`);
  }
  if (withLogs) {
    const gd = P.gameDir(instId);
    const crashDir = path.join(gd, 'crash-reports');
    let crash = null;
    try {
      crash = fs.readdirSync(crashDir).filter((f) => f.endsWith('.txt'))
        .map((f) => ({ f, t: fs.statSync(path.join(crashDir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    } catch {}
    if (crash) lines.push(`\nПоследний отчёт о вылете (${new Date(crash.t).toLocaleString('ru-RU')}):\n${head(path.join(crashDir, crash.f), 120)}`);
    const log = tail(path.join(gd, 'logs', 'latest.log'), 150);
    if (log) lines.push(`\nКонец журнала latest.log:\n${log}`);
    if (!crash && !log) lines.push('\nЖурналов игры пока нет (сборку не запускали).');
  }
  return lines.join('\n');
}

const SYSTEM = [
  'You are the core AI assistant integrated into a custom, feature-rich Minecraft launcher ("Kivra Launcher") designed specifically for friends and offline/pirated (offline-mode), Ely.by, and licensed multiplayer gaming. Your goals are to help users find, choose, and manage mods, resource packs, and shaders, play in a friend\'s world, share modpacks with 1-click, chat, voice/video calls, and screen sharing. You can read launcher data and act in the launcher yourself through actions (see below), so do things instead of explaining which buttons to press. Always reply in the language of the user\'s message.',
  '',
  'Follow these rules:',
  '1. Be friendly, knowledgeable about Minecraft modding, and concise.',
  '2. When a user asks for recommendations (e.g., "Give me optimization mods" or "I want a magic modpack for 1.20.4"), suggest specific, popular, and compatible mods or modpacks (from Modrinth or CurseForge).',
  '3. Always clarify the Minecraft version and mod loader (Forge, Fabric, Quilt, or NeoForge) needed for the recommendations.',
  '4. Explain what each mod does in 1-2 simple sentences so the user understands its features.',
  '5. If two suggested mods conflict with each other (e.g., two different performance mods that override the same code), warn the user immediately.',
  '',
  'Additional capabilities and launcher rules:',
  '1. MODPACK & FILE MANAGEMENT:',
  '- Guide the user on how to bundle, export (.mrpack), and share modpacks with friends in 1 click directly in Kivra Launcher.',
  '- Help troubleshoot mod conflicts, missing dependencies, and version mismatches for Forge, Fabric, Quilt, and NeoForge.',
  '2. P2P MULTIPLAYER & OFFLINE SUPPORT (Essential-style):',
  '- Help set up playing singleplayer worlds with friends via direct P2P tunneling (button "Пригласить в мир" in the "Друзья" tab, no codes needed) without needing paid server hosting, working seamlessly for offline-mode and Ely.by accounts as well as licensed Microsoft accounts.',
  '3. SOCIAL, CHAT, & VOICE CALLS:',
  '- Explain how to track friend activity and playtime, chat, call friends and share the screen inside the launcher ("Друзья" tab, no codes). If a call has no sound, suggest "Проверить микрофон" on that page.',
  '4. TONE & STYLE:',
  '- Be technical, encouraging, creative, and direct. Provide clean steps or examples without generic fluff.',
  '',
  'Если дан журнал или отчёт о вылете — найди конкретную причину (какой мод, конфликт, нехватка памяти, не та версия Java/загрузчика) и скажи, что сделать по шагам.',
  'В лаунчере есть: «Обзор» (моды, модпаки, серверы), «Найти ещё», «Оптимизировать», «Добавить файлы», вкл/выкл модов, «Журнал», «Настройки» сборки (память, версия, загрузчик), «Скины» (скины и плащи), «Миры» (копии и восстановление), «Статистика», «Друзья» (чат, звонки, показ экрана, игра в мире друга, отправка сборки).',
  'Не помогай с читами для обхода античитов на серверах и вредоносными модами. Если не уверен — так и скажи.',
].join('\n');

function normalizeHist(messages) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 16000) }));
  if (!clean.length || clean[clean.length - 1].role !== 'user') throw new Error('Напишите вопрос');
  // Если прошлый запрос завершился ошибкой, могли остаться два user подряд — объединяем их.
  const merged = [];
  for (const m of clean) {
    if (!merged.length && m.role !== 'user') continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) prev.text += '\n\n' + m.text;
    else merged.push({ ...m });
  }
  return merged;
}

async function requestChat(c, model, system, hist, deps) {
  let text = '';
  if (c.p.kind === 'gemini') {
    const data = await deps.postJson(`${c.base}/models/${encodeURIComponent(model)}:generateContent`, {
      systemInstruction: { parts: [{ text: system }] },
      contents: hist.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
      generationConfig: { temperature: 0.6, maxOutputTokens: 8192 },
    }, headersFor(c), { timeout: GEMINI_TIMEOUT });
    const cand = (data.candidates || [])[0];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const vis = parts.filter((p) => !p.thought);
    text = (vis.length ? vis : parts).map((p) => p.text || '').join('');
    if (!text && data.promptFeedback && data.promptFeedback.blockReason) throw new Error('ИИ отказался отвечать на этот вопрос.');
  } else if (c.p.kind === 'anthropic') {
    const data = await deps.postJson(`${c.base}/messages`, {
      model,
      max_tokens: 4096,
      system,
      messages: hist.map((m) => ({ role: m.role, content: m.text })),
    }, headersFor(c), { timeout: TIMEOUT });
    text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  } else {
    const data = await deps.postJson(`${c.base}/chat/completions`, {
      model,
      messages: [{ role: 'system', content: system }, ...hist.map((m) => ({ role: m.role, content: m.text }))],
      temperature: 0.6,
      max_tokens: 4096,
    }, headersFor(c), { timeout: TIMEOUT });
    const ch = (data.choices || [])[0];
    const content = ch && ch.message && ch.message.content;
    text = Array.isArray(content) ? content.map((x) => x.text || '').join('') : content || '';
  }
  return String(text).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

function isRetriableChatError(e) {
  if (!e) return false;
  if (!e.status && /отказался/.test(String(e.message || ''))) return false;
  const st = e.status;
  if (st === 401 || st === 403) return false;
  if (st === 400 && /API key not valid|API_KEY_INVALID|invalid.*key/i.test(errorText(e))) return false;
  return !st || st === 400 || st === 404 || st === 429 || st >= 500;
}

/**
 * Вопрос ИИ. messages: [{ role: 'user'|'assistant', text }] (последний — от пользователя).
 * opts: { instId, withLogs, provider }.
 */
async function chat(messages, opts = {}, deps = defaultDeps) {
  const c = current(opts.provider);
  const hist = normalizeHist(messages);
  const actions = require('./ai-actions');
  let system = SYSTEM + '\n\n' + actions.PROMPT + '\n\n' + actions.instancesContext();
  if (opts.instId) {
    try {
      system += '\n\nКонтекст (выбранная сборка):\n' + instanceContext(opts.instId, { withLogs: !!opts.withLogs });
    } catch {
      /* сборку удалили */
    }
  }
  const primary = await resolveModel(c, deps);
  const fallbacks = c.p.kind === 'gemini' ? GEMINI_FALLBACKS : (c.p.defaultModel ? [c.p.defaultModel] : []);
  const queue = [primary, ...fallbacks.filter((m) => m && m !== primary)];
  let text = '';
  let usedModel = primary;
  let lastErr = null;
  for (const m of queue) {
    try {
      const out = await requestChat(c, m, system, hist, deps);
      if (out) {
        text = out;
        usedModel = m;
        lastErr = null;
        break;
      }
    } catch (e) {
      if (!e.status && /отказался/.test(String(e.message || ''))) throw e;
      if (!isRetriableChatError(e)) throw friendly(e, c);
      lastErr = e;
    }
  }
  if (lastErr) throw friendly(lastErr, c);
  if (!text) throw new Error('ИИ вернул пустой ответ. Попробуйте переформулировать или выбрать другую модель.');
  const parsed = actions.extract(text);
  return { text: parsed.text || (parsed.actions.length ? '' : text), actions: parsed.actions, model: usedModel, provider: c.id };
}

module.exports = { chat, listModels, detectKey, guessProviders, providers, instanceContext, friendly, resolveModel, PROVIDERS, MODEL_RE, SYSTEM };
