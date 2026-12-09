/**
 * Every setting the page keeps per profile (`profileStore`, `profileSetting`, Settings'
 * `perProfile`) must be listed in profiles.rs `PROFILE_SETTINGS`: only listed ones go
 * with a deleted profile, stay out of other profiles' reach and of their backups.
 */
import { describe, expect, it } from 'vitest';

const PAGE = import.meta.glob<string>(['../**/*.ts', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true });
const RUST = import.meta.glob<string>('../../src-tauri/src/profiles.rs', { query: '?raw', import: 'default', eager: true });

function listed(): Set<string> {
  const rust = Object.values(RUST)[0]!;
  const block = rust.split('PROFILE_SETTINGS: [&str;')[1]!.split('];')[0]!;
  return new Set([...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]!));
}

/** The prefixes the page keeps per profile, with the file each is used in. */
function used(): [string, string][] {
  const files = Object.entries(PAGE);
  const exported = new Map<string, string>();
  for (const [, text] of files) for (const m of text.matchAll(/export const ([A-Z_]+) = '([a-z0-9._-]+)'/g)) exported.set(m[1]!, m[2]!);
  const out: [string, string][] = [];
  for (const [path, text] of files) {
    const own = new Map([...text.matchAll(/const ([A-Z_]+) = '([a-z0-9._-]+)'/g)].map((m) => [m[1]!, m[2]!] as const));
    const calls = [...text.matchAll(/\b(?:profileStore|profileSetting)\(\s*('[a-z0-9._-]+'|[A-Z_]+)/g), ...text.matchAll(/\bperProfile\([^,]+,\s*('[a-z0-9._-]+'|[A-Z_]+)/g)];
    for (const [, arg] of calls) {
      const prefix = arg!.startsWith("'") ? arg!.slice(1, -1) : (own.get(arg!) ?? exported.get(arg!));
      out.push([path, prefix ?? `unresolved ${arg}`]);
    }
  }
  return out;
}

describe('per-profile settings', () => {
  it('are all listed in profiles.rs PROFILE_SETTINGS', () => {
    const known = listed();
    const found = used();
    expect(found.length).toBeGreaterThan(20);
    expect(found.filter(([, prefix]) => !known.has(prefix))).toEqual([]);
  });
});
