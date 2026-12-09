import {describe, expect, test} from 'vitest';
import {RecentCache} from './RecentCache';

describe('RecentCache', () => {
  test('forgets the entry used least recently', () => {
    const cache = new RecentCache<number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([
      1,
      undefined,
      3,
    ]);
  });
});
