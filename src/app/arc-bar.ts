/**
 * The Orbit Arc Look's top bar (arc-bar.css), built from the "Orbit Arc · floating bar home" design:
 * one quiet floating capsule, centred, holding Orbit's ring mark, a divider, the pages as words (the current
 * one in a soft pill), then a round Switch profile button, a bare Search icon, the profile chip (avatar and
 * initial, which opens Quick settings) and the window's own buttons at its end. Empty bar space drags the
 * window. Back floats before the capsule on pages you can go back from. Shown instead of the title bar
 * (titlebar.ts) while the nav layout is Arc; the other layouts keep that one.
 *
 * The header keeps the `titlebar` class (the app's shell: spatial navigation, menus and the pages measure
 * the bar by it); everything inside is the Arc bar's own. Tests find its parts by `data-bar` and `data-room`.
 */
import './arc-bar.css';
import './bar-looks.css';
import { t } from '../i18n';
import { icon } from '../components/icons';
import { h } from '../lib/dom';
import { firstKey, showShortcut } from '../lib/keymap';
import { FIRST_PROFILE, type Profile } from '../library/profiles';
import { avatar } from '../rooms/profiles/picker';
import { arrangeItems, currentNavLayout, NAV_LAYOUT_CHANGED, type NavLayout } from '../theme/layout';
import { FIRST_PROFILE_NAMED } from './onboarding/state';
import type { Room } from './router';
import { NAV_ICONS } from './nav';
import { brandMark, createWindowButtons } from './titlebar';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A line icon on a 24px grid (arc-bar.css draws its stroke): `shapes` are path data, or [cx, cy, r] circles. */
function lineIcon(...shapes: (string | [number, number, number])[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ab-glyph');
  svg.setAttribute('aria-hidden', 'true');
  for (const shape of shapes) {
    const el = document.createElementNS(SVG_NS, typeof shape === 'string' ? 'path' : 'circle');
    if (typeof shape === 'string') el.setAttribute('d', shape);
    else {
      el.setAttribute('cx', String(shape[0]));
      el.setAttribute('cy', String(shape[1]));
      el.setAttribute('r', String(shape[2]));
    }
    svg.append(el);
  }
  return svg;
}

// The design's icons, drawn at a 2px stroke: two people (Switch profile), the magnifier, the bell.
const profilesGlyph = () => lineIcon([9, 8, 3.5], 'M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5', 'M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .6 3.2 2.5 3.5 5.5');
const searchGlyph = () => lineIcon([11, 11, 7], 'M20 20l-4-4');
export const arcBellGlyph = () => lineIcon('M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0');

/** The profile chip's chevron (the Ember and Marquee bars', bar-looks.css). */
const chevron = () => {
  const glyph = lineIcon('M6 9l6 6 6-6');
  glyph.classList.add('ab-chev');
  return glyph;
};

/** Orbit's mark as the design draws it: a plain ring. */
const ring = () => h('span', { class: 'ab-ring', 'aria-hidden': 'true' });

export interface ArcBarOptions {
  rooms: readonly Room[];
  onActivate(id: string): void;
  onBack(): void;
  onHome(): void;
  /** Quick settings, from the profile chip. */
  onSettings(anchor: HTMLElement): void;
  /** The profile picker. */
  onProfiles(): void;
  profile?: Profile | undefined;
  bell?: HTMLElement | undefined;
  historyChip?: HTMLElement | undefined;
}

export function createArcBar(options: ArcBarOptions) {
  const back = h('button', { class: 'ab-round ab-back', 'data-bar': 'back', title: t('browse.titlebar.back-shortcut'), 'aria-label': t('browse.titlebar.back'), hidden: true }, icon('chevronLeft'));
  back.addEventListener('click', options.onBack);

  // The ring is Arc's mark; the Ember and Marquee bars (bar-looks.css) show Orbit's own mark and its name instead.
  const brand = h('button', { class: 'ab-brand', 'data-bar': 'home', 'aria-label': t('browse.titlebar.home') }, ring(), brandMark('wordmark-mark ab-mark'), h('span', { class: 'ab-word', 'aria-hidden': 'true' }, 'orbit'));
  brand.addEventListener('click', options.onHome);

  // Search is the round button after the pages (the design's), but still a page: Theme Studio renames and hides it.
  const pageRooms = options.rooms.filter((room) => room.id !== 'search');
  const searchRoom = options.rooms.find((room) => room.id === 'search');
  const labels = new Map<string, string>();
  const nameOf = (room: Room) => labels.get(room.id) ?? room.label;

  const tabs = pageRooms.map((room) => {
    // Its icon shows in the Marquee bar only (bar-looks.css).
    const tab = h('button', { class: 'ab-tab', 'data-room': room.id }, icon(NAV_ICONS[room.id] ?? 'chevronRight'), h('span', { class: 'ab-tab-label' }, room.label));
    if (room.shortcut) showShortcut(tab, () => nameOf(room), room.shortcut);
    tab.addEventListener('click', () => options.onActivate(room.id));
    return tab;
  });
  const links = h('nav', { class: 'ab-links', 'aria-label': t('browse.nav.main') }, ...tabs);

  const profiles = h('button', { class: 'ab-round', 'data-bar': 'profiles', title: t('quick.switch-profile'), 'aria-label': t('quick.switch-profile') }, profilesGlyph());
  profiles.addEventListener('click', options.onProfiles);

  // The Marquee bar draws it as a field on a wide window (bar-looks.css): what to search for, and its key.
  const searchKey = h('kbd', { class: 'ab-search-key', 'aria-hidden': 'true' });
  const search = searchRoom ? h('button', { class: 'ab-icon', 'data-room': 'search' }, searchGlyph(), h('span', { class: 'ab-search-hint', 'aria-hidden': 'true' }, t('browse.search.placeholder')), searchKey) : undefined;
  const drawSearchKey = () => {
    const key = searchRoom?.shortcut ? firstKey(searchRoom.shortcut) : null;
    searchKey.textContent = key ?? '';
    searchKey.hidden = !key;
  };
  if (search && searchRoom) {
    const label = () => nameOf(searchRoom);
    if (searchRoom.shortcut) showShortcut(search, label, searchRoom.shortcut);
    else search.title = label();
    search.setAttribute('aria-label', label());
    search.addEventListener('click', () => options.onActivate('search'));
  }

  // The chip: who's watching (avatar and initial), and the way to Quick settings (which opens all of Settings).
  const profileInitial = h('span', { class: 'ab-initial', 'aria-hidden': 'true' });
  // The whole name and a chevron: the Ember and Marquee bars' chip (bar-looks.css).
  const profileName = h('span', { class: 'ab-name', 'aria-hidden': 'true' });
  const chip = h('button', { class: 'ab-profile', 'data-bar': 'settings', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  const drawChip = (name: string | undefined) => {
    const label = name ? `${name} · ${t('quick.button')}` : t('quick.button');
    chip.title = label;
    chip.setAttribute('aria-label', label);
    profileInitial.textContent = name ? ([...name.trim()][0] ?? '').toLocaleUpperCase() : '';
    const picture = options.profile ? avatar({ ...options.profile, name: name ?? options.profile.name }, 'avatar ab-avatar') : h('span', { class: 'avatar ab-avatar', 'aria-hidden': 'true' }, lineIcon([12, 8, 5], 'M20 21a8 8 0 0 0-16 0'));
    profileName.textContent = name ?? '';
    chip.replaceChildren(picture, ...(name ? [profileInitial, profileName] : []), chevron());
  };
  drawChip(options.profile?.name);
  // First-run setup names a new install's profile in the person's language (onboarding/state.ts).
  if (options.profile?.id === FIRST_PROFILE.id) document.addEventListener(FIRST_PROFILE_NAMED, (event) => drawChip((event as CustomEvent<string>).detail));
  chip.addEventListener('click', () => options.onSettings(chip));

  // Empty bar space: it drags the window (as do the capsule's own edges and the space around it).
  const gap = h('div', { class: 'ab-gap', 'data-tauri-drag-region': true });
  const actions = h('div', { class: 'ab-actions' }, options.historyChip ?? '', profiles, search ?? '', options.bell ?? '', chip);
  const capsule = h('div', { class: 'ab-capsule', 'data-tauri-drag-region': true }, brand, h('span', { class: 'ab-divider', 'aria-hidden': 'true' }), links, gap, actions);
  // The window's minimize, maximize and close sit inside the capsule, at its end (the design's).
  const end = h('div', { class: 'ab-end', 'data-tauri-drag-region': true });
  const windowButtons = createWindowButtons(() => [element, capsule, gap, end]);
  // A divider before them: the Ember and Marquee bars' (bar-looks.css); Arc's has none.
  capsule.append(h('span', { class: 'ab-divider ab-divider-end', 'aria-hidden': 'true' }), windowButtons.element);

  // Not a drag region: the space around Back is easily hit by a slightly missed click.
  const element = h('header', { class: 'titlebar arc-bar', 'data-tauri-drag-region': true }, h('div', { class: 'ab-start' }, back), capsule, end);

  // ── The pages: the person's order, names and hidden ones (Theme Studio), and the current one. ──
  const autoHidden = new Set<string>();
  let userHidden = new Set<string>();
  let activeId = '';
  let fitting = 0;
  let marking = 0;
  const pageButtons = (): HTMLElement[] => [...tabs, ...(search ? [search] : [])];

  function syncPages(): void {
    for (const button of pageButtons()) button.hidden = autoHidden.has(button.dataset.room!) || userHidden.has(button.dataset.room!);
    const activeShown = pageButtons().some((b) => b.dataset.room === activeId && !b.hidden);
    const first = tabs.find((tab) => !tab.hidden);
    for (const button of pageButtons()) {
      const active = button.dataset.room === activeId;
      button.classList.toggle('active', active);
      // Only the current page's tab is in the Tab order (the arrow keys reach the rest); another when it's out of the bar (Settings).
      if (button !== search) button.tabIndex = active || (!activeShown && button === first) ? 0 : -1;
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    refit();
  }

  function arrange(layout: NavLayout): void {
    const prefs = arrangeItems(layout.items, options.rooms.map((room) => room.id));
    labels.clear();
    for (const pref of prefs) {
      if (pref.label) labels.set(pref.id, pref.label);
      const room = options.rooms.find((r) => r.id === pref.id)!;
      if (room.id === 'search') {
        search?.setAttribute('aria-label', nameOf(room));
        continue;
      }
      const tab = tabs.find((b) => b.dataset.room === pref.id)!;
      tab.querySelector('.ab-tab-label')!.textContent = nameOf(room);
      links.append(tab);
    }
    userHidden = new Set(prefs.filter((p) => p.hidden).map((p) => p.id));
    syncPages();
  }
  arrange(currentNavLayout());
  document.addEventListener(NAV_LAYOUT_CHANGED, (event) => arrange((event as CustomEvent<NavLayout>).detail));

  // ── Fit: a window too narrow for the whole capsule first drops the chip's initial and tightens the pages,
  // then the pages scroll inside it, with the current one kept in view. Measured with everything shown,
  // so they come back once they fit. ──
  function fit(): void {
    fitting = 0;
    if (!element.isConnected) return;
    // The pages give way first (they may shrink), so it's their overflow that says the capsule is too narrow.
    const tight = () => links.scrollWidth > links.clientWidth + 1 || capsule.scrollWidth > capsule.clientWidth + 1;
    delete element.dataset.fit;
    if (tight()) element.dataset.fit = 'short';
    if (tight()) element.dataset.fit = 'scroll';
    tabs.find((tab) => tab.classList.contains('active') && !tab.hidden)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    edges();
  }
  /**
   * Scrolling pages fade out only at an edge with more past it, and over a page name's few letters, so a cut name reads
   * as "more this way" rather than a word cut short ("Do", "M" at 900 wide). Physical sides: the mask is drawn left to right.
   */
  function edges(): void {
    const scrolling = element.dataset.fit === 'scroll';
    const before = Math.abs(links.scrollLeft) > 1;
    const after = Math.abs(links.scrollLeft) + links.clientWidth < links.scrollWidth - 1;
    const rtl = document.documentElement.dir === 'rtl';
    element.toggleAttribute('data-more-left', scrolling && (rtl ? after : before));
    element.toggleAttribute('data-more-right', scrolling && (rtl ? before : after));
  }
  links.addEventListener('scroll', edges, { passive: true });
  // A mouse wheel only scrolls up and down: while the pages scroll sideways (a narrow window), it moves them
  // along, so the pages past the fade (Downloads at the smallest window) can be reached without a trackpad.
  links.addEventListener(
    'wheel',
    (event) => {
      if (element.dataset.fit !== 'scroll' || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const before = links.scrollLeft;
      // Down moves on toward the last page, in either direction of writing.
      const along = document.documentElement.dir === 'rtl' ? -1 : 1;
      links.scrollLeft += along * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY);
      if (links.scrollLeft !== before) event.preventDefault();
    },
    { passive: false },
  );
  function refit(): void {
    fitting ||= requestAnimationFrame(fit);
  }
  const resized = new ResizeObserver(refit);
  resized.observe(element);
  for (const tab of tabs) resized.observe(tab);
  window.addEventListener('resize', refit);

  windowButtons.sync();
  drawSearchKey();

  return {
    element,
    /** `pushed`: a view pushed on the page (a title page): its page stays marked, a little softer (arc-bar.css). */
    setActive(id: string, pushed = false): void {
      activeId = id;
      // In the frame that draws the page, not in the page change's click: the clicked tab's new tab stop (it has
      // focus) made the browser restyle the whole page in the middle of the change (nav.ts does the same).
      cancelAnimationFrame(marking);
      marking = requestAnimationFrame(() => {
        marking = 0;
        element.classList.toggle('pushed', pushed);
        syncPages();
      });
    },
    /** Hides an optional page (Anime, Live TV without a source, Downloads with none). */
    setHidden(id: string, hidden: boolean): void {
      if (hidden) autoHidden.add(id);
      else autoHidden.delete(id);
      syncPages();
    },
    update(state: { canGoBack: boolean; room: string }): void {
      back.hidden = !state.canGoBack;
      // Full screen from a maximized window doesn't resize it, so it's checked as pages change too (e.g. leaving the player).
      windowButtons.sync();
      drawSearchKey();
      chip.classList.toggle('active', state.room === 'settings');
      if (state.room === 'settings') chip.setAttribute('aria-current', 'page');
      else chip.removeAttribute('aria-current');
      refit();
    },
    /** After it's put on screen (it measures itself). */
    refit,
  };
}
