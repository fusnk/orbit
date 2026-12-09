/**
 * Settings → Accounts & Services → Simkl: sign in with a code typed at
 * simkl.com/pin (Orbit connects once it's approved), then a switch for
 * adding what's finished to the Simkl history (src/library/simkl.ts).
 */
import { invoke } from '@tauri-apps/api/core';
import { VIEW_DISCARDED } from '../../app/router';
import { createSwitch } from '../../components/switch';
import { t, type MessageKey } from '../../i18n';
import { h } from '../../lib/dom';
import { beginSimkl, cancelSimkl, disconnectSimkl, onSimklChange, pollSimkl, refreshSimkl, setSimklEnabled, simklState, type SimklCode } from '../../library/simkl';
import { followWhileOnPage } from './dependent-rows';
import { row } from './playback';

const ERRORS: Record<string, MessageKey> = {
  unconfigured: 'integrations.simkl.unconfigured', 'signed-out': 'integrations.simkl.signed-out', denied: 'integrations.simkl.denied', network: 'integrations.simkl.network',
  'invalid-data': 'integrations.simkl.invalid-data', keychain: 'integrations.simkl.keychain', 'rate-limited': 'integrations.simkl.rate-limited',
};

export function simklSection(): HTMLElement {
  const body = h('div');
  const message = h('p', { class: 'provider-message', role: 'status', 'aria-live': 'polite' });
  const section = h('section', { class: 'simkl-section' }, h('h3', { class: 'settings-subheading' }, 'Simkl'), body, message);
  let disposed = false;
  let busy = false;
  /** The code on screen while a sign-in waits for it to be approved. */
  let code: SimklCode | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failed = (error: unknown) => { message.textContent = t(ERRORS[String(error)] ?? 'integrations.simkl.failed'); };

  async function run(work: () => Promise<unknown>): Promise<void> {
    if (busy || disposed) return;
    const focused = document.activeElement instanceof HTMLElement && section.contains(document.activeElement) ? document.activeElement.dataset.simklControl : undefined;
    busy = true;
    draw();
    try { await work(); } catch (error) { if (!disposed) failed(error); }
    finally {
      busy = false;
      if (!disposed) {
        draw();
        if (focused && section.isConnected) section.querySelector<HTMLElement>(`[data-simkl-control="${focused}"]:not(:disabled)`)?.focus({ preventScroll: true });
      }
    }
  }

  function stopWaiting(): void {
    clearTimeout(timer);
    timer = undefined;
    code = null;
  }
  function wait(seconds: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void look(seconds), seconds * 1000);
  }
  async function look(seconds: number): Promise<void> {
    if (disposed || !code) return;
    try {
      const outcome = await pollSimkl();
      if (disposed || !code) return;
      if (outcome === 'pending') return wait(seconds);
      if (outcome === 'slow-down') return wait(seconds + 5);
      stopWaiting();
      message.textContent = outcome === 'expired' ? t('integrations.simkl.expired') : '';
    } catch (error) {
      stopWaiting();
      if (!disposed) failed(error);
    }
    draw();
  }
  async function signIn(): Promise<void> {
    message.textContent = '';
    code = await beginSimkl();
    message.textContent = t('integrations.simkl.code-hint');
    wait(code.interval);
  }
  function cancel(): void {
    stopWaiting();
    message.textContent = '';
    void cancelSimkl();
    draw();
  }

  function draw(): void {
    if (disposed) return;
    const state = simklState();
    if (state.error && !busy && !code) failed(state.error);
    const disconnect = () => {
      const button = h('button', { class: 'button danger', 'data-simkl-control': 'disconnect', disabled: busy }, t('integrations.common.disconnect'));
      button.addEventListener('click', () => void run(async () => { await disconnectSimkl(); message.textContent = ''; }));
      return button;
    };
    if (state.account) {
      const toggle = createSwitch('', state.enabled, (on) => void run(() => setSimklEnabled(on)));
      toggle.setAttribute('aria-label', t('integrations.simkl.update'));
      toggle.disabled = busy;
      toggle.dataset.simklControl = 'enabled';
      body.replaceChildren(
        row(t('integrations.simkl.account'), t('integrations.simkl.hint'), h('div', { class: 'provider-key' }, h('span', { class: 'provider-status' }, state.account.name), disconnect())),
        row(t('integrations.simkl.update'), t('integrations.simkl.update-hint'), toggle),
      );
      return;
    }
    if (code) {
      const open = h('button', { class: 'button', 'data-simkl-control': 'open' }, t('integrations.simkl.open'));
      const url = code.url;
      open.addEventListener('click', () => void invoke('open_external', { url }).catch(() => {}));
      const stop = h('button', { class: 'button', 'data-simkl-control': 'cancel' }, t('integrations.common.cancel'));
      stop.addEventListener('click', cancel);
      body.replaceChildren(row(t('integrations.simkl.account'), t('integrations.simkl.hint'), h('div', { class: 'provider-key simkl-controls' }, h('output', { class: 'simkl-code', 'aria-label': t('integrations.simkl.code') }, code.userCode), open, stop)));
      return;
    }
    const signInButton = h('button', { class: 'button primary', 'data-simkl-control': 'sign-in', disabled: busy || !state.configured }, t('integrations.simkl.sign-in'));
    signInButton.addEventListener('click', () => void run(signIn));
    const controls = h('div', { class: 'provider-key simkl-controls' }, signInButton, ...(state.connected ? [disconnect()] : []));
    body.replaceChildren(row(t('integrations.simkl.account'), state.configured ? t('integrations.simkl.hint') : t('integrations.simkl.unconfigured'), controls));
  }
  const dispose = () => {
    disposed = true;
    if (code) void cancelSimkl();
    stopWaiting();
    stop();
  };
  // Its listener on the Settings page (kept all session) goes with it: held there, every Accounts page drawn
  // again (each Look picked) stayed in memory.
  const kept = new AbortController();
  const stop = followWhileOnPage(section, onSimklChange, draw, () => kept.abort());
  requestAnimationFrame(() => {
    section.closest('.room')?.addEventListener(VIEW_DISCARDED, dispose, { once: true, signal: kept.signal });
  });
  draw();
  void refreshSimkl().then(() => { if (!disposed) draw(); }, (error: unknown) => { if (!disposed) failed(error); });
  return section;
}
