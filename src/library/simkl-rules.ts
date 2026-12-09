import { isShowType, type Title } from '../catalog/titles';
import type { Progress } from './watch';

/** A finished film (no season or episode) or episode, as Simkl's history takes it. */
export interface SimklItem { id: string; season: number | null; episode: number | null }

/** Ids Simkl can match without guessing from a title: IMDb, TMDB, Kitsu, MyAnimeList, AniList. */
export function simklIdentity(id: string): string | null {
  if (/^tt\d{1,16}$/.test(id)) return id;
  const match = /^(tmdb|kitsu|mal|anilist):(?:anime:)?([1-9]\d{0,11})$/.exec(id);
  return match ? `${match[1]}:${match[2]}` : null;
}

/** What of `title` is watched: the film itself, or each watched episode (specials left out). */
export function simklItems(title: Pick<Title, 'id' | 'type'>, rows: readonly Progress[], paused: boolean): SimklItem[] {
  const id = simklIdentity(title.id);
  if (paused || !id) return [];
  const mine = rows.filter((row) => row.titleId === title.id && row.watched);
  if (title.type === 'movie') return mine.some((row) => row.season === null && row.episode === null) ? [{ id, season: null, episode: null }] : [];
  if (!isShowType(title.type)) return [];
  return mine
    .filter((row): row is Progress & { season: number; episode: number } => row.season !== null && row.episode !== null && Number.isSafeInteger(row.season) && Number.isSafeInteger(row.episode) && row.season >= 1 && row.episode >= 1)
    .map((row) => ({ id, season: row.season, episode: row.episode }));
}

export const simklKey = (item: SimklItem): string => `${item.id}:${item.season ?? ''}:${item.episode ?? ''}`;
