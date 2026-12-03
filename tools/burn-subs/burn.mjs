#!/usr/bin/env node
// ----------------------------------------------------------------------
// 444 Кино — хадмалыг видеон дээр "шатааж" MP4 болгох (вэб тоглуулагчтай адил харагдана)
//
//   node tools/burn-subs/burn.mjs --video "C:\Videos\kino.mp4" --series arliin-haan --ep 1
//
// Сонголт:
//   --video   эх видео файл (эсвэл шууд тоглох .mp4/.m3u8 холбоос)
//   --series  киноны холбоосны нэр (444ulaanbaatar.com/drama/<ЭНЭ>)
//   --ep      ангийн дугаар (анхдагч 1)
//   --lang    хадмалын хэл (анхдагч: mn)
//   --from / --to   зөвхөн энэ хэсгийг (ж: --from 17:00 --to 54:00)
//   --out     гаралтын файл (анхдагч: видеоны хажууд "<нэр> - хадмалтай.mp4")
//   --no-mask хуучин хадмалыг нуухгүй
//
// Ажиллах зарчим:
//   • Хадмал + тохиргоо (байрлал, хэмжээ, өнгө, нуух тууз)-г сайтаас татна (нийтийн файлууд).
//   • Хадмалын мөр бүрийг Chrome-оор вэбтэй ЯГ адил CSS-ээр зурж PNG болгоно.
//   • Хуучин хадмалыг нуухдаа тоглуулагчийн яг тэр кодыг (inpaintWhiteText) кадр бүрт ажиллуулна.
//   • ffmpeg бүгдийг нэгтгэж MP4 (H.264 + AAC) гаргана.
// Шаардлага: Node 18+, ffmpeg + ffprobe (PATH-д эсвэл FFMPEG_DIR), Chrome эсвэл Edge.
// ----------------------------------------------------------------------

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const STORAGE = 'https://hibxziknwxkxqmneamvd.supabase.co/storage/v1/object/public/kino';
const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif';

const log = (...a) => console.log('›', ...a);
const die = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

// ---------- Аргумент ----------
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      if (!out.video) out.video = a;
      continue;
    }
    const k = a.slice(2);
    if (k === 'no-mask') out.noMask = true;
    else out[k] = argv[(i += 1)];
  }
  return out;
}

const clock = (s) => {
  if (s == null || s === '') return null;
  const p = String(s).trim().split(':').map(Number);
  if (p.some((n) => !Number.isFinite(n))) return null;
  return p.reduce((acc, n) => acc * 60 + n, 0);
};

// ---------- Хэрэгслүүд ----------
function findTool(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const dirs = [process.env.FFMPEG_DIR, 'D:\\fm\\bin', 'C:\\ffmpeg\\bin', ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean);
  for (const d of dirs) {
    const p = path.join(d, exe);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  return c.find((p) => p && fs.existsSync(p)) || null;
}

// ---------- Сайтын кодыг шууд ашиглана (тоглуулагчтай 100% адил) ----------
async function loadSiteCode() {
  const subs = await import(pathToFileURL(path.join(ROOT, 'src/lib/subtitles.js')).href);
  // drama-subtitles.jsx нь React файл тул зөвхөн хэрэгтэй цэвэр функцуудыг тасдаж авна
  const src = fs.readFileSync(path.join(ROOT, 'src/sections/drama/drama-subtitles.jsx'), 'utf8');
  const parseStart = src.indexOf('const toSec =');
  const parseEnd = src.indexOf('export function useCues');
  const inpStart = src.indexOf('function boxSum(');
  const inpEnd = src.indexOf('function SmartTextBlur(');
  if ([parseStart, parseEnd, inpStart, inpEnd].some((i) => i < 0)) die('Сайтын хадмалын кодыг уншиж чадсангүй.');
  const code = `${src.slice(parseStart, parseEnd)}\n${src.slice(inpStart, inpEnd)}\nexport { boxSum };`; // parseVtt, inpaintWhiteText нь өөрсдөө export хийгдсэн
  const tmp = path.join(os.tmpdir(), `kino-burn-${process.pid}.mjs`);
  fs.writeFileSync(tmp, `class ImageData { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } }\n${code}`);
  const mod = await import(pathToFileURL(tmp).href);
  fs.rmSync(tmp, { force: true });
  return { ...subs, ...mod };
}

async function getText(url) {
  const r = await fetch(url, { cache: 'no-store' });
  return r.ok ? r.text() : null;
}

// ---------- Видеоны мэдээлэл ----------
function probe(ffprobe, input) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,avg_frame_rate:format=duration', '-of', 'json', input], { encoding: 'utf8' });
  if (r.status !== 0) die(`Видеог уншиж чадсангүй:\n${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const s = j.streams?.[0];
  if (!s) die('Видео урсгал олдсонгүй.');
  const fr = (v) => {
    const [a, b] = String(v || '0/1').split('/').map(Number);
    return b ? a / b : a;
  };
  const fps = fr(s.avg_frame_rate) || fr(s.r_frame_rate) || 30;
  const audio = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', input], { encoding: 'utf8' });
  // Эх видеоны бит хурд (гаралтын хэмжээг эхтэй ойролцоо байлгахад)
  const vb = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=bit_rate:format=bit_rate', '-of', 'json', input], { encoding: 'utf8' });
  let vbr = 0;
  try {
    const b = JSON.parse(vb.stdout);
    vbr = Number(b.streams?.[0]?.bit_rate) || Number(b.format?.bit_rate) * 0.9 || 0;
  } catch {
    /* */
  }
  const audioCodec = audio.stdout.trim().split(/\s+/)[0] || '';
  return { W: s.width, H: s.height, fps, fpsStr: s.avg_frame_rate !== '0/0' ? s.avg_frame_rate : s.r_frame_rate, duration: Number(j.format?.duration) || 0, hasAudio: !!audioCodec, audioCodec, videoBitrate: vbr };
}

// Видео картын кодлогчийг шалгана (1 секундын туршилт) → 'nvenc' | 'qsv' | 'cpu'
function pickEncoder(ffmpeg, forced) {
  if (forced && ['nvenc', 'qsv', 'cpu'].includes(forced)) return forced;
  for (const [name, codec] of [
    ['nvenc', 'h264_nvenc'],
    ['qsv', 'h264_qsv'],
  ]) {
    const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=0.5', '-c:v', codec, '-f', 'null', '-'], { encoding: 'utf8', timeout: 20000 });
    if (r.status === 0) return name;
  }
  return 'cpu';
}

// ---------- Chrome (CDP) ----------
async function startChrome(chromePath) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-chrome-'));
  const proc = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i += 1) await new Promise((r) => setTimeout(r, 100));
  if (!fs.existsSync(portFile)) die('Chrome эхэлсэнгүй.');
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  let targets = [];
  for (let i = 0; i < 50 && !targets.some((t) => t.type === 'page'); i += 1) {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json().catch(() => []);
    if (!targets.some((t) => t.type === 'page')) await new Promise((r) => setTimeout(r, 100));
  }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      id += 1;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const close = () => {
    try {
      ws.close();
      proc.kill();
    } catch {
      /* */
    }
    setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500);
  };
  return { send, close };
}

// Вэбийн SubtitleText-тэй адил HTML (pictureWidth = видеоны өргөн)
function subtitlePage(W, H, s, rgba) {
  const fontPx = ((s.size * W) / 390).toFixed(2);
  const pad = s.bgPad ?? 0.45;
  const bg =
    s.bg === 'box'
      ? `background:${rgba(s.bgColor || '#000000', s.bgOpacity ?? 72)};padding:${(pad / 3).toFixed(2)}em ${pad}em;border-radius:0.25em;-webkit-box-decoration-break:clone;box-decoration-break:clone;`
      : s.bg === 'shadow'
        ? 'text-shadow:0 0 0.25em rgba(0,0,0,0.95),0 0.08em 0.15em rgba(0,0,0,0.95),0 0 0.6em rgba(0,0,0,0.7);'
        : '';
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:${W}px;height:${H}px;background:transparent;overflow:hidden;font-family:${FONT};-webkit-font-smoothing:antialiased}
#wrap{position:absolute;left:${s.x}%;top:${s.y}%;transform:translate(-50%,-50%);width:${s.width}%;text-align:center}
#t{color:${s.color};font-weight:${s.bold ? 800 : 500};font-size:${fontPx}px;line-height:1.35;white-space:pre-line;${bg}}
</style></head><body><div id="wrap"><span id="t"></span></div></body></html>`;
}

async function renderCues(chromePath, W, H, style, cues, rgba, dir, only) {
  const chrome = await startChrome(chromePath);
  try {
    await chrome.send('Page.enable');
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await chrome.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    const html = subtitlePage(W, H, style, rgba);
    await chrome.send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(html).toString('base64')}` });
    await new Promise((r) => setTimeout(r, 1500));
    const fontOk = await chrome.send('Runtime.evaluate', {
      expression: "Promise.all([document.fonts.load('500 40px Inter', 'Аа'), document.fonts.load('800 40px Inter', 'Аа')]).then(() => document.fonts.check('500 40px Inter', 'Аа'))",
      awaitPromise: true,
      returnByValue: true,
    });
    if (!fontOk.result?.result?.value) log('Анхаар: Inter фонт ачаалагдсангүй (интернэт?) — системийн фонт ашиглана.');

    const shot = async (file) => {
      const r = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    };
    await chrome.send('Runtime.evaluate', { expression: "document.getElementById('t').style.display='none';1" });
    await shot(path.join(dir, 'blank.png'));

    for (let n = 0; n < only.length; n += 1) {
      const i = only[n];
      await chrome.send('Runtime.evaluate', {
        expression: `(()=>{const t=document.getElementById('t');t.style.display='';t.textContent=${JSON.stringify(cues[i].text)};return 1})()`,
      });
      await shot(path.join(dir, `c${String(i).padStart(5, '0')}.png`));
      if (n % 50 === 0 || n === only.length - 1) process.stdout.write(`\r› Хадмал зурж байна: ${n + 1}/${only.length}   `);
    }
    process.stdout.write('\n');
  } finally {
    chrome.close();
  }
}

// ffconcat жагсаалт: хадмалгүй хэсэгт blank.png
function writeConcat(dir, cues, delay, from, total) {
  const lines = ['ffconcat version 1.0'];
  let t = 0;
  const add = (file, dur) => {
    if (dur <= 0.0005) return;
    lines.push(`file '${file}'`, `duration ${dur.toFixed(3)}`);
    t += dur;
  };
  cues.forEach((c, i) => {
    const s = Math.max(0, c.start + delay - from);
    const e = Math.min(total, c.end + delay - from);
    if (e <= 0 || s >= total || e <= s) return;
    if (s > t) add('blank.png', s - t);
    add(`c${String(i).padStart(5, '0')}.png`, e - Math.max(s, t));
  });
  if (total > t) add('blank.png', total - t);
  lines.push("file 'blank.png'");
  const list = path.join(dir, 'subs.ffconcat');
  fs.writeFileSync(list, `${lines.join('\n')}\n`);
  return list;
}

// ---------- Гол ----------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  // Мөрүүдийг дараалалд хадгална (хурдан бичсэн/буулгасан хариулт ч алдагдахгүй)
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const lines = [];
  const waiters = [];
  let ended = false;
  rl.on('line', (l) => (waiters.length ? waiters.shift()(l) : lines.push(l)));
  rl.on('close', () => {
    ended = true;
    while (waiters.length) waiters.shift()('');
  });
  const ask = async (q, d = '') => {
    process.stdout.write(`${q}${d ? ` [${d}]` : ''}: `);
    const raw = lines.length ? lines.shift() : ended ? '' : await new Promise((r) => waiters.push(r));
    return raw.trim().replace(/^"|"$/g, '') || d;
  };

  console.log('\n444 Кино — хадмалтай видео бэлдэх\n');
  if (!args.video) args.video = await ask('Видео файл (энд чирж оруулаад Enter)');
  if (!args.series) args.series = await ask('Киноны холбоосны нэр (444ulaanbaatar.com/drama/ЭНЭ)');
  if (!args.ep) args.ep = await ask('Анги', '1');
  rl.close();

  const video = String(args.video || '').trim();
  const series = String(args.series || '').trim().replace(/^.*\/drama\//, '').replace(/\/.*$/, '');
  const ep = Number(args.ep || 1);
  const lang = args.lang || 'mn';
  if (!video) die('Видео файл заагаагүй байна.');
  if (!/^https?:/i.test(video) && !fs.existsSync(video)) die(`Файл олдсонгүй: ${video}`);
  if (!/^[a-z0-9-]+$/.test(series)) die('Киноны нэр буруу байна (жишээ: arliin-haan).');

  const ffmpeg = findTool('ffmpeg');
  const ffprobe = findTool('ffprobe');
  if (!ffmpeg || !ffprobe) die('ffmpeg олдсонгүй. https://www.gyan.dev/ffmpeg/builds/ -ээс татаж, FFMPEG_DIR тохируулна уу.');
  const chromePath = findChrome();
  if (!chromePath) die('Chrome эсвэл Edge олдсонгүй.');

  const site = await loadSiteCode();

  // Тохиргоо + хадмал
  log('Сайтаас тохиргоо, хадмал татаж байна…');
  const styleRaw = await getText(`${STORAGE}/subtitles/${series}/style.json`);
  const style = site.normalizeSubtitleStyle(styleRaw ? JSON.parse(styleRaw) : {});
  const vtt = await getText(`${STORAGE}/${site.subtitlePath(series, ep, lang)}?t=${Date.now()}`);
  if (!vtt) die(`Энэ ангид (${series} · ${ep}-р анги · ${lang}) хадмал олдсонгүй.`);
  const cues = site.parseVtt(vtt);
  if (!cues.length) die('Хадмалын файл хоосон байна.');
  log(`${cues.length} мөр хадмал, тохиргоо: ${styleRaw ? 'кинонд тохируулсан' : 'анхдагч'}`);

  const info = probe(ffprobe, video);
  const from = clock(args.from) ?? 0;
  const to = clock(args.to) ?? info.duration;
  const total = Math.max(0, to - from);
  if (!total) die('Хугацаа буруу байна (--from / --to).');
  log(`Видео ${info.W}×${info.H}, ${info.fps.toFixed(2)} fps, ${(total / 60).toFixed(1)} мин`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kino-burn-'));
  const out =
    args.out ||
    (/^https?:/i.test(video)
      ? path.join(process.cwd(), `${series}-${ep} - хадмалтай.mp4`)
      : path.join(path.dirname(video), `${path.parse(video).name} - хадмалтай.mp4`));

  // 1) Хадмалын зургууд
  // Зөвхөн сонгосон хугацаанд гарах мөрүүдийг зурна
  const dly = Number(style.delay) || 0;
  const only = cues.map((c, i) => i).filter((i) => cues[i].end + dly - from > 0 && cues[i].start + dly - from < total);
  await renderCues(chromePath, info.W, info.H, style, cues, site.rgba, work, only);
  const list = writeConcat(work, cues, dly, from, total);

  // 2) Хуучин хадмал нуух тууз (тоглуулагчийн кодоор)
  const m = style.mask;
  const useMask = m.on && !args.noMask;
  const bw = Math.round((info.W * m.w) / 100 / 2) * 2;
  const bh = Math.round((info.H * m.h) / 100 / 2) * 2;
  const bx = Math.round((info.W - bw) / 2);
  const by = Math.max(0, Math.min(info.H - bh, Math.round((info.H * m.y) / 100 - bh / 2)));
  // Тоглуулагч ≈320px өргөнд боловсруулдаг — яг адил хэмжээнд
  const pw = Math.max(64, Math.round((320 * m.w) / 100));
  const ph = Math.max(8, Math.round((pw * bh) / bw));

  const delay = Number(style.delay) || 0;
  const smart = m.mode === 'smart';
  const timing = smart ? 'subs' : m.timing;
  const useMargins = smart || m.timing === 'subs';
  const before = useMargins ? m.padBefore : 0;
  const after = useMargins ? m.padAfter : 0;
  const maskOn = (t) => {
    if (timing === 'always') return true;
    const tt = t - delay;
    return cues.some((c) => tt >= c.start - before && tt <= c.end + after);
  };

  const fpsArg = info.fpsStr && info.fpsStr !== '0/0' ? info.fpsStr : String(info.fps);
  const seek = from > 0 ? ['-ss', String(from)] : [];
  const dur = ['-t', String(total)];

  // ffmpeg #2: эх видео + тууз (pipe) + хадмал → MP4
  const encArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-stats', ...seek, ...dur, '-i', video];
  let filter;
  let maskInput = -1;
  if (useMask) {
    encArgs.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${pw}x${ph}`, '-framerate', fpsArg, '-i', 'pipe:0');
    maskInput = 1;
  }
  encArgs.push('-f', 'concat', '-safe', '0', '-i', list);
  const subInput = useMask ? 2 : 1;
  const k = info.W / 390; // вэб: blur(0.6px) ~ дэлгэцийн px
  if (useMask) {
    filter =
      // бүдгэрүүлэлтийг жижиг зураг дээр хийнэ (адил үр дүн, хамаагүй хурдан)
      `[${maskInput}:v]gblur=sigma=${Math.max(0.3, (0.6 * k * pw) / bw).toFixed(2)},scale=${bw}:${bh}:flags=bicubic[m];` +
      `[0:v][m]overlay=${bx}:${by}:format=auto:eof_action=pass[v1];` +
      `[v1][${subInput}:v]overlay=0:0:format=auto:eof_action=pass,format=yuv420p[v]`;
  } else {
    filter = `[0:v][${subInput}:v]overlay=0:0:format=auto:eof_action=pass,format=yuv420p[v]`;
  }
  encArgs.push('-filter_complex', filter, '-map', '[v]');
  // Дуу: MP4-д тохирох бол шууд хуулна (чанар алдагдахгүй, хурдан)
  if (info.hasAudio) {
    const copyOk = ['aac', 'mp3', 'ac3', 'eac3', 'alac'].includes(info.audioCodec);
    encArgs.push('-map', '0:a:0', ...(copyOk ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']));
  }
  // Зураг: эх видеоноос томгүй байхаар — CRF 23 + эх бит хурдаар дээд хязгаар
  const crf = String(args.crf || 23);
  const cap = info.videoBitrate > 0 ? ['-maxrate', String(Math.round(info.videoBitrate)), '-bufsize', String(Math.round(info.videoBitrate * 2))] : [];
  // Хурд: видео карт (NVIDIA / Intel) байвал түүгээр — 3–10 дахин хурдан
  const encoder = pickEncoder(ffmpeg, args.encoder);
  const vEnc = {
    nvenc: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', crf, '-b:v', '0'],
    qsv: ['-c:v', 'h264_qsv', '-preset', 'faster', '-global_quality', crf],
    cpu: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf],
  }[encoder];
  encArgs.push(...vEnc, ...cap, '-profile:v', 'high', '-movflags', '+faststart', out);

  log(`Видео үүсгэж байна… (${encoder === 'nvenc' ? 'NVIDIA видео карт' : encoder === 'qsv' ? 'Intel видео карт' : 'процессор'}) — урт кинонд хэдэн минут болно`);
  const enc = spawn(ffmpeg, encArgs, { stdio: [useMask ? 'pipe' : 'ignore', 'inherit', 'inherit'] });
  const encDone = new Promise((resolve) => enc.on('close', resolve));

  if (useMask) {
    // ffmpeg #1: туузны хэсгийг тоглуулагчийн хэмжээнд (pw×ph) RGBA болгож уншина
    const dec = spawn(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', ...seek, ...dur, '-i', video, '-vf', `crop=${bw}:${bh}:${bx}:${by},scale=${pw}:${ph}:flags=area,fps=${fpsArg}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
    const frameSize = pw * ph * 4;
    const empty = Buffer.alloc(frameSize);
    const memory = { seen: new Float32Array(pw * ph).fill(-1e9), now: 0 };
    const fps = info.fps || 30;
    let frame = 0;
    let pend = Buffer.alloc(0);

    // Тууз горим: бүдгэрүүлсэн + өнгө + дээд/доод ирмэг зөөлөн
    const bandFrame = (data) => {
      const N = pw * ph;
      // вэб: backdrop blur = m.blur × (зурагны өргөн / 390); энд зурагны өргөн = pw × 100 / m.w
      const r = Math.max(1, Math.round((m.blur || 0) * ((pw * 100) / m.w / 390) * 1.2));
      const ch = [0, 1, 2].map((c) => {
        const a = new Float32Array(N);
        for (let i = 0; i < N; i += 1) a[i] = data[i * 4 + c];
        const t1 = new Float32Array(N);
        const t2 = new Float32Array(N);
        site.boxSum(a, t1, pw, ph, r, true);
        site.boxSum(t1, t2, pw, ph, r, false);
        return t2;
      });
      const ones = new Float32Array(N).fill(1);
      const n1 = new Float32Array(N);
      const n2 = new Float32Array(N);
      site.boxSum(ones, n1, pw, ph, r, true);
      site.boxSum(n1, n2, pw, ph, r, false);
      const hex = m.color.replace('#', '');
      const col = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const op = (m.opacity ?? 85) / 100;
      const outb = Buffer.alloc(frameSize);
      for (let y = 0; y < ph; y += 1) {
        const fy = y / (ph - 1);
        const feather = fy < 0.18 ? fy / 0.18 : fy > 0.82 ? (1 - fy) / 0.18 : 1;
        for (let x = 0; x < pw; x += 1) {
          const i = y * pw + x;
          for (let c = 0; c < 3; c += 1) outb[i * 4 + c] = (ch[c][i] / n2[i]) * (1 - op) + col[c] * op;
          outb[i * 4 + 3] = Math.round(255 * feather);
        }
      }
      return outb;
    };

    const writeFrame = (buf) =>
      new Promise((resolve) => {
        if (!enc.stdin.write(buf)) enc.stdin.once('drain', resolve);
        else resolve();
      });

    for await (const chunk of dec.stdout) {
      pend = pend.length ? Buffer.concat([pend, chunk]) : chunk;
      while (pend.length >= frameSize) {
        const data = pend.subarray(0, frameSize);
        pend = pend.subarray(frameSize);
        const t = from + frame / fps;
        let outFrame = empty;
        if (maskOn(t)) {
          if (smart) {
            memory.now = t * 1000;
            const img = site.inpaintWhiteText(new Uint8ClampedArray(data), pw, ph, {
              threshold: m.threshold,
              strength: m.strength,
              expand: m.expand,
              textColor: m.textColor,
              outline: m.outline,
              memory,
            });
            outFrame = Buffer.from(img.data.buffer);
          } else {
            outFrame = bandFrame(data);
          }
        } else if (smart) {
          memory.seen.fill(-1e9);
        }
        await writeFrame(outFrame);
        frame += 1;
      }
    }
    enc.stdin.end();
  }

  const code = await encDone;
  fs.rmSync(work, { recursive: true, force: true });
  if (code !== 0) die('ffmpeg алдаа гарлаа (дээрх мэдээллийг харна уу).');
  console.log(`\n✔ Бэлэн: ${out}\n`);
}

main().catch((err) => die(err.stack || err.message));
