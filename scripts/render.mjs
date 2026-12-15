#!/usr/bin/env node
// node scripts/render.mjs <diagram.json> [-o <out-base>] [--no-svg] [--strict] [--json]
// Writes <base>.png (1520 px, 192 DPI), <base>.svg and <base>.editor.json next to the input.
import { existsSync } from 'node:fs';
import { buildDiagram } from './lib/build.mjs';
import { formatLint } from './lib/lint.mjs';

const args = process.argv.slice(2);
const opts = { writeSvg: true, strict: false };
let input, json = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o' || a === '--out') opts.outBase = args[++i];
  else if (a === '--no-svg') opts.writeSvg = false;
  else if (a === '--strict') opts.strict = true;
  else if (a === '--json') json = true;
  else if (a === '-h' || a === '--help') usage(0);
  else if (a.startsWith('-')) usage(2, `unknown flag ${a}`);
  else input = a;
}
if (!input) usage(2);
if (!existsSync(input)) usage(2, `no such file: ${input}`);

const r = buildDiagram(input, opts);
console.log(json ? JSON.stringify(r.report, null, 2) : formatLint(r.report));
if (!r.ok) {
  const e = r.report.issues.filter((i) => i.level === 'error').length;
  console.error(`\nnot rendered: ${e} error(s)${opts.strict ? ' (or warnings with --strict)' : ''}`);
  process.exit(1);
}
console.log(`\nwrote ${r.files.png}${opts.writeSvg ? `\n      ${r.files.svg}` : ''}\n      ${r.files.editor}  (${r.ms} ms)`);

function usage(code, msg) {
  if (msg) console.error(msg);
  console.error('usage: node scripts/render.mjs <diagram.json> [-o <out-base>] [--no-svg] [--strict] [--json]');
  process.exit(code);
}
