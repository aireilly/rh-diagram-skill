#!/usr/bin/env node
// Live preview: node scripts/serve.mjs <diagram.json> [-o <out-base>] [--port N] [--no-open]
//
// Renders the diagram, serves a preview page on 127.0.0.1, opens it with xdg-open
// (open on macOS), then re-renders on every save of the JSON and pushes the new
// image to the page. PNG/SVG/editor JSON are written to disk on each good render.
// Running it again for the same file just reopens the page of the server already running.
import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync, watch, watchFile, rmSync, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname, basename, join } from 'node:path';
import { spawn } from 'node:child_process';
import { buildDiagram, outputPaths, editorUrl } from './lib/build.mjs';
import { formatLint } from './lib/lint.mjs';
import { ASSETS, ROOT } from './lib/assets.mjs';

const args = process.argv.slice(2);
let input, outBase, port = Number(process.env.RH_DIAGRAM_PORT) || 4317, open = !process.env.RH_DIAGRAM_NO_OPEN;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o' || a === '--out') outBase = args[++i];
  else if (a === '--port') port = Number(args[++i]);
  else if (a === '--no-open') open = false;
  else if (a.startsWith('-')) die(`unknown flag ${a}`);
  else input = resolve(a);
}
if (!input) die('usage: node scripts/serve.mjs <diagram.json> [-o <out-base>] [--port N] [--no-open]');

const paths = outputPaths(input, outBase);
const lockFile = `${paths.base}.preview.json`;

// Reuse a server that is already previewing this file.
if (existsSync(lockFile)) {
  try {
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
    const res = await fetch(`${lock.url}/state.json`, { signal: AbortSignal.timeout(800) });
    if (res.ok && (await res.json()).input === input) {
      console.log(`preview already running: ${lock.url} (pid ${lock.pid})`);
      if (open) openBrowser(lock.url);
      process.exit(0);
    }
  } catch { /* stale lock */ }
}

if (!existsSync(input)) {
  mkdirSync(dirname(input), { recursive: true });
  writeFileSync(input, JSON.stringify(STARTER(), null, 2) + '\n');
  console.log(`created starter ${input}`);
}

// ---------- build state ----------
let version = 0;
let state = null;          // last build result summary
let lastGood = null;       // { png, svg, project }
const clients = new Set();

function rebuild(reason) {
  const r = buildDiagram(input, { outBase });
  let meta = {};
  try { const raw = JSON.parse(readFileSync(input, 'utf8')); meta = { title: raw.title ?? '', legend: Array.isArray(raw.legend) ? raw.legend : [] }; } catch { /* reported by lint */ }
  version += 1;
  if (r.ok) lastGood = { png: r.png, svg: r.svg, project: r.project, version };
  state = {
    input, stamp: builtStamp, version, ok: r.ok, ms: r.ms, at: new Date().toISOString(), reason,
    report: r.report, ...meta,
    imageVersion: lastGood?.version ?? 0,
    files: r.ok ? r.files : (lastGood ? paths : null),
  };
  const errs = r.report.issues.filter((i) => i.level === 'error').length;
  const warns = r.report.issues.length - errs;
  console.log(`[${new Date().toLocaleTimeString()}] v${version} ${r.ok ? `rendered in ${r.ms} ms` : 'NOT rendered'} · ${errs} error(s), ${warns} warning(s)`);
  if (r.report.issues.length) console.log(formatLint(r.report).split('\n').slice(1).join('\n'));
  const msg = `data: ${JSON.stringify(state)}\n\n`;
  for (const c of clients) c.write(msg);
}

let timer;
let builtStamp = '';
const stamp = () => { try { const s = statSync(input); return `${s.mtimeMs}:${s.size}`; } catch { return ''; } };
// Both watchers can fire for one save; only rebuild when the file actually changed.
const schedule = (why) => {
  clearTimeout(timer);
  timer = setTimeout(() => { const st = stamp(); if (st && st !== builtStamp) { builtStamp = st; rebuild(why); } }, 80);
};
// Watch the directory (survives editors that save by rename) plus a polling fallback.
try {
  watch(dirname(input), (_e, name) => { if (name === basename(input)) schedule('save'); });
} catch { /* fall back to polling only */ }
watchFile(input, { interval: 400 }, (cur, prev) => { if (cur.mtimeMs !== prev.mtimeMs) schedule('save'); });

builtStamp = stamp();
rebuild('start');

// ---------- http ----------
const FONTS = { 'RedHatText-Regular.ttf': 1, 'RedHatText-Medium.ttf': 1, 'RedHatText-Bold.ttf': 1, 'RedHatMono-Regular.ttf': 1 };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const send = (code, type, body, extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };

  if (p === '/') return send(200, 'text/html; charset=utf-8', PAGE);
  if (p === '/state.json') return send(200, 'application/json', JSON.stringify(state));
  if (p === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(state)}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return;
  }
  const dl = url.searchParams.has('download');
  const disp = (ext) => (dl ? { 'content-disposition': `attachment; filename="${basename(paths.base)}${ext}"` } : {});
  if (p === '/diagram.png') return lastGood ? send(200, 'image/png', lastGood.png, disp('.png')) : send(404, 'text/plain', 'no render yet');
  if (p === '/diagram.svg') return lastGood ? send(200, 'image/svg+xml', lastGood.svg, disp('.svg')) : send(404, 'text/plain', 'no render yet');
  if (p === '/diagram.editor.json') return lastGood ? send(200, 'application/json', JSON.stringify(lastGood.project, null, 2), disp('.editor.json')) : send(404, 'text/plain', 'no render yet');
  if (p === '/editor') return lastGood ? send(302, 'text/plain', '', { location: editorUrl(lastGood.project) }) : send(404, 'text/plain', 'no render yet');
  if (p.startsWith('/fonts/') && FONTS[basename(p)]) return send(200, 'font/ttf', readFileSync(join(ASSETS, 'fonts', basename(p))), { 'cache-control': 'max-age=86400' });
  if (p === '/favicon.svg') return send(200, 'image/svg+xml', FAVICON);
  send(404, 'text/plain', 'not found');
});

listen(port);

function listen(p, tries = 0) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries < 30) listen(p + 1, tries + 1);
    else die(`cannot listen: ${e.message}`);
  });
  server.listen(p, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${p}`;
    writeFileSync(lockFile, JSON.stringify({ url, pid: process.pid, input }) + '\n');
    console.log(`preview: ${url}\nwatching ${input}\nwriting ${paths.png}`);
    if (open) openBrowser(url);
  });
}

function shutdown() { try { rmSync(lockFile); } catch { /* gone */ } process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const argv = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, argv, { stdio: 'ignore', detached: true });
    child.on('error', () => console.log(`could not run ${cmd}; open ${url} yourself`));
    child.unref();
  } catch {
    console.log(`open ${url} in a browser`);
  }
}

function die(msg) { console.error(msg); process.exit(2); }

function STARTER() {
  return {
    title: 'New diagram',
    canvasHeight: 300,
    elements: [
      { id: 'client', type: 'icon', iconId: 'physical-client', x: 60, y: 110, text: 'Client' },
      { id: 'svc', type: 'rect', variant: 'filled', x: 300, y: 105, width: 180, height: 70, text: 'Service', textPosition: 'center' },
      { id: 'db', type: 'icon', iconId: 'physical-storage', x: 620, y: 110, text: 'Database' },
    ],
    connectors: [
      { fromId: 'client', toId: 'svc', fromSide: 'right', toSide: 'left' },
      { fromId: 'svc', toId: 'db', fromSide: 'right', toSide: 'left', lineType: 'dashed', arrowDirection: 'bidirectional' },
    ],
    legend: [],
  };
}

const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="7" width="12" height="9" fill="#0066cc"/><rect x="17" y="16" width="12" height="9" fill="none" stroke="#0066cc" stroke-width="2"/><path d="M15 11.5h6v4.5" fill="none" stroke="#3c3c3c" stroke-width="1.6"/></svg>`;

const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Diagram preview</title>
<link rel="icon" href="/favicon.svg">
<style>
@font-face { font-family: "Red Hat Text"; src: url(/fonts/RedHatText-Regular.ttf); font-weight: 400; }
@font-face { font-family: "Red Hat Text"; src: url(/fonts/RedHatText-Medium.ttf); font-weight: 500; }
@font-face { font-family: "Red Hat Text"; src: url(/fonts/RedHatText-Bold.ttf); font-weight: 700; }
@font-face { font-family: "Red Hat Mono"; src: url(/fonts/RedHatMono-Regular.ttf); }
:root {
  --bg: #f2f2f2; --panel: #ffffff; --ink: #151515; --muted: #595959; --line: #e0e0e0;
  --blue: #0066cc; --ok: #3d7317; --ok-bg: #e9f7df; --warn: #8a6100; --warn-bg: #fdf3d8; --err: #b1380b; --err-bg: #fde5dc;
  --shadow: 0 1px 2px rgba(0,0,0,.06), 0 8px 24px rgba(0,0,0,.08);
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #1b1b1b; --panel: #262626; --ink: #f0f0f0; --muted: #a3a3a3; --line: #3a3a3a;
    --blue: #4394e5; --ok: #a7db84; --ok-bg: #233019; --warn: #f2c95f; --warn-bg: #3a3017; --err: #f4a184; --err-bg: #3d2219;
    --shadow: 0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35); }
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { background: var(--bg); color: var(--ink); font: 14px/1.45 "Red Hat Text", system-ui, sans-serif; display: grid; grid-template-rows: auto 1fr; }
header { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: var(--panel); border-bottom: 1px solid var(--line); flex-wrap: wrap; }
header h1 { font-size: 15px; font-weight: 700; margin: 0; }
header .file { font: 12px "Red Hat Mono", ui-monospace, monospace; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40ch; }
.pill { font-size: 12px; font-weight: 500; padding: 2px 10px; border-radius: 999px; background: var(--ok-bg); color: var(--ok); white-space: nowrap; }
.pill.warn { background: var(--warn-bg); color: var(--warn); }
.pill.err { background: var(--err-bg); color: var(--err); }
.meta { font-size: 12px; color: var(--muted); white-space: nowrap; }
.live { width: 8px; height: 8px; border-radius: 50%; background: #9a9a9a; display: inline-block; margin-right: 6px; vertical-align: 1px; }
.live.on { background: #63993d; }
.spacer { flex: 1; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; }
.actions a, .actions button { font: inherit; font-size: 13px; font-weight: 500; color: var(--ink); text-decoration: none; background: transparent; border: 1px solid var(--line); border-radius: 4px; padding: 5px 10px; cursor: pointer; }
.actions a:hover, .actions button:hover { border-color: var(--blue); color: var(--blue); }
.actions .primary { background: var(--blue); border-color: var(--blue); color: #fff; }
.actions .primary:hover { color: #fff; filter: brightness(1.08); }
main { display: grid; grid-template-columns: minmax(0, 1fr) 340px; min-height: 0; }
.stage { overflow: auto; padding: 32px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.stage .title { font-size: 13px; color: var(--muted); align-self: stretch; max-width: 1520px; margin: 0 auto; width: 100%; }
.canvas { position: relative; background: #fff; box-shadow: var(--shadow); line-height: 0; transition: opacity .15s; }
.canvas img { display: block; width: 760px; max-width: none; height: auto; }
.fit .canvas img { width: min(1520px, calc(100vw - 340px - 64px)); }
.canvas.stale { opacity: .45; }
.canvas .banner { position: absolute; inset: 12px 12px auto 12px; line-height: 1.4; background: var(--err-bg); color: var(--err); font-weight: 500; padding: 8px 12px; border-radius: 4px; }
.empty { color: var(--muted); padding: 80px 40px; line-height: 1.5; }
aside { background: var(--panel); border-left: 1px solid var(--line); overflow: auto; padding: 16px; display: flex; flex-direction: column; gap: 20px; }
aside h2 { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 0 0 8px; }
.issues { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.issues li { border-left: 3px solid var(--warn); padding: 4px 0 4px 10px; font-size: 13px; }
.issues li.error { border-color: var(--err); }
.issues .where { font: 12px "Red Hat Mono", ui-monospace, monospace; color: var(--muted); display: block; }
.clean { color: var(--ok); font-weight: 500; font-size: 13px; }
ol.legend { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; counter-reset: n; }
ol.legend li { counter-increment: n; display: grid; grid-template-columns: 24px 1fr; gap: 8px; font-size: 13px; }
ol.legend li::before { content: counter(n); width: 22px; height: 22px; border-radius: 50%; background: #3c3c3c; color: #fff; font-weight: 700; font-size: 12px; display: grid; place-items: center; }
.paths { font: 12px "Red Hat Mono", ui-monospace, monospace; color: var(--muted); word-break: break-all; display: flex; flex-direction: column; gap: 4px; }
@media (max-width: 860px) {
  main { grid-template-columns: 1fr; grid-template-rows: auto auto; }
  aside { border-left: 0; border-top: 1px solid var(--line); }
  .stage { padding: 16px; }
  .canvas img, .fit .canvas img { width: calc(100vw - 32px); }
  header .file { max-width: 100%; }
}
</style>
</head>
<body class="fit">
<header>
  <h1 id="title">Diagram preview</h1>
  <span class="file" id="file"></span>
  <span class="pill" id="status">…</span>
  <span class="meta"><span class="live" id="live"></span><span id="meta">connecting</span></span>
  <span class="spacer"></span>
  <div class="actions">
    <button id="zoom" title="Toggle fit / 100%">100%</button>
    <a href="/diagram.png?download" id="dl-png" class="primary">PNG</a>
    <a href="/diagram.svg?download">SVG</a>
    <a href="/diagram.editor.json?download">JSON</a>
    <a href="/editor" target="_blank" rel="noopener">Open in editor</a>
  </div>
</header>
<main>
  <section class="stage">
    <div class="canvas" id="canvas"><div class="empty">Waiting for the first render…</div></div>
  </section>
  <aside>
    <section><h2>Lint</h2><div id="issues"></div></section>
    <section id="legend-wrap" hidden><h2>Callouts</h2><ol class="legend" id="legend"></ol></section>
    <section><h2>Files</h2><div class="paths" id="paths"></div></section>
  </aside>
</main>
<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let shownImage = 0;
let fit = true;
try { fit = localStorage.getItem('rh-diagram-fit') !== '0'; } catch (e) {}
const applyZoom = () => { document.body.classList.toggle('fit', fit); $('zoom').textContent = fit ? '100%' : 'Fit'; };
applyZoom();
$('zoom').onclick = () => { fit = !fit; try { localStorage.setItem('rh-diagram-fit', fit ? '1' : '0'); } catch (e) {} applyZoom(); };

function show(s) {
  if (!s) return;
  const errs = s.report.issues.filter((i) => i.level === 'error');
  const warns = s.report.issues.filter((i) => i.level === 'warn');
  const st = $('status');
  st.className = 'pill' + (errs.length ? ' err' : warns.length ? ' warn' : '');
  st.textContent = errs.length ? errs.length + ' error' + (errs.length > 1 ? 's' : '') + ' · not rendered'
    : warns.length ? warns.length + ' warning' + (warns.length > 1 ? 's' : '') : 'lint clean';
  $('title').textContent = s.title || 'Diagram preview';
  document.title = (s.title || 'Diagram') + ' · preview';
  $('file').textContent = s.input;
  $('meta').textContent = 'v' + s.version + ' · ' + new Date(s.at).toLocaleTimeString() + (s.ok ? ' · ' + s.ms + ' ms' : '');

  const canvas = $('canvas');
  if (s.imageVersion && s.imageVersion !== shownImage) {
    const img = new Image();
    img.alt = s.title || 'Rendered diagram';
    img.onload = () => { canvas.replaceChildren(img); shownImage = s.imageVersion; markStale(s); };
    img.src = '/diagram.png?v=' + s.imageVersion;
  } else markStale(s);

  $('issues').innerHTML = s.report.issues.length
    ? '<ul class="issues">' + s.report.issues.map((i) => '<li class="' + i.level + '"><span class="where">' + esc(i.where) + '</span>' + esc(i.message) + '</li>').join('') + '</ul>'
    : '<div class="clean">No issues. ' + s.report.elements + ' elements, ' + s.report.connectors + ' connectors.</div>';

  $('legend-wrap').hidden = !(s.legend && s.legend.length);
  $('legend').innerHTML = (s.legend || []).map((t) => '<li><span>' + esc(t) + '</span></li>').join('');
  $('paths').innerHTML = s.files ? [s.files.png, s.files.svg, s.files.editor].map(esc).join('<br>') : '';
}
function markStale(s) {
  const canvas = $('canvas');
  canvas.classList.toggle('stale', !s.ok && shownImage > 0);
  canvas.querySelector('.banner')?.remove();
  const empty = canvas.querySelector('.empty');
  if (empty) empty.textContent = s.ok ? 'Loading…' : 'Waiting for a render without errors.';
  if (!s.ok) {
    const b = document.createElement('div');
    b.className = 'banner';
    b.textContent = shownImage ? 'Showing the last good render. Fix the errors in the lint panel.' : 'Nothing rendered yet. Fix the errors in the lint panel.';
    canvas.appendChild(b);
  }
}
function connect() {
  const es = new EventSource('/events');
  es.onopen = () => $('live').classList.add('on');
  es.onmessage = (e) => show(JSON.parse(e.data));
  es.onerror = () => { $('live').classList.remove('on'); $('meta').textContent = 'server stopped'; es.close(); setTimeout(connect, 2000); };
}
connect();
</script>
</body>
</html>`;
