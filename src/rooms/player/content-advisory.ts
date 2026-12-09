/**
 * Settings → Player → Content advisory at start: as a movie or episode
 * starts, a short list in the top corner says what it has ("Nudity ·
 * Severe", "Violence · Moderate"), from the votes on IMDb's parents guide
 * (src-tauri/src/advisory.rs), then fades away by itself.
 *
 * It shows once per movie or episode opened, not after a seek, a pause or
 * another source of the same one. An episode uses its show's guide. Titles
 * known only by a TMDB id are looked up by TMDB first (with a TMDB key).
 * Nothing shows when IMDb has no votes, or when the answer comes in after
 * the first seconds of playback.
 */
import { invoke } from '@tauri-apps/api/core';
import { titleById } from '../../catalog/tmdb';
import type { Title } from '../../catalog/titles';
import { isRtl, t, type MessageKey } from '../../i18n';
import { h } from '../../lib/dom';
import { settings } from '../../lib/ipc';
import { reducedMotion } from '../../theme/appearance';
import './content-advisory.css';

export const CONTENT_ADVISORY_KEY = 'player.content-advisory';

/** IMDb's order, which ties keep. */
export const CATEGORIES = ['nudity', 'violence', 'profanity', 'alcohol', 'frightening'] as const;
export const SEVERITIES = ['severe', 'moderate', 'mild'] as const;
export type AdvisoryCategory = (typeof CATEGORIES)[number];
export type AdvisorySeverity = (typeof SEVERITIES)[number];
export interface Advisory {
  category: AdvisoryCategory;
  severity: AdvisorySeverity;
}

/** How long the list stays up. */
export const SHOWN_MS = 8000;
/** An answer that comes in later than this into playback is left out: the list would pop up mid-scene. */
export const LATE_MS = 5000;
/** How long after the list shows its rows go in. */
export const FILL_MS = 50;

export const CATEGORY_LABELS: Record<AdvisoryCategory, MessageKey> = {
  nudity: 'player.advisory.nudity',
  violence: 'player.advisory.violence',
  profanity: 'player.advisory.profanity',
  alcohol: 'player.advisory.alcohol',
  frightening: 'player.advisory.frightening',
};
export const SEVERITY_LABELS: Record<AdvisorySeverity, MessageKey> = {
  severe: 'player.advisory.severe',
  moderate: 'player.advisory.moderate',
  mild: 'player.advisory.mild',
};

/** Rust's answer as a list to show: known entries only, each category once, the most severe first. */
export function sortAdvisories(raw: unknown): Advisory[] {
  if (!Array.isArray(raw)) return [];
  const found = new Map<AdvisoryCategory, AdvisorySeverity>();
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { category, severity } = item as Record<string, unknown>;
    const c = CATEGORIES.find((x) => x === category);
    const s = SEVERITIES.find((x) => x === severity);
    if (c && s && !found.has(c)) found.set(c, s);
  }
  return [...found]
    .map(([category, severity]) => ({ category, severity }))
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
}

/** How a title is looked up: by its IMDb id, by its TMDB id (to find the IMDb one), or not at all. */
export function advisoryLookup(title: Pick<Title, 'id' | 'type'>): { imdb: string } | { tmdb: number; kind: 'movie' | 'tv' } | null {
  if (/^tt\d{1,10}$/.test(title.id)) return { imdb: title.id };
  const tmdb = /^tmdb:(\d{1,10})$/.exec(title.id);
  const id = tmdb ? Number(tmdb[1]) : 0;
  if (id > 0 && id <= 1_000_000_000) return { tmdb: id, kind: title.type === 'series' ? 'tv' : 'movie' };
  return null;
}

/** Live channels, catch-up and trailers have no advisory: only a movie or an episode does. */
export const noAdvisory = (request: { live?: boolean | undefined; replay?: boolean | undefined; trailer?: boolean | undefined }): boolean => !!(request.live || request.replay || request.trailer);

/** Whether a list that came in now still shows: playback hasn't started yet, or started only moments ago. */
export const stillDue = (startedAt: number | null, now: number): boolean => startedAt === null || now - startedAt <= LATE_MS;

async function imdbId(title: Title): Promise<string | null> {
  const lookup = advisoryLookup(title);
  if (!lookup) return null;
  if ('imdb' in lookup) return lookup.imdb;
  const found = await titleById({ tmdbId: lookup.tmdb, kind: lookup.kind });
  return found && /^tt\d{1,10}$/.test(found.id) ? found.id : null;
}

/** Where the list goes instead of the corner: below a title block already up there (Streaming's), in the player's pixels. */
export type AdvisoryAnchor = () => { top: number; start: number } | null;

export function createContentAdvisory(anchor: AdvisoryAnchor = () => null) {
  const bar = h('span', { class: 'content-advisory-bar', 'aria-hidden': 'true' });
  const list = h('ul', { class: 'content-advisory-list' });
  // The list reads in the language's direction; it stays in the player's left corner (the player is left to right, its back button too).
  // Read out as "Content advisory: Nudity · Severe, …" (an aria-label on a live region can be all a screen reader says).
  const lead = h('span', { class: 'content-advisory-lead' }, `${t('player.advisory.label')}:`);
  const card = h('div', { class: 'content-advisory', role: 'status', dir: isRtl() ? 'rtl' : 'ltr' }, bar, lead, list);
  const element = h('div', { class: 'content-advisory-layer', dir: 'ltr' }, card);
  let asked = 0;
  let found: Advisory[] = [];
  let startedAt: number | null = null;
  let done = false;
  let timer: number | undefined;
  let fill: number | undefined;

  function hide(): void {
    window.clearTimeout(timer);
    window.clearTimeout(fill);
    element.classList.remove('shown');
  }

  function show(): void {
    if (done || !found.length) return;
    done = true;
    const rows = found.map((a, i) => {
        const item = h(
          'li',
          { class: 'content-advisory-item' },
          h('span', { class: 'content-advisory-category' }, t(CATEGORY_LABELS[a.category])),
          h('span', { class: 'content-advisory-dot', 'aria-hidden': 'true' }, '·'),
          h('span', { class: 'content-advisory-severity', 'data-severity': a.severity }, t(SEVERITY_LABELS[a.severity])),
        );
        // Staggers the rows' entrance (content-advisory.css).
        item.style.setProperty('--i', String(i));
        return item;
      });
    list.replaceChildren();
    const below = anchor();
    if (below) {
      element.style.setProperty('--advisory-top', `${Math.round(below.top)}px`);
      element.style.setProperty('--advisory-start', `${Math.round(below.start)}px`);
    } else {
      element.style.removeProperty('--advisory-top');
      element.style.removeProperty('--advisory-start');
    }
    element.classList.remove('cut');
    element.classList.toggle('still', reducedMotion());
    element.classList.add('shown');
    // The rows go in once the region is visible, so screen readers announce them (the rows' entrance waits longer anyway).
    window.clearTimeout(fill);
    fill = window.setTimeout(() => list.replaceChildren(...rows), FILL_MS);
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, SHOWN_MS);
  }

  return {
    element,
    /** Another movie or episode: look up its guide (a show's own, for an episode). */
    newTitle(title: Title, skip: boolean): void {
      const id = ++asked;
      hide();
      found = [];
      startedAt = null;
      done = skip;
      if (skip) return;
      void settings
        .get(CONTENT_ADVISORY_KEY)
        .catch(() => undefined)
        .then((on) => (on === false ? null : imdbId(title)))
        .then((imdb) => (imdb ? invoke<unknown>('content_advisory', { imdbId: imdb }) : []))
        .then((raw) => {
          if (id !== asked) return;
          found = sortAdvisories(raw);
          if (startedAt !== null && stillDue(startedAt, Date.now())) show();
        })
        .catch((err: unknown) => console.warn('No content advisory', err));
    },
    /** The movie or episode is playing (its first frame): the list shows if it's in. */
    started(): void {
      if (startedAt !== null) return;
      startedAt = Date.now();
      show();
    },
    /** Something opens over the corner (a panel, picture-in-picture): the list goes and doesn't come back. */
    hide(): void {
      if (element.classList.contains('shown')) element.classList.add('cut');
      hide();
    },
  };
}
