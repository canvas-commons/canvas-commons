import type {ThreadGenerator} from '../threading/ThreadGenerator';
import type {InterpolationFunction} from '../tweening/interpolationFunctions';
import type {TimingFunction} from '../tweening/timingFunctions';
import {easeInOutCubic} from '../tweening/timingFunctions';
import {useScene} from '../utils/useScene';
import {createSignal} from './createSignal';
import type {SimpleSignal} from './SignalContext';

/** Entries that a progress signal owns while a motion runs. */
export interface Motion {
  /** Wait for what `start` needs. */
  prepare?(): ThreadGenerator;
  /** Add the entries that `progress` owns. */
  start(progress: SimpleSignal<number>): void;
  /** Remove every entry that `progress` owns. */
  release(progress: SimpleSignal<number>): void;
}

/** A motion that runs; `progress()` reads 0 before it starts and keeps its last value after it ends. */
export type MotionTask = ThreadGenerator & {progress(): number};

/**
 * A motion of a signal whose target is written when it starts. It draws the
 * way from what was drawn to the target with entries its progress signal owns.
 */
export interface HeldMotion<TBefore, TValue = unknown> {
  /** The timing of a tween that gives none; `easeInOutCubic` when absent. */
  readonly defaultTiming?: TimingFunction;
  /** Wait for what `capture` and `plan` need. */
  prepare?(): ThreadGenerator;
  /** Read what is drawn now, before the target is written. */
  capture(): TBefore;
  /**
   * Add the entries that draw the target from `before`. `timing` is the
   * timing the tween gives, if any.
   */
  plan(
    before: TBefore,
    progress: SimpleSignal<number>,
    interpolation?: InterpolationFunction<TValue>,
    timing?: TimingFunction,
  ): void;
  /** Remove every entry that `progress` owns. */
  release(progress: SimpleSignal<number>): void;
  /** Remove every entry of this motion. */
  releaseAll(): void;
}

/**
 * Start `motion` on a new progress signal, run the progress to 1, and release
 * it, also on a cancel and when the scene resets.
 */
export function runMotion(
  motion: Motion,
  duration: number,
  timing: TimingFunction,
): MotionTask {
  const progress = createSignal(0);
  let read: () => number = progress;
  let forget: (() => void) | undefined;
  function release() {
    if (read !== progress) return;
    forget?.();
    motion.release(progress);
    const last = progress();
    read = () => last;
    progress.context.dispose();
  }
  function* run(): ThreadGenerator {
    forget = useScene().onBeforeReset.subscribe(release);
    try {
      if (motion.prepare) yield* motion.prepare();
      motion.start(progress);
      yield* progress(1, duration, timing);
    } finally {
      release();
    }
  }
  return Object.assign(run(), {progress: () => read()});
}

/**
 * Write a target with `write` and draw the way to it with `motion`.
 *
 * @remarks
 * The target is in place from the first frame, so a cancel leaves it as it is.
 */
export function runHeld<TBefore, TValue>(
  motion: HeldMotion<TBefore, TValue>,
  write: () => void,
  duration: number,
  timing?: TimingFunction,
  interpolation?: InterpolationFunction<TValue>,
): MotionTask {
  return runMotion(
    {
      prepare: motion.prepare?.bind(motion),
      start: progress => {
        const before = motion.capture();
        write();
        motion.plan(before, progress, interpolation, timing);
      },
      release: progress => motion.release(progress),
    },
    duration,
    timing ?? motion.defaultTiming ?? easeInOutCubic,
  );
}
