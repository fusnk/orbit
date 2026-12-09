/**
 * The liquid glass's two settings (Settings → Appearance, with the Glass style): how strong its tint is in a light
 * theme and in a dark one, from 0 to 1.5 (1 is the material as designed). Each theme keeps its own pair, so
 * switching themes glides to that theme's value (glass.css registers --lg-scale, so it animates).
 *
 * Also switches the liquid glass on (data-liquid on the root) wherever the Glass style shows: not with Reduce
 * visual effects or on Android, which draw plates instead.
 */
import { settings } from '../lib/ipc';
import { isAndroid } from '../lib/platform';
import { currentThemeId } from './engine';
import { startGlassSampling } from './glass-sample';

export const GLASS_TINT_KEY = 'glass.tint';
export const TINT_MIN = 0;
export const TINT_MAX = 1.5;
export const TINT_DEFAULT = 1;

export type TintMode = 'light' | 'dark';
/** Per theme id, per mode. */
export type GlassTints = Record<string, Partial<Record<TintMode, number>>>;

let tints: GlassTints = {};

/** Keeps only theme ids with numbers in range (a backup can be hand-edited). */
export function parseGlassTints(value: unknown): GlassTints {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: GlassTints = {};
  for (const [id, pair] of Object.entries(value as Record<string, unknown>)) {
    if (typeof pair !== 'object' || pair === null || Array.isArray(pair)) continue;
    const kept: Partial<Record<TintMode, number>> = {};
    for (const mode of ['light', 'dark'] as const) {
      const n = (pair as Record<string, unknown>)[mode];
      if (typeof n === 'number' && Number.isFinite(n)) kept[mode] = Math.min(TINT_MAX, Math.max(TINT_MIN, n));
    }
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}

const modeNow = (): TintMode => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

/** The tint for a theme and mode (the current ones by default). */
export const glassTint = (mode: TintMode = modeNow(), id = currentThemeId()): number => tints[id]?.[mode] ?? TINT_DEFAULT;

function show(): void {
  const root = document.documentElement;
  const on = root.dataset.themeStyle === 'glass' && root.dataset.effects !== 'reduced' && !isAndroid;
  if (on) {
    if (root.dataset.liquid !== 'on') root.dataset.liquid = 'on';
    const value = String(glassTint());
    if (root.style.getPropertyValue('--lg-scale') !== value) root.style.setProperty('--lg-scale', value);
  } else if (root.dataset.liquid) {
    delete root.dataset.liquid;
  }
}

/** Saves one mode's tint for the current theme and shows it. */
export async function setGlassTint(mode: TintMode, value: number): Promise<void> {
  const id = currentThemeId();
  tints = { ...tints, [id]: { ...tints[id], [mode]: Math.min(TINT_MAX, Math.max(TINT_MIN, value)) } };
  show();
  await settings.set(GLASS_TINT_KEY, tints);
}

/** Loads the tints and keeps the liquid glass in step with the theme, its mode and the effects setting. */
export async function startGlassTint(): Promise<void> {
  tints = parseGlassTints(await settings.get(GLASS_TINT_KEY).catch(() => null));
  show();
  new MutationObserver(show).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-style', 'data-effects', 'style'] });
  startGlassSampling();
}
