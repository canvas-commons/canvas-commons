import {afterAll, beforeAll, describe, expect, test, vi} from 'vitest';
import {PlaybackManager} from '../app/PlaybackManager';
import {PlaybackStatus} from '../app/PlaybackStatus';
import {all} from '../flow/all';
import {waitFor} from '../flow/scheduling';
import type {ThreadGenerator} from '../threading/ThreadGenerator';
import {threads} from '../threading/threads';
import {deepLerp} from '../tweening/interpolationFunctions';
import {Vector2} from '../types/Vector';
import {endPlayback, startPlayback} from '../utils/usePlayback';
import {createEffect} from './createEffect';
import {createSignal} from './createSignal';
import {SignalContext} from './SignalContext';
import {Vector2SignalContext} from './Vector2SignalContext';

describe('createSignal()', () => {
  const status = new PlaybackStatus(new PlaybackManager());
  beforeAll(() => startPlayback(status));
  afterAll(() => endPlayback(status));

  test('Works correctly with plain values', () => {
    const signal = createSignal(7);

    expect(signal()).toBe(7);

    signal(3);

    expect(signal()).toBe(3);
  });

  test('Works correctly with computed values', () => {
    const signal = createSignal(() => 7);

    expect(signal()).toBe(7);

    signal(() => 3);

    expect(signal()).toBe(3);
  });

  test('Value is updated when its dependencies change', () => {
    const a = createSignal(1);
    const b = createSignal(true);
    const c = createSignal(2);
    const d = createSignal(() => (b() ? a() : c()));

    expect(d()).toBe(1);

    a(3);

    expect(d()).toBe(3);

    b(false);

    expect(d()).toBe(2);

    c(4);

    expect(d()).toBe(4);
  });

  test('Value is cached and recalculated only when necessary', () => {
    const a = createSignal(1);

    const value = vi.fn(() => a() * 2);
    const c = createSignal(value);

    expect(value.mock.calls.length).toBe(0);

    a(2);

    expect(value.mock.calls.length).toBe(0);

    c();
    c();

    expect(value.mock.calls.length).toBe(1);
  });

  test('A tween ended early by another writer does not set its target', () => {
    class EndedEarly extends SignalContext<number> {
      public override *tweener(): ThreadGenerator {
        this.set(2);
        this.tweening = false;
        yield;
      }
    }
    const signal = new EndedEarly(0, deepLerp).toSignal();

    void [...threads(() => signal(5, 1))];

    expect(signal()).toBe(2);
  });

  test('A tween that ends while a newer tween runs keeps the newer value', () => {
    const signal = createSignal(0);
    const seen: number[] = [];

    void [
      ...threads(function* () {
        yield signal(10, 1);
        yield* waitFor(0.5);
        yield signal(20, 1);
        yield* waitFor(0.6);
        seen.push(signal());
        yield* waitFor(0.5);
        seen.push(signal());
      }),
    ];

    expect(seen[0]).not.toBe(10);
    expect(seen[1]).toBe(20);
  });

  test('A newer tween keeps its value past the end of an older one', () => {
    const signal = createSignal(0);
    const seen: number[] = [];

    void [
      ...threads(function* () {
        yield signal(10, 2);
        yield* waitFor(0.5);
        yield* signal(5, 0.2);
        for (let i = 0; i < 4; i++) {
          yield* waitFor(0.5);
          seen.push(signal());
        }
      }),
    ];

    expect(seen).toEqual([5, 5, 5, 5]);
  });

  test('A tween of one axis stops only that axis of an older tween', () => {
    const signal = Vector2.createSignal(0);
    let midway = signal();

    void [
      ...threads(function* () {
        yield signal([10, 10], 2);
        yield* waitFor(0.5);
        yield* signal.x(5, 0.2);
        yield* waitFor(0.3);
        midway = signal();
        yield* waitFor(1.5);
      }),
    ];

    expect(midway.x).toBe(5);
    expect(midway.y).toBeCloseTo(5);
    expect(signal()).toMatchObject({x: 5, y: 10});
  });

  test('A tween of a vector stops an older tween of one axis', () => {
    const signal = Vector2.createSignal(0);

    void [
      ...threads(function* () {
        yield signal.x(10, 2);
        yield* waitFor(0.5);
        yield* signal([5, 5], 0.2);
        yield* waitFor(2);
      }),
    ];

    expect(signal()).toMatchObject({x: 5, y: 5});
  });

  describe('a tweener that tweens the axes', () => {
    class Pop extends Vector2SignalContext {
      public constructor(private readonly delay: number) {
        super(['x', 'y'], value => new Vector2(value), 0, Vector2.lerp);
      }

      public override *tweener(): ThreadGenerator {
        yield* waitFor(this.delay);
        yield* all(this.toSignal().x(12, 1), this.toSignal().y(12, 1));
      }
    }

    test('ends at its target', () => {
      const signal = new Pop(0).toSignal();

      void [...threads(() => signal([10, 10], 1))];

      expect(signal()).toMatchObject({x: 10, y: 10});
    });

    test('does not take an axis back from a newer tween', () => {
      const signal = new Pop(1).toSignal();

      void [
        ...threads(function* () {
          yield signal([10, 10], 2);
          yield* waitFor(0.5);
          yield* signal.x(3, 0.2);
          yield* waitFor(2);
        }),
      ];

      expect(signal()).toMatchObject({x: 3, y: 10});
    });
  });

  test('An effect can write an axis that an older tween lost', () => {
    const signal = Vector2.createSignal(0);
    const dispose = createEffect(() => {
      if (signal.y() >= 5) signal.x(0);
    });

    void [
      ...threads(function* () {
        yield signal([10, 10], 2);
        yield* waitFor(0.2);
        yield* signal.x(4, 0.2);
        yield* waitFor(2);
      }),
    ];
    dispose();

    expect(signal()).toMatchObject({x: 0, y: 10});
  });

  test('A plain set in the middle of a tween does not stop the tween', () => {
    const signal = createSignal(0);

    void [
      ...threads(function* () {
        yield signal(10, 1);
        yield* waitFor(0.5);
        signal(-100);
        yield* waitFor(1);
      }),
    ];

    expect(signal()).toBe(10);
  });
});
