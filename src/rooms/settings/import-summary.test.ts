import { describe, expect, it } from 'vitest';
import { emptyImportText, type ImportSummary } from './import-summary';

const none: ImportSummary = { source: 'letterboxd', movies: 0, shows: 0, episodes: 0, watchlist: 0, unmatched: 0, unmatchedNames: [] };

// A Letterboxd export read offline: every film's lookup failed, and the page said there was nothing to import.
describe('an export with nothing to import', () => {
  const lost = { ...none, unmatched: 3, unmatchedNames: ['Heat', 'Ronin', 'Thief'] };

  it('says the connection is why, offline', () => {
    expect(emptyImportText(lost, true)).toBe('You’re offline. Connect to the internet, then try again.');
  });

  it('lists the titles that couldn’t be found, online', () => {
    expect(emptyImportText(lost, false)).toBe('3 titles couldn’t be found and will be skipped: Heat, Ronin, Thief');
  });

  it('says there’s nothing in it when it holds nothing', () => {
    expect(emptyImportText(none, false)).toBe('Nothing to import from this Letterboxd export.');
  });
});
