// Lint a diagram: schema slips, off-brand colours, off-canvas shapes, partial overlaps,
// labels that won't fit, children on a container title, stacked arrowheads, and
// connectors routed through unrelated boxes. Every message says what to change.
import { TOKENS, ICONS, LOGOS, getIcon, getLogo } from './assets.mjs';
import { normalizeDiagram, getElementBounds, wrapTextLines, connectorRoute } from './render.mjs';

const SHAPES = ['rect', 'circle', 'icon', 'text', 'network-line', 'logo'];
const ARROWS = ['forward', 'backward', 'bidirectional', 'none'];
const SIDES = ['auto', 'top', 'bottom', 'left', 'right'];
const PALETTE = new Set([...Object.values(TOKENS.colors), ''].map((c) => c.toLowerCase()));
const { WIDTH: W, MAX_HEIGHT } = TOKENS.canvas;

const contains = (o, i) => i.x >= o.x && i.y >= o.y && i.x + i.width <= o.x + o.width && i.y + i.height <= o.y + o.height;
const overlapArea = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Height of a rect's own label band at the top (0 if centred, bottom, or no text). */
function titleBand(el) {
  if (el.type !== 'rect' || !el.text) return 0;
  if (!(el.textPosition ?? 'top-left').startsWith('top')) return 0;
  const lines = wrapTextLines(el.text, el.width - 16, el.fontSize, el.fontWeight === 'bold').length;
  return 8 + lines * el.fontSize * 1.2;
}

function segHitsBox([x1, y1], [x2, y2], b) {
  const s = 2; // touching an edge is fine
  const bx1 = b.x + s, by1 = b.y + s, bx2 = b.x + b.width - s, by2 = b.y + b.height - s;
  if (y1 === y2) return y1 > by1 && y1 < by2 && Math.max(x1, x2) > bx1 && Math.min(x1, x2) < bx2;
  if (x1 === x2) return x1 > bx1 && x1 < bx2 && Math.max(y1, y2) > by1 && Math.min(y1, y2) < by2;
  return false;
}

export function lintDiagram(input) {
  const issues = [];
  const add = (level, where, message) => issues.push({ level, where, message });
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    add('error', 'file', 'top level must be an object with "elements" and "connectors"');
    return { ok: false, elements: 0, connectors: 0, canvasHeight: 0, issues };
  }
  if (!Array.isArray(input.elements)) add('error', 'file', '"elements" must be an array');
  if (input.connectors !== undefined && !Array.isArray(input.connectors)) add('error', 'file', '"connectors" must be an array');

  const d = normalizeDiagram(input);
  const H = d.canvasHeight;
  if (H > MAX_HEIGHT || H < 100) add('error', 'canvasHeight', `must be 100–${MAX_HEIGHT}, got ${H}`);

  const seen = new Set();
  const good = [];
  for (const el of d.elements) {
    const w = el.id ? `element ${el.id}` : 'element (no id)';
    if (!el.id) add('error', w, 'missing id');
    else if (seen.has(el.id)) add('error', w, 'duplicate id');
    seen.add(el.id);
    if (!SHAPES.includes(el.type)) { add('error', w, `type must be one of ${SHAPES.join(', ')}`); continue; }
    let broken = false;
    for (const k of ['x', 'y', 'width', 'height']) {
      if (typeof el[k] !== 'number' || Number.isNaN(el[k])) { add('error', w, `${k} must be a number`); broken = true; }
    }
    if (el.type === 'icon' && !getIcon(el.iconId)) { add('error', w, `unknown iconId "${el.iconId}" (valid: ${ICONS.map((i) => i.id).join(', ')})`); broken = true; }
    if (el.type === 'logo' && !getLogo(el.logoId)) { add('error', w, `unknown logoId "${el.logoId}" (valid: ${LOGOS.map((l) => l.id).join(', ')})`); broken = true; }
    if (el.type === 'rect' && !(el.variant in TOKENS.boxVariants)) add('error', w, `variant must be one of ${Object.keys(TOKENS.boxVariants).join(', ')}`);
    for (const k of ['fill', 'stroke', 'textColor']) {
      if (!PALETTE.has(String(el[k] ?? '').toLowerCase())) add('error', w, `${k} ${el[k]} is not a brand palette colour`);
    }
    if (broken) continue;
    if (!TOKENS.fontSizes.includes(el.fontSize)) add('warn', w, `fontSize ${el.fontSize} not in ${TOKENS.fontSizes.join('/')}`);
    if (el.type !== 'circle' && (el.x % 5 !== 0 || el.y % 5 !== 0)) add('warn', w, `position (${el.x},${el.y}) is off the 5px grid`);

    const b = getElementBounds(el);
    if (b.x < 0 || b.y < 0 || b.x + b.width > W || b.y + b.height > H) {
      add('error', w, `extends outside the ${W}x${H} canvas (bounds ${Math.round(b.x)},${Math.round(b.y)} → ${Math.round(b.x + b.width)},${Math.round(b.y + b.height)}); off-canvas shapes are dropped`);
    } else if (el.type !== 'circle' && (b.x < 15 || b.y < 15 || b.x + b.width > W - 15 || b.y + b.height > H - 15)) {
      add('warn', w, 'closer than 15px to the canvas edge (aim for 30px)');
    }

    if (el.type === 'rect' && el.text) {
      const bold = el.fontWeight === 'bold';
      const lines = wrapTextLines(el.text, el.width - 16, el.fontSize, bold);
      const cw = el.fontSize * (bold ? 0.6 : 0.55);
      const longest = Math.max(...lines.map((l) => l.length * cw));
      if (longest > el.width - 16) add('warn', w, `label "${el.text}" is wider than the box; widen to ≥${Math.ceil(longest + 16)}px or shorten it`);
      const pad = el.textPosition === 'center' ? 8 : 16;
      if (lines.length * el.fontSize * 1.2 + pad > el.height) add('warn', w, `label wraps to ${lines.length} line(s) and overflows the ${el.height}px box height`);
    }
    good.push(el);
  }

  // Containment, title collisions, overlaps.
  const B = new Map(good.map((e) => [e.id, getElementBounds(e)]));
  const parentsOf = new Map();
  for (const a of good) {
    for (const c of good) {
      if (a === c) continue;
      const A = B.get(a.id), C = B.get(c.id);
      if (a.type === 'rect' && contains(A, C) && !contains(C, A)) {
        parentsOf.set(c.id, [...(parentsOf.get(c.id) ?? []), a.id]);
        const band = titleBand(a);
        if (band && c.type !== 'circle' && C.y < A.y + band + 2 && C.x < A.x + 8 + a.text.length * a.fontSize * 0.6) {
          add('warn', `element ${c.id}`, `sits on the title of container ${a.id}; move it down to y ≥ ${Math.ceil((A.y + band + 7) / 5) * 5}`);
        }
      }
    }
  }
  for (let i = 0; i < good.length; i++) {
    for (let j = i + 1; j < good.length; j++) {
      const a = good[i], c = good[j];
      if ((a.type === 'circle') !== (c.type === 'circle')) continue; // callouts sit on corners on purpose
      if (a.type === 'network-line' || c.type === 'network-line') continue;
      const A = B.get(a.id), C = B.get(c.id);
      if (overlapArea(A, C) > 0 && !contains(A, C) && !contains(C, A)) {
        add('error', `elements ${a.id} + ${c.id}`, 'partially overlap; nest one fully inside the other or separate them');
      }
    }
  }

  // Connectors.
  const byId = new Map(good.map((e) => [e.id, e]));
  const ends = new Map();
  for (const c of d.connectors) {
    const w = `connector ${c.id}`;
    let ok = true;
    if (!byId.has(c.fromId)) { add('error', w, `fromId "${c.fromId}" does not exist`); ok = false; }
    if (!byId.has(c.toId)) { add('error', w, `toId "${c.toId}" does not exist`); ok = false; }
    if (c.fromId === c.toId) { add('error', w, 'connects an element to itself'); ok = false; }
    if (!ARROWS.includes(c.arrowDirection)) add('error', w, `arrowDirection must be one of ${ARROWS.join(', ')}`);
    if (!['solid', 'dashed'].includes(c.lineType)) add('error', w, 'lineType must be solid or dashed');
    if (!SIDES.includes(c.fromSide) || !SIDES.includes(c.toSide)) { add('error', w, `fromSide/toSide must be one of ${SIDES.join(', ')}`); ok = false; }
    if (!ok) continue;

    const route = connectorRoute(c, good);
    const tips = [];
    if (c.arrowDirection === 'forward' || c.arrowDirection === 'bidirectional') tips.push(route.to);
    if (c.arrowDirection === 'backward' || c.arrowDirection === 'bidirectional') tips.push(route.from);
    for (const t of tips) {
      const k = `${Math.round(t.x)},${Math.round(t.y)}`;
      ends.set(k, [...(ends.get(k) ?? []), c.id]);
    }

    const skip = new Set([c.fromId, c.toId, ...(parentsOf.get(c.fromId) ?? []), ...(parentsOf.get(c.toId) ?? [])]);
    const hits = new Set();
    for (let i = 0; i + 1 < route.pts.length; i++) {
      for (const e of good) {
        if (skip.has(e.id) || e.type === 'network-line') continue;
        if (segHitsBox(route.pts[i], route.pts[i + 1], B.get(e.id))) hits.add(e.id);
      }
    }
    if (hits.size) add('warn', w, `route passes through ${[...hits].join(', ')}; set fromSide/toSide or move elements`);
  }
  for (const [pt, list] of ends) {
    if (list.length > 1) add('warn', `connectors ${list.join(', ')}`, `arrowheads land on the same point (${pt}); spread them with toOffset/fromOffset (e.g. -15, 0, 15)`);
  }

  return { ok: !issues.some((i) => i.level === 'error'), elements: d.elements.length, connectors: d.connectors.length, canvasHeight: H, issues };
}

export function formatLint(r) {
  const head = `${r.elements} elements, ${r.connectors} connectors, canvas ${W}x${r.canvasHeight}`;
  if (!r.issues.length) return `${head}\nlint: clean`;
  return `${head}\n${r.issues.map((i) => `  ${i.level === 'error' ? 'ERROR' : 'warn '}  ${i.where}: ${i.message}`).join('\n')}`;
}
