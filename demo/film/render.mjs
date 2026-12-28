// Render the films headlessly.
//   node demo/film/render.mjs stills <film> --at 1,2.5 [--out dir] [--width 1920] [--samples n]   a few frames as JPEG
//   node demo/film/render.mjs frames [film ...] [--jobs 4] [--work dir]                            all frames, resumable
//   node demo/film/render.mjs encode [film ...] [--work dir] [--out dir]                           AV1, H.264 and poster
// Needs playwright-core (NODE_TOOLS: a folder that has it), a Chromium build (CHROMIUM) and ffmpeg with libsvtav1 and libx264 (FFMPEG).
// Without a GPU, Chromium draws with SwiftShader, which starts a thread per CPU and mostly waits for them: one thread per browser (it asks
// sysconf for the number of CPUs) and one browser (--jobs) per free core is about three times as fast. All films then take an hour on 8 cores.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..'), argv = process.argv.slice(2), opt = {}, words = [];
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) opt[argv[i].slice(2)] = argv[++i]; else words.push(argv[i]);
const [mode, ...picked] = words, work = opt.work || path.join(os.tmpdir(), 'mrta-film'), width = +(opt.width || 1920), samples = +opt.samples || undefined;
// film: moment of the poster (s); `loop`: seconds of the end dissolved into the beginning
const FILMS = { hero: { loop: 1 }, team: { poster: 9.6 }, knot: { poster: 8 }, others: { poster: 16.5 }, order: { poster: 8.4 }, slot: { poster: 12.3 },
  search: { poster: 14.3 }, race25: { poster: 27.6 }, race150: { poster: 21.6 }, results: { poster: 9.7 } };
const films = picked.length ? picked : Object.keys(FILMS), frame = (f, i) => path.join(work, f, `${String(i).padStart(5, '0')}.jpg`);

function serve() {
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
  const s = http.createServer((q, a) => {
    const f = path.join(root, path.normalize(decodeURI(q.url.split('?')[0])));
    if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) { a.writeHead(404); return a.end(); }
    a.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(a);
  });
  return new Promise(r => s.listen(0, '127.0.0.1', () => r(s)));
}

async function studio(run) {
  const { chromium } = createRequire(process.env.NODE_TOOLS || import.meta.url)('playwright-core'), server = await serve();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const open = async film => {
    const page = await browser.newPage();
    page.on('pageerror', e => { console.error(film, e.message); process.exitCode = 1; });
    page.on('console', m => { if (m.type() === 'error' || /THREE|shader/i.test(m.text())) console.error(film, m.text().slice(0, 900)); });
    await page.goto(`http://127.0.0.1:${server.address().port}/film/film.html`);
    await page.waitForFunction('window.ready', null, { timeout: 60000 });
    const n = await page.evaluate(([f, o]) => window.film.init(f, o), [film, { width, samples }]);
    return { n, page, grab: async i => Buffer.from((await page.evaluate(k => window.film.frame(k), i)).split(',')[1], 'base64') };
  };
  try { await run(open); } finally { await browser.close(); server.close(); }
}

if (mode === 'stills') await studio(async open => {
  const { grab } = await open(films[0]), dir = opt.out || '.';
  fs.mkdirSync(dir, { recursive: true });
  for (const t of opt.at.split(',')) fs.writeFileSync(path.join(dir, `${films[0]}-${(+t).toFixed(1).padStart(4, '0')}.jpg`), await grab(Math.round(t * 30)));
});

if (mode === 'frames') { // every worker has its own browser and takes runs of missing frames from one list
  const todo = [], lens = {};
  await studio(async open => { for (const f of films) {
    fs.mkdirSync(path.join(work, f), { recursive: true });
    const p = await open(f); lens[f] = p.n; await p.page.close();
    fs.writeFileSync(path.join(work, f, 'length'), String(p.n));
    for (let a = 0; a < p.n; a += 90) todo.push([f, a, Math.min(a + 90, p.n)]);
  } });
  const t0 = Date.now(), total = films.reduce((s, f) => s + lens[f], 0);
  let done = 0, drawn = 0;
  await Promise.all(Array.from({ length: +(opt.jobs || 4) }, () => studio(async open => {
    let film, p;
    for (let run; (run = todo.shift());) {
      const [f, a, b] = run, miss = []; for (let i = a; i < b; i++) if (!fs.existsSync(frame(f, i))) miss.push(i);
      done += b - a - miss.length;
      if (!miss.length) continue;
      if (film !== f) { await p?.page.close(); p = await open(film = f); }
      for (const i of miss) { const jpg = await p.grab(i); fs.writeFileSync(frame(f, i) + '.part', jpg); fs.renameSync(frame(f, i) + '.part', frame(f, i)); done++; drawn++; }
      console.log(`${f} ${b}  ${done}/${total}  ${((Date.now() - t0) / 1000 / drawn).toFixed(2)} s/frame`);
    }
  })));
}

if (mode === 'encode') for (const f of films) {
  const dir = opt.out || path.join(root, 'site/video'), n = +fs.readFileSync(path.join(work, f, 'length'), 'utf8'), { poster = 0, loop = 0 } = FILMS[f] || {};
  for (let i = 0; i < n; i++) if (!fs.existsSync(frame(f, i))) throw new Error(`${f}: frame ${i} is missing`);
  fs.mkdirSync(dir, { recursive: true });
  const seq = (from, count) => ['-framerate', '30', '-start_number', String(from), '-t', String(count / 30), '-i', path.join(work, f, '%05d.jpg')], L = loop * 30;
  const ff = a => { const r = spawnSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, SVT_LOG: '1' } }); if (r.status) throw new Error(`ffmpeg failed on ${f}`); };
  const film = (name, pixels, codec) => {
    const tag = `scale=out_color_matrix=bt709:out_range=tv,format=${pixels},setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709`, out = path.join(dir, name);
    ff([...(loop ? [...seq(L, n - L), ...seq(0, L), '-filter_complex', `[0][1]xfade=transition=fade:duration=${loop}:offset=${(n - 2 * L) / 30},${tag}`] : [...seq(0, n), '-vf', tag]),
      ...codec, '-movflags', '+faststart', out]);
    return `${name} ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`;
  };
  console.log(film(`${f}.av1.mp4`, 'yuv420p10le', ['-c:v', 'libsvtav1', '-preset', '4', '-crf', opt.av1 || '37', '-g', '150', '-svtav1-params', `tune=0:lp=${opt.threads || 4}`]));
  console.log(film(`${f}.mp4`, 'yuv420p', ['-c:v', 'libx264', '-preset', 'slow', '-threads', opt.threads || '4', '-crf', opt.h264 || '26', '-maxrate', '6M', '-bufsize', '12M', '-profile:v', 'high', '-level', '4.1', '-g', '60', '-aq-mode', '3']));
  ff(['-i', frame(f, loop ? L : Math.round(poster * 30)), '-vf', 'scale=1280:-2:flags=lanczos', '-q:v', '4', path.join(dir, `${f}.jpg`)]);
}
