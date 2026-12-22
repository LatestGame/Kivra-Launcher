'use strict';
// Генерирует звуки интерфейса через ElevenLabs Sound Effects API и кладёт их в src/renderer/sfx/.
// Запуск (PowerShell):  $env:ELEVENLABS_API_KEY="..."; npm run sfx
// Ключ не сохраняется в проекте. Уже сгенерированные файлы пропускаются; --force перегенерирует все,
// --only=click,launch — только указанные.
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'src', 'renderer', 'sfx');
// Ключ: из переменной окружения или из .env проекта (его создаёт `npx @elevenlabs/cli onboard init`).
function keyFromEnvFile() {
  try {
    const m = /^\s*ELEVENLABS_API_KEY\s*=\s*["']?([^"'\r\n]+)/m.exec(fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}
const KEY = process.env.ELEVENLABS_API_KEY || keyFromEnvFile();

// Звуки сухие и короткие: «блочный», деревянно-каменный характер вместо стандартных UI-бипов.
const SOUNDS = {
  click: { d: 0.5, text: 'Exactly one single short dry tap of a small wooden block on stone, one hit only, crisp UI click, no reverb, no music' },
  hover: { d: 0.5, text: 'Extremely soft, very short airy tick, like a fingertip brushing paper, subtle UI hover, no reverb' },
  toggle: { d: 0.5, text: 'Small mechanical lever switch flipping, short tight click-clack, dry, no reverb' },
  open: { d: 0.6, text: 'Quick soft whoosh of a heavy wooden chest lid opening, short, close-miked, no music' },
  close: { d: 0.5, text: 'Short soft thud of a wooden lid gently closing, muffled, dry' },
  palette: { d: 0.6, text: 'Short magical shimmer with a soft paper flip, quick and subtle, interface menu appearing' },
  launch: { d: 2.0, text: 'Deep stone portal igniting: low rumble rising into a bright crystalline shimmer, game launch, cinematic but short' },
  success: { d: 1.0, text: 'Two bright clean xylophone notes ascending, cheerful achievement chime, short, dry' },
  error: { d: 0.7, text: 'Short muted low wooden knock twice, gentle error buzz, not harsh' },
  notify: { d: 1.0, text: 'Soft glassy bell ding, single note with short tail, friendly notification' },
  scroll: { d: 0.5, text: 'One single tiny dry plastic ratchet tick, extremely short and quiet, scroll wheel notch, no reverb' },
  install: { d: 0.8, text: 'Small heavy wooden block dropping and snapping firmly into its slot, one satisfying thunk with a tiny bright tick at the end, dry, no music' },
  remove: { d: 0.7, text: 'Small stone block crumbling into a few pebbles, short crunchy break, dry, close-miked, no music' },
  create: { d: 1.1, text: 'Three wooden blocks stacked quickly one after another, each knock higher in pitch, finishing with a soft warm marimba note, dry' },
  message: { d: 0.6, text: 'Two quick soft wooden marimba taps rising in pitch, friendly chat message, short, dry' },
  crash: { d: 1.0, text: 'A small tower of stone blocks collapsing with one low dull thud, short, not scary, dry, no music' },
  backup: { d: 0.9, text: 'Thick paper sheet sliding into a wooden drawer that closes with a soft click, short, dry' },
  restore: { d: 1.1, text: 'Short reversed sand swirl rising and resolving into one soft warm kalimba note, dry' },
  ready: { d: 1.4, text: 'Heavy stone door locking open with a deep thump, then one bright clean bell note, triumphant but short, no music' },
  mute: { d: 0.5, text: 'Exactly one short low muffled wooden click going down in pitch, microphone switched off, dry, no reverb, no music' },
  unmute: { d: 0.5, text: 'Exactly one short bright wooden click going up in pitch, microphone switched on, dry, no reverb, no music' },
  deafen: { d: 0.6, text: 'Short soft padded cover closing over the ears, muffled downward thump, dry, no music' },
  undeafen: { d: 0.6, text: 'Short soft padded cover lifting off, airy upward pop, dry, no music' },
  join: { d: 0.9, text: 'Two warm wooden marimba notes rising, friendly voice call connected, short, dry' },
  leave: { d: 0.9, text: 'Two warm wooden marimba notes falling, voice call ended, short, dry' },
  ring: { d: 2.0, text: 'Friendly incoming call ringtone, bouncy wooden marimba and kalimba melody of six notes, clean, no drums, ends in silence' },
  dial: { d: 1.5, text: 'One soft calm outgoing call tone, gentle low kalimba note played twice, then silence, clean' },
  shareon: { d: 0.8, text: 'Quick bright rising wooden sweep ending with a soft click, screen sharing started, dry, no music' },
  shareoff: { d: 0.7, text: 'Quick falling wooden sweep ending with a soft low click, screen sharing stopped, dry, no music' },
  sent: { d: 0.5, text: 'Exactly one tiny soft wooden pop with light air swish, chat message sent, very short, dry' },
};

async function gen(name, { d, text }) {
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, duration_seconds: d, prompt_influence: 0.6, model_id: 'eleven_text_to_sound_v3' }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText} ${body.slice(0, 300)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(path.join(OUT, name + '.mp3'), buf);
  return buf.length;
}

(async () => {
  if (!KEY) {
    console.error('Нет ключа: задайте переменную окружения ELEVENLABS_API_KEY.');
    process.exit(1);
  }
  if (!/^[\x21-\x7e]+$/.test(KEY)) {
    console.error('Ключ ELEVENLABS_API_KEY выглядит неверно: в нём русские буквы или пробелы. Вставьте настоящий ключ со страницы elevenlabs.io → Profile → API Keys (начинается с sk_).');
    process.exit(1);
  }
  const force = process.argv.includes('--force');
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()) : null;
  fs.mkdirSync(OUT, { recursive: true });
  let failed = 0;
  for (const [name, spec] of Object.entries(SOUNDS)) {
    if (only && !only.includes(name)) continue;
    const file = path.join(OUT, name + '.mp3');
    if (!force && !only && fs.existsSync(file)) { console.log(`= ${name} (уже есть)`); continue; }
    try {
      const size = await gen(name, spec);
      console.log(`✓ ${name} — ${(size / 1024).toFixed(1)} КБ`);
    } catch (e) {
      failed++;
      console.error(`✗ ${name}: ${e.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
})();
