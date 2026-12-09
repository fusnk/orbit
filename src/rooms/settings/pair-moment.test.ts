import { describe, expect, it } from 'vitest';
import type { ConnectDevice, ConnectPrompt, ConnectStatus } from '../../lib/connect';
import { digitGroups, PAIR_SECONDS, pairEnd, secondsLeft } from './pair-moment';

const id = (c: string) => c.repeat(32);
const prompt: ConnectPrompt = { id: id('a'), name: 'Living room', kind: 'tv', sas: '482913', outgoing: true, waiting: false };
const device = (paired: boolean, repair = false): ConnectDevice => ({ id: id('a'), name: 'Living room', kind: 'tv', key: '', paired, online: true, repair, impostor: false });
const status = (over: Partial<ConnectStatus> = {}): ConnectStatus => ({ running: true, name: 'PC', kind: 'pc', expiresIn: null, locked: false, prompt: null, devices: [device(false)], maxDevices: 8, ...over });

const seen = 1_000_000;
const after = (seconds: number) => seen + seconds * 1000;

describe('pairing number countdown', () => {
  it('counts down from two minutes and stops at zero', () => {
    expect(secondsLeft(seen, seen)).toBe(PAIR_SECONDS);
    expect(secondsLeft(seen, after(0.4))).toBe(120);
    expect(secondsLeft(seen, after(6))).toBe(114);
    expect(secondsLeft(seen, after(119.5))).toBe(1);
    expect(secondsLeft(seen, after(120))).toBe(0);
    expect(secondsLeft(seen, after(500))).toBe(0);
  });

  it('splits the number three and three', () => {
    expect(digitGroups('042137')).toEqual([['0', '4', '2'], ['1', '3', '7']]);
  });
});

describe('what became of a pairing number', () => {
  it('is still on while Rust shows the same pairing, waiting or not', () => {
    expect(pairEnd(prompt, status({ prompt }), seen, after(10))).toBeNull();
    expect(pairEnd(prompt, status({ prompt: { ...prompt, waiting: true } }), seen, after(10))).toBeNull();
  });

  it('paired once the device is in the list as paired', () => {
    expect(pairEnd(prompt, status({ devices: [device(true)] }), seen, after(20))).toBe('paired');
  });

  it('paired again: a device that had to pair again no longer has to', () => {
    expect(pairEnd(prompt, status({ devices: [device(true, true)] }), seen, after(20))).toBe('stopped');
    expect(pairEnd(prompt, status({ devices: [device(true, false)] }), seen, after(20))).toBe('paired');
  });

  it('turned down (or cancelled) when it goes early without a pair', () => {
    expect(pairEnd(prompt, status(), seen, after(20))).toBe('stopped');
  });

  it('expired when it goes at the end of its two minutes', () => {
    expect(pairEnd(prompt, status(), seen, after(118))).toBe('expired');
    expect(pairEnd(prompt, status(), seen, after(121))).toBe('expired');
  });

  it('another pairing in its place, or Connect turned off, ends this one', () => {
    expect(pairEnd(prompt, status({ prompt: { ...prompt, id: id('b') } }), seen, after(5))).toBe('stopped');
    expect(pairEnd(prompt, status({ prompt: { ...prompt, sas: '111111' } }), seen, after(5))).toBe('stopped');
    expect(pairEnd(prompt, status({ running: false, prompt, devices: [device(true)] }), seen, after(5))).toBe('stopped');
  });
});
