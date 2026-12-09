/**
 * Settings → General: "Sign in again on this computer". A backup never holds a key, password or token, so
 * restored on another computer it lists what was signed in where it was made; Rust answers with what of that
 * isn't set up here yet, plus anything set up here whose sealed sign-in won't open (a data folder copied from
 * another computer). Each has a way to the place in Settings that sets it up. Nothing shows when nothing's owed.
 */
import { invoke } from '@tauri-apps/api/core';
import { t, type MessageKey } from '../../i18n';
import { h } from '../../lib/dom';
import { errorText } from '../../components/state-message';
import './sign-ins.css';

/** One thing to set up again, as backup.rs `SignIn` sends it. */
export interface SignIn {
  kind: string;
  name?: string;
  host?: string;
}

const DEBRID_NAMES: Record<string, string> = { realdebrid: 'Real-Debrid', torbox: 'TorBox' };
const TRANSLATE_NAMES: Record<string, string> = { openai: 'OpenAI', gemini: 'Gemini', claude: 'Claude' };

/** Where in Settings each kind is set up: a category, and the part of it to open at. */
export const PLACE: Record<string, [string, string?]> = {
  addon: ['addons'],
  debrid: ['accounts', '.debrid-section'],
  jellyfin: ['accounts', '.jellyfin-section'],
  plex: ['accounts', '.plex-section'],
  iptv: ['accounts', '.live-tv-section'],
  tmdb: ['accounts', '.tmdb-row'],
  stremio: ['accounts', '.stremio-section'],
  anilist: ['accounts', '.anilist-section'],
  simkl: ['accounts', '.simkl-section'],
  rpdb: ['appearance', '.rpdb-key-row'],
  translate: ['subtitles'],
};

/** What the entry is called, and (muted, after it) which one. */
export function describe(item: SignIn): [string, string] {
  const name = item.name ?? '';
  const label = (key: MessageKey) => t(key);
  switch (item.kind) {
    case 'addon':
      return [name || item.host || label('settings.sign-ins.addon'), name && item.host ? item.host : label('settings.sign-ins.addon')];
    case 'debrid':
      return [DEBRID_NAMES[name] ?? (name || 'Debrid'), ''];
    case 'jellyfin':
      return ['Jellyfin', name];
    case 'plex':
      return ['Plex', name];
    case 'iptv':
      return [label('settings.sign-ins.live'), name];
    case 'tmdb':
      return [label('settings.sign-ins.tmdb'), ''];
    case 'rpdb':
      return [label('settings.sign-ins.rpdb'), ''];
    case 'stremio':
      return [label('settings.sign-ins.stremio'), ''];
    case 'anilist':
      return ['AniList', ''];
    case 'simkl':
      return ['Simkl', ''];
    case 'translate':
      return [label('settings.sign-ins.translate'), TRANSLATE_NAMES[name] ?? name];
    default:
      return [name || item.kind, ''];
  }
}

/** The card, filled once Rust answers; `open` goes to a place in Settings (see `showSettingsAt`). */
export function signInsCard(open: (category: string, section?: string) => void, load: () => Promise<SignIn[]> = () => invoke<SignIn[]>('backup_sign_ins')): HTMLElement {
  const heading = h('h3', { class: 'settings-subheading', id: 'sign-ins-title' }, t('settings.sign-ins.title'));
  const card = h('section', { class: 'settings-group sign-ins-card', 'aria-labelledby': heading.id, hidden: true });
  const status = h('p', { class: 'provider-message', role: 'status' });

  const draw = (items: SignIn[]) => {
    if (!items.length) {
      card.hidden = true;
      card.replaceChildren();
      return;
    }
    const list = h(
      'ul',
      { class: 'sign-ins-list' },
      ...items.map((item, i) => {
        const [label, detail] = describe(item);
        const text = h('span', { class: 'sign-ins-text', id: `sign-ins-item-${i}` }, h('span', { class: 'sign-ins-label' }, label), detail ? h('span', { class: 'sign-ins-detail', dir: 'auto' }, detail) : '');
        const place = PLACE[item.kind];
        const go = h('button', { class: 'button', 'aria-describedby': text.id }, t('settings.sign-ins.open'));
        go.addEventListener('click', () => place && open(...place));
        go.hidden = !place;
        return h('li', { class: 'sign-ins-item' }, text, go);
      }),
    );
    const dismiss = h('button', { class: 'button sign-ins-dismiss' }, t('settings.sign-ins.dismiss'));
    dismiss.addEventListener('click', () => {
      void invoke('backup_sign_ins_dismiss')
        .then(load)
        .then((left) => {
          // What can't be opened here stays listed until it's fixed; focus goes to the card's first control, or the page.
          draw(left);
          (card.querySelector<HTMLElement>('button') ?? null)?.focus();
        })
        .catch((err: unknown) => (status.textContent = errorText(err)));
    });
    card.hidden = false;
    card.replaceChildren(heading, h('p', { class: 'setting-hint sign-ins-hint' }, t('settings.sign-ins.hint')), list, h('div', { class: 'sign-ins-actions' }, dismiss), status);
  };

  void load()
    .then(draw)
    .catch(() => draw([]));
  return card;
}
