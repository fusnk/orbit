/**
 * Media badges (4K, Dolby Vision, Atmos, Remux…): Orbit draws its own as text. A badge pack (Settings →
 * Appearance → Badge pack) can give pictures for them: a JSON file or address the person chooses, made by
 * anyone (Orbit ships no logos of its own). Each badge falls back to Orbit's text when the pack has no
 * picture for it or the picture doesn't load.
 *
 * Two shapes are read:
 * - `{ "name": "…", "badges": [{ "id": "dolby-vision", "src": "https://…/dv.png", "localSrc": "badges/dv.png" }, …] }`
 *   (a badge pack's orbit-badges.json; other fields, like `match` patterns, are ignored: Orbit knows what a source
 *   has from its own reading of the name, and a pattern from a file could stall the app);
 * - `{ "name": "…", "badges": { "4k": "https://…/4k.png", "atmos": "atmos.png" } }`.
 *
 * Pictures are fetched by Rust (`art_fetch`: https only, no local or private hosts, an image, at most 4 MB)
 * and shown from `blob:` addresses in <img>, so an SVG's scripts never run. Every badge on screen is redrawn
 * when the pack or its pictures change (components/media-badge.ts).
 */
import { invoke } from '@tauri-apps/api/core';
import type { QualityBadge } from './quality-badges';
import type { Audio, Codec, Hdr } from './ranking-fallback';
import { settings } from './ipc';

export const BADGE_KEYS = [
  '4k-ultra-hd',
  '1080p-full-hd',
  '720p-hd',
  '480p-sd',
  'dolby-vision',
  'hdr10-plus',
  'hdr10',
  'hdr',
  'hlg',
  'sdr',
  'imax-enhanced',
  'imax',
  'dolby-atmos',
  'truehd',
  'dolby-digital-plus',
  'dolby-digital',
  'dts-x',
  'dts-hd-master-audio',
  'dts-hd',
  'dts',
  '71-audio',
  '51-audio',
  'remux',
  'blu-ray-disc',
  'webdl',
  'webrip',
  'hdtv',
  'dvd-rip',
  'hevc',
  'avc',
  'av1',
  '10bit',
  '8bit',
] as const;
export type BadgeKey = (typeof BADGE_KEYS)[number];

/** Other names packs use for a badge (lower case, spaces and dots as written). */
const ALIASES: Record<string, BadgeKey> = {
  '4k': '4k-ultra-hd',
  '2160p': '4k-ultra-hd',
  uhd: '4k-ultra-hd',
  '1080p': '1080p-full-hd',
  fhd: '1080p-full-hd',
  '720p': '720p-hd',
  '480p': '480p-sd',
  dv: 'dolby-vision',
  dovi: 'dolby-vision',
  'hdr10+': 'hdr10-plus',
  hdr10plus: 'hdr10-plus',
  atmos: 'dolby-atmos',
  'dts:x': 'dts-x',
  dtsx: 'dts-x',
  'dts-hd-ma': 'dts-hd-master-audio',
  'dd+': 'dolby-digital-plus',
  ddp: 'dolby-digital-plus',
  eac3: 'dolby-digital-plus',
  dd: 'dolby-digital',
  ac3: 'dolby-digital',
  '7.1': '71-audio',
  '5.1': '51-audio',
  bluray: 'blu-ray-disc',
  'blu-ray': 'blu-ray-disc',
  'web-dl': 'webdl',
  dvdrip: 'dvd-rip',
  h265: 'hevc',
  x265: 'hevc',
  'h.265': 'hevc',
  h264: 'avc',
  x264: 'avc',
  'h.264': 'avc',
  '10-bit': '10bit',
  '8-bit': '8bit',
};

const KNOWN = new Set<string>(BADGE_KEYS);

/** A pack's badge key for `id` as the pack names it, or null for one Orbit doesn't show. */
export function badgeKeyOf(id: string): BadgeKey | null {
  const key = id.trim().toLowerCase();
  if (KNOWN.has(key)) return key as BadgeKey;
  // "Dolby Vision" as well as "dolby-vision"; "DTS HD MA" as well as "dts-hd-ma".
  const hyphened = key.replace(/\s+/g, '-');
  if (KNOWN.has(hyphened)) return hyphened as BadgeKey;
  return ALIASES[key] ?? ALIASES[hyphened] ?? ALIASES[key.replace(/\s+/g, '')] ?? null;
}

/** How many badges a pack may name, and how long a name or address may be. */
const MAX_BADGES = 100;
const MAX_URL = 1000;
const MAX_NAME = 120;

export interface BadgePack {
  name: string;
  /** Each badge's picture address (https). */
  sources: Map<BadgeKey, string>;
}

/** `ref` as an https address: as written, or relative to `base` (the pack's own address). Null otherwise. */
function httpsAddress(ref: unknown, base: string | undefined): string | null {
  if (typeof ref !== 'string' || !ref.trim() || ref.length > MAX_URL) return null;
  try {
    const url = new URL(ref.trim(), base);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * A pack read from `json` (untrusted: anyone's file), its pictures' addresses resolved against `base` (the
 * address it came from, if any). Null when it isn't a pack or names no picture Orbit can use.
 */
export function parseBadgePack(json: unknown, base?: string): BadgePack | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const record = json as Record<string, unknown>;
  const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim().slice(0, MAX_NAME) : '';
  const entries: [string, unknown[]][] = [];
  if (Array.isArray(record.badges)) {
    for (const badge of record.badges.slice(0, MAX_BADGES)) {
      if (typeof badge !== 'object' || badge === null) continue;
      const b = badge as Record<string, unknown>;
      // A full address first; a path beside the pack's own address (localSrc, then filename) as well.
      if (typeof b.id === 'string') entries.push([b.id, [b.src, b.localSrc, b.filename]]);
    }
  } else if (typeof record.badges === 'object' && record.badges !== null) {
    for (const [id, src] of Object.entries(record.badges as Record<string, unknown>).slice(0, MAX_BADGES)) entries.push([id, [src]]);
  }
  const sources = new Map<BadgeKey, string>();
  for (const [id, refs] of entries) {
    const key = badgeKeyOf(id);
    if (!key || sources.has(key)) continue;
    const src = refs.map((ref) => httpsAddress(ref, base)).find((url) => url !== null);
    if (src) sources.set(key, src);
  }
  return sources.size ? { name, sources } : null;
}

/** A source's HDR, sound and codec (ranking-fallback.ts) as a pack's badge keys; null for one there's no badge for. */
export const hdrKey = (hdr?: Hdr): BadgeKey | null => (hdr === 'Dolby Vision' ? 'dolby-vision' : hdr === 'HDR10+' ? 'hdr10-plus' : hdr === 'HDR10' ? 'hdr10' : hdr === 'HLG' ? 'hlg' : null);
export const audioKey = (audio?: Audio): BadgeKey | null => (audio === 'Atmos' ? 'dolby-atmos' : audio === '7.1' ? '71-audio' : audio === '5.1' ? '51-audio' : null);
export const codecKey = (codec?: Codec | string): BadgeKey | null => (codec === 'HEVC' ? 'hevc' : codec === 'H.264' ? 'avc' : codec === 'AV1' ? 'av1' : null);

/** A title page's quality badge (lib/quality-badges.ts) as a pack's key. */
export const QUALITY_KEYS: Record<QualityBadge, BadgeKey> = { '4K': '4k-ultra-hd', 'Dolby Vision': 'dolby-vision', 'HDR10+': 'hdr10-plus', HDR10: 'hdr10', Atmos: 'dolby-atmos', 'DTS:X': 'dts-x' };

/** The player's picture label ("4K", "1080p", "720p", "SD": player/format.ts `qualityLabel`) as a pack's key. */
export function pictureKey(label: string): BadgeKey | null {
  return label === '4K' ? '4k-ultra-hd' : label === '1080p' ? '1080p-full-hd' : label === '720p' ? '720p-hd' : label === 'SD' ? '480p-sd' : null;
}

// ── The chosen pack ──

const SETTING = 'appearance.badge-pack';
/** Dispatched on `document` when the pack (or its pictures) changes. */
export const BADGE_PACK_CHANGED = 'orbit:badge-pack-changed';

interface Saved {
  /** Where it came from: an https address, or a file's name. */
  from: string;
  /** The pack's JSON as read (kept, so it works offline and a file needn't be chosen again). */
  json: string;
}

/** The pack in use: its name and each badge's picture as a `blob:` address, once loaded. */
let current: { name: string; from: string; pictures: Map<BadgeKey, string> } | null = null;
let loading = 0;

/** A badge's picture from the pack, or undefined (draw Orbit's text). */
export const badgePicture = (key: BadgeKey | null | undefined): string | undefined => (key ? current?.pictures.get(key) : undefined);

/** The pack in use, for Settings: its name and where it came from. */
export const badgePackInfo = (): { name: string; from: string } | null => (current ? { name: current.name, from: current.from } : null);

/** At most this many pictures are fetched at once. */
const AT_ONCE = 4;

/** The type to show `bytes` as: an SVG's has to be said (unlike a PNG's or JPEG's, a browser won't guess it). */
function imageType(bytes: ArrayBuffer): string {
  const head = new TextDecoder().decode(bytes.slice(0, 256)).trimStart().toLowerCase();
  return head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg')) ? 'image/svg+xml' : '';
}

/** Uses `saved` (null: Orbit's own badges); how many of its pictures came, once they've all been tried. */
async function use(saved: Saved | null): Promise<number> {
  const run = ++loading;
  const pack = saved ? parseBadgePack(safeParse(saved.json), saved.from.startsWith('https://') ? saved.from : undefined) : null;
  for (const url of current?.pictures.values() ?? []) URL.revokeObjectURL(url);
  current = pack && saved ? { name: pack.name, from: saved.from, pictures: new Map() } : null;
  document.dispatchEvent(new Event(BADGE_PACK_CHANGED));
  if (!pack || !current) return 0;
  const pictures = current.pictures;
  const queue = [...pack.sources];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, src] = next;
      const bytes = await invoke<ArrayBuffer>('art_fetch', { url: src }).catch(() => null);
      if (run !== loading) return;
      // One that didn't come keeps Orbit's text for that badge.
      if (bytes && bytes.byteLength) pictures.set(key, URL.createObjectURL(new Blob([bytes], { type: imageType(bytes) })));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (run === loading) document.dispatchEvent(new Event(BADGE_PACK_CHANGED));
  return pictures.size;
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Loads the chosen pack (at startup). */
export async function loadBadgePack(): Promise<void> {
  const saved = await settings.get(SETTING).catch(() => null);
  const ok = typeof saved === 'object' && saved !== null && typeof (saved as Saved).from === 'string' && typeof (saved as Saved).json === 'string';
  await use(ok ? (saved as Saved) : null);
}

/** Why a pack couldn't be used. */
export class BadgePackError extends Error {
  constructor(readonly reason: 'not-https' | 'unreachable' | 'not-a-pack' | 'too-large' | 'no-pictures') {
    super(reason);
  }
}

/** The most a pack file may be (the same as Rust's limit for one fetched from an address). */
export const MAX_PACK_BYTES = 256 * 1024;

/** Uses the pack at `address` (https). */
export async function useBadgePackAt(address: string): Promise<void> {
  const url = httpsAddress(address, undefined);
  if (!url) throw new BadgePackError('not-https');
  const json = await invoke<string>('badge_pack_fetch', { url }).catch(() => {
    throw new BadgePackError('unreachable');
  });
  await keep({ from: url, json });
}

/** Uses a pack read from a file the person chose (its pictures must be https addresses). */
export async function useBadgePackFile(file: { name: string; size: number; text(): Promise<string> }): Promise<void> {
  if (file.size > MAX_PACK_BYTES) throw new BadgePackError('too-large');
  await keep({ from: file.name.slice(0, 200), json: await file.text() });
}

async function keep(saved: Saved): Promise<void> {
  if (!parseBadgePack(safeParse(saved.json), saved.from.startsWith('https://') ? saved.from : undefined)) throw new BadgePackError('not-a-pack');
  await settings.set(SETTING, saved);
  // Kept even so (its host may be down for now), but the person is told none of its pictures came.
  if (!(await use(saved))) throw new BadgePackError('no-pictures');
}

/** Back to Orbit's own badges. */
export async function clearBadgePack(): Promise<void> {
  await settings.set(SETTING, null);
  await use(null);
}
