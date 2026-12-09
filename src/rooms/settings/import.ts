/**
 * Settings → Library → Import: a Letterboxd or Trakt data export (.zip).
 * Rust reads it and matches the titles (see src-tauri/src/import.rs), the
 * page shows what it found, and nothing is saved until the person confirms.
 * Export, below it, saves watched films and stars for Letterboxd.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { toast } from '../../components/toast';
import { t, tn } from '../../i18n';
import { h } from '../../lib/dom';
import { letterboxdCsv, letterboxdExportFilms } from '../../catalog/letterboxd-export';
import { withDialog } from '../../lib/ipc';
import { libraryEntry, loadLibrary } from '../../library/library';
import { allUserRatings } from '../../library/ratings';
import { readWatch, watchHistory, watchRecord } from '../../library/watch';
import { row } from './playback';
import { errorText, isOffline } from '../../components/state-message';
import { emptyImportText, SOURCE_NAMES, unmatchedText, type ImportSummary as Summary } from './import-summary';

/**
 * Saves what the export brought (Rust), then reads watch history and My Library again. History is read as My
 * Library's Try again does (`readWatch`): saves still waiting to be written (a full disk, say) stay and are tried
 * again. Startup's read (`loadWatch`) forgets them, as belonging to another profile, and the place was lost.
 */
export async function applyImport(): Promise<void> {
  await invoke('import_apply');
  await Promise.all([readWatch(), loadLibrary()]);
}

/** The largest export Rust reads (src-tauri/src/import.rs `MAX_ZIP`). */
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

export function importSection(): HTMLElement {
  const input = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  const choose = h('button', { class: 'button' }, t('integrations.import.choose'));
  const status = h('div', { class: 'import-status', role: 'status' });
  // A flag rather than `disabled` while a file is read: disabling the focused button would drop focus to the page.
  let busy = false;
  choose.addEventListener('click', () => !busy && input.click());

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) void read(file);
  });

  async function read(file: File): Promise<void> {
    // Rust refuses these anyway (import.rs MAX_ZIP); checked first so a huge file isn't read into memory to get there.
    if (file.size > MAX_IMPORT_BYTES) return void status.replaceChildren(h('p', { class: 'provider-message' }, t('errors.import.too-large')));
    busy = true;
    choose.setAttribute('aria-busy', 'true');
    status.replaceChildren(h('p', { class: 'muted' }, t('integrations.import.reading')));
    const stop = await listen<[number, number]>('import://progress', ({ payload: [done, total] }) => {
      status.replaceChildren(h('p', { class: 'muted' }, t('integrations.import.progress', { done, total })));
    });
    try {
      // Sent as raw bytes, not JSON. The time zone puts Letterboxd's dates (days, no time) on the right day.
      const summary = await invoke<Summary>('import_read', new Uint8Array(await file.arrayBuffer()), { headers: { 'x-utc-offset': String(new Date().getTimezoneOffset()) } });
      showSummary(summary);
    } catch (err) {
      status.replaceChildren(h('p', { class: 'provider-message' }, errorText(err)));
    } finally {
      stop();
      busy = false;
      choose.removeAttribute('aria-busy');
    }
  }

  function showSummary(s: Summary): void {
    const found = [
      s.movies ? tn('integrations.import.films', s.movies) : '',
      s.shows ? t('integrations.import.episodes-of-shows', { episodes: tn('integrations.import.episodes', s.episodes), shows: tn('integrations.import.shows', s.shows) }) : '',
      s.watchlist ? tn('integrations.import.watchlist', s.watchlist) : '',
    ].filter(Boolean);
    if (!found.length) {
      status.replaceChildren(h('p', { class: 'provider-message' }, emptyImportText(s, isOffline())));
      return;
    }
    const apply = h('button', { class: 'button primary' }, t('integrations.import.import'));
    const cancel = h('button', { class: 'button' }, t('integrations.common.cancel'));
    const actions = h('div', { class: 'import-actions' }, apply, cancel);
    cancel.addEventListener('click', () => {
      if (applying) return;
      void invoke('import_cancel').catch(() => {});
      status.replaceChildren();
      choose.focus();
    });
    let applying = false;
    /** The summary's buttons are replaced by the outcome: focus goes back to Choose rather than the page. */
    const settle = (...message: HTMLElement[]) => {
      const hadFocus = status.contains(document.activeElement);
      status.replaceChildren(...message);
      if (hadFocus) choose.focus();
    };
    apply.addEventListener('click', () => {
      if (applying) return;
      applying = true;
      actions.setAttribute('aria-busy', 'true');
      void applyImport()
        .then(() => {
          settle(h('p', { class: 'provider-message' }, t('integrations.import.done', { source: SOURCE_NAMES[s.source] })));
          toast(t('integrations.import.done-toast', { source: SOURCE_NAMES[s.source] }));
        })
        .catch((err: unknown) => {
          settle(h('p', { class: 'provider-message' }, t('integrations.import.failed', { error: errorText(err) })));
        });
    });
    status.replaceChildren(
      h('p', {}, t('integrations.import.summary', { source: SOURCE_NAMES[s.source], found: found.join(', ') })),
      s.unmatched
        ? h('p', { class: 'muted' }, unmatchedText(s))
        : '',
      h('p', { class: 'muted' }, t('integrations.import.kept')),
      actions,
    );
    apply.focus();
  }

  return h(
    'div',
    { class: 'import-section' },
    h('h3', { class: 'settings-subheading' }, t('integrations.import.heading')),
    row(
      t('integrations.import.from'),
      t('integrations.import.from-hint'),
      choose,
    ),
    status,
    input,
  );
}

/** Export: the profile's watched films and stars as a CSV for Letterboxd's importer (see letterboxd-export.ts). */
export function exportSection(): HTMLElement {
  const save = h('button', { class: 'button' }, t('integrations.export.choose'));
  const status = h('div', { class: 'import-status', role: 'status' });
  // A flag rather than `disabled` while the dialog is open: disabling the focused button would drop focus to the page.
  let busy = false;
  save.addEventListener('click', () => {
    if (busy) return;
    const typeOf = (id: string) => watchRecord(id)?.title.type ?? libraryEntry(id)?.title.type;
    const films = letterboxdExportFilms(watchHistory(), allUserRatings(), typeOf);
    const parts = letterboxdCsv(films);
    if (!parts.length) return void status.replaceChildren(h('p', { class: 'provider-message' }, t('integrations.export.nothing')));
    busy = true;
    save.setAttribute('aria-busy', 'true');
    status.replaceChildren();
    void withDialog('letterboxd_export_save', { parts, utcOffset: new Date().getTimezoneOffset() })
      .then((path) => {
        if (!path) return;
        status.replaceChildren(
          h('p', { class: 'provider-message' }, t('integrations.export.done', { count: films.length, path })),
          h('p', { class: 'muted' }, t(parts.length > 1 ? 'integrations.export.upload-parts' : 'integrations.export.upload')),
        );
      })
      .catch((err: unknown) => status.replaceChildren(h('p', { class: 'provider-message' }, t('integrations.export.failed', { error: errorText(err) }))))
      .finally(() => {
        busy = false;
        save.removeAttribute('aria-busy');
      });
  });
  return h(
    'div',
    { class: 'export-section' },
    h('h3', { class: 'settings-subheading' }, t('integrations.export.heading')),
    row(t('integrations.export.to'), t('integrations.export.to-hint'), save),
    status,
  );
}
