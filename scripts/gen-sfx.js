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
