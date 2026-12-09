import { describe, expect, it } from 'vitest';
import { latestOnly } from './latest-only';

/** A send whose calls finish only when the test says so. */
function slowSend() {
  const sent: number[] = [];
  const waiting: { finish: () => void; fail: () => void }[] = [];
  const send = (value: number) =>
    new Promise<void>((finish, fail) => {
      sent.push(value);
      waiting.push({ finish, fail: () => fail(new Error('refused')) });
    });
  const settle = async (how: 'finish' | 'fail' = 'finish') => {
    waiting.shift()![how]();
    // Lets the finally() run and the next call go out.
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { sent, send, settle };
}

describe('latestOnly', () => {
  it('sends the first value, then only the newest of those that came while it was out', async () => {
    const { sent, send, settle } = slowSend();
    const set = latestOnly(send);
    for (let level = 1; level <= 60; level++) set(level);
    expect(sent).toEqual([1]);
    await settle();
    expect(sent).toEqual([1, 60]);
    await settle();
    expect(sent).toEqual([1, 60]);
  });

  it('carries on after a call fails', async () => {
    const { sent, send, settle } = slowSend();
    const set = latestOnly(send);
    set(10);
    set(20);
    await settle('fail');
    expect(sent).toEqual([10, 20]);
    await settle();
    set(30);
    expect(sent).toEqual([10, 20, 30]);
  });
});
