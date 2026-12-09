/**
 * Orbit Connect's pairing card (Settings → General → Orbit Connect): the
 * number both devices show, in six cells, while the person compares it; the
 * press of "They match"; and how it ends (paired, turned down, expired). Rust
 * runs pairing (src-tauri/src/connect/); connect.ts hands this the status and
 * the answers. The card is kept across redraws so its motion isn't cut off.
 * Motion is short and only marks what changed; with reduced motion each state
 * is simply shown.
 */
import { kindLabel } from '../../app/connect-ui';
import { icon } from '../../components/icons';
import { errorText } from '../../components/state-message';
import { t } from '../../i18n';
import { clockTime, type ConnectDevice, type ConnectPrompt, type ConnectStatus } from '../../lib/connect';
import { h } from '../../lib/dom';
import { reducedMotion } from '../../theme/appearance';
import { digitGroups, pairEnd, secondsLeft, type PairEnd } from './pair-moment';
import './pair-card.css';

type Phase = 'idle' | 'connecting' | 'compare' | 'waiting' | PairEnd;

export interface PairCardHooks {
  /** The person compared the numbers. */
  answer(prompt: ConnectPrompt, matches: boolean): void;
  /** Pairing again after the number expired, if the device is still there to pair with; else null. */
  again(prompt: ConnectPrompt): (() => void) | null;
  /** The number ran out here (Rust drops it about now): fetch the status again. */
  expired(): void;
  /** The card was closed: where focus goes next. */
  closed(): void;
}

export interface PairCard {
  readonly el: HTMLElement;
  /** Pairing with `device` has started; its number is on its way. */
  connecting(device: ConnectDevice): void;
  /** The latest status: a number to show, or what became of the one shown. */
  update(status: ConnectStatus): void;
  /** How this device's answer to its own pairing ended (it decides, not the status): the status, or why not. */
  settle(result: ConnectStatus | Error | unknown): void;
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** After the person here confirmed a pairing the other device started, Rust drops the number a moment before it keeps the pair. */
const PAIRED_GRACE_MS = 2500;

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

const label = (who: Pick<ConnectDevice, 'name' | 'kind'>) => t('connect.device-label', { name: who.name, kind: kindLabel(who) });
const isTimeout = (err: unknown) => String(err instanceof Error ? err.message : err).includes('connect.timeout');

export function createPairCard(hooks: PairCardHooks): PairCard {
  const uid = `pair-${Math.random().toString(36).slice(2, 8)}`;
  const title = h('p', { class: 'pair-card-title', id: `${uid}-title`, dir: 'auto' });
  const hint = h('p', { class: 'pair-card-hint', id: `${uid}-hint` });
  const digits: HTMLElement[] = [];
  const cells: HTMLElement[] = [];
  const glows: HTMLElement[] = [];
  const sheens: HTMLElement[] = [];
  const cell = () => {
    const digit = h('span', { class: 'pair-digit' });
    const glow = h('span', { class: 'pair-cell-glow' });
    const sheen = h('span', { class: 'pair-cell-sheen' });
    const box = h('span', { class: 'pair-cell' }, glow, digit, sheen);
    digits.push(digit);
    cells.push(box);
    glows.push(glow);
    sheens.push(sheen);
    return box;
  };
  const dash = h('span', { class: 'pair-dash' });
  // Digits read left to right in every language.
  const row = h('div', { class: 'pair-cells', dir: 'ltr', role: 'img' }, cell(), cell(), cell(), dash, cell(), cell(), cell());

  const ring = svg('circle', { class: 'pair-ring', cx: '24', cy: '24', r: '21', pathLength: '1' });
  const tick = svg('path', { class: 'pair-tick', d: 'M15 24.5l6 6 12-13', pathLength: '1' });
  const mark = svg('svg', { class: 'pair-mark', viewBox: '0 0 48 48', 'aria-hidden': 'true' });
  mark.append(ring, tick);
  const doneWho = h('span', { class: 'pair-done-who', dir: 'auto' });
  const doneLabel = h('span', { class: 'pair-done-text' }, h('span', { class: 'pair-done-label' }, t('connect.pair.paired')), doneWho);
  const done = h('div', { class: 'pair-done', hidden: true }, mark, doneLabel);
  const stage = h('div', { class: 'pair-stage' }, row, done);

  const line = h('p', { class: 'pair-card-line' });
  const barLabel = h('p', { class: 'pair-card-label' }, t('connect.pair.security'));
  const actions = h('div', { class: 'pair-card-actions' });
  const bar = h(
    'div',
    { class: 'pair-card-bar' },
    h('span', { class: 'pair-card-lock', 'aria-hidden': 'true' }, icon('lock')),
    h('div', { class: 'pair-card-status' }, barLabel, line),
    actions,
  );
  // Said once per change of state (the countdown isn't, every second).
  const live = h('span', { class: 'pair-card-live', role: 'status' });
  const glint = h('span', { class: 'pair-card-glint' });
  // Named by its title, so focus that lands on it (its answer buttons gone) says what it is.
  const el = h('section', { class: 'pair-card', hidden: true, tabindex: '-1', 'data-phase': 'idle', 'aria-labelledby': title.id, 'aria-describedby': hint.id }, h('span', { class: 'pair-card-rim', 'aria-hidden': 'true' }, glint), h('div', { class: 'pair-card-main' }, title, hint, stage), bar, live);

  let phase: Phase = 'idle';
  let prompt: ConnectPrompt | null = null;
  let seenAt = 0;
  /** The pairing whose end is on screen: Rust may show it a moment longer, and it isn't started again. */
  let ended: string | null = null;
  let latest: ConnectStatus | null = null;
  let timer: number | undefined;
  let grace: number | undefined;
  /** "They don't match" was said here: no shake for the right answer. */
  let declined = false;
  let warned = false;

  const still = () => reducedMotion();
  const play = (target: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null => (still() ? null : target.animate(keyframes, { easing: EASE, fill: 'backwards', ...options }));
  const keyOf = (p: ConnectPrompt) => `${p.id}:${p.sas}`;

  function button(text: string, focusId: string, run: () => void, primary = false): HTMLButtonElement {
    const b = h('button', { class: primary ? 'button primary' : 'button', 'data-focus-id': focusId }, text);
    b.addEventListener('click', run);
    return b;
  }

  /** New buttons; focus on a button that goes stays in the card. */
  function setActions(...buttons: HTMLButtonElement[]): void {
    const had = el.contains(document.activeElement);
    actions.replaceChildren(...buttons);
    // On the card itself (its answers just went), focus moves on to the new answer once there is one.
    if (had && (document.activeElement === el || !el.contains(document.activeElement))) (buttons.at(-1) ?? el).focus({ preventScroll: true });
  }

  function setPhase(next: Phase, said?: string): void {
    phase = next;
    el.dataset.phase = next;
    el.removeAttribute('data-calm');
    el.hidden = next === 'idle';
    if (said) live.textContent = said;
  }

  function clearTimers(): void {
    window.clearInterval(timer);
    window.clearTimeout(grace);
    timer = grace = undefined;
  }

  function fill(sas: string): void {
    const [a, b] = digitGroups(sas);
    [...a, ...b].forEach((d, i) => (digits[i]!.textContent = d));
    row.setAttribute('aria-label', `${a.join(' ')}, ${b.join(' ')}`);
  }

  function emptyCells(): void {
    for (const d of digits) d.textContent = '';
    row.removeAttribute('aria-label');
    for (const c of cells) c.style.visibility = '';
    dash.style.visibility = '';
    done.hidden = true;
  }

  /** The order cells light up in: left to right, a beat for the gap. */
  const delayOf = (i: number) => i * 55 + (i >= 3 ? 50 : 0);

  function glintRun(delay = 0): void {
    play(glint, [{ transform: 'translateX(-100%)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { transform: 'translateX(100%)', opacity: 0 }], { duration: 1100, delay, easing: 'ease-in-out' });
  }

  function countdown(): void {
    if (!prompt) return;
    const left = secondsLeft(seenAt, Date.now());
    line.textContent = t('connect.pair.expires', { time: clockTime(left) });
    // Said once, with time to act: the countdown itself isn't read out every second.
    if (left <= 30 && left > 0 && !warned && phase === 'compare') {
      warned = true;
      live.textContent = t('connect.pair.expires-soon');
    }
    if (left === 0) {
      finish('expired');
      hooks.expired();
    }
  }

  function enter(): void {
    play(el, [{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: 320 });
    glintRun(120);
  }

  function connecting(device: ConnectDevice): void {
    clearTimers();
    const wasHidden = phase === 'idle';
    prompt = null;
    ended = null;
    barLabel.textContent = t('connect.pair.security');
    emptyCells();
    title.textContent = t('connect.pair.heading', { device: label(device) });
    hint.textContent = '';
    line.textContent = t('connect.pair.connecting', { device: device.name });
    setActions();
    setPhase('connecting', line.textContent);
    if (wasHidden) enter();
  }

  function compare(next: ConnectPrompt): void {
    clearTimers();
    const wasHidden = phase === 'idle' || phase === 'paired' || phase === 'stopped' || phase === 'expired';
    prompt = next;
    seenAt = Date.now();
    ended = null;
    declined = false;
    warned = false;
    barLabel.textContent = t('connect.pair.security');
    emptyCells();
    fill(next.sas);
    const device = label(next);
    title.textContent = t('connect.pair.heading', { device });
    hint.textContent = t('connect.pair.compare');
    setActions(button(t('connect.pair.no-match'), 'pair-no-match', () => answer(false)), button(t('connect.pair.match'), 'pair-match', () => answer(true), true));
    setPhase('compare', `${t('connect.pair.heading', { device })} ${next.sas.split('').join(' ')}`);
    if (wasHidden) enter();
    // Each digit rises out of a blur as it arrives, and the light moves along with it.
    digits.forEach((d, i) => {
      play(d, [{ opacity: 0, filter: 'blur(6px)', transform: 'translateY(45%)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 380, delay: 140 + delayOf(i) });
      play(glows[i]!, [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 560, delay: 120 + delayOf(i), easing: 'ease-out', fill: 'none' });
    });
    if (next.waiting) waiting();
    timer = window.setInterval(countdown, 1000);
    countdown();
  }

  function sweep(): void {
    sheens.forEach((s, i) => play(s, [{ transform: 'translateX(-110%)' }, { transform: 'translateX(110%)' }], { duration: 520, delay: delayOf(i) * 0.8, easing: 'ease-in-out', fill: 'none' }));
  }

  function waiting(): void {
    if (!prompt) return;
    hint.textContent = t('connect.pair.waiting', { device: prompt.name });
    setActions();
    setPhase('waiting', hint.textContent);
  }

  function answer(matches: boolean): void {
    if (!prompt || phase !== 'compare') return;
    if (matches) {
      sweep();
      waiting();
    } else declined = true;
    hooks.answer(prompt, matches);
  }

  /** The digits leave: blurred out, and the cells are empty again. */
  function clearDigits(): void {
    const outs = digits.map((d, i) => play(d, [{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(6px)', transform: 'translateY(-30%)' }], { duration: 240, delay: i * 25, fill: 'forwards', easing: 'ease-in' }));
    const empty = () => {
      for (const a of outs) a?.cancel();
      emptyCells();
    };
    const last = outs.at(-1);
    if (last) last.onfinish = empty;
    else empty();
  }

  function finish(end: PairEnd, message?: string): void {
    if (!prompt && phase !== 'connecting') return;
    clearTimers();
    const who = prompt ?? null;
    if (who) ended = keyOf(who);
    const name = who?.name ?? '';
    if (who) title.textContent = label(who);
    if (end === 'paired') {
      hint.textContent = '';
      doneWho.textContent = t('connect.pair.connected', { device: who ? label(who) : name });
      barLabel.textContent = t('connect.pair.verified');
      line.textContent = '';
      setActions(button(t('connect.pair.done'), 'pair-done', close, true));
      setPhase('paired', `${t('connect.pair.paired')}. ${doneWho.textContent}`);
      collapse();
      return;
    }
    const retry = end === 'expired' && who?.outgoing ? hooks.again(who) : null;
    const calm = end === 'stopped' && declined && !message;
    hint.textContent = message ?? t(end === 'expired' ? 'errors.connect.timeout' : calm ? 'connect.pair.declined' : 'errors.connect.mismatch');
    line.textContent = t(end === 'expired' ? 'connect.pair.expired' : 'connect.pair.not-paired');
    setActions(...[button(t('connect.pair.close'), 'pair-close', close, !retry), ...(retry ? [button(t('connect.settings.pair-again'), 'pair-again', retry, true)] : [])]);
    setPhase(end, hint.textContent);
    el.toggleAttribute('data-calm', calm);
    if (end === 'stopped' && !calm) play(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out', fill: 'none' });
    clearDigits();
  }

  /** The cells, now in the success colour, fold into the middle, and a ring and check draw themselves. */
  function collapse(): void {
    const showDone = () => {
      for (const c of cells) c.style.visibility = 'hidden';
      dash.style.visibility = 'hidden';
      done.hidden = false;
      play(ring, [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], { duration: 460 });
      play(tick, [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }], { duration: 280, delay: 300 });
      play(doneLabel, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 360 });
      glintRun(380);
    };
    if (still()) return showDone();
    const box = row.getBoundingClientRect();
    const middle = box.left + box.width / 2;
    const folds = cells.map((c, i) => {
      const r = c.getBoundingClientRect();
      const dx = middle - (r.left + r.width / 2);
      // From the middle out: the inner pair first.
      const rank = [2, 1, 0, 0, 1, 2][i]!;
      return play(c, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${dx}px) scale(0.4)`, opacity: 0 }], { duration: 320, delay: 240 + rank * 60, fill: 'forwards', easing: 'cubic-bezier(0.5, 0, 0.75, 0)' });
    });
    const fade = play(dash, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 240, fill: 'forwards' });
    const last = folds.at(-1);
    if (last)
      last.onfinish = () => {
        showDone();
        for (const a of [...folds, fade]) a?.cancel();
      };
  }

  function close(): void {
    const wasShown = phase !== 'idle';
    const had = el.contains(document.activeElement);
    clearTimers();
    prompt = null;
    const hide = () => {
      setPhase('idle');
      emptyCells();
      actions.replaceChildren();
      if (had) hooks.closed();
    };
    const out = wasShown ? play(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 200, fill: 'forwards', easing: 'ease-in' }) : null;
    if (out)
      out.onfinish = () => {
        hide();
        out.cancel();
      };
    else hide();
  }

  function update(status: ConnectStatus): void {
    latest = status;
    const next = status.running ? (status.prompt ?? null) : null;
    if (phase === 'compare' || phase === 'waiting') {
      const current = prompt!;
      const end = pairEnd(current, status, seenAt, Date.now());
      if (end === null) {
        if (next?.waiting && phase === 'compare') waiting();
        return;
      }
      if (end === 'paired') return finish('paired');
      if (phase === 'waiting') {
        // This device's own pairing: how its answer ends decides (`settle`).
        if (current.outgoing && status.running) return;
        // The other device's: Rust drops the number a moment before it keeps the pair.
        if (status.running && end === 'stopped' && grace === undefined) {
          grace = window.setTimeout(() => {
            grace = undefined;
            const now = latest && pairEnd(current, latest, seenAt, Date.now());
            if (phase === 'waiting' && prompt === current) finish(now === 'paired' ? 'paired' : (now ?? 'stopped'));
          }, PAIRED_GRACE_MS);
          return;
        }
        if (grace !== undefined) return;
      }
      finish(end);
      if (next && keyOf(next) !== ended) compare(next);
      return;
    }
    if (next && keyOf(next) !== ended) return compare(next);
    if (!status.running && phase !== 'idle') close();
  }

  function settle(result: unknown): void {
    if (phase === 'connecting') {
      // The number arrived (or not) with the answer to starting the pairing.
      if (result instanceof Error || typeof result === 'string') return finish(isTimeout(result) ? 'expired' : 'stopped', errorText(result, { fallback: 'connect.failed' }));
      const status = result as ConnectStatus;
      if (status.prompt) return compare(status.prompt);
      return close();
    }
    if (phase !== 'compare' && phase !== 'waiting' && phase !== 'stopped') return;
    if (result instanceof Error || typeof result === 'string') {
      if (phase === 'stopped') hint.textContent = errorText(result, { fallback: 'connect.failed' });
      else finish(isTimeout(result) ? 'expired' : 'stopped', errorText(result, { fallback: 'connect.failed' }));
      return;
    }
    const status = result as ConnectStatus;
    const end = prompt ? pairEnd(prompt, status, seenAt, Date.now()) : null;
    if (end) finish(end);
    else if (phase === 'compare' && !status.prompt) finish('stopped');
  }

  return { el, connecting, update, settle };
}
