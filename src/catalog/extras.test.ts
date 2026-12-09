import { describe, expect, it, vi } from 'vitest';

const answers: Record<string, unknown> = {};
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => answers[cmd] ?? null) }));

import { invoke } from '@tauri-apps/api/core';
import { originalLanguage, plainBackdrop, titleExtras, warmExtras } from './extras';
import { TMDB_CHANGED } from './tmdb';
import { letterboxdReviews } from './letterboxd';

/** A title not asked about before: TMDB's answers are kept per title for the session (extras.ts), as Rust keeps them. */
let titles = 100;
const freshId = () => `tt${String(titles++).padStart(7, '0')}`;

const image = (name: string) => ({ thumb: `https://image.tmdb.org/t/p/w300/${name}`, full: `https://image.tmdb.org/t/p/w1280/${name}` });

describe('title extras', () => {
  it('keeps the facts and media that check out, and drops the rest', async () => {
    answers.tmdb_extras = {
      rating: 7.8,
      votes: 1234,
      logos: [],
      name: null,
      overview: null,
      status: 'ended',
      companies: ['HBO'],
      language: 'ko',
      genres: ['Drama'],
      budget: 0,
      revenue: 75_000_000,
      videos: [
        { key: 'abcdefghijk', name: 'Official Trailer', kind: 'trailer' },
        { key: 'bad key?', name: 'Injected', kind: 'trailer' },
        { key: 'ZYXWVUTSRQP', name: 'Something', kind: 'vlog' },
      ],
      images: { backdrops: [image('a.jpg'), { thumb: 'https://evil.example/a.jpg', full: 'https://evil.example/a.jpg' }], posters: [], logos: 'nope' },
    };
    const extras = await titleExtras({ id: 'tt0000001', type: 'series' });
    expect(extras?.facts).toEqual({ status: 'ended', companies: ['HBO'], language: 'ko', genres: ['Drama'], budget: null, revenue: 75_000_000, rating: 7.8, votes: 1234 });
    expect(extras?.media?.videos.map((v) => v.key)).toEqual(['abcdefghijk']);
    expect(extras?.media?.backdrops).toEqual([image('a.jpg')]);
    expect(extras?.media?.logos).toEqual([]);
  });

  it("only takes network and studio logos from TMDB's own image host over https", async () => {
    const answer = { rating: 7, votes: 10, name: null, overview: null };
    const logo = { name: 'HBO', logo: 'https://image.tmdb.org/t/p/w92/hbo.png' };
    answers.tmdb_extras = { ...answer, logos: [logo] };
    expect((await titleExtras({ id: freshId(), type: 'series' }))?.logos).toEqual([logo]);
    // Never plain http, another host, or an address on this machine or the LAN.
    for (const bad of ['http://image.tmdb.org/t/p/w92/hbo.png', 'https://evil.example/hbo.png', 'https://192.168.1.2/hbo.png', 'https://image.tmdb.org.evil.example/hbo.png']) {
      answers.tmdb_extras = { ...answer, logos: [{ name: 'HBO', logo: bad }] };
      expect((await titleExtras({ id: freshId(), type: 'series' }))?.logos, bad).toEqual([]);
    }
  });

  it("passes TMDB's tagline on in any interface language, and drops one that doesn't fit", async () => {
    const answer = { rating: 7, votes: 10, logos: [], name: null, overview: null };
    answers.tmdb_extras = { ...answer, tagline: 'The key to the future lies in the past.' };
    expect((await titleExtras({ id: freshId(), type: 'series' }))?.tagline).toBe('The key to the future lies in the past.');
    for (const bad of [undefined, null, 42, 'x'.repeat(201)]) {
      answers.tmdb_extras = { ...answer, tagline: bad };
      const extras = await titleExtras({ id: freshId(), type: 'series' });
      // A bad tagline costs only the tagline, never the rest of the page's extras.
      expect([extras?.tagline, extras?.tmdb], String(bad)).toEqual([null, 7]);
    }
  });

  it('has no facts or media without a TMDB token', async () => {
    answers.tmdb_extras = null;
    const extras = await titleExtras({ id: 'tt0000001', type: 'movie' });
    expect([extras?.facts, extras?.media]).toEqual([null, null]);
  });

  it("passes on TMDB's score while Letterboxd is still being asked, and both once it answers", async () => {
    let answer!: (score: number) => void;
    answers.tmdb_extras = { rating: 7.7, votes: 10, logos: [], name: null, overview: null };
    answers.letterboxd_rating = new Promise<number>((resolve) => (answer = resolve));
    const updates: [number | null, number | null][] = [];
    const done = titleExtras({ id: 'tt0000002', type: 'movie' }, (e) => updates.push([e.tmdb, e.letterboxd]));
    await vi.waitFor(() => expect(updates).toEqual([[7.7, null]]));
    answer(4.1);
    const both = await done;
    expect([both?.tmdb, both?.letterboxd]).toEqual([7.7, 4.1]);
    delete answers.letterboxd_rating;
  });
});

describe('Letterboxd reviews', () => {
  it('only accepts Letterboxd links and avatars', async () => {
    const review = { author: 'Phil', avatar: 'https://a.ltrbxd.com/x.jpg', rating: 3.5, liked: true, spoilers: false, text: 'Good.', url: 'https://letterboxd.com/phil/film/x/' };
    answers.letterboxd_reviews = { url: 'https://letterboxd.com/film/x/reviews/by/activity/', reviews: [review] };
    expect((await letterboxdReviews({ id: 'tt0000001', type: 'movie' }))?.reviews).toEqual([review]);
    answers.letterboxd_reviews = { url: 'https://letterboxd.com/film/x/', reviews: [{ ...review, avatar: 'https://evil.example/x.jpg' }] };
    await expect(letterboxdReviews({ id: 'tt0000001', type: 'movie' })).rejects.toThrow();
    // Shows aren't on Letterboxd.
    expect(await letterboxdReviews({ id: 'tt0000001', type: 'series' })).toBeNull();
  });
});

describe("TMDB's answer for a title", () => {
  const asks = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'tmdb_extras').length;
  const answer = { rating: 7, votes: 10, logos: [], name: null, overview: null, language: 'fr', plain_backdrop: 'https://image.tmdb.org/t/p/w1280/plain.jpg' };

  it('is asked for once while the page, the banner, the player and a warm-up all want it at once', async () => {
    answers.tmdb_extras = answer;
    const id = freshId();
    const before = asks();
    const [extras, backdrop, language] = await Promise.all([titleExtras({ id, type: 'movie' }), plainBackdrop({ id, type: 'movie' }), originalLanguage({ id, type: 'movie' }), warmExtras({ id, type: 'movie' })]);
    expect([extras?.tmdb, backdrop, language]).toEqual([7, answer.plain_backdrop, 'fr']);
    expect(asks() - before).toBe(1);
    // And again later (a title page opened again): from the same answer.
    await titleExtras({ id, type: 'movie' });
    expect(asks() - before).toBe(1);
  });

  it("isn't kept when TMDB couldn't be reached, so the next page asks again", async () => {
    const id = freshId();
    vi.mocked(invoke).mockRejectedValueOnce('err.tmdb.unreachable');
    const before = asks();
    expect((await titleExtras({ id, type: 'movie' }))?.tmdb).toBeNull();
    answers.tmdb_extras = answer;
    expect((await titleExtras({ id, type: 'movie' }))?.tmdb).toBe(7);
    expect(asks() - before).toBe(2);
  });

  it('is asked for again once a TMDB token is saved or removed', async () => {
    // Heard on the document (tests run without a page: a bare event target stands in for it).
    vi.stubGlobal('document', new EventTarget());
    answers.tmdb_extras = answer;
    const id = freshId();
    const before = asks();
    await titleExtras({ id, type: 'movie' });
    document.dispatchEvent(new Event(TMDB_CHANGED));
    await titleExtras({ id, type: 'movie' });
    expect(asks() - before).toBe(2);
    vi.unstubAllGlobals();
  });
});

