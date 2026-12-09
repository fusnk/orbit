// Writes src-tauri/src/awards-seed.json: each award's winners as Wikidata gives them now, so
// Discover's award pages don't wait on Wikidata the first time (cold answers took 0.1 s to 13 s,
// once 108 s). The app refreshes them from Wikidata in the background once they're a week old.
// Run before a release: node scripts/award-seed.mjs
// The queries must stay the same as awards.rs `query()`: a test there checks the seed's copies.
import { writeFileSync } from 'node:fs';

const AWARDS = {
  oscars: ['Q102427'],
  'golden-globes': ['Q1011509', 'Q670282'],
  bafta: ['Q139184'],
  emmys: ['Q989438'],
  cannes: ['Q179808'],
  venice: ['Q209459'],
  berlinale: ['Q154590'],
};

const query = (items) =>
  'SELECT ?imdb (MIN(?when) AS ?won) (MIN(?pub) AS ?released) (COUNT(DISTINCT ?when) AS ?wins) WHERE { ' +
  `VALUES ?award { ${items.map((q) => `wd:${q}`).join(' ')} } ` +
  '?work p:P166 ?statement . ?statement ps:P166 ?award . ' +
  'OPTIONAL { ?statement pq:P585 ?when } ' +
  '?work wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, "tt")) ' +
  'OPTIONAL { ?work wdt:P577 ?pub } ' +
  '} GROUP BY ?imdb';

const awards = {};
for (const [key, items] of Object.entries(AWARDS)) {
  const q = query(items);
  const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': 'Orbit award seed (desktop media client; build script)' },
  });
  if (!res.ok) throw new Error(`${key}: Wikidata answered ${res.status}`);
  const { results } = await res.json();
  // Only what awards.rs reads: the id, the years (dates cut to their year) and the count.
  const bindings = results.bindings.map((b) => {
    const row = { imdb: { value: b.imdb.value } };
    if (b.won) row.won = { value: b.won.value.slice(0, 4) };
    if (b.released) row.released = { value: b.released.value.slice(0, 4) };
    if (b.wins) row.wins = { value: b.wins.value };
    return row;
  });
  bindings.sort((a, b) => a.imdb.value.localeCompare(b.imdb.value));
  if (!bindings.length) throw new Error(`${key}: no winners`);
  awards[key] = { query: q, answer: { results: { bindings } } };
  console.log(`${key}: ${bindings.length} winners`);
}
const out = new URL('../src-tauri/src/awards-seed.json', import.meta.url);
writeFileSync(out, JSON.stringify({ fetchedAt: Date.now(), awards }) + '\n');
console.log(`wrote ${out.pathname}`);
