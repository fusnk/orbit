import { h } from '../../lib/dom';
import { firstKey, isActionId } from '../../lib/keymap';

/**
 * One delegated tooltip for the player's controls. Only buttons tagged with
 * `data-tooltip-action` (an action whose current key shows as a chip) or
 * `data-tooltip-label` (the text to show) get it, and only those lose their
 * native `title`, so an untagged button keeps its own tooltip.
 */
/** What a tooltip mustn't cover: the title block's words and the seek bar. */
const AVOID = '.layout-info-title, .layout-info-meta, .layout-info-summary, .player-seek-row';

export function createPlayerTooltips(root: HTMLElement): { hide(): void; dispose(): void } {
  const tip = h('div', { class: 'player-tip', role: 'tooltip', hidden: true });
  root.append(tip);
  let pending: ReturnType<typeof setTimeout> | undefined;
  let active: HTMLElement | null = null;
  let disposed = false;
  let pointerFocus = false;
  const selector = 'button[data-tooltip-label], button[data-tooltip-action]';
  const blocked = () => root.classList.contains('idle') || !!root.querySelector('.player-panel:not([hidden])');
  const stripTitles = () => root.querySelectorAll<HTMLElement>(selector).forEach((button) => button.removeAttribute('title'));
  const hide = () => {
    clearTimeout(pending);
    pending = undefined;
    active = null;
    tip.hidden = true;
  };
  const buttonOf = (target: EventTarget | null): HTMLElement | null => {
    const button = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    return button && root.contains(button) ? button : null;
  };
  const show = (button: HTMLElement) => {
    if (disposed || blocked() || !button.isConnected || !root.contains(button)) return;
    button.removeAttribute('title');
    const label = button.dataset.tooltipLabel || button.getAttribute('aria-label');
    if (!label) return;
    const action = button.dataset.tooltipAction;
    const key = action && isActionId(action) ? firstKey(action) : null;
    tip.replaceChildren(h('span', { class: 'player-tip-label' }, label));
    if (key) tip.append(h('kbd', { dir: 'ltr' }, key));
    // The transport stays LTR, but its words follow the interface language.
    tip.dir = document.documentElement.dir || 'ltr';
    tip.lang = document.documentElement.lang;
    tip.hidden = false;
    const rect = button.getBoundingClientRect();
    const bounds = tip.getBoundingClientRect();
    const margin = 8;
    const clampLeft = (x: number) => Math.max(margin, Math.min(x, window.innerWidth - bounds.width - margin));
    const clampTop = (y: number) => Math.max(margin, Math.min(y, window.innerHeight - bounds.height - margin));
    const left = clampLeft(rect.left + (rect.width - bounds.width) / 2);
    // Above the button, or below it when there's no room above (the top bar's buttons): never over it…
    const above = rect.top - bounds.height - margin;
    const below = rect.top + rect.height + margin;
    // …nor over words or the seek bar on screen: the centre Pause's tip sat on the episode's summary,
    // and a bar button's on the seek bar. The first place clear of them wins; failing all, above.
    const avoid = [...root.querySelectorAll<HTMLElement>(AVOID)].filter((el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true).map((el) => el.getBoundingClientRect());
    avoid.push(rect); // and never over the button itself (a spot pushed back on screen could land there)
    // nor over the buttons beside it: in Glass's floating bar a tip beside Settings hid Speed and the quality badge.
    const bar = button.closest<HTMLElement>('.player-bottom, .player-top');
    if (bar) for (const el of bar.querySelectorAll<HTMLElement>('button, input, .quality-badge')) if (el !== button && el.offsetWidth) avoid.push(el.getBoundingClientRect());
    const clear = (x: number, y: number) => !avoid.some((r) => x < r.right && x + bounds.width > r.left && y < r.bottom && y + bounds.height > r.top);
    const sideY = clampTop(rect.top + (rect.height - bounds.height) / 2);
    const spots: [number, number][] = [
      [left, clampTop(above >= margin ? above : below)],
      [left, clampTop(above >= margin ? below : above)],
      [clampLeft(rect.right + margin), sideY],
      [clampLeft(rect.left - bounds.width - margin), sideY],
    ];
    // Last resort, before covering anything: just above the seek bar (Glass's floating bar has no free side).
    const seek = root.querySelector('.player-seek-row')?.getBoundingClientRect();
    if (seek && seek.top < rect.top) spots.push([left, clampTop(seek.top - bounds.height - margin)]);
    const [x, y] = spots.find(([sx, sy]) => clear(sx, sy)) ?? spots[0]!;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    active = button;
  };
  const over = (event: Event) => {
    const button = buttonOf(event.target);
    if (!button || button.contains((event as PointerEvent).relatedTarget as Node | null) || active === button) return;
    hide();
    pending = setTimeout(() => { pending = undefined; show(button); }, 300);
  };
  const out = (event: Event) => {
    const button = buttonOf(event.target);
    if (button && !button.contains((event as PointerEvent).relatedTarget as Node | null)) hide();
  };
  const down = () => { pointerFocus = true; hide(); };
  const focus = (event: Event) => {
    const button = buttonOf(event.target);
    if (button && (!pointerFocus || button.matches(':focus-visible'))) { hide(); show(button); }
    pointerFocus = false;
  };
  const keydown = (event: Event) => {
    pointerFocus = false;
    if ((event as KeyboardEvent).key === 'Escape') hide();
  };
  const listeners: [string, EventListener][] = [
    ['pointerover', over], ['pointerout', out], ['pointerdown', down],
    ['focusin', focus], ['focusout', hide], ['keydown', keydown],
  ];
  listeners.forEach(([name, listener]) => root.addEventListener(name, listener));
  stripTitles();
  // Only attributes are watched, never text or children (the clock's text changes every second):
  // a title the controls set again on each render (Play/Pause) comes off a tagged button at once…
  const titles = new MutationObserver((records) => {
    for (const { target } of records) if (target instanceof Element && target.matches(selector) && target.hasAttribute('title')) target.removeAttribute('title');
  });
  titles.observe(root, { subtree: true, attributes: true, attributeFilter: ['title'] });
  // …and the tooltip goes when the controls go idle or a panel opens.
  const blockers = new MutationObserver(() => {
    if (!disposed && blocked()) hide();
  });
  blockers.observe(root, { attributes: true, attributeFilter: ['class'] });
  root.querySelectorAll('.player-panel').forEach((panel) => blockers.observe(panel, { attributes: true, attributeFilter: ['hidden'] }));
  return {
    hide,
    dispose() {
      if (disposed) return;
      disposed = true;
      hide();
      titles.disconnect();
      blockers.disconnect();
      listeners.forEach(([name, listener]) => root.removeEventListener(name, listener));
      tip.remove();
    },
  };
}
