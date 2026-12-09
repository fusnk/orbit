/**
 * My Library → Stats: totals, a month-by-month chart, top genres and shows,
 * and watching habits, for this year, the last 12 months or all time. All
 * worked out on this device from watch history (library/stats).
 */
import { shownNow } from '../../catalog/parental';
import { fallbackHue, type Title } from '../../catalog/titles';
import { artImage, withHue } from '../../components/cards';
import { locale, t, tn } from '../../i18n';
import { h } from '../../lib/dom';
import { fillMissingGenres } from '../../library/genre-fill';
import { computeStats, hasActivity, type StatsRange, type WatchStats } from '../../library/stats';
import { watchHistory } from '../../library/watch';
import { hourLabel, hoursOf, openYearReview, weekday } from './review';

const RANGES: { id: StatsRange; label: string }[] = [
  { id: 'year', label: t('insights.stats.range-year') },
  { id: '12m', label: t('insights.stats.range-12m') },
  { id: 'all', label: t('insights.stats.range-all') },
];

const number = (n: number) => n.toLocaleString(locale());
const monthShort = new Intl.DateTimeFormat(locale(), { month: 'short' });
const monthLong = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });

export interface StatsOptions {
  range: StatsRange;
  onRange(range: StatsRange): void;
  openDetail(title: Title): void;
  onBrowse(): void;
  /** Draws the page again: once the ratings of titles still being looked up for the content limit are in. */
  redraw(): void;
}

/** Top shows and titles the profile's content limit allows: History leaves the rest out, so these do too (counts still include them). */
function allowed(stats: WatchStats, redraw: () => void): WatchStats {
  const shown = <T extends { title: Title }>(list: T[]) => shownNow(list, (entry) => entry.title, redraw);
  return { ...stats, shows: shown(stats.shows), top: shown(stats.top) };
}

export function createStats(options: StatsOptions): HTMLElement {
  const history = watchHistory({ kept: true });
  if (!hasActivity(computeStats(history, 'all'))) return teach(options.onBrowse);

  const now = new Date();
  const stats = allowed(computeStats(history, options.range, now), options.redraw);
  const thisYear = options.range === 'year' ? stats : allowed(computeStats(history, 'year', now), options.redraw);

  const ranges = h(
    'div',
    { class: 'segments', role: 'group', 'aria-label': t('insights.stats.range') },
    ...RANGES.map((range) => {
      const button = h('button', { class: 'segment', 'aria-pressed': String(range.id === options.range), 'data-focus-id': `stats-range-${range.id}` }, range.label);
      button.addEventListener('click', () => options.onRange(range.id));
      return button;
    }),
  );
  const review = h('button', { class: 'button glass', hidden: !hasActivity(thisYear) }, t('insights.review.title', { year: String(now.getFullYear()) }));
  review.addEventListener('click', () => openYearReview(now.getFullYear(), thisYear));

  const bar = h('div', { class: 'stats-bar' }, ranges, review);
  if (!hasActivity(stats)) {
    const all = h('button', { class: 'button glass' }, t('insights.stats.show-all'));
    all.addEventListener('click', () => options.onRange('all'));
    return h('div', { class: 'stats' }, bar, h('div', { class: 'library-empty' }, h('span', { class: 'library-empty-title' }, t('insights.stats.none-in-range')), h('p', { class: 'muted' }, t('insights.stats.none-in-range-body')), h('div', { class: 'hero-actions' }, all)));
  }

  // Imported history often lacks genres: look some up in the background (the page redraws when they're saved).
  if (stats.missingGenres) void fillMissingGenres();
  const hours = hoursOf(stats.minutes);
  const rangeLabel = RANGES.find((range) => range.id === options.range)!.label;
  return h(
    'div',
    { class: 'stats' },
    bar,
    h(
      'div',
      { class: 'stats-bento' },
      hero(stats, rangeLabel, hours),
      h(
        'div',
        { class: 'stats-pair' },
        tile(number(stats.episodes), tn('insights.stats.episodes', stats.episodes), 'accent'),
        tile(number(stats.streak), tn('insights.stats.streak', stats.streak), 'ink'),
      ),
      card(options.range === 'year' ? t('insights.stats.by-month-year', { year: String(now.getFullYear()) }) : t('insights.stats.by-month'), chart(stats), 'stats-card-chart'),
      card(t('insights.stats.top-genres'), genres(stats), 'stats-card-genres'),
      tile(number(stats.movies), tn('insights.stats.movies', stats.movies)),
      ...habits(stats),
    ),
    stats.estimated ? h('p', { class: 'stats-note muted' }, t('insights.stats.estimated')) : '',
    section(t('insights.stats.top-shows'), shows(stats, options.openDetail)),
  );
}

/**
 * The lead card: the most-watched title's art, the period and its hours set
 * like a headline, the last six months as small blocks, and a dark rail of
 * rings down the right edge for the top genres.
 */
function hero(stats: WatchStats, rangeLabel: string, hours: number): HTMLElement {
  const lead = stats.top[0]?.title ?? stats.shows[0]?.title;
  const art = lead?.background ?? lead?.poster;
  const recent = stats.months.slice(-6);
  const peak = Math.max(...recent.map((m) => m.minutes), 1);
  const last = recent.length - 1;
  const blocks = h(
    'ol',
    { class: 'stats-mini', dir: 'ltr', 'aria-hidden': 'true' },
    ...recent.map((month, i) => {
      const block = h('span', { class: 'stats-mini-block' });
      block.style.blockSize = `${28 + (month.minutes / peak) * 44}%`;
      return h('li', { class: i === last ? 'stats-mini-month current' : 'stats-mini-month' }, block, h('span', { class: 'stats-mini-label' }, monthShort.format(new Date(month.start))));
    }),
  );
  const card = h(
    'section',
    { class: 'stats-hero' },
    withHue(h('div', { class: 'stats-hero-art', 'aria-hidden': 'true' }, art ? artImage(art, 'art', true) : ''), fallbackHue(lead?.id ?? 'stats')),
    h(
      'div',
      { class: 'stats-hero-copy' },
      h('h2', { class: 'stats-hero-title' }, h('span', {}, rangeLabel), ' ', h('em', {}, tn('insights.stats.hours-value', hours, { count: number(hours) }))),
      blocks,
    ),
  );
  const top = stats.genres.slice(0, 3);
  if (top.length) {
    const total = stats.genres.reduce((sum, g) => sum + g.count, 0) || 1;
    card.append(
      h(
        'ul',
        { class: 'stats-rail', 'aria-label': t('insights.stats.top-genres') },
        ...top.map(({ genre, count }, i) => {
          const share = Math.round((count / total) * 100);
          return h('li', { class: `stats-ring tone-${i}`, 'aria-label': t('insights.stats.month-value', { month: genre, value: `${share}%` }) }, ring(share), h('span', { class: 'stats-ring-name', 'aria-hidden': 'true' }, genre));
        }),
      ),
    );
  }
  return card;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A progress ring with the percentage in the middle. */
function ring(percent: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 56 56');
  svg.setAttribute('class', 'stats-ring-svg');
  svg.setAttribute('aria-hidden', 'true');
  const circle = (cls: string) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '28');
    c.setAttribute('cy', '28');
    c.setAttribute('r', '23');
    c.setAttribute('pathLength', '100');
    c.setAttribute('class', cls);
    return c;
  };
  const value = circle('stats-ring-value');
  value.style.strokeDasharray = `${Math.max(percent, 2)} 100`;
  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', '28');
  text.setAttribute('y', '28');
  text.setAttribute('class', 'stats-ring-text');
  text.textContent = `${percent}%`;
  svg.append(circle('stats-ring-track'), value, text);
  return svg;
}

/** For people with no history yet: what fills this page, and how. */
function teach(onBrowse: () => void): HTMLElement {
  const browse = h('button', { class: 'button large primary' }, t('titles.library.browse-home'));
  browse.addEventListener('click', onBrowse);
  return h(
    'div',
    { class: 'library-empty' },
    h('span', { class: 'library-empty-title' }, t('insights.stats.empty')),
    h('p', { class: 'muted' }, t('insights.stats.empty-body')),
    h('p', { class: 'muted' }, t('insights.stats.empty-private')),
    h('div', { class: 'hero-actions' }, browse),
  );
}

function tile(value: string, label: string, tone?: 'accent' | 'ink'): HTMLElement {
  return h('div', { class: tone ? `stats-tile ${tone}` : 'stats-tile' }, h('span', { class: 'stats-tile-value' }, value), h('span', { class: 'stats-tile-label' }, label));
}

function card(heading: string, content: HTMLElement, className: string): HTMLElement {
  return h('section', { class: `stats-card ${className}` }, h('h2', { class: 'stats-card-heading' }, heading), content);
}

function section(heading: string, content: HTMLElement): HTMLElement {
  return h('section', { class: 'library-section' }, h('h2', { class: 'library-heading' }, heading), content);
}

/**
 * Hours per month as bars. A timeline, so it runs left to right in every
 * language; each month is a list item whose label carries the value.
 */
function chart(stats: WatchStats): HTMLElement {
  const peak = Math.max(...stats.months.map((m) => m.minutes), 1);
  const peakAt = stats.months.findIndex((m) => m.minutes === peak);
  return h(
    'ol',
    { class: 'stats-chart', dir: 'ltr' },
    ...stats.months.map((month, i) => {
      const date = new Date(month.start);
      const hours = hoursOf(month.minutes);
      const value = tn('insights.stats.hours-value', hours);
      const fill = h('span', { class: 'stats-chart-fill' });
      fill.style.height = `${(month.minutes / peak) * 100}%`;
      return h(
        'li',
        { class: i === peakAt ? 'stats-chart-month peak' : month.minutes ? 'stats-chart-month' : 'stats-chart-month empty', 'aria-label': t('insights.stats.month-value', { month: monthLong.format(date), value }) },
        h('span', { class: 'stats-chart-value', 'aria-hidden': 'true' }, month.minutes ? number(hours) : ''),
        h('span', { class: 'stats-chart-track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'stats-chart-label', 'aria-hidden': 'true' }, monthShort.format(date)),
      );
    }),
  );
}

function genres(stats: WatchStats): HTMLElement {
  if (!stats.genres.length) return h('p', { class: 'muted' }, t('insights.stats.no-genres'));
  const peak = stats.genres[0]!.count;
  const list = h(
    'ol',
    { class: 'stats-list' },
    ...stats.genres.map(({ genre, count }) => {
      const fill = h('span', { class: 'stats-meter-fill' });
      fill.style.inlineSize = `${(count / peak) * 100}%`;
      return h(
        'li',
        { class: 'stats-genre' },
        h('span', { class: 'stats-genre-name' }, genre),
        h('span', { class: 'stats-meter', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'stats-count' }, tn('insights.stats.titles', count)),
      );
    }),
  );
  return stats.missingGenres ? h('div', {}, list, h('p', { class: 'stats-genres-note muted' }, t('insights.stats.genres-incomplete'))) : list;
}

/** Most-watched shows as glass folders: the show's art at the back, its poster tucked in, a frosted pocket in front. */
function shows(stats: WatchStats, openDetail: (title: Title) => void): HTMLElement {
  if (!stats.shows.length) return h('p', { class: 'muted' }, t('insights.stats.no-shows'));
  return h(
    'ol',
    { class: 'stats-folders' },
    ...stats.shows.map(({ title, episodes }) => {
      const back = title.background ?? title.poster;
      const button = h(
        'button',
        { class: 'stats-folder', 'data-focus-id': `stats-show:${title.id}` },
        withHue(h('span', { class: 'stats-folder-back', 'aria-hidden': 'true' }, back ? artImage(back, 'art') : ''), fallbackHue(title.id)),
        title.poster ? h('span', { class: 'stats-folder-sheet', 'aria-hidden': 'true' }, artImage(title.poster, 'art')) : '',
        h('span', { class: 'stats-folder-front' }, rim(), h('span', { class: 'stats-folder-name' }, title.name), h('span', { class: 'stats-folder-count' }, tn('insights.stats.episodes-count', episodes))),
      );
      button.addEventListener('click', () => openDetail(title));
      return h('li', {}, button);
    }),
  );
}

/** The light catching the pocket's top edge, drawn along its curve. */
function rim(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 210');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'stats-folder-rim');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', POCKET);
  svg.append(path);
  return svg;
}

const POCKET = 'M0.5 92Q0.5 78.5 14 78.5H118C142 78.5 144 100.5 168 100.5H286Q299.5 100.5 299.5 114V196Q299.5 209.5 286 209.5H14Q0.5 209.5 0.5 196Z';

function habits(stats: WatchStats): HTMLElement[] {
  const fact = (label: string, value: string): HTMLElement => h('dl', { class: 'stats-fact' }, h('dt', {}, label), h('dd', {}, value));
  return [
    stats.busiestWeekday !== null ? fact(t('insights.stats.busiest-day'), weekday(stats.busiestWeekday)) : null,
    stats.busiestHour !== null ? fact(t('insights.stats.busiest-hour'), hourLabel(stats.busiestHour)) : null,
    fact(t('insights.stats.days'), tn('insights.stats.days-value', stats.days)),
  ].filter((el): el is HTMLElement => el !== null);
}
