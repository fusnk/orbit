/**
 * "About this title" over the playing video, in every layout: the title's
 * backdrop, poster, name, rating, year, runtime and genres, From the
 * beginning, Details and My Library, then the plot, who directed or created
 * it, the cast with photos and "More like this". The video keeps playing
 * under it. A or a click on the title in the top bar opens it; Esc, Back,
 * A again, ✕ or a click outside the card closes it.
 *
 * What started playback may be a preview (from search, a row) without the
 * plot, genres or credits: the addons' full details fill those in, and TMDB
 * the cast's photos and the suggestions (without a TMDB token, the cast is
 * the addon's names and the suggestions row stays away).
 */
import { playedTitle } from '../../catalog/parental';
import { loadMeta } from '../../catalog/service';
import { castFor, recommendationsFor, type CastMember } from '../../catalog/tmdb';
import type { Title } from '../../catalog/titles';
import { ageRatingSlot } from '../../components/age-rating';
import { artImage, posterCard, titleMeta } from '../../components/cards';
import { castCard, castMember } from '../../components/cast-card';
import { icon } from '../../components/icons';
import { toast } from '../../components/toast';
import { formatList, t } from '../../i18n';
import { h } from '../../lib/dom';
import { actionForEvent, keymap } from '../../lib/keymap';
import { inLibrary, toggleLibrary } from '../../library/library';
import type { EpisodeRef } from '../detail/title-actions';
import { episodeLine } from './format';
import './about-sheet.css';

/** At most this many people in the cast row, and titles in "More like this". */
const CAST_MAX = 15;
const SIMILAR_MAX = 12;

export interface AboutHost {
  request(): { title: Title; episode?: EpisodeRef | undefined; live?: boolean | undefined; trailer?: boolean | undefined; replay?: boolean | undefined; link?: boolean | undefined; local?: boolean | undefined };
  /** Back to the start of what's playing. */
  restart(): void;
  /** Leaves the player for `title`'s page. */
  details(title: Title): void;
  /** Leaves the player for this person's page. */
  person(member: CastMember): void;
  showControls(): void;
  /** Where focus goes when the sheet closes with focus in it. */
  focusFallback(): void;
}

/** Looked up once per title: null while asking (or when there's nothing). */
interface Lookup<T> {
  for: string;
  value: T | null;
}

export function createAboutSheet(host: AboutHost) {
  let full: Lookup<Title> | null = null;
  let cast: Lookup<CastMember[]> | null = null;
  let similar: Lookup<Title[]> | null = null;
  /** What had focus before it opened, to give it back on close. */
  let opener: HTMLElement | null = null;

  const closeButton = h('button', { class: 'title-sheet-close', title: t('player.controls.close'), 'aria-label': t('player.controls.close') }, icon('close'));
  const card = h('div', { class: 'title-sheet-card' });
  const element = h('div', { class: 'title-sheet', role: 'dialog', 'aria-modal': 'false', 'aria-label': t('playerlook.about.title'), 'data-nav-trap': true, hidden: true }, card);
  closeButton.addEventListener('click', () => close());
  element.addEventListener('click', (event) => {
    if (event.target === element) close();
  });
  // Inside the sheet the player's keys work its buttons (keys.ts), so its own key closes it here.
  element.addEventListener('keydown', (event) => {
    if (event.repeat || actionForEvent(keymap(), 'player', event) !== 'player.about') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  });

  // A trailer plays under `trailer:{id}`: the sheet is about the title itself (its details, My Library, its page).
  const playing = () => playedTitle(host.request());
  /** A catch-up programme, a pasted link or a file from this PC has no catalog page, and nothing My Library could open. */
  const catalogTitle = () => {
    const { replay, link, local } = host.request();
    return !replay && !link && !local;
  };

  /** The playing title with the addons' details filled in where the preview had none. */
  function shownTitle(): Title {
    const title = playing();
    const more = full?.for === title.id ? full.value : null;
    if (!more) return title;
    return {
      ...title,
      description: title.description ?? more.description,
      genres: title.genres.length ? title.genres : more.genres,
      runtime: title.runtime ?? more.runtime,
      year: title.year ?? more.year,
      rating: title.rating ?? more.rating,
      poster: title.poster ?? more.poster,
      background: title.background ?? more.background,
      director: title.director?.length ? title.director : more.director,
      writer: title.writer?.length ? title.writer : more.writer,
      cast: title.cast?.length ? title.cast : more.cast,
    };
  }

  function lookUp(): void {
    const title = playing();
    if (full?.for !== title.id) {
      full = { for: title.id, value: null };
      const asked = full;
      loadMeta(title.type, title.id)
        .then((found) => {
          asked.value = found;
          if (isOpen() && full === asked) draw();
        })
        .catch(() => {});
    }
    if (cast?.for !== title.id) {
      cast = { for: title.id, value: null };
      const asked = cast;
      castFor(title)
        .then((found) => {
          asked.value = found;
          if (isOpen() && cast === asked) draw();
        })
        .catch((err: unknown) => console.warn('No cast for the About sheet', err));
    }
    if (similar?.for !== title.id) {
      similar = { for: title.id, value: null };
      const asked = similar;
      recommendationsFor(title)
        .then((found) => {
          asked.value = found;
          if (isOpen() && similar === asked) draw();
        })
        .catch((err: unknown) => console.warn('No suggestions for the About sheet', err));
    }
  }

  const action = (label: string, iconName: Parameters<typeof icon>[0], className: string, run: () => void) => {
    const button = h('button', { class: `button title-sheet-action ${className}` }, icon(iconName), h('span', {}, label));
    button.addEventListener('click', run);
    return button;
  };

  function libraryButton(title: Title): HTMLElement {
    const button = h('button', { class: 'button title-sheet-action title-sheet-library' });
    const render = () => {
      const saved = inLibrary(title.id);
      button.replaceChildren(icon(saved ? 'check' : 'plus'), h('span', {}, saved ? t('titles.detail.in-library') : t('playerlook.end.my-library')));
      button.setAttribute('aria-pressed', String(saved));
      button.title = saved ? t('titles.actions.remove-library') : t('titles.actions.add-library');
    };
    button.addEventListener('click', () => {
      const adding = !inLibrary(title.id);
      void toggleLibrary(title).then((ok) => {
        if (ok) toast(t(adding ? 'titles.actions.added-library' : 'titles.actions.removed-library', { name: title.name }));
        render();
      });
      render();
    });
    render();
    return button;
  }

  /** A titled row that scrolls sideways (the cast, the suggestions). */
  const section = (heading: string, className: string, items: HTMLElement[]) =>
    h('section', { class: `title-sheet-section ${className}` }, h('h3', { class: 'title-sheet-heading' }, heading), h('div', { class: 'title-sheet-row' }, ...items));

  function draw(): void {
    const { episode, live, trailer } = host.request();
    const listed = catalogTitle();
    const title = shownTitle();
    const isSeries = !!title.seasons?.length || title.type === 'series';
    // A redraw (details arriving) keeps focus where it was.
    const focusables = () => [...card.querySelectorAll<HTMLElement>('button')];
    const focused = focusables().indexOf(document.activeElement as HTMLElement);

    const backdrop = title.background ?? title.poster;
    const plot = episode?.episode.overview?.trim() || title.description?.trim();
    const credit = isSeries ? title.writer : title.director;
    const people = cast?.for === title.id ? (cast.value ?? []) : [];
    const picks = similar?.for === title.id ? (similar.value ?? []).filter((pick) => pick.id !== title.id) : [];
    const meta = titleMeta(title, { genres: false });

    // Details first (where focus starts): Enter on From the beginning would lose the place in the video.
    const actions = [
      listed ? action(t('titles.detail.details'), 'info', 'title-sheet-details', () => host.details(title)) : '',
      live || !listed ? '' : libraryButton(title),
      live || trailer
        ? ''
        : action(t('player.resume.start-over'), 'rewind', 'title-sheet-restart', () => {
            close();
            host.restart();
          }),
    ];

    card.replaceChildren(
      h(
        'div',
        { class: 'title-sheet-hero' },
        backdrop ? artImage(backdrop, 'title-sheet-backdrop', true) : '',
        h('span', { class: 'title-sheet-shade', 'aria-hidden': 'true' }),
        h(
          'div',
          { class: 'title-sheet-head' },
          h('span', { class: 'title-sheet-poster' }, title.poster ? artImage(title.poster, 'art', true) : ''),
          h(
            'div',
            { class: 'title-sheet-head-text' },
            h('span', { class: 'title-sheet-kicker' }, t('playerlook.about.title')),
            h('h2', { class: 'title-sheet-name', dir: 'auto' }, title.name),
            episode ? h('span', { class: 'title-sheet-episode', dir: 'auto' }, episodeLine(episode.season, episode.episode.number, episode.episode.title)) : '',
            h('div', { class: 'title-sheet-meta' }, ...meta, ageRatingSlot(title, { dot: meta.length > 0 })),
            title.genres.length ? h('div', { class: 'title-sheet-genres' }, ...title.genres.slice(0, 4).map((genre) => h('span', { class: 'title-sheet-genre', dir: 'auto' }, genre))) : '',
            h('div', { class: 'title-sheet-actions' }, ...actions),
          ),
        ),
        closeButton,
      ),
      h(
        'div',
        { class: 'title-sheet-body' },
        plot ? h('p', { class: 'title-sheet-plot', dir: 'auto' }, plot) : '',
        credit?.length ? h('dl', { class: 'title-sheet-credits' }, h('div', {}, h('dt', {}, isSeries ? t('titles.detail.created-by') : t('titles.detail.director')), h('dd', {}, formatList(credit)))) : '',
        people.length
          ? section(t('titles.detail.cast'), 'title-sheet-cast', people.slice(0, CAST_MAX).map((member) => castCard(member, () => host.person(member))))
          : title.cast?.length
            ? section(t('titles.detail.cast'), 'title-sheet-cast', title.cast.slice(0, CAST_MAX).map((name) => castMember(name)))
            : '',
        picks.length ? section(t('titles.detail.more-like-this'), 'title-sheet-similar', picks.slice(0, SIMILAR_MAX).map((pick) => posterCard(pick, () => host.details(pick)))) : '',
      ),
    );
    if (focused >= 0) focusables()[focused]?.focus({ preventScroll: true });
  }

  const isOpen = () => !element.hidden;

  function open(): void {
    if (host.request().live) return;
    const active = document.activeElement;
    opener = active instanceof HTMLElement && active !== document.body && !element.contains(active) ? active : null;
    lookUp();
    draw();
    element.hidden = false;
    host.showControls();
    (card.querySelector<HTMLElement>('.title-sheet-details') ?? closeButton).focus({ preventScroll: true });
  }

  function close(): void {
    if (!isOpen()) return;
    const hadFocus = element.contains(document.activeElement);
    element.hidden = true;
    card.replaceChildren();
    if (!hadFocus) return;
    // The bars may have faded while it was open: shown again, so focus has somewhere to land.
    host.showControls();
    if (opener?.isConnected && !opener.closest('[hidden]')) opener.focus({ preventScroll: true });
    else host.focusFallback();
  }

  return {
    element,
    isOpen,
    open,
    close,
    toggle(): void {
      if (isOpen()) close();
      else open();
    },
    /** Esc or Back: closes it. True if it was open. */
    dismiss(): boolean {
      if (!isOpen()) return false;
      close();
      return true;
    },
    /** The title or episode changed: what it shows is redrawn for it. */
    renderRequest(): void {
      if (!isOpen()) return;
      if (host.request().live) return close();
      lookUp();
      draw();
    },
  };
}
