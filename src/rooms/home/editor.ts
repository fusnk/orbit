/**
 * The Home builder (Settings → Library & Metadata → Home rows): move rows
 * up or down, hide them, pick each rail's style, and add, rename or remove
 * rows of your own. Changes save at once and Home follows them.
 */
import { t, tn } from '../../i18n';
import { usableAddons } from '../../catalog/service';
import { streamingServices, tmdbConnected, type StreamingService } from '../../catalog/tmdb';
import { GENRE_LABELS } from '../../catalog/explore';
import { browsableCatalogs, railTitle, type CatalogRef } from '../../catalog/titles';
import { icon } from '../../components/icons';
import { openMenuFrom } from '../../components/menu';
import { createSwitch } from '../../components/switch';
import { beginEditing, createTextField } from '../../components/text-field';
import { toast } from '../../components/toast';
import { errorText } from '../../components/state-message';
import { h } from '../../lib/dom';
import { jellyfinLibraries, jellyfinStatus } from '../../library/jellyfin';
import { plexLibraries, plexStatus } from '../../library/plex';
import { customLists } from '../../library/lists';
import { collectionGroups, loadCollections } from '../../library/collections';
import { MOODS } from './moods';
import { catalogGenres, customLabel, moodLabel, pickLabel } from './row-render';
import { DECADES, genresFor, MIN_RATINGS, PICKS, type CustomRow } from './picks';
import { choices, row as settingRow } from '../settings/playback';
import {
  arrange,
  dashboardLayout,
  mixLayout,
  greetingShown,
  HOME_ROWS_KNOWN,
  homeLayout,
  keepUnshown,
  knownRows,
  MAX_ADDED,
  movedOrder,
  newRowId,
  resetArrangement,
  restorePrevious,
  ROW_STYLES,
  updateLayout,
  withHalf,
  withExtra,
  withHeroNext,
  withoutPrevious,
  type HomeExtra,
  type HomeLayout,
  type RowSource,
  type RowStyle,
} from './rows';
import './editor.css';

const STYLE_LABELS: Record<RowStyle, () => string> = {
  poster: () => t('homerows.style.poster'),
  landscape: () => t('homerows.style.landscape'),
  top10: () => t('homerows.style.top10'),
  wide: () => t('homerows.style.wide'),
};

const KINDS = ['catalog', 'genre', 'picks', 'build', 'list', 'library', 'service', 'mood', 'tiles', 'collections', 'jellyfin', 'plex'] as const;
type Kind = (typeof KINDS)[number];
const KIND_LABELS: Record<Kind, () => string> = {
  catalog: () => t('homerows.kind.catalog'),
  genre: () => t('homerows.kind.genre'),
  picks: () => t('homerows.kind.picks'),
  build: () => t('homerows.kind.build'),
  list: () => t('homerows.kind.list'),
  library: () => t('titles.common.my-library'),
  service: () => t('homerows.kind.service'),
  mood: () => t('homerows.kind.mood'),
  tiles: () => t('homerows.kind.tiles'),
  collections: () => t('collections.row.kind'),
  jellyfin: () => t('jellyfin.rows.kind'),
  plex: () => t('plex.rows.kind'),
};

function failed(err: unknown): void {
  console.error('Could not save the Home layout', err);
  toast(t('settings.common.save-failed'));
}

const sameSource = (a: RowSource, b: RowSource) => JSON.stringify(a) === JSON.stringify(b);

/** The shown panel's HOME_ROWS_KNOWN listener (see the end of homeRowsSection). */
let rowsKnownListener: AbortController | null = null;

export function homeRowsSection(): HTMLElement {
  const list = h('ol', { class: 'home-rows-list', 'aria-label': t('settings.library.home-rows') });
  const reset = h('button', { class: 'button' }, t('settings.library.reset'));
  const adder = h('div', { class: 'home-add' });
  /** The Dashboard preset and the banner's option: redrawn with the list, since a preset changes both. */
  const layoutOptions = h('div', { class: 'home-layout-options' });
  const section = h(
    'div',
    { class: 'home-rows-section' },
    h('div', { class: 'addons-heading' }, h('h3', { class: 'settings-subheading' }, t('settings.library.home-rows')), reset),
    h('p', { class: 'muted settings-intro' }, t('homerows.intro')),
    layoutOptions,
    list,
    adder,
  );
  let layout: HomeLayout | null = null;
  /** The added row being renamed, if any. */
  let renaming: string | null = null;
  /** A control to focus after the next redraw (it rebuilds the list). */
  let pendingFocus: string | null = null;

  /** Makes a change and redraws; true once it's saved (on failure, "Couldn't save" is said and nothing changes). */
  async function change(next: (current: HomeLayout) => HomeLayout, focus?: string): Promise<boolean> {
    pendingFocus = focus ?? null;
    const saved = await updateLayout(next).then(
      () => true,
      (err: unknown) => {
        failed(err);
        return false;
      },
    );
    layout = await homeLayout();
    draw();
    return saved;
  }

  /** A change to the rows themselves: after it, "Restore previous layout" would undo it too, so that's no longer offered. */
  const edit = (next: (current: HomeLayout) => HomeLayout, focus?: string) => change((l) => withoutPrevious(next(l)), focus);

  function drawLayoutOptions(current: HomeLayout, rowsKnown: boolean): void {
    const focused = document.activeElement instanceof HTMLElement && layoutOptions.contains(document.activeElement) ? document.activeElement.dataset.focusId : undefined;
    const dashboard = h('button', { class: 'button', 'data-focus-id': 'layout:dashboard', disabled: !rowsKnown }, t('homerows.preset.use'));
    dashboard.addEventListener('click', () => void change((l) => dashboardLayout(l, knownRows().map((r) => r.id)), 'layout:dashboard').then((saved) => saved && toast(t('homerows.preset.applied'))));
    const mix = h('button', { class: 'button', 'data-focus-id': 'layout:mix', disabled: !rowsKnown }, t('homerows.mix.use'));
    mix.addEventListener('click', () =>
      void tmdbConnected().then((on) => {
        if (!on) return toast(t('homerows.add.needs-tmdb'));
        const before = layout?.added.length;
        void change((l) => mixLayout(l, knownRows().map((r) => r.id)), 'layout:mix').then((saved) => saved && toast(t(layout?.added.length === before ? 'homerows.mix.nothing' : 'homerows.mix.applied')));
      }),
    );
    const restore = h('button', { class: 'button', 'data-focus-id': 'layout:restore' }, t('homerows.preset.restore'));
    restore.addEventListener('click', () => void change(restorePrevious, 'layout:dashboard').then((saved) => saved && toast(t('homerows.preset.restored'))));
    const heroNext = createSwitch('', !!current.heroNext, (on) => void change((l) => withHeroNext(l, on), 'layout:hero'));
    heroNext.setAttribute('aria-label', t('homerows.hero-next'));
    heroNext.dataset.focusId = 'layout:hero';
    const extra = (key: HomeExtra, label: string) => {
      const toggle = createSwitch('', key === 'greeting' ? greetingShown(current) : current[key] !== false, (on) => void change((l) => withExtra(l, key, on), `layout:${key}`));
      toggle.setAttribute('aria-label', label);
      toggle.dataset.focusId = `layout:${key}`;
      return toggle;
    };
    layoutOptions.replaceChildren(
      settingRow(t('homerows.preset.dashboard'), t('homerows.preset.dashboard-hint'), h('div', { class: 'home-layout-actions' }, current.previous ? restore : '', dashboard)),
      settingRow(t('homerows.mix.label'), t('homerows.mix.hint'), h('div', { class: 'home-layout-actions' }, mix)),
      settingRow(t('homerows.hero-next'), t('homerows.hero-next-hint'), heroNext),
      settingRow(t('homerows.greeting.label'), t('homerows.greeting.hint'), extra('greeting', t('homerows.greeting.label'))),
      settingRow(t('homerows.tags.label'), t('homerows.tags.hint'), extra('cardTags', t('homerows.tags.label'))),
    );
    // A control here that asked for focus after its change (Restore disappears once used), or the one that had it.
    const target = pendingFocus?.startsWith('layout:') ? pendingFocus : focused;
    if (target) layoutOptions.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(target)}"]:not(:disabled)`)?.focus();
  }

  function draw(): void {
    if (!layout) return;
    drawLayoutOptions(layout, knownRows().length > 0);
    const active = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? (document.activeElement.dataset.focusId ?? null) : null;
    // A redraw while renaming keeps what was typed.
    const typed = list.querySelector<HTMLInputElement>('.home-row-rename')?.value;
    const current = layout;
    const rows = knownRows();
    if (!rows.length) {
      list.replaceChildren(h('li', { class: 'muted' }, t('settings.library.home-rows-empty')));
      return;
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const order = arrange(
      rows.map((r) => r.id),
      current.order,
    );
    // From the layout as it is when the change runs (a quick second press moves again), keeping rows not shown now.
    const move = (index: number, by: number) => {
      const id = order[index]!;
      void edit((l) => ({ ...l, order: movedOrder(order, l.order, id, by) }), `${id}:${by < 0 ? 'up' : 'down'}`);
    };
    list.replaceChildren(
      ...order.map((id, i) => {
        const row = byId.get(id)!;
        const hidden = current.hidden.includes(id);
        const name = row.label;
        const controls = h('div', { class: 'home-row-controls' });
        if (row.added) {
          const rename = h('button', { class: 'button', 'data-focus-id': `${id}:rename`, 'aria-label': t('homerows.rename-row', { name }) }, t('homerows.rename'));
          rename.addEventListener('click', () => {
            renaming = id;
            pendingFocus = `${id}:name`;
            draw();
          });
          const remove = h('button', { class: 'button', 'data-focus-id': `${id}:remove`, 'aria-label': t('homerows.remove-row', { name }) }, t('homerows.remove'));
          remove.addEventListener('click', () => {
            // Focus moves to the next row (or the one before, at the end).
            const neighbour = order[i + 1] ?? order[i - 1];
            void edit(
              (l) => ({
                ...withHalf(l, id, false),
                added: l.added.filter((r) => r.id !== id),
                order: l.order.filter((other) => other !== id),
                hidden: l.hidden.filter((other) => other !== id),
                styles: Object.fromEntries(Object.entries(l.styles).filter(([other]) => other !== id)),
              }),
              neighbour ? `${neighbour}:show` : undefined,
            );
          });
          controls.append(rename, remove);
        }
        // How the row looks (its style, when it has a choice, and its width) is one button saying what it is now, with
        // the choices in its menu: seventeen rows each showing Posters / Landscape / Top 10 and Half width were a wall
        // of the same buttons. The width only shows on a style row when it's half, the one that's not the usual.
        const isHalf = current.half?.includes(id) ?? false;
        const width = t(isHalf ? 'homerows.half' : 'homerows.full');
        const summary = row.style ? [STYLE_LABELS[row.style](), ...(isHalf ? [width] : [])].join(' · ') : width;
        // Drawn as Settings' other choices are (a value and a chevron, settings.css), not as a button.
        const look = h('button', { class: 'setting-value home-row-look', 'data-focus-id': `${id}:look`, 'aria-haspopup': 'menu', 'aria-label': `${t('homerows.style-of', { name })}: ${summary}` }, h('span', { class: 'setting-value-text' }, summary), icon('chevronRight'));
        const style = row.style;
        look.addEventListener('click', () =>
          openMenuFrom(look, [
            ...(style
              ? ROW_STYLES.map((option) => ({ label: STYLE_LABELS[option](), checked: () => option === style, action: () => void edit((l) => ({ ...l, styles: { ...l.styles, [id]: option } }), `${id}:look`) }))
              : []),
            ...([false, true] as const).map((half, n) => ({
              label: t(half ? 'homerows.half' : 'homerows.full'),
              checked: () => half === isHalf,
              divider: !!style && n === 0,
              action: () => void (half !== isHalf && edit((l) => withHalf(l, id, half), `${id}:look`)),
            })),
          ], 'end'),
        );
        look.title = t('homerows.half-hint');
        controls.append(look);
        // Up and Down as a small pair of arrows before the name, where moving a row reads as moving it, rather than
        // two more word buttons in a row that already has up to six.
        const up = h('button', { class: 'home-row-move', 'data-focus-id': `${id}:up`, disabled: i === 0, 'aria-label': t('settings.library.move-up', { name }), title: t('settings.library.up') }, icon('chevronUp'));
        up.addEventListener('click', () => move(i, -1));
        const down = h('button', { class: 'home-row-move', 'data-focus-id': `${id}:down`, disabled: i === order.length - 1, 'aria-label': t('settings.library.move-down', { name }), title: t('settings.library.down') }, icon('chevronDown'));
        down.addEventListener('click', () => move(i, 1));
        const show = createSwitch('', !hidden, (on) => void edit((l) => ({ ...l, hidden: on ? l.hidden.filter((other) => other !== id) : [...l.hidden, id] }), `${id}:show`));
        show.setAttribute('aria-label', t('settings.library.show-row', { name }));
        show.dataset.focusId = `${id}:show`;
        controls.append(show);
        return h('li', { class: hidden ? 'home-row-item off' : 'home-row-item' }, h('span', { class: 'home-row-order' }, up, down), renaming === id ? renameField(id, name, typed) : h('span', { class: 'home-row-name' }, name), controls);
      }),
    );
    // Rebuilding the list loses focus; put it back on the same control (or its row's other one at an end).
    const focus = pendingFocus ?? active;
    pendingFocus = null;
    if (focus === `${renaming}:name`) {
      const field = list.querySelector<HTMLInputElement>('.home-row-rename');
      if (field) beginEditing(field);
    } else if (focus) {
      // Row ids can hold colons themselves (catalog rows), so find the row by prefix.
      const rowId = order.find((id) => focus.startsWith(`${id}:`));
      const sameRow = rowId ? [...list.querySelectorAll<HTMLElement>('[data-focus-id]')].find((el) => el.dataset.focusId!.startsWith(`${rowId}:`) && !(el as HTMLButtonElement).disabled) : undefined;
      (list.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(focus)}"]:not(:disabled)`) ?? sameRow)?.focus();
    }
  }

  /** Renaming is explicit: Rename opens the field ready to type; Enter saves, Escape or leaving cancels. */
  function renameField(id: string, label: string, typed: string | undefined): HTMLInputElement {
    const own = typed ?? layout?.added.find((r) => r.id === id)?.name ?? '';
    const field = createTextField({
      label: t('homerows.rename-row', { name: label }),
      placeholder: label,
      className: 'home-row-rename',
      onSubmit: (value) => {
        renaming = null;
        const name = value.trim().slice(0, 60);
        void edit((l) => ({ ...l, added: l.added.map((r) => (r.id === id ? (name ? { ...r, name } : { id: r.id, source: r.source }) : r)) }), `${id}:rename`);
      },
    });
    field.value = own;
    field.maxLength = 60;
    field.dataset.focusId = `${id}:name`;
    const cancel = () => {
      if (renaming !== id) return;
      renaming = null;
      pendingFocus = `${id}:rename`;
      draw();
    };
    field.addEventListener('keydown', (event) => {
      // Escape while composing (Japanese, Chinese) cancels the candidate word, not the rename.
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    });
    field.addEventListener('blur', () => queueMicrotask(cancel));
    return field;
  }

  // ── Adding rows ──────────────────────────────────────────────────────

  const options = h('div', { class: 'chips home-add-options', role: 'group', 'aria-label': t('homerows.add.options') });
  let kind: Kind = 'catalog';
  /** For "Genre": the catalog picked first. */
  let genreOf: CatalogRef | null = null;
  let catalogs: Promise<CatalogRef[]> | null = null;
  let services: Promise<StreamingService[] | null> | null = null;
  /** "Build your own": what's picked so far (kept while switching kinds). */
  let building: CustomRow = { media: 'tv' };

  function add(source: RowSource, name: string): void {
    const id = newRowId();
    const shown = knownRows().map((r) => r.id);
    void edit((l) => ({
      ...l,
      added: [...l.added, { id, source }],
      // At the end of Home, after everything as it's arranged now.
      order: shown.length ? [...keepUnshown(arrange(shown, l.order), l.order), id] : [...l.order, id],
    })).then((saved) => {
      if (saved) toast(t('homerows.added', { name }));
      void drawOptions();
    });
  }

  function chip(label: string, source: RowSource | null, onPick: () => void, hint?: string): HTMLButtonElement {
    const exists = !!source && !!layout?.added.some((r) => sameSource(r.source, source));
    const full = !!source && (layout?.added.length ?? 0) >= MAX_ADDED;
    const button = h('button', { class: 'chip', disabled: exists || full, ...(hint ? { title: hint } : {}) }, label);
    if (exists) button.setAttribute('aria-label', t('homerows.add.already', { name: label }));
    button.addEventListener('click', onPick);
    return button;
  }

  const message = (text: string) => h('p', { class: 'muted home-add-message' }, text);

  async function drawOptions(): Promise<void> {
    const showing = kind;
    let content: (HTMLElement | string)[];
    switch (kind) {
      case 'catalog': {
        const refs = await (catalogs ??= usableAddons().then(browsableCatalogs).catch(() => []));
        content = refs.length
          ? refs.map((ref) => {
              const label = t('browse.home.row-source', { row: railTitle(ref.catalog), source: ref.addon.manifest.name });
              const source: RowSource = { kind: 'catalog', addon: ref.addon.manifest.id, type: ref.catalog.type, catalog: ref.catalog.id };
              return chip(label, source, () => add(source, railTitle(ref.catalog)));
            })
          : [message(t('browse.home.no-catalogs'))];
        break;
      }
      case 'genre': {
        const refs = (await (catalogs ??= usableAddons().then(browsableCatalogs).catch(() => []))).filter((ref) => catalogGenres(ref).length);
        const picked = genreOf;
        if (picked) {
          const back = h('button', { class: 'chip home-add-back' }, t('homerows.add.back'));
          back.addEventListener('click', () => {
            genreOf = null;
            void drawOptions().then(() => options.querySelector<HTMLElement>('button:not(:disabled)')?.focus());
          });
          content = [
            back,
            ...catalogGenres(picked).map((genre) => {
              const source: RowSource = { kind: 'catalog', addon: picked.addon.manifest.id, type: picked.catalog.type, catalog: picked.catalog.id, genre };
              const name = t('homerows.genre-of', { genre, row: railTitle(picked.catalog) });
              return chip(genre, source, () => add(source, name));
            }),
          ];
        } else {
          content = refs.length
            ? refs.map((ref) =>
                chip(t('browse.home.row-source', { row: railTitle(ref.catalog), source: ref.addon.manifest.name }), null, () => {
                  genreOf = ref;
                  void drawOptions().then(() => options.querySelector<HTMLElement>('.home-add-back')?.focus());
                }),
              )
            : [message(t('homerows.add.no-genres'))];
        }
        break;
      }
      case 'list': {
        const lists = customLists();
        content = lists.length ? lists.map((list) => chip(list.name, { kind: 'list', list: list.id }, () => add({ kind: 'list', list: list.id }, list.name))) : [message(t('homerows.add.no-lists'))];
        break;
      }
      case 'library':
        content = [chip(t('titles.common.my-library'), { kind: 'library' }, () => add({ kind: 'library' }, t('titles.common.my-library')))];
        break;
      case 'service': {
        // A failed lookup isn't "connect TMDB": say why, and ask again next time.
        const all = await (services ??= streamingServices()).catch((err: unknown) => ((services = null), { err }));
        if (all && 'err' in all) {
          content = [message(errorText(all.err, { service: 'tmdb' }))];
          break;
        }
        content = all?.length
          ? all.map((service) => chip(t('browse.home.popular-on', { name: service.name }), { kind: 'service', service: service.key }, () => add({ kind: 'service', service: service.key }, t('browse.home.popular-on', { name: service.name }))))
          : [message(t('homerows.add.no-services'))];
        break;
      }
      case 'collections': {
        await loadCollections();
        const all = { kind: 'collections' } as const;
        content = [
          chip(t('collections.row.all'), all, () => add(all, t('collections.row.title'))),
          ...collectionGroups().map((group) => chip(t('collections.row.group-label', { group }), { kind: 'collections', group }, () => add({ kind: 'collections', group }, group))),
        ];
        break;
      }
      case 'tiles': {
        const tiles: [RowSource, string, string][] = [
          [{ kind: 'status' }, t('homerows.status.label'), t('homerows.status.hint')],
          [{ kind: 'today' }, t('homerows.today.title'), t('homerows.today.hint')],
          [{ kind: 'live' }, t('homerows.live.title'), t('homerows.live.hint')],
        ];
        content = tiles.map(([source, name, hint]) => chip(name, source, () => add(source, name), hint));
        break;
      }
      case 'picks':
        content = (await tmdbConnected()) ? PICKS.map((pick) => chip(pickLabel(pick), { kind: 'pick', pick }, () => add({ kind: 'pick', pick }, pickLabel(pick)), t(`homerows.pick.${pick}.hint`))) : [message(t('homerows.add.needs-tmdb'))];
        break;
      case 'build':
        content = (await tmdbConnected()) ? [builder()] : [message(t('homerows.add.needs-tmdb'))];
        break;
      case 'mood':
        content = MOODS.map((mood) => chip(moodLabel(mood), { kind: 'mood', mood }, () => add({ kind: 'mood', mood }, moodLabel(mood)), t(`homerows.mood.${mood}.hint`)));
        break;
      case 'jellyfin':
      case 'plex': {
        const own = kind;
        const server = own === 'plex' ? { status: plexStatus, libraries: plexLibraries } : { status: jellyfinStatus, libraries: jellyfinLibraries };
        if (!(await server.status())) {
          content = [message(t(`${own}.rows.not-connected`))];
          break;
        }
        const libraries = await server.libraries().catch(() => null);
        const feed = (source: RowSource & { kind: 'jellyfin' | 'plex' }, name: string) => chip(t(`${own}.rows.label`, { row: name }), source, () => add(source, name));
        content = [
          feed({ kind: own, feed: 'resume' }, t(`${own}.rows.resume`)),
          feed({ kind: own, feed: 'latest' }, t(`${own}.rows.latest`)),
          ...(libraries ?? []).map((library) => feed({ kind: own, feed: 'library', library: library.id }, library.name)),
          ...(libraries ? [] : [message(t(`${own}.rows.libraries-failed`))]),
        ];
        break;
      }
    }
    // A later choice of kind wins over this one, if it finished first.
    if (showing !== kind) return;
    const full = (layout?.added.length ?? 0) >= MAX_ADDED;
    // Keep focus where it was: an added chip turns disabled, so the nearest enabled one after it.
    const buttons = () => [...options.querySelectorAll<HTMLButtonElement>('button')];
    const focused = buttons().findIndex((b) => b === document.activeElement);
    options.replaceChildren(...content, ...(full ? [message(tn('homerows.add.full', MAX_ADDED))] : []));
    if (focused >= 0) {
      const after = buttons().slice(focused);
      (after.find((b) => !b.disabled) ?? buttons().reverse().find((b) => !b.disabled))?.focus();
    }
  }

  /** A source for the built row, with only the filters picked (so the same row built twice is the same source). */
  const builtSource = (row: CustomRow): RowSource => ({
    kind: 'custom',
    media: row.media,
    ...(row.genre ? { genre: row.genre } : {}),
    ...(row.decade ? { decade: row.decade } : {}),
    ...(row.minRating ? { minRating: row.minRating } : {}),
    ...(row.sort ? { sort: row.sort } : {}),
  });

  /** "Build your own": Movies or Shows, then a genre, a decade, a lowest rating and an order, each a value that opens its choices. */
  function builder(): HTMLElement {
    const redraw = (focus: string) => void drawOptions().then(() => options.querySelector<HTMLElement>(`[data-focus-id="${focus}"]`)?.focus());
    const set = (next: Partial<CustomRow>, focus: string) => {
      building = { ...building, ...next };
      // A genre shows don't have (Horror) is dropped when switching to them.
      if (building.genre && !genresFor(building.media).includes(building.genre)) building = { ...building, genre: undefined };
      redraw(focus);
    };
    const pick = <T,>(id: string, label: string, current: T | undefined, values: readonly T[], text: (value: T) => string, onPick: (value: T | undefined) => void, any = t('homerows.custom.any')) => {
      const shown = current === undefined ? any : text(current);
      const button = h('button', { class: 'setting-value home-build-value', 'data-focus-id': `build:${id}`, 'aria-haspopup': 'menu', 'aria-label': `${label}: ${shown}` }, h('span', { class: 'setting-value-text' }, shown), icon('chevronRight'));
      button.addEventListener('click', () =>
        openMenuFrom(button, [
          { label: any, checked: () => current === undefined, action: () => onPick(undefined) },
          ...values.map((value) => ({ label: text(value), checked: () => value === current, action: () => onPick(value) })),
        ]),
      );
      return h('div', { class: 'home-build-field' }, h('span', { class: 'home-build-label' }, label), button);
    };
    const media = choices(
      t('homerows.custom.media'),
      [
        ['tv', t('homerows.custom.shows')],
        ['movie', t('homerows.custom.movies')],
      ] as const,
      building.media,
      (value) => set({ media: value }, 'build:media'),
    );
    media.dataset.focusId = 'build:media';
    const source = builtSource(building);
    const name = customLabel(building);
    const addButton = chip(t('homerows.custom.add', { name }), source, () => add(source, name));
    addButton.className = 'button primary home-build-add';
    return h(
      'div',
      { class: 'home-build' },
      media,
      h(
        'div',
        { class: 'home-build-fields' },
        pick('genre', t('homerows.custom.genre'), building.genre, genresFor(building.media), (g) => t(GENRE_LABELS[g]), (genre) => set({ genre }, 'build:genre')),
        pick('decade', t('homerows.custom.decade-label'), building.decade, DECADES, (decade) => t('homerows.custom.decade', { decade: String(decade) }), (decade) => set({ decade }, 'build:decade')),
        pick('rating', t('homerows.custom.rating-label'), building.minRating, MIN_RATINGS, (rating) => t('homerows.custom.rated', { rating }), (minRating) => set({ minRating }, 'build:rating')),
        pick('sort', t('homerows.custom.sort-label'), building.sort, ['rated'] as const, () => t('homerows.custom.sort-rated'), (sort) => set({ sort }, 'build:sort'), t('homerows.custom.sort-popular')),
      ),
      addButton,
    );
  }

  adder.append(
    h('h4', { class: 'home-add-heading' }, t('homerows.add.title')),
    choices(
      t('homerows.add.kind'),
      KINDS.map((k) => [k, KIND_LABELS[k]()] as const),
      kind,
      (next) => {
        kind = next;
        genreOf = null;
        void drawOptions();
      },
    ),
    options,
  );

  // Not `edit`: Reset keeps the layout a preset replaced (resetArrangement), so it can still be restored.
  reset.addEventListener('click', () => void change(resetArrangement));
  // Home lists its rows once it has drawn them, and again after each change
  // (Settings keeps this panel, so it listens for as long as the app runs).
  // Settings builds the panel afresh on each redraw: the new one takes over
  // from the last, which would otherwise keep listening (and redrawing) unseen.
  rowsKnownListener?.abort();
  rowsKnownListener = new AbortController();
  document.addEventListener(
    HOME_ROWS_KNOWN,
    () => {
      draw();
      void drawOptions();
    },
    { signal: rowsKnownListener.signal },
  );
  void homeLayout().then((saved) => {
    layout = saved;
    draw();
    void drawOptions();
  });
  return section;
}
