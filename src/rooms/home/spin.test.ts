import { describe, expect, it } from 'vitest';
import type { Title } from '../../catalog/titles';
import { spinPick, spinPool } from './spin';

const title = (id: string): Title => ({ id, type: 'movie', name: `Name ${id}` }) as Title;
const entry = (id: string, addedAt: number) => ({ title: title(id), addedAt });

describe('spinPool', () => {
  it('keeps the saved titles not started yet, newest saved first', () => {
    const pool = spinPool([entry('a', 1), entry('b', 3), entry('c', 2)], (id) => id === 'c');
    expect(pool.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('spinPick', () => {
  const pool = ['a', 'b', 'c'].map(title);

  it('never lands on the last pick when there is another', () => {
    for (const random of [0, 0.34, 0.5, 0.67, 0.99]) expect(spinPick(pool, 'b', random)?.id).not.toBe('b');
  });

  it('covers the whole list and stays in range', () => {
    expect(spinPick(pool, null, 0)?.id).toBe('a');
    expect(spinPick(pool, null, 0.999999)?.id).toBe('c');
  });

  it('has nothing to pick from an empty list, and the one title from a list of one', () => {
    expect(spinPick([], null, 0.5)).toBeNull();
    expect(spinPick([title('a')], 'a', 0.5)?.id).toBe('a');
  });
});
