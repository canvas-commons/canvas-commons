import {
  TimingFunction,
  clamp,
  easeInOutCubic,
  linear,
} from '@canvas-commons/core';
import type {EditShape} from './unitState';

/** The phases of an edit: leaving text goes `out`, kept text and the box `move`, arriving text comes `in`. */
export type PhaseName = 'out' | 'move' | 'in';

const PhaseNames: readonly PhaseName[] = ['out', 'move', 'in'];

/** A phase of a sequence: its share of the edit against the others, and its timing. */
export interface SequencePhase {
  readonly share: number;
  readonly timing: TimingFunction;
}

/** A phase at a fixed window `[from, to]` of the edit's progress, and its timing. */
export interface WindowPhase {
  readonly window: readonly [number, number];
  readonly timing: TimingFunction;
}

/** When each phase of an edit runs: back to back as a sequence, or at fixed windows. */
export type Phases =
  | {readonly sequence: Readonly<Record<PhaseName, SequencePhase>>}
  | {readonly windows: Readonly<Record<PhaseName, WindowPhase>>};

/** How far each phase of an edit is, from 0 to 1. */
export type PhaseProgress = Readonly<Record<PhaseName, number>>;

const SequenceDefaults: Readonly<Record<PhaseName, SequencePhase>> = {
  out: {share: 1, timing: linear},
  move: {share: 2, timing: easeInOutCubic},
  in: {share: 1, timing: linear},
};

const WholeWindow: WindowPhase = {window: [0, 1], timing: linear};

/**
 * Phases that run back to back, over the defaults: `out` 1, `move` 2 with
 * `easeInOutCubic`, `in` 1.
 *
 * @example
 * ```ts
 * yield* code().code.replace(name, 'longerName', 0.8, {
 *   phases: phaseSequence({out: {share: 3}}),
 * });
 * ```
 */
export function phaseSequence(
  phases: Partial<Record<PhaseName, Partial<SequencePhase>>> = {},
): Phases {
  const sequence = mapNames(name => ({
    ...SequenceDefaults[name],
    ...phases[name],
  }));
  for (const name of PhaseNames) {
    if (!(sequence[name].share >= 0)) {
      throw new Error(
        `The share of the ${name} phase must be zero or more, not ${sequence[name].share}.`,
      );
    }
  }
  return {sequence};
}

/**
 * Phases at fixed windows `[from, to]` of the edit, each over the whole edit
 * and linear unless given.
 *
 * @example
 * ```ts
 * yield* code().code.replace(name, 'longerName', 1, {
 *   phases: phaseWindows({
 *     out: {window: [0, 0.4]},
 *     move: {window: [0.2, 0.8]},
 *     in: {window: [0.6, 1]},
 *   }),
 * });
 * ```
 */
export function phaseWindows(
  phases: Partial<Record<PhaseName, Partial<WindowPhase>>> = {},
): Phases {
  const windows = mapNames(name => ({...WholeWindow, ...phases[name]}));
  for (const name of PhaseNames) {
    const [from, to] = windows[name].window;
    if (!(from <= to)) {
      throw new Error(
        `The window of the ${name} phase must not end before it starts: [${from}, ${to}].`,
      );
    }
  }
  return {windows};
}

/** The seconds an edit runs when its call gives no duration. */
export const DefaultEditDuration = 0.6;

/** The phase sequence of the edit looks. */
export const DefaultEditPhases: Phases = phaseSequence();

/** Every phase over the whole edit, linear. */
export const WholeEditPhases: Phases = phaseWindows();

/** `phases` with the same windows and linear timing. */
export function linearPhases(phases: Phases): Phases {
  return 'sequence' in phases
    ? {
        sequence: mapPhases(phases.sequence, phase => ({
          ...phase,
          timing: linear,
        })),
      }
    : {
        windows: mapPhases(phases.windows, phase => ({
          ...phase,
          timing: linear,
        })),
      };
}

/** How far each phase of an edit of `shape` is at `progress`; every phase is present when `shape` is `null`. */
export function phaseProgress(
  phases: Phases,
  progress: number,
  shape: EditShape | null,
): PhaseProgress {
  const windows =
    'sequence' in phases
      ? sequenceWindows(phases.sequence, shape)
      : phases.windows;
  return mapPhases(windows, ({window, timing}) =>
    timing(windowProgress(window, progress)),
  );
}

function mapNames<T>(map: (name: PhaseName) => T): Record<PhaseName, T> {
  return {out: map('out'), move: map('move'), in: map('in')};
}

function mapPhases<TFrom, TTo>(
  phases: Readonly<Record<PhaseName, TFrom>>,
  map: (phase: TFrom) => TTo,
): Record<PhaseName, TTo> {
  return mapNames(name => map(phases[name]));
}

function present(name: PhaseName, shape: EditShape | null): boolean {
  if (!shape) return true;
  return name === 'out'
    ? shape.exits
    : name === 'move'
      ? shape.glides
      : shape.entries;
}

function sequenceWindows(
  sequence: Readonly<Record<PhaseName, SequencePhase>>,
  shape: EditShape | null,
): Record<PhaseName, WindowPhase> {
  const shares = PhaseNames.map(name =>
    present(name, shape) ? sequence[name].share : 0,
  );
  const total = shares.reduce((sum, share) => sum + share, 0) || 1;
  let start = 0;
  const windows = PhaseNames.map((name, i): WindowPhase => {
    const from = start;
    start += shares[i] / total;
    return {window: [from, start], timing: sequence[name].timing};
  });
  return {out: windows[0], move: windows[1], in: windows[2]};
}

/** How far `progress` is through `[from, to]`; a zero-length window completes after its time. */
function windowProgress(
  [from, to]: readonly [number, number],
  progress: number,
): number {
  if (to > from) return clamp(0, 1, (progress - from) / (to - from));
  return progress > from || progress >= 1 ? 1 : 0;
}
