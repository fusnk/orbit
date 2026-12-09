/**
 * A page's own "More …" group (General folds this way, rather than with
 * fold.ts's "More options" bar): a quiet bar that opens its rows under it, in
 * place. Open while "Show all settings" is on (fold.ts calls
 * `setDisclosures`), and whenever the palette or a link goes to something in
 * it (fold.ts `unfold`). Which are open is kept for the session, so a page
 * drawn again (a reset) keeps them open.
 */
import { icon } from '../../components/icons';
import { h } from '../../lib/dom';

/** Opened this session, by key. */
const opened = new Set<string>();
/**
 * The disclosures drawn, held weakly: a page drawn again (each Look picked redraws General) drops its old ones,
 * and holding them kept every old copy of the page, its rows and their listeners, for the rest of the session.
 */
const drawn = new Set<WeakRef<HTMLElement>>();
/** Each disclosure's own opener, kept by the disclosure itself. */
const setters = new WeakMap<HTMLElement, (open: boolean) => void>();
let allOpen = false;

/** The disclosures still about, forgetting those gone. */
function* stillDrawn(): Generator<[HTMLElement, (open: boolean) => void]> {
  for (const ref of drawn) {
    const el = ref.deref();
    const set = el && setters.get(el);
    if (el && set) yield [el, set];
    else drawn.delete(ref);
  }
}

/** Opens (or closes) every disclosure on a kept page, and those drawn from now on. */
export function setDisclosures(open: boolean): void {
  allOpen = open;
  for (const [el, set] of stillDrawn()) if (el.closest('.settings-category')) set(open);
}

/** Opens the disclosure `el` is in, if it is. */
export function openDisclosureOf(el: HTMLElement): void {
  for (const [drawnEl, set] of stillDrawn()) if (drawnEl.contains(el)) set(true);
}

/**
 * Shows the section (`selector`) `control` is in and focuses `control`: its disclosure opened first,
 * as General keeps the phone remote and Orbit Connect under "More general settings".
 */
export function showSection(control: HTMLElement, selector: string): void {
  openDisclosureOf(control);
  control.closest(selector)?.scrollIntoView({ block: 'start' });
  control.focus({ preventScroll: true });
}

export function disclosure(key: string, label: string, children: readonly HTMLElement[]): HTMLElement {
  const id = `settings-disclosure-${key}`;
  const toggle = h('button', { class: 'settings-disclosure-toggle', 'aria-expanded': 'false', 'aria-controls': id }, icon('chevronDown'), h('span', { class: 'settings-disclosure-label' }, label));
  const region = h('div', { class: 'settings-disclosure-body', id, role: 'region', 'aria-label': label }, ...children);
  const el = h('div', { class: 'settings-disclosure' }, toggle, region);
  const set = (open: boolean) => {
    toggle.setAttribute('aria-expanded', String(open));
    region.hidden = !open;
    if (open) opened.add(key);
    else opened.delete(key);
  };
  toggle.addEventListener('click', () => set(toggle.getAttribute('aria-expanded') !== 'true'));
  set(allOpen || opened.has(key));
  setters.set(el, set);
  drawn.add(new WeakRef(el));
  return el;
}
