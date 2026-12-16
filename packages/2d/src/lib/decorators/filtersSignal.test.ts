import {threads, waitFor} from '@canvas-commons/core';
import {describe, expect, test} from 'vitest';
import {Rect} from '../components/Rect';
import {mockScene2D} from '../components/__tests__/mockScene2D';
import {blur} from '../partials';

describe('filters signal', () => {
  mockScene2D();

  test('keeps a newer tween of one filter after an older one ends', () => {
    const rect = new Rect({filters: [blur(0)]});

    Array.from(
      threads(function* () {
        yield rect.filters([blur(40)], 1);
        yield* waitFor(0.2);
        yield* rect.filters.blur(20, 2);
      }),
    );

    expect(rect.filters.blur()).toBe(20);
  });
});
