/**
 * The phone remote's picker, in the page (Rust keeps and serves it, see
 * src-tauri/src/remote/picker.rs): Home's rows as Home has them, the mood
 * chips' picks, a Surprise Me pick, and a title's details. Everything comes
 * from the loaders Home and Surprise Me use, and passes the profile's
 * content limit (`allowedTitles`) as Home's rows do; Play and Add to
 * library check it again, as opening a search result does.
 *
 * To watch on the phone itself: a search fills the picker's search shelf,
 * and a title's (or episode's) sources are found as Play finds them and
 * handed to Rust, which streams the one the phone picks (phone_stream.rs).
 */
import { invoke } from '@tauri-apps/api/core';
import { allowedTitles, verdictFor } from '../catalog/parental';
import { loadMeta, usableAddons } from '../catalog/service';
import { tmdbConnected } from '../catalog/tmdb';
import { browsableCatalogs, displayYear, runtimeLabel, type Title } from '../catalog/titles';
import { toast } from '../components/toast';
import { t } from '../i18n';
import { inLibrary, toggleLibrary } from '../library/library';
import { MAX_PICKER_MOODS, MAX_PICKER_ROWS, MAX_PICKER_TITLES, pickDetails, pickTitle, type PickerShelf, type RemoteCommand } from '../lib/remote';
import { settleWithin, withTimeout } from '../lib/timeout';
import { quickSurprise } from '../rooms/discover/surprise';
import { moodChips, type MoodChip } from '../rooms/home/chip-rows';
import { HOME_FEEDS_KNOWN, homeFeeds, type RowFeed } from '../rooms/home/feeds';
import { settings } from '../lib/ipc';
import { episodeState, recordProgress, resumePosition } from '../library/watch';
import type { EpisodeRef } from '../rooms/detail/title-actions';
import { findTitles } from './remote-find';
import { episodeName, hiddenFor } from '../library/spoilers';
import { startsOver } from '../library/resume-mode';

/** A row, mood or details that take longer are left out (or shown as failed), so the phone isn't left waiting. */
const LOAD_WAIT_MS = 10_000;
/** How long the addons get to answer for a title's sources to watch on the phone. */
const SOURCES_WAIT_MS = 20_000;
/** Sources the phone gets (Rust caps them at this too). */
const MAX_PHONE_SOURCES = 30;
/** How long a request waits for Home's first draw (at startup) for its rows. */
const HOME_WAIT_MS = 8000;
/** Titles a row is filtered from: more than it shows, as some may fall to the content limit. */
const ROW_POOL = MAX_PICKER_TITLES * 2;

export type PickerCommand = Extract<RemoteCommand, { kind: 'browse' | 'mood' | 'surprise' | 'details' | 'pick' | 'find' | 'sources' }>;

/** The titles on each shelf, by the request that filled it (Rust's numbers, so a command finds the same title). */
const shelves: Record<PickerShelf, { id: number; rows: Title[][] } | null> = { home: null, mood: null, surprise: null, search: null };
/** The mood chips the phone was offered. */
let chips: MoodChip[] = [];
/** The title whose details the phone shows, once fully loaded. */
let shown: { id: number; title: Title } | null = null;

/** Only what the profile's content limit allows, as Home's rows show. */
const allowedRow = async (titles: readonly Title[]): Promise<Title[]> => (await allowedTitles(titles.slice(0, ROW_POOL))).slice(0, MAX_PICKER_TITLES);

const toPick = (title: Title) => pickTitle({ ...title, year: displayYear(title.year) });

/** Home's rows, waiting briefly for its first draw. */
async function homeRows(): Promise<RowFeed[]> {
  const known = homeFeeds();
  if (known) return known();
  // Removed if Home doesn't draw in time, so requests while it never does don't pile up listeners.
  const stop = new AbortController();
  const drawn = new Promise<void>((resolve) => document.addEventListener(HOME_FEEDS_KNOWN, () => resolve(), { once: true, signal: stop.signal }));
  await settleWithin(drawn, HOME_WAIT_MS, undefined);
  stop.abort();
  return (await homeFeeds()?.()) ?? [];
}

/** The chips Home offers, from the same catalogs. */
async function offeredChips(): Promise<MoodChip[]> {
  const refs = browsableCatalogs(await usableAddons()).filter((ref) => ref.catalog.type === 'movie' || ref.catalog.type === 'series');
  return (await moodChips(refs, await tmdbConnected())).chips.slice(0, MAX_PICKER_MOODS);
}

/** Newer than what the shelf holds (an older request finishing last is dropped, as Rust drops it). */
const newest = (shelf: PickerShelf, id: number) => !shelves[shelf] || id >= shelves[shelf].id;

async function browse(id: number): Promise<void> {
  let rows: { title: string; titles: Title[] }[] = [];
  let offered: MoodChip[] = [];
  let failed = false;
  try {
    const [feeds, moods] = await Promise.all([homeRows(), offeredChips().catch(() => [])]);
    offered = moods;
    // A few extra, as some rows may come back empty.
    const loaded = await Promise.all(
      feeds.slice(0, MAX_PICKER_ROWS * 2).map(async (feed) => ({ title: feed.title, titles: await settleWithin(feed.load().then(allowedRow), LOAD_WAIT_MS, [] as Title[]) })),
    );
    rows = loaded.filter((row) => row.titles.length).slice(0, MAX_PICKER_ROWS);
  } catch (err) {
    console.warn('Phone remote: could not load Home’s rows', err);
    failed = true;
  }
  if (!newest('home', id)) return;
  shelves.home = { id, rows: rows.map((row) => row.titles) };
  chips = offered;
  await invoke('remote_picker_home', {
    id,
    rows: rows.map((row) => ({ title: row.title, titles: row.titles.map(toPick) })),
    moods: offered.map((chip) => ({ id: chip.chip, label: chip.label })),
    failed,
  });
}

/** A mood's row, a search's results, or the surprise: one row of titles. */
async function single(shelf: 'mood' | 'surprise' | 'search', id: number, load: () => Promise<{ titles: Title[]; failed: boolean }>): Promise<void> {
  let titles: Title[] = [];
  let failed: boolean;
  try {
    ({ titles, failed } = await withTimeout(load(), LOAD_WAIT_MS, 'Phone remote picks'));
  } catch (err) {
    console.warn('Phone remote: could not load picks', err);
    failed = true;
  }
  if (!newest(shelf, id)) return;
  shelves[shelf] = { id, rows: [titles] };
  await invoke('remote_picker_titles', { shelf, id, titles: titles.map(toPick), failed });
}

async function moodRow(chip: string): Promise<{ titles: Title[]; failed: boolean }> {
  const found = chips.find((c) => c.chip === chip);
  return { titles: found ? await allowedRow(await found.load()) : [], failed: false };
}

async function surprise(media: 'movie' | 'series'): Promise<{ titles: Title[]; failed: boolean }> {
  // quickSurprise only picks among titles the content limit allows.
  const { pick, failed } = await quickSurprise(media);
  return { titles: pick ? [pick] : [], failed };
}

const titleAt = (from: PickerShelf, shelf: number, row: number, index: number): Title | undefined => (shelves[from]?.id === shelf ? shelves[from].rows[row]?.[index] : undefined);

/** A show's seasons with each episode named as Orbit's own pages name it: "Episode 4" while spoiler protection hides it. */
const spoilerSafe = (title: Title): Title['seasons'] =>
  title.seasons?.map((season) => ({
    ...season,
    episodes: season.episodes.map((episode) => ({ ...episode, title: episodeName(episode.number, episode.title, hiddenFor(episodeState(title, season.number, episode).kind).title) })),
  }));

const sendDetails = (at: { id: number; title: Title }) =>
  invoke('remote_picker_details', { id: at.id, details: pickDetails({ ...at.title, year: displayYear(at.title.year), seasons: spoilerSafe(at.title) }, runtimeLabel(at.title.runtime), inLibrary(at.title.id)), failed: false });

async function details(command: Extract<PickerCommand, { kind: 'details' }>): Promise<void> {
  const title = titleAt(command.from, command.shelf, command.row, command.index);
  if (!title) return void (await invoke('remote_picker_details', { id: command.id, details: null, failed: true }));
  // The full title (a show's seasons, a runtime) when its addon answers in time; what the row had otherwise.
  const full = await settleWithin(loadMeta(title.type, title.id), LOAD_WAIT_MS, null);
  if (shown && command.id < shown.id) return;
  shown = { id: command.id, title: full ?? title };
  await sendDetails(shown);
}

async function pick(command: Extract<PickerCommand, { kind: 'pick' }>, play: (title: Title) => void): Promise<void> {
  const listed = titleAt(command.from, command.shelf, command.row, command.index);
  if (!listed) return;
  // The details' fuller copy when it's that title (a show's episodes are loaded already).
  const title = shown?.title.id === listed.id ? shown.title : listed;
  // The rows were within the limit; checked again in case it changed since.
  if ((await verdictFor(title)) === 'blocked') return toast(t('parental.blocked.toast', { name: title.name }));
  if (command.action === 'play') return play(title);
  if (!inLibrary(title.id) && !(await toggleLibrary(title))) return;
  if (shown?.title.id === title.id) await sendDetails(shown);
}

/** What each recent sources request was for, so the phone's progress lands on that movie or episode. */
const watchedOnPhone = new Map<number, { title: Title; episode: EpisodeRef | undefined }>();
const MAX_WATCHED = 8;

/** How far the phone got watching sources request `sources`: recorded as Orbit's own player records it. */
export function phoneProgress(sources: number, position: number, duration: number): void {
  const watched = watchedOnPhone.get(sources);
  if (watched) recordProgress(watched.title, watched.episode, position, duration);
}

/** Settings → Audio & Subtitles as file codes in order ("en,eng"), for the phone's first pick of tracks. */
async function phoneLanguages(): Promise<{ audio: string; subtitles: string; forcedOnly: boolean }> {
  const { LANGUAGE_SETTINGS, mpvLanguages, parseAudioLanguage, parseLanguages } = await import('../rooms/player/preferred-language');
  const [audio, subtitles, forcedOnly] = await Promise.all([settings.get(LANGUAGE_SETTINGS.audio), settings.get(LANGUAGE_SETTINGS.subtitle), settings.get(LANGUAGE_SETTINGS.forcedOnly)]);
  const chosen = parseAudioLanguage(audio);
  return { audio: chosen ? mpvLanguages(chosen) : '', subtitles: mpvLanguages(parseLanguages(subtitles)), forcedOnly: forcedOnly === true };
}

/** A show's episode by its numbers, from the title's own list. */
function episodeAt(title: Title, season: number, number: number): EpisodeRef | undefined {
  const episode = title.seasons?.find((s) => s.number === season)?.episodes.find((e) => e.number === number);
  return episode ? { season, episode } : undefined;
}

/**
 * A movie's or episode's sources, to watch on the phone: the ones Play would
 * pick from, best first, that this PC can stream (web addresses, and torrents
 * when they're allowed; not a download). The addresses go to Rust only; the
 * phone gets labels.
 */
async function sources(command: Extract<PickerCommand, { kind: 'sources' }>): Promise<void> {
  let found: { label: string; meta: string; addon: string; url: string; headers: Record<string, string> | null; torrent: { upload: boolean; episode: unknown } | null }[] = [];
  let resume = 0;
  let languages: Awaited<ReturnType<typeof phoneLanguages>> | null = null;
  let failed = false;
  try {
    const listed = titleAt(command.from, command.shelf, command.row, command.index);
    if (!listed) throw new Error('That title is no longer listed');
    // The details' fuller copy (a show's episodes), or the full title now.
    const title = shown?.title.id === listed.id ? shown.title : ((await settleWithin(loadMeta(listed.type, listed.id), LOAD_WAIT_MS, null)) ?? listed);
    // The rows were within the limit; checked again in case it changed since.
    if ((await verdictFor(title)) === 'blocked') {
      toast(t('parental.blocked.toast', { name: title.name }));
      throw new Error('Blocked by the content limit');
    }
    // Loaded when first needed: the player and the title page come with them.
    const [{ resolveSources }, { nextEpisode }, { torrentMode }, { episodeHint }] = await Promise.all([
      import('../rooms/detail/streams'),
      import('../rooms/detail/title-actions'),
      import('../rooms/detail/ranking-prefs'),
      import('../lib/torrent-files'),
    ]);
    const episode = command.season !== null && command.episode !== null ? episodeAt(title, command.season, command.episode) : title.type === 'series' ? nextEpisode(title) : undefined;
    if (title.type === 'series' && !episode) throw new Error('No such episode');
    watchedOnPhone.set(command.id, { title, episode });
    while (watchedOnPhone.size > MAX_WATCHED) watchedOnPhone.delete(watchedOnPhone.keys().next().value!);
    // As Orbit's own player: with Resume on "Start over" it starts from the beginning.
    resume = startsOver() ? 0 : resumePosition(title, episode?.episode);
    languages = await phoneLanguages().catch(() => null);
    const playable = await resolveSources(title, episode, AbortSignal.timeout(SOURCES_WAIT_MS));
    // A torrent only when Settings → Playback allows them (they're listed then): it plays through Orbit's torrent engine.
    const torrent = { upload: torrentMode() === 'share', episode: episodeHint(title, episode) ?? null };
    found = playable
      .filter((source) => /^https?:\/\//i.test(source.url) || (source.url.startsWith('magnet:?') && torrentMode() !== 'off'))
      .slice(0, MAX_PHONE_SOURCES)
      .map((source) => ({ label: source.label, meta: source.meta, addon: source.addon, url: source.url, headers: source.headers ?? null, torrent: source.url.startsWith('magnet:?') ? torrent : null }));
  } catch (err) {
    console.warn('Phone remote: could not find sources to watch on the phone', err);
    failed = true;
  }
  await invoke('remote_phone_sources', { id: command.id, sources: found, resume: resume > 0 ? resume : null, languages, failed });
}

/** Runs one of the picker's commands; `play` is Orbit's own Play (the same one search results use). */
export function runPicker(command: PickerCommand, play: (title: Title) => void): Promise<void> {
  switch (command.kind) {
    case 'browse':
      return browse(command.id);
    case 'mood':
      return single('mood', command.id, () => moodRow(command.mood));
    case 'surprise':
      return single('surprise', command.id, () => surprise(command.media));
    case 'details':
      return details(command);
    case 'pick':
      return pick(command, play);
    case 'find':
      return single('search', command.id, () => findTitles(command.query));
    case 'sources':
      return sources(command);
  }
}
