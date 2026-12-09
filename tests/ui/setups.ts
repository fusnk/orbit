/**
 * Setups the layout tests use besides the Looks: settings anyone can still pick by hand, which the Looks cut on
 * 2026-11-20 (Orbit, Marquee, Aurora, Couch) used to bring, so the layouts they found bugs in stay tested. Each is
 * a query for app.html (README.md), to join to the rest with `&`.
 */
export const set = (key: string, value: unknown) => `set.${key}=${encodeURIComponent(JSON.stringify(value))}`;

/** The menu beside the page, with its names. */
export const SIDE_MENU = set('theme.layout', { position: 'sidebar', side: 'start', align: 'center' });

/** The slim rail of icons beside the page. */
export const RAIL = set('theme.layout', { position: 'rail', side: 'start', align: 'center' });

/** The menu floating along the bottom. */
export const BOTTOM_PILL = set('theme.layout', { position: 'dock', side: 'start', align: 'center', place: 'bottom' });

/** The top bar with its names in the middle, and Orbit's own player. */
export const TOP_BAR = [set('theme.layout', { position: 'top', side: 'start', align: 'center' }), set('player.layout', { preset: 'orbit' })].join('&');

/**
 * Orbit at its largest, for a TV across the room: the side menu, a 150% scale, large posters, wide Montserrat type
 * and the TV player with large controls. The fixture can't zoom the page as 150% does: a test that wants the page
 * 150% leaves makes the window smaller by that much (960×600 → 640×400).
 */
export const LARGEST = [SIDE_MENU, set('appearance', { scale: 150, posterSize: 'large' }), set('theme.fonts', 'montserrat'), set('player.layout', { preset: 'tv', size: 'large' })].join('&');

/** A font pair (theme/fonts.ts FONT_PAIRS). */
export const fonts = (pair: string) => set('theme.fonts', pair);

const SETUPS: Record<string, string> = { largest: LARGEST, 'side-menu': SIDE_MENU, rail: RAIL, 'bottom-pill': BOTTOM_PILL, 'top-bar': TOP_BAR };

/** The query for a Look's id or one of the setups above by name (`largest`, `side-menu`, `rail`, `bottom-pill`, `top-bar`). */
export const lookQuery = (name: string) => SETUPS[name] ?? `look=${name}`;
