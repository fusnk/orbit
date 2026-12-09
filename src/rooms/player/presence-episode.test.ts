import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));

import { invoke } from '@tauri-apps/api/core';
import type { Episode, Title } from '../../catalog/titles';
import { createPresence } from './presence';

it('an episode without a name shows as "S1 · E2", without a dangling separator', () => {
  const presence = createPresence();
  presence.configure(true);
  const title: Title = { id: 'tt1', type: 'series', name: 'A Show', genres: [], origins: [] };
  const episode = { id: 'tt1:1:2', number: 2, title: '' } as Episode;
  presence.update(title, { season: 1, episode }, { timePos: 10, duration: 100, paused: false, speed: 1 });
  const sent = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === 'discord_set_activity');
  expect((sent?.[1] as { presence: { state: string } }).presence.state).toBe('S1 · E2');
});

it("an episode shows its own score once TMDB's arrives, else the show's IMDb score, with a button to the show's IMDb page", async () => {
  vi.mocked(invoke).mockClear();
  vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'tmdb_season_ratings' ? [{ episode: 3, rating: 7.94, votes: 12 }] : null));
  const presence = createPresence();
  presence.configure(true);
  const title: Title = { id: 'tt0096697', type: 'series', name: 'The Simpsons', rating: '8.6', genres: [], origins: [] };
  const episode = { id: 'tt0096697:1:3', number: 3, title: "Homer's Odyssey" } as Episode;
  const status = { timePos: 10, duration: 100, paused: true, speed: 1 };
  const sent = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'discord_set_activity').map(([, args]) => (args as { presence: { state: string; imdb?: string; imdbLabel?: string } }).presence);
  presence.update(title, { season: 1, episode }, status);
  expect(sent().at(-1)).toMatchObject({ state: "Paused · S1 · E3 · Homer's Odyssey · IMDb 8.6", imdb: 'tt0096697', imdbLabel: 'View on IMDb' });
  await vi.waitFor(() => {
    presence.update(title, { season: 1, episode }, status);
    expect(sent().at(-1)?.state).toBe("Paused · S1 · E3 · Homer's Odyssey · TMDB 7.9");
  });
  // An episode TMDB hasn't rated keeps the show's IMDb score.
  presence.update(title, { season: 1, episode: { ...episode, id: 'tt0096697:1:4', number: 4, title: 'Bart the Genius' } }, status);
  expect(sent().at(-1)?.state).toBe('Paused · S1 · E4 · Bart the Genius · IMDb 8.6');
});

it('a title without an IMDb id gets no button', () => {
  vi.mocked(invoke).mockClear();
  const presence = createPresence();
  presence.configure(true);
  presence.update({ id: 'tmdb:1', type: 'movie', name: 'A Film', year: '1999', rating: '7.1', genres: [], origins: [] }, undefined, { timePos: 10, duration: 100, paused: false, speed: 1 });
  const p = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === 'discord_set_activity')?.[1] as { presence: Record<string, unknown> };
  expect(p.presence.state).toBe('1999 · IMDb 7.1');
  expect(p.presence.imdb).toBeUndefined();
});

it('hiding the title hides the score and the IMDb button too', async () => {
  const { setDiscordOptions, parseDiscordOptions } = await import('../../app/discord-options');
  await setDiscordOptions({ ...parseDiscordOptions(null), hideTitle: true });
  vi.mocked(invoke).mockClear();
  const presence = createPresence();
  presence.configure(true);
  presence.update({ id: 'tt0133093', type: 'movie', name: 'The Matrix', year: '1999', rating: '8.7', genres: [], origins: [] }, undefined, { timePos: 10, duration: 100, paused: true, speed: 1 });
  const p = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === 'discord_set_activity')?.[1] as { presence: Record<string, unknown> };
  expect(p.presence).toMatchObject({ title: 'something', state: 'Paused' });
  expect(p.presence.imdb).toBeUndefined();
  await setDiscordOptions(parseDiscordOptions(null));
});
