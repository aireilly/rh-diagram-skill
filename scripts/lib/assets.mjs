// Loads the shape manifest, design tokens, fonts and SVG sources from ../../assets.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ASSETS = join(ROOT, 'assets');

const readJson = (p) => JSON.parse(readFileSync(join(ASSETS, p), 'utf8'));

export const TOKENS = readJson('tokens.json');
export const SHAPES = readJson('shapes.json');
export const ICONS = SHAPES.icons;
export const LOGOS = SHAPES.logos;
export const COLORS = TOKENS.colors;

export const getIcon = (id) => ICONS.find((i) => i.id === id);
export const getLogo = (id) => LOGOS.find((l) => l.id === id);

const iconCache = new Map();
/** { viewBox, inner } for an icon id, read from assets/icons/<id>.svg. */
export function iconSource(id) {
  if (iconCache.has(id)) return iconCache.get(id);
  const icon = getIcon(id);
  if (!icon) return undefined;
  const svg = readFileSync(join(ASSETS, icon.file), 'utf8');
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? `0 0 ${icon.width} ${icon.height}`;
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const src = { viewBox, inner };
  iconCache.set(id, src);
  return src;
}

const logoCache = new Map();
/** Logo as a base64 data URI so SVG output is self-contained. */
export function logoDataUri(id) {
  if (logoCache.has(id)) return logoCache.get(id);
  const logo = getLogo(id);
  if (!logo) return undefined;
  const uri = `data:image/svg+xml;base64,${readFileSync(join(ASSETS, logo.file)).toString('base64')}`;
  logoCache.set(id, uri);
  return uri;
}

export const FONT_FILES = [
  'RedHatText-Regular.ttf', 'RedHatText-Medium.ttf', 'RedHatText-Bold.ttf',
  'RedHatMono-Regular.ttf', 'RedHatMono-Medium.ttf', 'RedHatMono-Bold.ttf',
].map((f) => join(ASSETS, 'fonts', f)).filter(existsSync);
