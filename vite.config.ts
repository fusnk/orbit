import type { Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';

const BASE_CSS = /[\\/](src[\\/](styles|theme[\\/]tokens)\.css|node_modules[\\/].*@fontsource)/;

// Tauri expects a fixed dev port and serves the built files from `dist/`.
export default defineConfig({
  test: {
    // tests/ui holds the Playwright layout tests (`pnpm test:ui`), which run in a real browser.
    exclude: [...configDefaults.exclude, '.claude/**', 'tests/ui/**'],
    // The contrast tests read these stylesheets as text (?raw); Vitest blanks CSS it isn't told to process.
    // (The see-all tile test reads every stylesheet, so any read as text is kept.)
    css: { include: [/\/theme\/tokens\.css/, /\/theme\/glass\.css/, /\/remote\/page\/remote\.css/, /\.css\?raw$/] },
    // A file's first import transforms the whole module graph (i18n and all its locales), which can take
    // seconds on a busy machine; the defaults (5 s per test, 10 s per hook) turned that into false failures.
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**', '**/.claude/**'] },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    // Fonts stay files: the CSP's font-src is 'self', so a small subset inlined as a data: URL would be blocked.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined),
    // The fonts, tokens and styles.css main.ts imports first get a chunk of their own, loaded first (see below).
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'base', test: BASE_CSS }] } } },
  },
  plugins: [baseCssFirst()],
});

/**
 * In `vite dev` (and the layout tests) the base styles come first, so a page's own rule wins over a
 * generic one of the same weight. A build linked them after the shared chunk holding the pages' CSS,
 * flipping every such tie (the ⤢ squashed into the trailer's speaker, Showcase's Play shrunk…): this puts
 * their link first again, so the app looks as the tests see it.
 */
function baseCssFirst(): Plugin {
  return {
    name: 'orbit-base-css-first',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => {
        const link = html.match(/<link rel="stylesheet"[^>]*\/assets\/base-[^>]*>\s*/)?.[0];
        if (!link) throw new Error('orbit-base-css-first: no base stylesheet link in index.html');
        return html.replace(link, '').replace('<link rel="stylesheet"', `${link}<link rel="stylesheet"`);
      },
    },
  };
}
