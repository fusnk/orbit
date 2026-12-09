/**
 * Settings → Appearance → Badge pack: pictures for the 4K, HDR and sound badges from a pack the person
 * chooses (lib/badge-pack.ts), by its https address or a JSON file; Remove goes back to Orbit's own words.
 */
import { createTextField } from '../../components/text-field';
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { BADGE_PACK_CHANGED, BadgePackError, badgePackInfo, clearBadgePack, MAX_PACK_BYTES, useBadgePackAt, useBadgePackFile } from '../../lib/badge-pack';
import { row } from './playback';
import { whileOnPage } from './dependent-rows';

const ERRORS = {
  'not-https': 'settings.appearance.badge-pack-not-https',
  unreachable: 'settings.appearance.badge-pack-unreachable',
  'not-a-pack': 'settings.appearance.badge-pack-not-a-pack',
  'too-large': 'settings.appearance.badge-pack-too-large',
  'no-pictures': 'settings.appearance.badge-pack-no-pictures',
} as const;

export function badgePackRow(): HTMLElement {
  const status = h('span', { class: 'setting-hint badge-pack-status', role: 'status' });
  const field = createTextField({ label: t('settings.appearance.badge-pack-address'), placeholder: 'https://…/badges.json', onSubmit: (value) => void run(() => useBadgePackAt(value)) });
  field.classList.add('badge-pack-address');
  const use = h('button', { class: 'button', 'data-focus-id': 'badge-pack-use' }, t('settings.appearance.badge-pack-use'));
  use.addEventListener('click', () => void run(() => useBadgePackAt(field.value)));
  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: true, tabindex: '-1' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void run(() => useBadgePackFile(file));
  });
  const choose = h('button', { class: 'button', 'data-focus-id': 'badge-pack-file' }, t('settings.appearance.badge-pack-file'));
  choose.addEventListener('click', () => !busy && input.click());
  const remove = h('button', { class: 'button', 'data-focus-id': 'badge-pack-remove' }, t('settings.appearance.badge-pack-remove'));
  remove.addEventListener('click', () => void run(() => clearBadgePack()));

  let failed = '';
  // A flag rather than `disabled` while a pack loads: disabling the focused button would drop focus to the page.
  let busy = false;
  async function run(change: () => Promise<void>): Promise<void> {
    // One at a time (Enter in the field as well as the buttons): a slower earlier one mustn't win.
    if (busy) return;
    busy = true;
    failed = '';
    for (const button of [use, choose, remove]) button.setAttribute('aria-busy', 'true');
    try {
      await change();
    } catch (err) {
      failed = t(err instanceof BadgePackError ? ERRORS[err.reason] : ERRORS['not-a-pack'], { size: `${Math.round(MAX_PACK_BYTES / 1024)} KB` });
    } finally {
      busy = false;
      for (const button of [use, choose, remove]) button.removeAttribute('aria-busy');
      draw();
    }
  }
  function draw(): void {
    const info = badgePackInfo();
    // Hiding the focused Remove would drop focus to the page: it goes on to the address field.
    if (!info && document.activeElement === remove) field.focus();
    remove.hidden = !info;
    status.classList.toggle('error', !!failed);
    status.textContent = failed || (info ? t('settings.appearance.badge-pack-active', { name: info.name || info.from }) : '');
  }

  const controls = h('div', { class: 'badge-pack-controls' }, h('div', { class: 'badge-pack-line' }, field, use, choose, remove, input), status);
  const element = row(t('settings.appearance.badge-pack'), t('settings.appearance.badge-pack-hint'), controls);
  // Under its text (a field and three buttons don't fit beside it).
  element.classList.add('stacked');
  whileOnPage(element, BADGE_PACK_CHANGED, draw);
  draw();
  return element;
}
