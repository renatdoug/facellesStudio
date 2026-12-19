// Renderiza UMA cena 3D do Faceless Studio: node render.mjs <job.json> <saida.mp4>
// O job vem de studio/scene3d.py (estado da cena, marcos de tempo, palavras da fala, resolução e nº de quadros).
// Abre o cenário num Chrome/Edge sem janela, desenha quadro a quadro (tempo de vídeo, não tempo real) e manda os
// quadros JPEG para o FFmpeg. O MP4 sai mudo e com exatamente `frames` quadros.
//
// Códigos de saída (o Python decide se vale tentar de novo por software):
//   0 ok | 1 falha geral (navegador caiu, quadro travou, FFmpeg falhou) | 2 uso errado | 3 sem Chrome/Edge
//   4 WebGL não abriu | 5 Node antigo
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const NODE_MIN = [22, 12]; // exigência do puppeteer-core 26
{
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < NODE_MIN[0] || (maj === NODE_MIN[0] && min < NODE_MIN[1])) {
    console.error(`Node.js ${process.versions.node} é antigo para as cenas 3D: instale o ${NODE_MIN.join('.')} ou mais novo (LTS em https://nodejs.org).`);
    process.exit(5);
  }
}
const { default: puppeteer } = await import('puppeteer-core'); // depois da checagem: Node antigo nem chega a carregar

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [jobPath, outPath] = process.argv.slice(2);
if (!jobPath || !outPath) { console.error('uso: node render.mjs <job.json> <saida.mp4>'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobPath, 'utf-8'));
const FRAME_TIMEOUT_MS = Number(process.env.FACELESS_3D_FRAME_TIMEOUT_MS || 60000); // um quadro travado = falha
const tmp = outPath.replace(/\.mp4$/i, '') + '.part.mp4';

function findBrowser() {
  const env = process.env.FACELESS_CHROME;
  if (env && fs.existsSync(env)) return env;
  const c = [];
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)) {
      c.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      c.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    c.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return c.find(p => fs.existsSync(p));
}

// ---------- limpeza: em qualquer saída, fecha navegador, FFmpeg e servidor e apaga o arquivo parcial ----------
let browser = null, ff = null, server = null, done = false;
const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
async function cleanup() {
  try { ff?.stdin?.destroy(); } catch {}
  try { if (ff && ff.exitCode === null) ff.kill('SIGKILL'); } catch {}
  if (browser) {
    const proc = browser.process();
    try { await withTimeout(browser.close(), 5000, 'close'); } catch {}
    try { if (proc && proc.exitCode === null) proc.kill('SIGKILL'); } catch {}
  }
  try { server?.close(); } catch {}
  try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
}
async function fail(msg, code = 1) {
  if (done) return; done = true;
  console.error(msg);
  await cleanup();
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => fail(`Cena 3D interrompida (${sig}).`));
process.on('unhandledRejection', e => fail('Falha na cena 3D: ' + (e?.message || e)));

// ---------- servidor local só para esta pasta (o navegador não carrega módulos de file://) ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/fonte') {
    if (job.fonte && fs.existsSync(job.fonte)) { res.writeHead(200, { 'Content-Type': 'font/ttf' }); fs.createReadStream(job.fonte).pipe(res); }
    else { res.writeHead(404); res.end(); }
    return;
  }
  const file = path.normalize(path.join(HERE, url === '/' ? 'index.html' : url));
  if (!file.startsWith(HERE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const exe = findBrowser();
if (!exe) await fail('Nenhum Chrome ou Edge encontrado. Instale o Google Chrome ou defina FACELESS_CHROME com o caminho do executável.', 3);
// Linux sem placa de vídeo (servidores, testes): WebGL por software. No Windows/Mac usa a placa de vídeo, a não ser que
// FACELESS_3D_CPU=1 (o Python liga isso sozinho numa 2ª tentativa, se a placa falhar).
const cpu = process.env.FACELESS_3D_CPU === '1' || process.platform === 'linux';
const args = ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', `--window-size=${job.w},${job.h}`];
if (cpu) args.push('--use-angle=swiftshader');
if (process.platform === 'linux' && os.userInfo().uid === 0) args.push('--no-sandbox');

try {
  browser = await withTimeout(puppeteer.launch({ executablePath: exe, headless: true, args, protocolTimeout: FRAME_TIMEOUT_MS * 2 }),
    60000, 'o navegador não abriu em 60 s');
  browser.on('disconnected', () => fail('O navegador fechou no meio da cena 3D (falta de memória ou driver de vídeo?).'));
  const page = await browser.newPage();
  const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  await page.setViewport({ width: job.w, height: job.h });
  await page.goto(`http://127.0.0.1:${port}/index.html`, { timeout: 30000 });
  await page.waitForFunction('window.pronto === true', { timeout: 30000 });
  try {
    await withTimeout(page.evaluate(j => window.preparar(j), job), 60000, 'o cenário não carregou em 60 s');
  } catch (e) {
    const msg = String(e?.message || e);
    if (/webgl|context/i.test(msg)) await fail('O WebGL não abriu neste navegador/placa de vídeo: ' + msg, 4);
    throw e;
  }
  if (erros.length) await fail('Erro no cenário 3D: ' + erros.join(' | '));

  ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(job.fps), '-c:v', 'mjpeg', '-i', '-',
    '-frames:v', String(job.frames), '-c:v', 'libx264', '-preset', job.preset || 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-r', String(job.fps), '-an', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  ff.on('error', e => fail(e.code === 'ENOENT' ? 'FFmpeg não encontrado no PATH.' : 'FFmpeg falhou: ' + e.message));
  ff.stdin.on('error', e => fail('FFmpeg parou de receber os quadros: ' + e.message));
  const ffClosed = new Promise(r => ff.on('close', r));
  const t0 = Date.now();
  for (let i = 0; i < job.frames; i++) {
    if (done) break;
    const data = await withTimeout(page.evaluate(t => window.renderAt(t), i / job.fps), FRAME_TIMEOUT_MS,
      `o quadro ${i + 1} travou (mais de ${FRAME_TIMEOUT_MS / 1000} s)`);
    if (erros.length) await fail('Erro no cenário 3D: ' + erros.join(' | '));
    if (!ff.stdin.write(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))) {
      await withTimeout(new Promise(r => ff.stdin.once('drain', r)), FRAME_TIMEOUT_MS, 'o FFmpeg parou de aceitar quadros');
    }
    if (i && i % (job.fps * 2) === 0) console.log(`  cena 3D: ${i}/${job.frames} quadros`);
  }
  ff.stdin.end();
  const code = await withTimeout(ffClosed, 120000, 'o FFmpeg não terminou em 2 min');
  if (code !== 0) await fail(`FFmpeg falhou ao montar a cena 3D (código ${code}).`);
  fs.renameSync(tmp, outPath);
  console.log(`  cena 3D pronta: ${job.frames} quadros em ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  done = true;
  browser.removeAllListeners('disconnected');
  await cleanup();
  process.exit(0);
} catch (e) {
  await fail('Falha na cena 3D: ' + (e && e.message ? e.message : e));
}
