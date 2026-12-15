// One build: read JSON -> lint -> SVG + PNG + editor JSON on disk. Shared by the CLI and the preview server.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename, extname } from 'node:path';
import { normalizeDiagram, generateSvg, svgToPng } from './render.mjs';
import { lintDiagram } from './lint.mjs';

export function outputPaths(input, outBase) {
  const base = outBase
    ? resolve(outBase.replace(/\.(png|svg|json)$/i, ''))
    : resolve(dirname(input), basename(input, extname(input)));
  return { base, png: `${base}.png`, svg: `${base}.svg`, editor: `${base}.editor.json` };
}

/**
 * Build one diagram. Never throws for bad input: returns { ok, report, error?, files? }.
 * Files are only written when lint has no errors (or when force is set).
 */
export function buildDiagram(input, { outBase, strict = false, writeSvg = true, force = false } = {}) {
  const started = Date.now();
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(input, 'utf8'));
  } catch (e) {
    const report = { ok: false, elements: 0, connectors: 0, canvasHeight: 0, issues: [{ level: 'error', where: 'file', message: `cannot read JSON: ${e.message}` }] };
    return { ok: false, report, ms: Date.now() - started };
  }
  const report = lintDiagram(parsed);
  const errors = report.issues.filter((i) => i.level === 'error').length;
  const warns = report.issues.length - errors;
  if (!force && (errors > 0 || (strict && warns > 0))) return { ok: false, report, ms: Date.now() - started };

  const project = normalizeDiagram(parsed);
  const svg = generateSvg(project);
  const png = svgToPng(svg);
  const files = outputPaths(input, outBase);
  mkdirSync(dirname(files.base), { recursive: true });
  writeFileSync(files.png, png);
  if (writeSvg) writeFileSync(files.svg, svg);
  writeFileSync(files.editor, JSON.stringify(project, null, 2) + '\n');
  return { ok: true, report, files, project, svg, png, ms: Date.now() - started };
}

/** Link that opens the project in the hosted visual editor. */
export function editorUrl(project) {
  return `https://aireilly.github.io/rh-diagrams-designer/#data=${Buffer.from(JSON.stringify(project)).toString('base64')}`;
}
