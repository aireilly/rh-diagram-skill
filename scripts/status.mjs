#!/usr/bin/env node
// node scripts/status.mjs <diagram.json> [-o <out-base>] [--json]
//
// After saving the JSON, run this to get the lint result for *that* save.
// If a preview server is running for the file, waits (up to 5 s) until it has
// rendered the current contents and prints its result. Otherwise renders directly.
// Exit code 1 when the current contents have lint errors.
import { statSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDiagram, outputPaths } from './lib/build.mjs';
import { formatLint } from './lib/lint.mjs';

const args = process.argv.slice(2);
let input, outBase, json = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '-o' || args[i] === '--out') outBase = args[++i];
  else if (args[i] === '--json') json = true;
  else input = resolve(args[i]);
}
if (!input || !existsSync(input)) {
  console.error('usage: node scripts/status.mjs <diagram.json> [-o <out-base>] [--json]');
  process.exit(2);
}

const paths = outputPaths(input, outBase);
const lockFile = `${paths.base}.preview.json`;
const stamp = () => { const s = statSync(input); return `${s.mtimeMs}:${s.size}`; };

let state = null;
if (existsSync(lockFile)) {
  try {
    const { url } = JSON.parse(readFileSync(lockFile, 'utf8'));
    const want = stamp();
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const s = await (await fetch(`${url}/state.json`, { signal: AbortSignal.timeout(1000) })).json();
      if (s.input === input && s.stamp === want) { state = { ...s, url }; break; }
      await new Promise((r) => setTimeout(r, 120));
    }
  } catch { /* server gone; fall through */ }
}

if (!state) {
  const r = buildDiagram(input, { outBase });
  state = { ok: r.ok, report: r.report, files: r.ok ? r.files : null, ms: r.ms };
}

if (json) {
  console.log(JSON.stringify({ ok: state.ok, preview: state.url ?? null, version: state.version ?? null, png: state.ok ? paths.png : null, report: state.report }, null, 2));
} else {
  console.log(formatLint(state.report));
  console.log(state.ok
    ? `\nrendered${state.version ? ` v${state.version}` : ''}: ${paths.png}${state.url ? `\npreview: ${state.url}` : ''}`
    : `\nnot rendered: fix the errors above${state.url ? ` (preview still shows the last good render at ${state.url})` : ''}`);
}
process.exit(state.ok ? 0 : 1);
