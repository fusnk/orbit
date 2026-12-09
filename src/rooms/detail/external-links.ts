/**
 * "Open on IMDb / TMDB / Letterboxd" in a title page's ⋯ menu: one "Open on…" item opening a short list of
 * the sites when there are two or more (three items at the end made the menu sixteen long). Each address
 * is built here from a checked id (an IMDb `tt` id, TMDB's number), never
 * from addon text, and opens through Rust's `open_external`, which only
 * allows these sites over https.
 */
import { openInBrowser } from '../../lib/browser';
import { isShown } from '../../lib/shown';
import type { Title } from '../../catalog/titles';
import { openMenuFrom, type MenuItem } from '../../components/menu';
import { t } from '../../i18n';

export interface ExternalLink {
  site: 'imdb' | 'tmdb' | 'letterboxd';
  url: string;
}

const IMDB_ID = /^tt\d{1,10}$/;
const validTmdb = (id: number | null | undefined): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 && id <= 1_000_000_000;

/** The title's pages elsewhere, for the ids it has. Letterboxd lists films only. */
export function externalLinks(title: Pick<Title, 'id' | 'type'>, tmdbId: number | null | undefined): ExternalLink[] {
  const imdb = IMDB_ID.test(title.id) ? title.id : null;
  const tmdb = validTmdb(tmdbId) ? tmdbId : null;
  const links: ExternalLink[] = [];
  if (imdb) links.push({ site: 'imdb', url: `https://www.imdb.com/title/${imdb}/` });
  if (tmdb && (title.type === 'movie' || title.type === 'series')) links.push({ site: 'tmdb', url: `https://www.themoviedb.org/${title.type === 'movie' ? 'movie' : 'tv'}/${tmdb}` });
  // Letterboxd finds a film by its TMDB id, or by its IMDb id without one.
  if (title.type === 'movie' && (tmdb || imdb)) links.push({ site: 'letterboxd', url: tmdb ? `https://letterboxd.com/tmdb/${tmdb}/` : `https://letterboxd.com/imdb/${imdb}/` });
  return links;
}

const LABELS = { imdb: 'pages.open.imdb', tmdb: 'pages.open.tmdb', letterboxd: 'pages.open.letterboxd' } as const;
/** The sites' own names (the same in every language), in the list "Open on…" opens. */
const SITES = { imdb: 'IMDb', tmdb: 'TMDB', letterboxd: 'Letterboxd' } as const;

const open = (link: ExternalLink) => () => void openInBrowser(link.url).catch((err: unknown) => console.warn(`Couldn’t open ${link.site}`, err));

/**
 * The links as menu items: with `anchor` (the ⋯ button the menu opened from) and two or more of them, one
 * "Open on…" item that opens their list from the same place; otherwise an item each.
 */
export function externalLinkItems(title: Pick<Title, 'id' | 'type'>, tmdbId: number | null | undefined, anchor?: HTMLElement): MenuItem[] {
  const links = externalLinks(title, tmdbId);
  if (anchor && links.length > 1) {
    const sites: MenuItem[] = links.map((link) => ({ label: SITES[link.site], icon: 'link', action: open(link) }));
    // The page may have been drawn again while the menu was open (its details came in): the ⋯ that's there now.
    const from = () => (anchor.isConnected ? anchor : [...document.querySelectorAll<HTMLElement>(`[data-focus-id="${anchor.dataset.focusId}"]`)].find((el) => isShown(el) && el.checkVisibility({ visibilityProperty: true }))) ?? anchor;
    return [{ label: t('pages.open.on'), icon: 'link', divider: true, action: () => openMenuFrom(from(), sites) }];
  }
  return links.map((link, i) => ({ label: t(LABELS[link.site]), icon: 'link', divider: i === 0, action: open(link) }));
}
