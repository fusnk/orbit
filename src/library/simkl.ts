/**
 * Simkl sync (Settings → Accounts & Services): what's finished in Orbit is
 * added to the Simkl history. Only changes made after connecting are sent,
 * never history from before; Rust holds the sign-in (src-tauri/src/simkl.rs).
 */
import { invoke } from '@tauri-apps/api/core';
import * as v from 'valibot';
import { toast } from '../components/toast';
import { t } from '../i18n';
import type { Title } from '../catalog/titles';
import { simklItems, simklKey } from './simkl-rules';
import { historyPaused, onHistoryPauseChange } from './history-pause';
import { onWatchSaved, watchHistory, watchRecord } from './watch';

const ERROR = v.picklist(['denied', 'network', 'invalid-data', 'rate-limited', 'keychain', 'signed-out', 'unconfigured', 'failed']);
const StatusSchema = v.object({ configured: v.boolean(), account: v.nullable(v.object({ name: v.pipe(v.string(), v.maxLength(200)) })), enabled: v.boolean(), connected: v.boolean(), error: v.nullable(ERROR) });
export type SimklStatus = v.InferOutput<typeof StatusSchema>;
const CodeSchema = v.object({ userCode: v.pipe(v.string(), v.regex(/^[A-Za-z0-9-]{4,16}$/)), url: v.pipe(v.string(), v.startsWith('https://')), interval: v.number(), expiresIn: v.number() });
export type SimklCode = v.InferOutput<typeof CodeSchema>;
const PollSchema = v.picklist(['pending', 'slow-down', 'expired', 'connected']);

/** The account last known, kept while Simkl can't be reached. */
let lastAccount: string | null = null;
let state: SimklStatus = { configured: false, account: null, enabled: false, connected: false, error: null };
let generation = 0;
let writes: Promise<void> = Promise.resolve();
/** What Simkl has been told, or was already watched when sync began: never sent (again). */
const sent = new Set<string>();
/**
 * When sync began (or the account or pause changed): only what was watched since is sent. History that arrives
 * later with its own, older dates (a Trakt import, the Stremio account's, a retried load) isn't new watching:
 * sent with the next episode of its show, it reached Simkl in bulk, all dated today.
 */
let since = Date.now();
/** Titles (by id) whose send failed (offline, Simkl down or busy): sent again with the next save, or once Simkl is reached. */
const retry = new Set<string>();
const listeners = new Set<() => void>();
let stopWatch: (() => void) | undefined;
let stopPause: (() => void) | undefined;

function cancelPending(): void {
  generation++;
  sent.clear();
  retry.clear();
  since = Date.now();
  const history = watchHistory();
  for (const { title } of history.titles) for (const item of simklItems(title, history.progress, false)) sent.add(simklKey(item));
}
function note(next: SimklStatus): SimklStatus {
  // The same sign-in coming back after Simkl couldn't be reached isn't a new connection.
  const reached = state.connected && !state.account && next.connected && !!next.account;
  // Nor is losing touch with it (offline, busy): what couldn't be sent meanwhile is still to send once it's back.
  const lost = !!state.account && next.connected && !next.account && (next.error === 'network' || next.error === 'rate-limited');
  // (Unless it's another account that comes back.)
  const other = reached && lastAccount !== null && next.account!.name !== lastAccount;
  if (next.account) lastAccount = next.account.name;
  if (other || (!reached && !lost && (state.account?.name !== next.account?.name || state.enabled !== next.enabled))) cancelPending();
  state = next;
  for (const listener of listeners) listener();
  // Reached again: what couldn't be sent goes now, not only with the next thing watched.
  if (next.account && next.enabled && retry.size) sendWaiting(undefined, true);
  return next;
}

/** At most this often are waiting sends tried again, so a busy Simkl isn't asked again with every save. */
const RETRY_GAP_MS = 60_000;
let retriedAt = -Infinity;

/** Sends the titles whose send failed before. */
function sendWaiting(exceptId?: string, reached = false): void {
  // Reached again, it goes at once; otherwise at most once a minute.
  if (!state.account || !state.enabled || historyPaused() || (!reached && Date.now() - retriedAt < RETRY_GAP_MS)) return;
  const waiting = [...retry].filter((id) => id !== exceptId);
  if (!waiting.length) return;
  retriedAt = Date.now();
  retry.clear();
  for (const id of waiting) {
    const record = watchRecord(id);
    if (record) send(record.title);
  }
}
export const simklState = (): SimklStatus => state;
export function onSimklChange(listener: () => void): () => void { listeners.add(listener); return () => listeners.delete(listener); }
export async function refreshSimkl(): Promise<SimklStatus> { return note(v.parse(StatusSchema, await invoke<unknown>('simkl_status'))); }
/** Asks Simkl for a sign-in code (and opens simkl.com/pin to type it at). */
export async function beginSimkl(): Promise<SimklCode> { return v.parse(CodeSchema, await invoke<unknown>('simkl_begin')); }
/** Looks once whether the code was approved; connected, it reads the account. */
export async function pollSimkl(): Promise<v.InferOutput<typeof PollSchema>> {
  const outcome = v.parse(PollSchema, await invoke<unknown>('simkl_poll'));
  if (outcome === 'connected') { cancelPending(); await refreshSimkl(); }
  return outcome;
}
export const cancelSimkl = (): Promise<void> => invoke('simkl_cancel');
export async function disconnectSimkl(): Promise<void> { cancelPending(); await invoke('simkl_disconnect'); await refreshSimkl(); }
export async function setSimklEnabled(on: boolean): Promise<void> { cancelPending(); await invoke('simkl_set_enabled', { on }); await refreshSimkl(); }

/** The most one history write carries: Rust's own limit (simkl.rs `MAX_ITEMS`). */
export const SIMKL_BATCH = 500;

let warnedSignIn = false;
const RECHECK_MS = 60_000;
let recheckedAt = -Infinity;

function saved(title: Title): void {
  // Watched while Simkl can't be reached (the account unknown for now, even since startup): sent once it's back.
  if (!state.account && (lastAccount !== null || state.connected) && state.enabled && !historyPaused() && (state.error === 'network' || state.error === 'rate-limited')) retry.add(title.id);
  // Started offline, or Simkl was down: ask again, at most once a minute.
  if (!state.account && state.connected && state.enabled && (state.error === 'network' || state.error === 'rate-limited') && !historyPaused() && Date.now() - recheckedAt >= RECHECK_MS) {
    recheckedAt = Date.now();
    void refreshSimkl().then((now) => now.account && saved(title), () => {});
    return;
  }
  if (!state.account || !state.enabled || historyPaused()) return;
  // Ones that couldn't be sent before go first, now that something could be.
  sendWaiting(title.id);
  retry.delete(title.id);
  send(title);
}

function send(title: Title): void {
  const rows = (watchRecord(title.id)?.rows ?? []).filter((row) => row.updatedAt >= since);
  const items = simklItems(title, rows, historyPaused()).filter((item) => !sent.has(simklKey(item)));
  if (!items.length) return;
  const epoch = generation;
  writes = writes.then(async () => {
    // A pause, disconnect or changed account cancels queued work. Simkl out of reach since it was queued: it waits.
    if (epoch === generation && !state.account && (lastAccount !== null || state.connected) && state.enabled && !historyPaused()) return void retry.add(title.id);
    if (epoch !== generation || historyPaused() || !state.enabled || !state.account) return;
    const left = items.filter((item) => !sent.has(simklKey(item)));
    // In batches Rust takes whole (simkl.rs MAX_ITEMS): past that it sends only the first, so a long show
    // marked watched at once had the rest counted as sent and never reach Simkl.
    for (let at = 0; at < left.length; at += SIMKL_BATCH) {
      if (epoch !== generation || historyPaused() || !state.enabled || !state.account) return;
      const batch = left.slice(at, at + SIMKL_BATCH);
      await invoke('simkl_add_history', { items: batch });
      if (epoch === generation) for (const item of batch) sent.add(simklKey(item));
    }
  }).catch((err: unknown) => {
    // Not reached (offline, busy): tried again later. A revoked sign-in won't fix itself, so say so once; anything
    // else (Simkl refusing the data) wouldn't go better a second time.
    const signIn = String(err) === 'denied' || String(err) === 'signed-out';
    if ((String(err) === 'network' || String(err) === 'rate-limited') && epoch === generation) retry.add(title.id);
    if (signIn && !warnedSignIn) {
      warnedSignIn = true;
      toast(t('states.auth.simkl'));
    }
  });
}

/** Subscribes to saved watch changes, not player assumptions or imported history. */
export async function startSimklSync(): Promise<void> {
  stopWatch?.();
  stopPause?.();
  cancelPending();
  stopPause = onHistoryPauseChange(cancelPending);
  await refreshSimkl().catch(() => note({ ...state, account: null, enabled: false, error: 'network' }));
  stopWatch = onWatchSaved(saved);
}
