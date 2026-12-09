/**
 * Settings → Home & Library → Blocked titles: what this profile has blocked
 * (catalog/blocked.ts), newest first, each with Unblock.
 */
import { displayYear } from '../../catalog/titles';
import { blockedTitles, loadBlocked, onBlockedChange, restoreBlocked, unblockTitle, type BlockedTitle } from '../../catalog/blocked';
import { toast } from '../../components/toast';
import { t, type MessageKey } from '../../i18n';
import { h } from '../../lib/dom';
import { followWhileOnPage } from './dependent-rows';
import { chapter, row } from './playback';
import './blocked.css';

const KINDS: Partial<Record<string, MessageKey>> = { movie: 'search.kind.movie', series: 'search.kind.series', anime: 'integrations.addons.type-anime' };

function failed(err: unknown): void {
  console.error('Could not save the blocked titles', err);
  toast(t('settings.common.save-failed'));
}

/** "2019 · Movie": what tells two titles of the same name apart. */
export function blockedDetail(entry: Pick<BlockedTitle, 'type' | 'year'>): string {
  const kind = KINDS[entry.type];
  return [displayYear(entry.year), kind ? t(kind) : undefined].filter(Boolean).join(' · ');
}

export function blockedSection(): HTMLElement {
  const list = h('div', { role: 'list', 'aria-label': t('blocked.settings.heading') });
  const section = h('div', { class: 'blocked-section' }, chapter('blocked.settings.heading'), h('p', { class: 'muted settings-intro' }, t('blocked.settings.intro')), list);

  function draw(): void {
    // Unblocking redraws the list: focus moves to the next title's button (or the one before), not to the page.
    const focused = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement.dataset.blockedId : undefined;
    const before = focused ? [...list.querySelectorAll<HTMLElement>('[data-blocked-id]')].findIndex((b) => b.dataset.blockedId === focused) : -1;
    const entries = blockedTitles();
    if (!entries.length) {
      list.replaceChildren(h('p', { class: 'muted', role: 'listitem' }, t('blocked.settings.empty')));
      return;
    }
    list.replaceChildren(
      ...entries.map((entry) => {
        const unblock = h('button', { class: 'button', 'data-blocked-id': entry.id, 'aria-label': t('blocked.settings.unblock-label', { name: entry.name }) }, t('blocked.menu.unblock'));
        unblock.addEventListener('click', () => {
          void unblockTitle(entry.id)
            .then(() => toast(t('blocked.toast.unblocked', { name: entry.name }), { action: { label: t('pages.undo'), run: () => void restoreBlocked(entry).catch(failed) } }))
            .catch(failed);
        });
        const item = row(entry.name, blockedDetail(entry), unblock);
        item.setAttribute('role', 'listitem');
        // A name in another script reads in its own direction, still lined up with the rest of the page.
        item.querySelector('.setting-label')?.replaceChildren(h('bdi', {}, entry.name));
        return item;
      }),
    );
    if (before < 0) return;
    const buttons = [...list.querySelectorAll<HTMLElement>('[data-blocked-id]')];
    const same = buttons.find((b) => b.dataset.blockedId === focused);
    (same ?? buttons[Math.min(before, buttons.length - 1)])?.focus({ preventScroll: true });
  }

  void loadBlocked().then(draw);
  // Blocked or unblocked elsewhere (a title's menu) while Settings is kept: the list follows, until the page draws a list of its own.
  followWhileOnPage(section, onBlockedChange, draw);
  return section;
}
