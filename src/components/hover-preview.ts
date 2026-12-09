/**
 * The Crimson theme's hover preview (hover-info.ts draws it in place of the
 * small panel when the theme style is 'crimson'): the card grows into a
 * larger one over itself, the art with the title's logo, then Play, save and
 * a button that opens the title page, and a line of facts and genres under
 * them. Pressing the art or the open button does what pressing the card does.
 * Mouse only, like the panel; Settings → Appearance → Details on hover turns
 * both off.
 */
import { metaValues, type Title } from '../catalog/titles';
import { t } from '../i18n';
import { h } from '../lib/dom';
import { inLibrary } from '../library/library';
import { appearance } from '../theme/appearance';
import { ageRatingSlot } from './age-rating';
import { toggleSaved } from './card-actions';
import { artImage, backdropImage } from './cards';
import { icon } from './icons';
import { preferPlainBackdrop } from './plain-backdrop';
import { ratingBadge } from './rating-badge';
import { knownLogo, logoImage } from './title-logo';
import './hover-preview.css';

/** How the preview plays a title; main.ts gives the app's (the same Play as a card's menu). */
let playTitle: ((title: Title) => void) | undefined;
export function setPreviewPlay(play: (title: Title) => void): void {
  playTitle = play;
}

/** The theme draws the preview in place of the panel. */
export const previewWanted = (): boolean => document.documentElement.dataset.themeStyle === 'crimson';

/** How much larger than the card the preview is, within these widths. */
const GROW = 1.45;
const MIN_WIDTH = 340;
const MAX_WIDTH = 460;
/** A poster's preview: narrower, as its picture is tall. */
const TALL_MIN = 230;
const TALL_MAX = 300;
const EDGE = 12;

/** The preview for `title` over `card`, placed and in the page; `close` takes it away. */
export function drawPreview(card: HTMLElement, title: Title, close: () => void): HTMLElement {
  const open = () => {
    close();
    card.click();
  };

  // A poster keeps its shape (a tall card grows taller, its poster on top); a wide card grows wider, its backdrop on top.
  const tall = !!card.querySelector('.poster-frame, .ranked-frame') && !!title.poster;
  const art = tall ? artImage(title.poster!, 'hp-art', true) : title.background ? backdropImage(title, 'hp-art', true, true) : title.poster ? artImage(title.poster, 'hp-art hp-art-poster', true) : '';
  // The logo goes over a wide card's backdrop: TMDB's with no words on it, where the addon's has the title painted in
  // (The Body read twice), as the banners do.
  if (art && !tall && title.background) preferPlainBackdrop(art, title, true, () => art.isConnected);
  const logoSrc = appearance().logos ? (knownLogo(title) ?? undefined) : undefined;
  const name = h('span', { class: 'hp-name', dir: 'auto' }, title.name);
  const mark = h('span', { class: 'hp-mark' }, name);
  if (logoSrc) {
    const logo = logoImage(logoSrc, 'hp-logo');
    logo.alt = '';
    logo.addEventListener('load', () => mark.classList.add('has-logo'), { once: true });
    logo.addEventListener('error', () => logo.remove(), { once: true });
    mark.append(logo);
  }
  const stage = h('button', { class: 'hp-stage', tabindex: '-1', 'aria-label': title.name }, art, h('span', { class: 'hp-shade' }), mark);
  stage.addEventListener('click', open);
  // A poster carries its own title: the name on top of it would say it twice.
  if (tall) mark.hidden = true;

  const play = round('hp-play', t('titles.actions.play'), icon('play', { filled: true }));
  play.addEventListener('click', () => {
    close();
    playTitle?.(title);
  });
  // Its icon and name say whether it's saved now: toggling changes My Library at once (the write to storage follows),
  // so reading it after the toggle gives the new state.
  const save = h('button', { class: 'hp-round' });
  const syncSave = () => {
    const saved = inLibrary(title.id);
    const label = saved ? t('titles.actions.remove-library') : t('titles.actions.add-library');
    save.title = label;
    save.setAttribute('aria-label', label);
    save.setAttribute('aria-pressed', String(saved));
    save.replaceChildren(icon(saved ? 'check' : 'plus'));
  };
  syncSave();
  save.addEventListener('click', () => {
    toggleSaved(title);
    syncSave();
  });
  const more = round('hp-open', t('browse.hero.details'), icon('chevronDown'));
  more.addEventListener('click', open);

  const facts: (HTMLElement | string)[] = [];
  const rating = title.rating?.trim();
  if (rating) facts.push(ratingBadge('imdb', rating));
  for (const value of metaValues(title, { genres: false })) facts.push(h('span', { class: 'hp-fact', dir: 'auto' }, value));
  facts.push(ageRatingSlot(title, { dot: false }));
  const genres = title.genres.slice(0, 3);

  const preview = h(
    'div',
    { class: `hover-preview${tall ? ' tall' : ''}`, role: 'dialog', 'aria-label': title.name },
    stage,
    h(
      'div',
      { class: 'hp-body' },
      h('div', { class: 'hp-actions' }, play, save, h('span', { class: 'hp-spacer' }), more),
      facts.length ? h('div', { class: 'hp-facts' }, ...facts) : '',
      genres.length ? h('ul', { class: 'hp-genres' }, ...genres.map((genre) => h('li', { dir: 'auto' }, genre))) : '',
    ),
  );
  // A right-click on the preview is a right-click on its card: it covers the card, so the card's menu never came.
  preview.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    close();
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
  });
  document.body.append(preview);
  place(preview, card, tall);
  return preview;
}

function round(className: string, label: string, child: Node): HTMLButtonElement {
  return h('button', { class: `hp-round ${className}`.trim(), title: label, 'aria-label': label }, child) as HTMLButtonElement;
}

/** Centred over the card's picture, larger, and kept inside the window (and under the title bar). */
function place(preview: HTMLElement, card: HTMLElement, tall: boolean): void {
  const frame = (card.querySelector('.frame') ?? card).getBoundingClientRect();
  const width = Math.round(tall ? Math.min(TALL_MAX, Math.max(TALL_MIN, frame.width * GROW)) : Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, frame.width * GROW)));
  preview.style.setProperty('--w', `${width}px`);
  const height = preview.getBoundingClientRect().height;
  const artHeight = tall ? width * 1.5 : (width * 9) / 16;
  const bar = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0;
  const left = Math.min(Math.max(EDGE, frame.left + frame.width / 2 - width / 2), innerWidth - width - EDGE);
  const top = Math.min(Math.max(bar + EDGE, frame.top + frame.height / 2 - artHeight / 2), innerHeight - height - EDGE);
  preview.style.setProperty('--x', `${Math.round(left)}px`);
  preview.style.setProperty('--y', `${Math.round(top)}px`);
  // It grows from where the card is, toward where it ends up.
  preview.style.setProperty('--from-x', `${Math.round(frame.left + frame.width / 2 - left)}px`);
  preview.style.setProperty('--from-y', `${Math.round(frame.top + frame.height / 2 - top)}px`);
  preview.style.setProperty('--from-scale', String(Math.min(1, frame.width / width).toFixed(3)));
}
