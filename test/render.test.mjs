import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeDiagram, generateSvg, svgToPng } from '../scripts/lib/render.mjs';
import { lintDiagram } from '../scripts/lib/lint.mjs';
import { buildDiagram } from '../scripts/lib/build.mjs';
import { ICONS, LOGOS } from '../scripts/lib/assets.mjs';

const base = {
  canvasHeight: 300,
  elements: [
    { id: 'a', type: 'rect', variant: 'filled', x: 30, y: 30, width: 160, height: 60, text: 'Gateway' },
    { id: 'b', type: 'icon', iconId: 'physical-server', x: 300, y: 40, text: 'Server' },
  ],
  connectors: [{ fromId: 'a', toId: 'b' }],
};

test('normalize fills variant styling and connector defaults', () => {
  const d = normalizeDiagram(base);
  assert.equal(d.version, 1);
  assert.deepEqual(
    { fill: d.elements[0].fill, textColor: d.elements[0].textColor, fontSize: d.elements[0].fontSize },
    { fill: '#0066cc', textColor: '#ffffff', fontSize: 16 },
  );
  assert.ok(d.elements[1].width >= 60);
  assert.equal(d.connectors[0].id, 'conn-1');
  assert.equal(d.connectors[0].arrowDirection, 'forward');
});

test('clean compact diagram lints clean', () => {
  assert.deepEqual(lintDiagram(base).issues, []);
});

test('errors: off-brand colour, unknown icon, bad ref, off canvas', () => {
  const r = lintDiagram({
    ...base,
    elements: [
      { ...base.elements[0], fill: '#ff0000' },
      { ...base.elements[1], iconId: 'nope' },
      { id: 'c', type: 'rect', variant: 'gray', x: 700, y: 30, width: 100, height: 50, text: 'x' },
    ],
    connectors: [{ fromId: 'a', toId: 'zzz' }],
  });
  const msgs = r.issues.filter((i) => i.level === 'error').map((i) => i.message).join('\n');
  assert.equal(r.ok, false);
  for (const re of [/palette/, /unknown iconId/, /does not exist/, /outside/]) assert.match(msgs, re);
});

test('nesting is fine, partial overlap is an error', () => {
  const nested = lintDiagram({ elements: [
    { id: 'p', type: 'rect', variant: 'gray', x: 30, y: 30, width: 300, height: 200, text: 'Group' },
    { id: 'k', type: 'rect', variant: 'white', x: 50, y: 80, width: 120, height: 40, text: 'Child', textPosition: 'center', fontSize: 12 },
  ] });
  assert.deepEqual(nested.issues, []);
  const clash = lintDiagram({ elements: [
    { id: 'p', type: 'rect', variant: 'gray', x: 30, y: 30, width: 200, height: 100, text: 'One' },
    { id: 'k', type: 'rect', variant: 'gray', x: 150, y: 80, width: 200, height: 100, text: 'Two' },
  ] });
  assert.ok(clash.issues.some((i) => /partially overlap/.test(i.message)));
});

test('warns on child over container title and route through a box', () => {
  const r = lintDiagram({ canvasHeight: 300, elements: [
    { id: 'p', type: 'rect', variant: 'outlined', x: 30, y: 30, width: 300, height: 200, text: 'Cluster' },
    { id: 'k', type: 'rect', variant: 'white', x: 40, y: 35, width: 120, height: 40, text: 'Pod', textPosition: 'center', fontSize: 12 },
    { id: 'l', type: 'rect', variant: 'gray', x: 400, y: 100, width: 60, height: 40, text: '', textPosition: 'center' },
    { id: 'm', type: 'rect', variant: 'gray', x: 520, y: 100, width: 60, height: 40, text: '', textPosition: 'center' },
    { id: 'r', type: 'rect', variant: 'gray', x: 640, y: 100, width: 60, height: 40, text: '', textPosition: 'center' },
  ], connectors: [{ fromId: 'l', toId: 'r', fromSide: 'right', toSide: 'left' }] });
  assert.ok(r.issues.some((i) => /title of container p/.test(i.message)));
  assert.ok(r.issues.some((i) => /passes through m/.test(i.message)));
});

test('every icon and logo renders', () => {
  const elements = [
    ...ICONS.map((ic, i) => ({ id: ic.id, type: 'icon', iconId: ic.id, x: 30 + (i % 4) * 180, y: 30 + Math.floor(i / 4) * 90, text: 'x' })),
    ...LOGOS.map((l, i) => ({ id: l.id, type: 'logo', logoId: l.id, x: 30 + (i % 3) * 230, y: 500 + Math.floor(i / 3) * 90, width: 120 })),
  ];
  const svg = generateSvg(normalizeDiagram({ canvasHeight: 900, elements }));
  assert.equal((svg.match(/<svg x=/g) ?? []).length, ICONS.length);
  assert.equal((svg.match(/data:image\/svg\+xml;base64/g) ?? []).length, LOGOS.length);
  const png = svgToPng(svg);
  assert.equal(png.readUInt32BE(16), 1520);
  assert.ok(png.includes(Buffer.from('pHYs')));
});

test('build writes png, svg and editor json; refuses on errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rhd-'));
  const f = join(dir, 'd.json');
  writeFileSync(f, JSON.stringify(base));
  const ok = buildDiagram(f);
  assert.equal(ok.ok, true);
  for (const p of [ok.files.png, ok.files.svg, ok.files.editor]) assert.ok(existsSync(p));
  assert.equal(JSON.parse(readFileSync(ok.files.editor, 'utf8')).elements[0].fill, '#0066cc');
  writeFileSync(f, '{ nope');
  const bad = buildDiagram(f);
  assert.equal(bad.ok, false);
  assert.match(bad.report.issues[0].message, /cannot read JSON/);
});
