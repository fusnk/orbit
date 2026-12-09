/**
 * Getting a title's page ready before it's opened, from the person's intent: the mouse resting on its card, or
 * the keyboard's focus staying on it. A title page shows its banner only once the full details, TMDB's text and
 * the where-to-watch logos are in and the banner's picture has loaded (index.ts `showHero`), so a page opened
 * cold waited for all of that after the click. Asked here first, through the same caches the page reads
 * (catalog/service.ts `loadMeta`, catalog/extras.ts, catalog/title-topics.ts, the browser's image cache), the
 * page finds them waiting.
 *
 * Kept small on purpose:
 * - Only a rest counts: a mouse passing over a row, or arrows held down it, asks for nothing.
 * - The details and TMDB's text (small JSON) come first; the banner's picture (the big download) only after a
 *   longer rest.
 * - At most two titles at a time, the newest first; ones still waiting when the person moves on are dropped.
 * - At most 30 titles and 12 banner pictures a minute, the last six pictures kept (loaded, not decoded).
 * - Nothing at all while the player shows (a stream needs the bandwidth), while the window is hidden or out of
 *   focus, offline, or when the system asks to save data.
 * - Never sources, streams or anything that plays: those wait for Play.
 */
import { onAddonsChange } from '../../addons/registry';
import { playerShowing } from '../../app/player-gate';
import { pageUnseen } from '../../app/window-activity';
import { warmExtras } from '../../catalog/extras';
import { loadMeta } from '../../catalog/service';
import { titleTopics } from '../../catalog/title-topics';
import type { Title } from '../../catalog/titles';
import { warmPerson, withImdbId } from '../../catalog/tmdb';
import { titleOfCard } from '../../components/cards';
import { fullSizeArt } from '../../lib/full-size-art';
import { appearance } from '../../theme/appearance';

/** How long the mouse rests on a card before its details are asked for. */
export const DATA_REST_MS = 150;
/** How long before its banner picture is fetched too (a much bigger download than the details). */
export const ART_REST_MS = 450;
/** How long the keyboard's focus stays on a card before its details are asked for (held arrows move on sooner). */
export const FOCUS_REST_MS = 300;
/** Titles warmed at once; and waiting, newest first (older ones are dropped). */
const MAX_ACTIVE = 2;
const MAX_WAITING = 3;
/** Titles remembered as warmed, so resting on one again asks for nothing. */
const MAX_WARMED = 80;
/** Banner pictures kept loaded, for the page to draw at once. */
const MAX_PICTURES = 6;
/** Banner pictures fetched ahead per minute: on a 4K screen each is TMDB's full-size file (several MB). */
const PICTURES_PER_MINUTE = 12;
/** Warm-ups allowed per minute, whatever the person does (a request storm can't come from here). */
const PER_MINUTE = 30;

export type WarmLevel = 'data' | 'art';

interface Job {
  key: string;
  title: Title;
  art: boolean;
  /** The person moved on before it started (dropped) or while it ran (its picture is skipped). */
  cancelled: boolean;
}

const waiting: Job[] = [];
let active = 0;
/** What's done or under way per title: its data, and whether its picture was asked for. */
const warmed = new Map<string, { art: boolean }>();
// Other addons may answer differently (and the catalog's own cache is dropped then too): warmed again.
onAddonsChange(() => warmed.clear());
/** Banner pictures loaded ahead, by address: held so the browser keeps them decoded. */
const pictures = new Map<string, HTMLImageElement>();
/** When each recent warm-up started, and each picture fetched ahead (the last minute's). */
const starts: number[] = [];
const pictureStarts: number[] = [];

/** Counters, for the tests and for reading in the console while measuring. */
export const warmStats = { asked: 0, started: 0, dropped: 0, skipped: 0, pictures: 0, pictureFailures: 0 };

const keyOf = (title: Pick<Title, 'id' | 'type'>) => `${title.type}|${title.id}`;

/** Why nothing should be warmed now, if anything. */
function heldBack(): boolean {
  if (playerShowing() || pageUnseen() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return true;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/** Room left in this minute's budget (and forgets starts older than a minute). */
function withinBudget(now: number, list = starts, max = PER_MINUTE): boolean {
  while (list.length && now - list[0]! > 60_000) list.shift();
  return list.length < max;
}

/**
 * Warms `title`'s page: its data, and with `art` its banner picture. Returns a cancel for when the person moves
 * on (the card left, focus gone): a warm-up not started yet is dropped, one under way skips its picture.
 */
export function warmTitle(title: Title, level: WarmLevel): () => void {
  warmStats.asked++;
  const key = keyOf(title);
  const done = warmed.get(key);
  if (done && (done.art || level === 'data')) return () => undefined;
  if (heldBack()) {
    warmStats.skipped++;
    return () => undefined;
  }
  // Already waiting: brought to the front (and given its picture if asked now).
  const queued = waiting.findIndex((job) => job.key === key);
  let job: Job;
  if (queued >= 0) {
    job = waiting.splice(queued, 1)[0]!;
    job.art ||= level === 'art';
  } else job = { key, title, art: level === 'art', cancelled: false };
  waiting.unshift(job);
  while (waiting.length > MAX_WAITING) {
    waiting.pop()!.cancelled = true;
    warmStats.dropped++;
  }
  pump();
  return () => {
    job.cancelled = true;
    const at = waiting.indexOf(job);
    if (at >= 0) {
      waiting.splice(at, 1);
      warmStats.dropped++;
    }
  };
}

function pump(): void {
  while (active < MAX_ACTIVE && waiting.length) {
    const now = Date.now();
    if (heldBack() || !withinBudget(now)) {
      // Not now: what's waiting is dropped rather than kept for later (the person will have moved on by then).
      warmStats.dropped += waiting.length;
      for (const job of waiting.splice(0)) job.cancelled = true;
      return;
    }
    const job = waiting.shift()!;
    starts.push(now);
    active++;
    warmStats.started++;
    void run(job).finally(() => {
      active--;
      pump();
    });
  }
}

async function run(job: Job): Promise<void> {
  const previous = warmed.get(job.key);
  remember(job.key, { art: previous?.art ?? false });
  // The page's own requests, in its own caches: details from the addons, TMDB's text and logos.
  const details = loadMeta(job.title.type, job.title.id).catch(() => {
    // Not kept as warmed: resting on it again tries again (the failure itself isn't cached either).
    warmed.delete(job.key);
    return undefined;
  });
  const lookup = withImdbId(job.title).catch(() => null);
  const asks: Promise<unknown>[] = [details, lookup.then((found) => (found ? warmExtras(found) : null)).catch(() => null)];
  if (appearance().whereToWatch) asks.push(lookup.then((found) => (found ? titleTopics(found) : null)).catch(() => null));
  await Promise.all(asks);
  if (!job.art || job.cancelled || heldBack()) return;
  const full = await details;
  // As the page chooses it (index.ts `keptBackdrop` with `backdropImage`): the details' backdrop over the
  // catalog's, at the banner's size; the poster when there's none.
  const title = full ? { ...full, poster: full.poster ?? job.title.poster } : job.title;
  const src = title.background ? fullSizeArt(title.background) : title.poster;
  const urls = [src, title.logo].filter((url): url is string => !!url && /^https?:\/\//.test(url));
  remember(job.key, { art: true });
  // Not waited for: a picture that stalls mustn't hold a place in the queue. Their number is bounded by
  // MAX_PICTURES (an older one still loading stops) and the per-minute budget.
  for (const url of urls) void loadPicture(url);
}

function remember(key: string, state: { art: boolean }): void {
  warmed.delete(key);
  warmed.set(key, state);
  while (warmed.size > MAX_WARMED) warmed.delete(warmed.keys().next().value!);
}

/**
 * Loads `src` once, and keeps it (the last few) so the page's own picture of the same address is complete the
 * moment it's made (the document's list of available images). Not decoded here: a decoded 4K backdrop is tens of
 * megabytes held for a page that may never open; the page's own picture decodes off the main thread as it shows.
 */
function loadPicture(src: string): Promise<void> {
  const known = pictures.get(src);
  if (known) {
    pictures.delete(src);
    pictures.set(src, known);
    return Promise.resolve();
  }
  const now = Date.now();
  if (!withinBudget(now, pictureStarts, PICTURES_PER_MINUTE)) return Promise.resolve();
  pictureStarts.push(now);
  const img = new Image();
  img.decoding = 'async';
  // Below what the person is looking at: the page's own pictures come first.
  img.fetchPriority = 'low';
  img.src = src;
  pictures.set(src, img);
  while (pictures.size > MAX_PICTURES) {
    const [oldest, dropped] = pictures.entries().next().value!;
    pictures.delete(oldest);
    // One still loading stops downloading.
    if (!dropped.complete) dropped.src = '';
  }
  warmStats.pictures++;
  return new Promise<void>((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => {
      // A picture that didn't come isn't kept: the page asks for it again (and fails or shows it itself).
      warmStats.pictureFailures++;
      if (pictures.get(src) === img) pictures.delete(src);
      resolve();
    }, { once: true });
  });
}

/** Forgets everything warmed (tests; a profile switch reloads the window anyway). */
export function resetWarm(): void {
  for (const job of waiting.splice(0)) job.cancelled = true;
  warmed.clear();
  for (const img of pictures.values()) if (!img.complete) img.src = '';
  pictures.clear();
  starts.length = 0;
  pictureStarts.length = 0;
  Object.assign(warmStats, { asked: 0, started: 0, dropped: 0, skipped: 0, pictures: 0, pictureFailures: 0 });
}

/** How long after the page last scrolled a card arriving under a resting mouse isn't taken as aimed at. */
const SCROLL_QUIET_MS = 200;

/** Controls other than cards that open a title page (Home banner's Details), with the title they open now. */
const targets = new WeakMap<Element, () => Title | undefined>();
/** Cast cards, with the TMDB id of the person whose page they open. */
const personTargets = new WeakMap<Element, number>();

/** Lets `el` warm the page of whatever title `title` names when the person rests on it, like a card. */
export function warmTarget(el: HTMLElement, title: () => Title | undefined): void {
  targets.set(el, title);
  el.dataset.warm = '';
}

/** Lets a cast card warm its person's page (TMDB's details and credits; small JSON, no pictures). */
export function warmPersonTarget(el: HTMLElement, id: number): void {
  personTargets.set(el, id);
  el.dataset.warm = '';
}

/** Warms a person's page: within the same limits as titles (held back, the per-minute budget), once per person. */
function warmPersonNow(id: number): void {
  const key = `person|${id}`;
  if (warmed.has(key) || heldBack() || !withinBudget(Date.now())) return;
  starts.push(Date.now());
  remember(key, { art: true });
  warmStats.started++;
  void warmPerson(id).then((raw) => raw === null && warmed.delete(key));
}

/** What resting on `card` warms. */
type Warmable = { card: Element; title: Title } | { card: Element; person: number };

/** The browsing card (or other warm target) `target` is in, with what it stands for. */
function cardAt(target: EventTarget | null): Warmable | null {
  const card = target instanceof Element ? target.closest('.card, [data-warm]') : null;
  if (!card) return null;
  const person = personTargets.get(card);
  if (person !== undefined) return { card, person };
  const title = card.classList.contains('card') ? titleOfCard(card) : targets.get(card)?.();
  return title ? { card, title } : null;
}

/** One card being aimed at: its rest timers and the warm-ups they started. */
interface Aim {
  card: Element;
  timers: number[];
  cancels: (() => void)[];
}

function stop(aim: Aim | null): null {
  if (!aim) return null;
  for (const timer of aim.timers) window.clearTimeout(timer);
  for (const cancel of aim.cancels) cancel();
  return null;
}

function aimAt(found: Warmable, rests: [number, WarmLevel][]): Aim {
  const aim: Aim = { card: found.card, timers: [], cancels: [] };
  if ('person' in found) aim.timers.push(window.setTimeout(() => warmPersonNow(found.person), rests[0]![0]));
  else for (const [ms, level] of rests) aim.timers.push(window.setTimeout(() => aim.cancels.push(warmTitle(found.title, level)), ms));
  return aim;
}

let installed = false;

/**
 * Watches for the person resting the mouse on a card, keeping focus on one, or pressing one, and warms its page
 * (see the top of this file). One set of listeners on the document, for every card on every page.
 */
export function installWarmIntent(): void {
  if (installed) return;
  installed = true;
  let pointer: Aim | null = null;
  let focus: Aim | null = null;
  let scrolledAt = 0;
  document.addEventListener('scroll', () => (scrolledAt = performance.now()), { capture: true, passive: true });
  const aimPointer = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const found = cardAt(event.target);
    if (!found) {
      pointer = stop(pointer);
      return;
    }
    if (pointer?.card === found.card) return;
    pointer = stop(pointer);
    // A card the page scrolled under a still mouse: only once the mouse itself moves on it.
    if (event.type === 'pointerover' && performance.now() - scrolledAt < SCROLL_QUIET_MS) return;
    pointer = aimAt(found, [
      [DATA_REST_MS, 'data'],
      [ART_REST_MS, 'art'],
    ]);
  };
  document.addEventListener('pointerover', aimPointer, { passive: true });
  document.addEventListener('pointermove', (event) => {
    if (!pointer || !pointer.card.contains(event.target as Node)) aimPointer(event);
  }, { passive: true });
  document.addEventListener('pointerout', (event) => {
    if (pointer && !(event.relatedTarget instanceof Node && pointer.card.contains(event.relatedTarget))) pointer = stop(pointer);
  }, { passive: true });
  // The press itself: the page opens on the click a moment later, and its details are asked for now. Not its
  // picture: a press is also how a row is dragged sideways (components/drag-scroll.ts), and the page asks for
  // its own picture as soon as it opens anyway.
  document.addEventListener('pointerdown', (event) => {
    const found = event.button === 0 ? cardAt(event.target) : null;
    if (found && 'person' in found) warmPersonNow(found.person);
    else if (found) warmTitle(found.title, 'data');
  }, { capture: true, passive: true });
  document.addEventListener('focusin', (event) => {
    const found = cardAt(event.target);
    if (found?.card === focus?.card) return;
    focus = stop(focus);
    // Focus from a click comes with the press (above); only the keyboard's or a controller's rests are watched here.
    if (!found || !(found.card as HTMLElement).matches(':focus-visible')) return;
    focus = aimAt(found, [
      [FOCUS_REST_MS, 'data'],
      [FOCUS_REST_MS + ART_REST_MS, 'art'],
    ]);
  });
  document.addEventListener('focusout', (event) => {
    if (focus && !(event.relatedTarget instanceof Node && focus.card.contains(event.relatedTarget))) focus = stop(focus);
  });
}
