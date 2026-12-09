import { describe, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }));
import { invoke } from '@tauri-apps/api/core';
import { saveExport } from './collections';
import { saveListExport } from './lists';

// Rust names the suggested file after the day; it has no time zones of its own, so the page says where it is
// (at 9 pm in New York the file was named after tomorrow, UTC's day).
describe('export file names', () => {
  it('tell Rust the local time zone', async () => {
    vi.stubGlobal('document', { activeElement: null });
    vi.stubGlobal('HTMLElement', class {});
    await saveListExport('{}');
    await saveExport('{}');
    const offset = new Date().getTimezoneOffset();
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ['list_export_save', { text: '{}', utcOffset: offset }],
      ['collection_export_save', { text: '{}', utcOffset: offset }],
    ]);
    vi.unstubAllGlobals();
  });
});
