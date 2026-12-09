import type { RoomContext } from '../../app/router';
import { blockedTitles, blockTitle, isBlocked, MAX_BLOCKED, restoreBlocked, unblockTitle } from '../../catalog/blocked';
import { loadMeta } from '../../catalog/service';
import { episodic, isShowType, type Episode, type Title } from '../../catalog/titles';
import type { MenuItem } from '../../components/menu';
import { toast } from '../../components/toast';
import { t } from '../../i18n';
import { inLibrary, libraryEntry, restoreLibrary, toggleLibrary } from '../../library/library';
import { dequeue, dequeueTitle, enqueue, episodeQueued, queueItems, titleQueued, type Placement } from '../../library/queue';
import { openListPicker } from '../lists/lists';
import { openCollectionPicker } from '../collections/picker';
import { episodeState, hideFromContinue, isWatched, movieProgress, removeFromContinue, resumePosition, resumingVideoId, setWatched, watchRecord } from '../../library/watch';
import { hiddenFor } from '../../library/spoilers';
import { icon } from '../../components/icons';
import { formatTime } from '../player/format';
import { pickShuffled, shuffleEpisodes } from '../player/shuffle';
import { pageLeft } from './page-left';
import { playTitle } from './streams';
import { startsOver } from '../../library/resume-mode';

export interface EpisodeRef {
  season: number;
  episode: Episode;
}

/**
 * The episode Play should start: the one Continue Watching resumes, else the
 * one it names as next (a finished show being watched again has that one
 * marked watched, so the states below can't tell it apart), else up next,
 * else one left in progress, else the first unwatched aired one; with all
 * watched, the first aired one again (unless more are still to come: see
 * `caughtUpNext`). An unwatched special (season 0) is
 * never the pick while the show has regular episodes: caught up, Play offered
 * "S0 · E1", a behind-the-scenes extra. None while nothing has aired.
 */
export function nextEpisode(title: Title): EpisodeRef | undefined {
  const all = (title.seasons ?? []).flatMap((s) => s.episodes.map((episode) => ({ season: s.number, episode })));
  const regular = all.filter((ref) => ref.season !== 0);
  const kinds = [...regular, ...all.filter((ref) => ref.season === 0)].map((ref) => ({ ref, kind: episodeState(title, ref.season, ref.episode).kind }));
  // An episode abandoned long ago mustn't win over the one being watched now, which may be one
  // marked watched and being watched again (as Continue Watching shows it).
  const resuming = resumingVideoId(title.id);
  const next = watchRecord(title.id)?.next?.videoId;
  return (
    kinds.find((k) => (k.kind === 'in-progress' || k.kind === 'watched') && k.ref.episode.id === resuming)?.ref ??
    kinds.find((k) => k.ref.episode.id === next && k.kind !== 'unaired')?.ref ??
    kinds.find((k) => k.kind === 'up-next')?.ref ??
    kinds.find((k) => k.kind === 'in-progress')?.ref ??
    kinds.find((k) => k.kind === 'unwatched' && (k.ref.season !== 0 || !regular.length))?.ref ??
    // Caught up on a show still airing: nothing to play until the next one is out (it offered "S1 · E1", a restart).
    (caughtUpNext(title) ? undefined : regular.find((ref) => !ref.episode.airs) ?? all.find((ref) => !ref.episode.airs))
  );
}

/**
 * The next episode still to come of a show whose aired episodes have all been
 * watched (Dexter: Resurrection with E5 out tomorrow), else none: Play waits
 * for it rather than starting again from the first one.
 */
export function caughtUpNext(title: Title): EpisodeRef | undefined {
  const regular = (title.seasons ?? []).filter((s) => s.number !== 0).flatMap((s) => s.episodes.map((episode) => ({ season: s.number, episode })));
  const kinds = regular.map((ref) => episodeState(title, ref.season, ref.episode).kind);
  if (!kinds.includes('watched') || kinds.some((kind) => kind !== 'watched' && kind !== 'unaired')) return undefined;
  return regular[kinds.indexOf('unaired')];
}

/** Play's icon: a clock while there's nothing out to play yet (a play triangle on a button that can't play read as broken). */
export const playIcon = (title: Title): SVGSVGElement => (nothingAired(title) ? icon('clock') : icon('play', { filled: true }));

/** Play's label while there's nothing to play: "Caught up · S2 · E5 · Airs tomorrow", else "Not yet aired". */
export function waitingLabel(title: Title): string {
  const next = caughtUpNext(title);
  if (!next) return t('titles.detail.not-aired');
  const code = { season: next.season, episode: next.episode.number };
  // With air dates hidden as spoilers, the day isn't said here either.
  const airs = hiddenFor('unaired').airDate ? undefined : next.episode.airs;
  return airs ? t('titles.actions.caught-up-airs', { ...code, airs }) : t('titles.actions.caught-up', code);
}

/**
 * A show with nothing out to start: episodes listed but none out yet (see `nextEpisode`), or its details known and
 * listing no episode at all (a show announced before any is out: Cinemeta sends it with an empty episode list).
 * Play offered "Play" on the latter and asked the addons for the show itself as if it were a movie. A show whose
 * addon names the one video to ask for (`defaultVideoId`) can still play.
 */
export function nothingAired(title: Title): boolean {
  if (title.type === 'series' && title.seasons !== undefined && !title.seasons.some((s) => s.episodes.length)) return !title.defaultVideoId;
  return !!title.seasons?.some((s) => s.episodes.length) && !nextEpisode(title);
}

/**
 * "Play", "Continue at 42:10", "Play S2 · E2" or "Continue S1 · E3 at 12:04" ("Resume…" if the spot isn't known).
 * With Resume set to "Start over" the player starts from the beginning, so it never says where it continues.
 */
export function primaryLabel(title: Title): string {
  if (!episodic(title)) {
    if (!(movieProgress(title) > 0) || startsOver()) return t('titles.actions.play');
    const at = resumePosition(title);
    return at > 0 ? t('titles.actions.continue-at', { time: formatTime(at) }) : t('titles.actions.resume');
  }
  // A show's card, banner or top result: a catalog preview, without its episode list.
  if (!title.seasons) return previewLabel(title);
  const ref = nextEpisode(title);
  if (!ref) return nothingAired(title) ? waitingLabel(title) : t('titles.actions.play');
  const code = { season: ref.season, episode: ref.episode.number };
  if (startsOver() || (episodeState(title, ref.season, ref.episode).kind !== 'in-progress' && ref.episode.id !== resumingVideoId(title.id))) return t('titles.actions.play-episode', code);
  const at = resumePosition(title, ref.episode);
  return at > 0 ? t('titles.actions.continue-episode-at', { ...code, time: formatTime(at) }) : t('titles.actions.resume-episode', code);
}

/**
 * Play's label for a show known only from a catalog (no episode list yet), from what Continue Watching keeps of it:
 * "Continue S4 · E3 at 21:50" while one is part way, "Play S2 · E5" with one up next, else "Play". It said "Play"
 * while the show's own page said where it continues, and Play then started that episode anyway (see `nextEpisode`).
 */
function previewLabel(title: Title): string {
  const record = watchRecord(title.id);
  const resuming = resumingVideoId(title.id);
  const row = resuming === undefined ? undefined : record?.rows.find((r) => r.videoId === resuming);
  if (row && row.season !== null && row.episode !== null) {
    const code = { season: row.season, episode: row.episode };
    if (startsOver()) return t('titles.actions.play-episode', code);
    return row.position > 0 ? t('titles.actions.continue-episode-at', { ...code, time: formatTime(row.position) }) : t('titles.actions.resume-episode', code);
  }
  if (record?.next) return t('titles.actions.play-episode', { season: record.next.season, episode: record.next.episode });
  return t('titles.actions.play');
}

/**
 * Shuffle: plays a random aired episode (no specials) and shuffles the rest
 * of the session (see player/shuffle.ts). A card's preview has no episode
 * list, so the full details are loaded first.
 */
export async function shuffleTitle(title: Title, ctx: RoomContext): Promise<void> {
  // Loading the episode list can take a while: if the person has moved on meanwhile, nothing opens over where they are now.
  const left = pageLeft();
  const full = title.seasons?.length ? title : await loadMeta(title.type, title.id).catch(() => null);
  if (left()) return;
  const pick = full ? pickShuffled(shuffleEpisodes(full), new Set()) : undefined;
  if (!full || !pick) return toast(t('titles.actions.shuffle-none', { name: title.name }));
  await playTitle(full, { episode: pick.ref, ctx, shuffle: true });
}

/** The extra items on Continue Watching cards. */
export function continueMenu(title: Title): MenuItem[] {
  return [
    {
      // Only out of sight (e.g. while sharing the screen): progress stays, and watching it again brings it back.
      label: t('titles.actions.hide-continue'),
      icon: 'eyeOff',
      divider: true,
      action: () => {
        const undo = hideFromContinue(title.id);
        toast(t('titles.actions.hid-continue', { name: title.name }), { action: { label: t('pages.undo'), run: undo } });
      },
    },
    {
      label: t('titles.actions.remove-continue'),
      action: () => {
        const undo = removeFromContinue(title.id);
        toast(t('titles.actions.removed-continue', { name: title.name }), { action: { label: t('pages.undo'), run: undo } });
      },
    },
  ];
}

/** "Breaking Bad S1 · E3", or a movie's name, for the queue's messages. */
function queuedName(title: Title, ref?: EpisodeRef): string {
  return ref ? `${title.name} ${t('titles.common.episode-code', { season: ref.season, episode: ref.episode.number })}` : title.name;
}

/**
 * Queues a movie, an episode (`ref`), or a series' next episode (the one
 * Play would start, worked out now), at the front or the end, and says so.
 */
export async function queueTitle(title: Title, where: Placement, ref?: EpisodeRef): Promise<void> {
  let episode = ref;
  // Anything but a movie may have episodes (a series, an addon's "anime"): queued whole, it would be asked for as a movie.
  if (!episode && title.type !== 'movie') {
    // A card's preview has no episode list; the full details do.
    const full = title.seasons?.length ? title : await loadMeta(title.type, title.id).catch(() => null);
    if (title.type === 'series' || (full && episodic(full))) {
      episode = full ? nextEpisode(full) : undefined;
      if (!episode) return toast(t('watching.queue.no-episode', { name: title.name }));
    }
  }
  const result = await enqueue(title, episode ? { season: episode.season, number: episode.episode.number, videoId: episode.episode.id, name: episode.episode.title } : null, where);
  const name = queuedName(title, episode);
  // queue.ts has said it couldn't be saved.
  if (result === 'failed') return;
  if (result === 'full') return toast(t('watching.queue.full'));
  if (result === 'exists' && where === 'end') return toast(t('watching.queue.already', { name }));
  toast(where === 'next' ? t('watching.queue.playing-next', { name }) : t('watching.queue.added', { name }));
}

/** "Play next", and "Add to queue" or "Remove from queue": for a title (any of its episodes counts as queued), or one episode. */
export function queueMenu(title: Title, ref?: EpisodeRef): MenuItem[] {
  const queued = ref ? episodeQueued(title.id, ref.episode.id) : titleQueued(title.id);
  const remove = () => {
    const item = ref && queueItems().find((i) => i.title.id === title.id && i.episode?.videoId === ref.episode.id);
    void (item ? dequeue(item.id) : dequeueTitle(title.id)).then((result) => {
      if (result !== 'failed') toast(t('watching.queue.removed', { name: queuedName(title, ref) }));
    });
  };
  return [
    { label: t('watching.queue.play-next'), action: () => void queueTitle(title, 'next', ref), icon: 'next', divider: true },
    queued ? { label: t('watching.queue.remove'), action: remove, icon: 'close' } : { label: t('watching.queue.add'), action: () => void queueTitle(title, 'end', ref), icon: 'plus' },
  ];
}

/** The shared title menu (⋯ on details, right-click on posters and Continue cards). */
export function titleMenu(title: Title, actions: { play(): void; chooseSource?: () => void; shuffle?: () => void; details?: () => void; changed?: () => void }): MenuItem[] {
  const items: MenuItem[] = [{ label: primaryLabel(title), action: actions.play, icon: 'play' }];
  if (actions.shuffle && isShowType(title.type)) items.push({ label: t('titles.actions.shuffle'), action: actions.shuffle, icon: 'shuffle' });
  if (actions.chooseSource) items.push({ label: t('titles.actions.choose-source'), action: actions.chooseSource, icon: 'sliders' });
  items.push(...queueMenu(title));
  if (actions.details) items.push({ label: t('titles.actions.view-details'), action: actions.details, icon: 'info', divider: true });
  items.push({
    label: inLibrary(title.id) ? t('titles.actions.remove-library') : t('titles.actions.add-library'),
    icon: inLibrary(title.id) ? 'check' : 'plus',
    divider: !actions.details,
    action: () => {
      const removed = libraryEntry(title.id);
      void toggleLibrary(title).then((saved) => {
        // Removing has Undo (adding is undone from the same menu).
        if (saved) toast(t(removed ? 'titles.actions.removed-library' : 'titles.actions.added-library', { name: title.name }), removed ? { action: { label: t('pages.undo'), run: () => void restoreLibrary(removed).then(() => actions.changed?.()) } } : {});
        actions.changed?.();
      });
      actions.changed?.();
    },
  });
  items.push({ label: t('titles.actions.add-to-list'), action: () => openListPicker(title), icon: 'list' });
  items.push({ label: t('collections.menu.add'), action: () => openCollectionPicker(title), icon: 'folder' });
  // Films, and an anime title (Kitsu, MAL) once it's known to have no episodes (an anime film): a show is marked
  // by its episodes, never as a whole as if it were one film (that dropped it from Continue Watching).
  const film = !isShowType(title.type) || (title.type === 'anime' && title.seasons !== undefined && !title.seasons.some((s) => s.episodes.length));
  if (film) {
    const watched = isWatched(title);
    items.push({
      label: watched ? t('titles.common.mark-unwatched') : t('titles.common.mark-watched'),
      icon: 'eye',
      action: () => {
        setWatched(title, !watched);
        actions.changed?.();
      },
    });
  }
  return items;
}

/**
 * "Block" (never offered anywhere again, with Undo), or "Unblock" on a title that's blocked: see
 * catalog/blocked.ts. Last in every title menu, after the page's own items, being the strongest.
 */
export function blockItem(title: Pick<Title, 'id' | 'type' | 'name' | 'year'>, changed?: () => void): MenuItem {
  const failed = (err: unknown) => {
    console.error('Could not save the blocked titles', err);
    toast(t('settings.common.save-failed'));
  };
  if (isBlocked(title.id)) {
    return {
      label: t('blocked.menu.unblock'),
      icon: 'eye',
      divider: true,
      action: () => {
        const entry = blockedTitles().find((other) => other.id === title.id);
        void unblockTitle(title.id)
          .then(() => {
            toast(t('blocked.toast.unblocked', { name: title.name }), entry ? { action: { label: t('pages.undo'), run: () => void restoreBlocked(entry).then(changed, failed) } } : {});
            changed?.();
          })
          .catch(failed);
      },
    };
  }
  return {
    label: t('blocked.menu.block'),
    icon: 'eyeOff',
    // The strongest item, on its own under a rule, so it isn't taken for one more of the list above it.
    divider: true,
    action: () => {
      void blockTitle(title)
        .then((done) => {
          if (!done) return toast(t('blocked.toast.full', { count: MAX_BLOCKED }));
          toast(t('blocked.toast.blocked', { name: title.name }), { action: { label: t('pages.undo'), run: () => void unblockTitle(title.id).then(changed, failed) } });
          changed?.();
        })
        .catch(failed);
    },
  };
}
