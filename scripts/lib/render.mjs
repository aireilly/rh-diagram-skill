// Diagram JSON -> normalised project -> SVG -> PNG.
// The SVG output follows the Red Hat Diagrams Designer export (760 px wide), so the
// JSON stays loadable in that editor and the pictures match.
import { crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// Vendored WebAssembly build of resvg: one file for every OS and CPU, so the
// skill runs straight from a clone with no npm install.
import { Resvg, initWasm } from '../../vendor/resvg-wasm/index.mjs';
import { ROOT, TOKENS, COLORS, ICONS, LOGOS, getIcon, getLogo, iconSource, logoDataUri, FONT_FILES } from './assets.mjs';

await initWasm(readFileSync(join(ROOT, 'vendor', 'resvg-wasm', 'index_bg.wasm')));
const FONT_BUFFERS = FONT_FILES.map((f) => readFileSync(f));

const { canvas: CANVAS, callout: CALLOUT, arrowhead: ARROWHEAD, boxVariants: BOX_VARIANTS } = TOKENS;
const FONT = TOKENS.fontFamily;

export const SOURCE_URL = 'https://github.com/aireilly/rh-diagrams-designer';

/** Fill every default the editor needs, so callers can write compact JSON. */
export function normalizeDiagram(input) {
  const p = input && typeof input === 'object' ? input : {};
  const elements = (Array.isArray(p.elements) ? p.elements : []).map((e) => {
    const el = { rotation: 0, text: '', ...e };
    if (el.type === 'rect') {
      el.variant ??= 'filled';
      const v = BOX_VARIANTS[el.variant] ?? BOX_VARIANTS.filled;
      el.fill ??= v.fill; el.stroke ??= v.stroke; el.strokeWidth ??= v.strokeWidth; el.textColor ??= v.textColor;
      el.fontSize ??= 16; el.fontWeight ??= 'bold';
    } else if (el.type === 'circle') {
      el.width ??= 30; el.height ??= 30; el.fill ??= CALLOUT.FILL; el.stroke ??= ''; el.strokeWidth ??= 0;
      el.fontSize ??= 16; el.fontWeight ??= 'bold'; el.textColor ??= CALLOUT.TEXT_COLOR;
    } else if (el.type === 'icon') {
      el.fill ??= COLORS.ICON_GRAY; el.stroke ??= ''; el.strokeWidth ??= 0;
      el.fontSize ??= 11; el.fontWeight ??= 'medium'; el.textColor ??= COLORS.GRAY_95;
      if (getIcon(el.iconId)) {
        const b = iconBounds(el);
        el.width ??= b.width; el.height ??= b.height;
      }
    } else if (el.type === 'logo') {
      const logo = getLogo(el.logoId);
      el.fill ??= ''; el.stroke ??= ''; el.strokeWidth ??= 0; el.fontSize ??= 11; el.fontWeight ??= 'medium'; el.textColor ??= COLORS.GRAY_95;
      if (logo) {
        el.text = el.text || logo.name;
        el.width ??= logo.defaultWidth;
        el.height ??= Math.round(el.width * logo.naturalHeight / logo.naturalWidth);
      }
    } else if (el.type === 'text') {
      el.fill ??= ''; el.stroke ??= ''; el.strokeWidth ??= 0; el.fontSize ??= 12; el.fontWeight ??= 'medium';
      el.textColor ??= COLORS.GRAY_95; el.height ??= Math.round(el.fontSize * 1.2);
    } else if (el.type === 'network-line') {
      el.fill ??= ''; el.strokeWidth ??= 2; el.stroke ??= COLORS.PURPLE_50; el.fontSize ??= 11; el.fontWeight ??= 'medium'; el.textColor ??= COLORS.GRAY_95;
    }
    return el;
  });
  const connectors = (Array.isArray(p.connectors) ? p.connectors : []).map((c, i) => ({
    id: `conn-${i + 1}`, lineType: 'solid', arrowDirection: 'forward', strokeWidth: 1, stroke: COLORS.GRAY_95,
    points: [], fromSide: 'auto', toSide: 'auto', ...c,
  }));
  return {
    version: 1,
    source: SOURCE_URL,
    elements,
    connectors,
    canvasHeight: typeof p.canvasHeight === 'number' ? p.canvasHeight : CANVAS.DEFAULT_HEIGHT,
  };
}

// ---------- geometry ----------

export function wrapTextLines(text, maxWidth, fontSize, isBold) {
  const charWidth = fontSize * (isBold ? 0.6 : 0.55);
  const lines = [];
  let cur = '';
  for (const word of String(text).split(/\s+/)) {
    const t = cur ? `${cur} ${word}` : word;
    if (t.length * charWidth > maxWidth && cur) { lines.push(cur); cur = word; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

function iconLabelWidth(el, icon) {
  const label = el.text || icon.name;
  const longest = label.split(/[\s,]+/).reduce((a, b) => (a.length > b.length ? a : b), '');
  return Math.max(icon.width, longest.length * 6.5 + 12, 60);
}

function iconBounds(el) {
  const icon = getIcon(el.iconId);
  const label = el.text || icon.name;
  const width = iconLabelWidth(el, icon);
  const labelLines = Math.ceil(label.length * 5.5 / width) + 1;
  return { x: el.x, y: el.y, width, height: icon.height + labelLines * 13 + 4 + 4 };
}

/** Rendered bounding box of an element (matches the editor's elementBounds.ts, plus stacked offsets and wrapped text). */
export function getElementBounds(el) {
  if (el.type === 'icon' && getIcon(el.iconId)) return iconBounds(el);
  if (el.type === 'circle') {
    const r = CALLOUT.RADIUS;
    return { x: el.x - r, y: el.y - r, width: r * 2, height: r * 2 };
  }
  if (el.type === 'network-line') {
    const isH = el.height === 0;
    return { x: isH ? el.x : el.x - 5, y: isH ? el.y - 5 : el.y, width: isH ? el.width : 10, height: isH ? 10 : el.height };
  }
  if (el.type === 'text') {
    const lines = wrapTextLines(el.text, el.width, el.fontSize, el.fontWeight === 'bold').length || 1;
    return { x: el.x, y: el.y, width: el.width, height: Math.max(el.height, lines * el.fontSize * 1.2) };
  }
  const b = { x: el.x, y: el.y, width: el.width, height: el.height };
  return el.type === 'rect' && el.stacked ? { ...b, width: b.width + 10, height: b.height + 10 } : b;
}

export function isOnCanvas(el, w, h) {
  const b = getElementBounds(el);
  return b.x + b.width > 0 && b.x < w && b.y + b.height > 0 && b.y < h;
}

// ---------- SVG ----------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function renderRect(el) {
  const parts = [];
  if (el.stacked) {
    const r = el.x + el.width, b = el.y + el.height;
    parts.push(`  <polyline points="${r + 10},${el.y + 10} ${r + 10},${b + 10} ${el.x + 10},${b + 10}" fill="none" stroke="${COLORS.GRAY_95}" stroke-width="1" />`);
    parts.push(`  <polyline points="${r + 5},${el.y + 5} ${r + 5},${b + 5} ${el.x + 5},${b + 5}" fill="none" stroke="${COLORS.GRAY_95}" stroke-width="1" />`);
  }
  const rx = el.cornerRadius ? ` rx="${el.cornerRadius}" ry="${el.cornerRadius}"` : '';
  if (el.fill) parts.push(`  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}"${rx} fill="${el.fill}" />`);
  if (el.stroke) {
    const dash = el.strokeDashEnabled ? ' stroke-dasharray="6,4"' : '';
    parts.push(`  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}"${rx} fill="none" stroke="${el.stroke}" stroke-width="${el.strokeWidth}"${dash} />`);
  }
  if (!el.fill && !el.stroke) parts.push(`  <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}"${rx} fill="none" />`);

  if (el.text) {
    const style = el.fontWeight === 'bold' ? 'font-weight:bold' : 'font-weight:500';
    const pos = el.textPosition || 'top-left';
    const fam = el.fontFamily || FONT;
    const lines = wrapTextLines(el.text, el.width - 16, el.fontSize, el.fontWeight === 'bold');
    const lh = el.fontSize * 1.2;
    let tx, anchor, ty;
    if (pos.endsWith('left')) { tx = el.x + 8; anchor = 'start'; }
    else if (pos.endsWith('right')) { tx = el.x + el.width - 8; anchor = 'end'; }
    else { tx = el.x + el.width / 2; anchor = 'middle'; }
    if (pos.startsWith('top')) ty = el.y + 8 + el.fontSize;
    else if (pos.startsWith('bottom')) ty = el.y + el.height - 8 - (lines.length - 1) * lh;
    else ty = el.y + (el.height - lines.length * lh) / 2 + el.fontSize;
    const body = lines.length === 1
      ? esc(lines[0])
      : lines.map((l, i) => `<tspan x="${tx}" dy="${i === 0 ? 0 : lh}">${esc(l)}</tspan>`).join('');
    parts.push(`  <text x="${tx}" y="${ty}" text-anchor="${anchor}" font-family="${fam}" font-size="${el.fontSize}" fill="${el.textColor}" style="${style}">${body}</text>`);
  }
  return parts.join('\n');
}

function renderCircle(el) {
  return [
    `  <circle cx="${el.x}" cy="${el.y}" r="${CALLOUT.RADIUS}" fill="${CALLOUT.FILL}" />`,
    `  <text x="${el.x}" y="${el.y}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${CALLOUT.FONT_SIZE}" font-weight="bold" fill="${CALLOUT.TEXT_COLOR}">${esc(el.text)}</text>`,
  ].join('\n');
}

function renderText(el) {
  const style = el.fontWeight === 'bold' ? 'font-weight:bold' : 'font-weight:500';
  const fam = el.fontFamily || FONT;
  const lines = wrapTextLines(el.text, el.width, el.fontSize, el.fontWeight === 'bold');
  const lh = el.fontSize * 1.2;
  const body = lines.length === 1
    ? esc(lines[0])
    : lines.map((l, i) => `<tspan x="${el.x}" dy="${i === 0 ? 0 : lh}">${esc(l)}</tspan>`).join('');
  return `  <text x="${el.x}" y="${el.y + el.fontSize}" font-family="${fam}" font-size="${el.fontSize}" fill="${el.textColor}" style="${style}">${body}</text>`;
}

function renderIcon(el) {
  const icon = getIcon(el.iconId);
  if (!icon) return renderText(el);
  const src = iconSource(icon.id);
  const total = iconLabelWidth(el, icon);
  const ix = el.x + (total - icon.width) / 2;
  const label = el.text || icon.name;
  return [
    `  <svg x="${ix}" y="${el.y}" width="${icon.width}" height="${icon.height}" viewBox="${src.viewBox}">${src.inner}</svg>`,
    `  <text x="${el.x + total / 2}" y="${el.y + icon.height + 4 + 11}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="${COLORS.GRAY_95}" style="font-weight:500">${esc(label)}</text>`,
  ].join('\n');
}

function renderLogo(el) {
  const uri = logoDataUri(el.logoId);
  if (!uri) return '';
  return `  <image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${uri}" preserveAspectRatio="xMidYMid meet" />`;
}

function renderNetworkLine(el) {
  const isH = el.height === 0;
  return `  <line x1="${el.x}" y1="${el.y}" x2="${isH ? el.x + el.width : el.x}" y2="${isH ? el.y : el.y + el.height}" stroke="${el.stroke}" stroke-width="${el.strokeWidth}" />`;
}

function anchorPoint(el, side, other, offset = 0) {
  const cx = el.x + el.width / 2;
  let cy = el.y + el.height / 2;
  const icon = el.type === 'icon' && getIcon(el.iconId);
  if (icon) {
    const top = icon.height + 4;
    cy = el.y + top + (el.height - top) / 2;
  }
  if (side === 'auto') {
    const dx = other.x + other.width / 2 - cx;
    const dy = other.y + other.height / 2 - cy;
    side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'bottom' : 'top');
  }
  switch (side) {
    case 'top': return { x: cx + offset, y: el.y, dir: 'up' };
    case 'bottom': return { x: cx + offset, y: el.y + el.height, dir: 'down' };
    case 'left': return { x: el.x, y: cy + offset, dir: 'left' };
    default: return { x: el.x + el.width, y: cy + offset, dir: 'right' };
  }
}

/** Orthogonal route as a list of [x, y] points (same algorithm as the editor). */
export function connectorRoute(c, elements) {
  const fromEl = elements.find((e) => e.id === c.fromId);
  const toEl = elements.find((e) => e.id === c.toId);
  if (!fromEl || !toEl) return null;
  const from = anchorPoint(fromEl, c.fromSide || 'auto', toEl, c.fromOffset || 0);
  const to = anchorPoint(toEl, c.toSide || 'auto', fromEl, c.toOffset || 0);
  const horiz = (d) => d === 'left' || d === 'right';

  if (Array.isArray(c.points) && c.points.length >= 4) {
    const wp = [...c.points];
    if (horiz(from.dir)) wp[1] = from.y; else wp[0] = from.x;
    if (horiz(to.dir)) wp[wp.length - 1] = to.y; else wp[wp.length - 2] = to.x;
    const all = [from.x, from.y, ...wp, to.x, to.y];
    const pts = [];
    for (let i = 0; i < all.length; i += 2) pts.push([all[i], all[i + 1]]);
    return { from, to, pts };
  }

  const s = 20;
  const step = (p) => ({ x: p.x + (p.dir === 'right' ? s : p.dir === 'left' ? -s : 0), y: p.y + (p.dir === 'down' ? s : p.dir === 'up' ? -s : 0) });
  const a = step(from), b = step(to);
  const pts = [[from.x, from.y]];
  if (horiz(from.dir) && horiz(to.dir)) {
    const mx = (a.x + b.x) / 2;
    pts.push([mx, from.y], [mx, to.y]);
  } else if (!horiz(from.dir) && !horiz(to.dir)) {
    const my = (a.y + b.y) / 2;
    pts.push([from.x, my], [to.x, my]);
  } else if (horiz(from.dir)) {
    pts.push([a.x, from.y], [a.x, b.y], [to.x, b.y]);
  } else {
    pts.push([from.x, a.y], [b.x, a.y], [b.x, to.y]);
  }
  pts.push([to.x, to.y]);
  return { from, to, pts };
}

function renderConnector(c, elements) {
  const route = connectorRoute(c, elements);
  if (!route) return '';
  const d = route.pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${y}`).join(' ');
  const marker = `arrow-${c.id}`;
  const color = c.stroke || COLORS.DARK_GRAY;
  const dash = c.lineType === 'dashed' ? ' stroke-dasharray="4,4"' : '';
  const parts = [];
  // Separate start/end markers with orient="auto": resvg 2.6 flips marker-end
  // when orient="auto-start-reverse", drawing the head backwards in the PNG.
  const size = `markerWidth="${ARROWHEAD.SIZE_X * 5}" markerHeight="${ARROWHEAD.SIZE_Y * 5}"`;
  const head = {
    end: `<marker id="${marker}-end" viewBox="0 0 10 10" refX="10" refY="5" ${size} orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}" /></marker>`,
    start: `<marker id="${marker}-start" viewBox="0 0 10 10" refX="0" refY="5" ${size} orient="auto"><path d="M 10 0 L 0 5 L 10 10 z" fill="${color}" /></marker>`,
  };
  const ends = { forward: ['end'], backward: ['start'], bidirectional: ['start', 'end'] }[c.arrowDirection] ?? [];
  if (ends.length) parts.push(`  <defs>${ends.map((e) => head[e]).join('')}</defs>`);
  const m = ends.map((e) => ` marker-${e}="url(#${marker}-${e})"`).join('');
  parts.push(`  <path d="${d}" fill="none" stroke="${color}" stroke-width="${c.strokeWidth}"${m}${dash} />`);
  return parts.join('\n');
}

const RENDERERS = { rect: renderRect, circle: renderCircle, text: renderText, icon: renderIcon, logo: renderLogo, 'network-line': renderNetworkLine };

/** Normalised project -> standalone SVG string (logos embedded). */
export function generateSvg(project) {
  const W = CANVAS.WIDTH, H = project.canvasHeight;
  const visible = project.elements.filter((el) => RENDERERS[el.type] && isOnCanvas(el, W, H));
  const ids = new Set(visible.map((e) => e.id));
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `  <rect width="${W}" height="${H}" fill="#ffffff" />`,
    ...visible.map((el) => RENDERERS[el.type](el)),
    ...project.connectors.filter((c) => ids.has(c.fromId) && ids.has(c.toId)).map((c) => renderConnector(c, visible)),
    '</svg>',
  ];
  return out.join('\n');
}

/** SVG -> PNG buffer at the editor's export size (2x, 192 DPI). */
export function svgToPng(svg) {
  const scale = TOKENS.export.PNG_WIDTH / CANVAS.WIDTH;
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    background: '#ffffff',
    font: { fontBuffers: FONT_BUFFERS, defaultFontFamily: FONT },
  });
  return withDpi(Buffer.from(resvg.render().asPng()), TOKENS.export.DPI);
}

function withDpi(buf, dpi) {
  const ppm = Math.round(dpi / 0.0254);
  const body = Buffer.alloc(9);
  body.writeUInt32BE(ppm, 0); body.writeUInt32BE(ppm, 4); body.writeUInt8(1, 8);
  const type = Buffer.from('pHYs');
  const len = Buffer.alloc(4); len.writeUInt32BE(9);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([type, body])) >>> 0);
  const ihdrEnd = 8 + 4 + 4 + 13 + 4;
  return Buffer.concat([buf.subarray(0, ihdrEnd), len, type, body, crc, buf.subarray(ihdrEnd)]);
}

export { ICONS, LOGOS, CANVAS };
