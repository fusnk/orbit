/**
 * Every window and webview method the page calls needs its permission in the capability
 * (src-tauri/capabilities/default.json): Tauri refuses the rest, and a `.catch` can hide that.
 * `innerSize()` and `scaleFactor()` were refused so, which left the interface scale unfitted
 * to the window. The unit tests mock `getCurrentWindow()`, so only this check sees it.
 *
 * The capability lists permissions one by one (no `core:window:default`), so each command's
 * `allow-` permission is looked for by name.
 */
import { describe, expect, it } from 'vitest';
import capability from '../../src-tauri/capabilities/default.json';
import windowApi from '../../node_modules/@tauri-apps/api/window.js?raw';
import webviewApi from '../../node_modules/@tauri-apps/api/webview.js?raw';

const sources = import.meta.glob<string>(['/src/**/*.ts', '!/src/**/*.test.ts'], { query: '?raw', import: 'default', eager: true });

/** The permission each method of a Tauri API class needs: its command's, or the event plugin's for listeners. */
function permissionsOf(api: string): Map<string, string> {
  const found = new Map<string, string>();
  const method = /^ {4}async (\w+)\([^)]*\) \{\n([\s\S]*?)^ {4}\}/gm;
  for (const [, name = '', body = ''] of api.matchAll(method)) {
    const [, plugin, command = ''] = /invoke\('plugin:(\w+)\|(\w+)'/.exec(body) ?? [];
    if (plugin) found.set(name, `core:${plugin}:allow-${command.replaceAll('_', '-')}`);
    else if (/\b(?:listen|once)\(/.test(body)) found.set(name, 'core:event:allow-listen');
  }
  return found;
}

// Both classes have some methods of the same name (`close`), with different commands.
const methods = { Window: permissionsOf(windowApi), Webview: permissionsOf(webviewApi) };
type Kind = keyof typeof methods;

/** Each window or webview method called in the page's code, as `file: Window.method`, with the permission it needs. */
function calledMethods(): { call: string; permission: string | undefined }[] {
  const called = new Map<string, string | undefined>();
  const add = (file: string, kind = '', name = ''): void => {
    called.set(`${file}: ${kind}.${name}`, methods[kind as Kind].get(name));
  };
  for (const [file, text] of Object.entries(sources)) {
    for (const [, kind, name] of text.matchAll(/getCurrent(Window|Webview)\(\)\s*\.(\w+)\(/g)) add(file, kind, name);
    for (const [, variable, kind] of text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*getCurrent(Window|Webview)\(\)\s*;/g)) {
      for (const [, name] of text.matchAll(new RegExp(`\\b${variable}\\.(\\w+)\\(`, 'g'))) add(file, kind, name);
    }
  }
  return [...called].sort(([a], [b]) => a.localeCompare(b)).map(([call, permission]) => ({ call, permission }));
}

describe('window permissions', () => {
  it('reads the methods of the Tauri window API', () => {
    expect(methods.Window.get('innerSize')).toBe('core:window:allow-inner-size');
    expect(methods.Window.get('close')).toBe('core:window:allow-close');
    expect(methods.Webview.get('setZoom')).toBe('core:webview:allow-set-webview-zoom');
    expect(methods.Window.get('onResized')).toBe('core:event:allow-listen');
  });

  it('finds the window methods the page calls', () => {
    const called = calledMethods().map(({ call }) => call);
    expect(called).toContain('/src/theme/appearance.ts: Window.innerSize');
    expect(called).toContain('/src/app/titlebar.ts: Window.minimize');
    expect(called).toContain('/src/app/local-drop.ts: Webview.onDragDropEvent');
  });

  it('grants a permission for every window method the page calls', () => {
    const missing = calledMethods().filter(({ permission }) => permission === undefined || !capability.permissions.includes(permission));
    expect(missing).toEqual([]);
  });
});
