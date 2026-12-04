import {
  Vector2,
  clamp,
  easeInOutCubic,
  easeInOutSine,
} from '@canvas-commons/core';
import {ContentTransitions, UnitPose} from './motion';
import type {EditShape, UnitChange, UnitState} from './unitState';

type Transitions = ContentTransitions<unknown, UnitState>;
type Span = readonly [number, number];

/** How long each phase of a line-stable edit runs, against the others. */
const PhaseWeights = {exit: 1, glide: 2, entry: 1};

/** Where the exit, glide and entry phases of an edit of `shape` run, on its linear progress. */
function phases(shape: EditShape | null): {
  exit: Span;
  glide: Span;
  entry: Span;
} {
  const exit = shape?.exits !== false ? PhaseWeights.exit : 0;
  const glide = shape?.glides !== false ? PhaseWeights.glide : 0;
  const entry = shape?.entries !== false ? PhaseWeights.entry : 0;
  const total = exit + glide + entry || 1;
  const a = exit / total;
  const b = (exit + glide) / total;
  return {exit: [0, a], glide: [a, b], entry: [b, 1]};
}

/** How far `progress` is through `span`, from 0 to 1. */
function through(progress: number, [from, to]: Span): number {
  if (to <= from) return progress >= to ? 1 : 0;
  return clamp(0, 1, (progress - from) / (to - from));
}

/** `span` of a phase cut to the share `[start, end]` of it, widened to at least `minSweep` of it. */
function shareOf(phase: Span, share: Span | null, minSweep: number): Span {
  if (!share) return phase;
  const width = phase[1] - phase[0];
  const start = share[0] * (1 - minSweep);
  const end = share[1] * (1 - minSweep) + minSweep;
  return [phase[0] + start * width, phase[0] + end * width];
}

function intersect(a: Span, b: Span): Span {
  const start = Math.max(a[0], b[0]);
  return [start, Math.max(start, Math.min(a[1], b[1]))];
}

function glideBy(pose: UnitPose, delta: Vector2, left: number): UnitPose {
  return {...pose, position: pose.position.add(delta.scale(left))};
}

/** Where kept units glide: in the glide phase, or with the first other phase when the edit planned no glide. */
function glideSpan(shape: EditShape | null): Span {
  const {exit, glide, entry} = phases(shape);
  return [glide, entry, exit].find(([from, to]) => to > from) ?? glide;
}

/** The share of the phase a unit's wipe takes at least, so a short word in a long edit still wipes rather than snaps. */
const WipeMinSweep = 0.08;

/** How a line-stable look hides a unit at its old place and shows it at its new one. */
interface LineLook {
  hide(pose: UnitPose, done: number, unit: UnitState): UnitPose;
  show(pose: UnitPose, done: number, unit: UnitState): UnitPose;
  /** The share of a phase each unit's own sweep takes, at least. */
  readonly minSweep: number;
}

/** Hide leaving units, glide kept ones along their lines, then show arriving ones; a unit that changes line or moves past other text hides and shows. */
function lineStable(look: LineLook): Transitions {
  const hide = (pose: UnitPose, progress: number, unit: UnitState) => {
    const window = shareOf(
      phases(unit.shape).exit,
      unit.lines?.exit ?? null,
      look.minSweep,
    );
    return look.hide(pose, through(progress, window), unit);
  };
  const show = (pose: UnitPose, progress: number, unit: UnitState) => {
    const window = shareOf(
      phases(unit.shape).entry,
      unit.lines?.entry ?? null,
      look.minSweep,
    );
    return look.show(pose, through(progress, window), unit);
  };
  return {
    outgoing: (pose, progress, _, unit) => hide(pose, progress, unit),
    incoming: (pose, progress, _, unit) => show(pose, progress, unit),
    move: (pose, progress, delta, unit) => {
      if (unit.role === 'arriving') return pose;
      if (unit.role === 'leaving') return glideBy(pose, delta, 1);
      const {lines} = unit;
      if (
        lines &&
        (lines.crosses || (!lines.kept && lines.before !== lines.after))
      ) {
        return progress < phases(unit.shape).glide[1]
          ? hide(glideBy(pose, delta, 1), progress, unit)
          : show(pose, progress, unit);
      }
      // A move the edit did not plan comes from the layout changing under it,
      // so it is drawn where the arriving text is placed.
      if (unit.shape?.glides === false) return pose;
      const done = easeInOutCubic(through(progress, glideSpan(unit.shape)));
      return glideBy(pose, delta, 1 - done);
    },
    morph: progress => 1 - progress,
  };
}

/**
 * Leaving text fades out in place, kept text glides along its line, then
 * arriving text fades in where it ends. A kept word that changes line fades
 * out and in rather than travel.
 */
export const FadeTransitions: Transitions = lineStable({
  minSweep: 1,
  hide: (pose, done) => ({...pose, opacity: pose.opacity * (1 - done)}),
  show: (pose, done) => ({...pose, opacity: pose.opacity * done}),
});

/** As {@link FadeTransitions}, with text wiped out and in, in reading order. */
export const WipeTransitions: Transitions = lineStable({
  minSweep: WipeMinSweep,
  hide: (pose, done) => ({
    ...pose,
    reveal: intersect(pose.reveal, [easeInOutSine(done), 1]),
  }),
  show: (pose, done) => ({
    ...pose,
    reveal: intersect(pose.reveal, [0, easeInOutSine(done)]),
  }),
});

/** Everything takes its place at the start of the edit. */
export const SnapTransitions: Transitions = {
  outgoing: (pose, progress) => (progress > 0 ? {...pose, opacity: 0} : pose),
  incoming: pose => pose,
  move: (pose, progress, delta) =>
    progress > 0 ? pose : glideBy(pose, delta, 1),
  morph: progress => (progress > 0 ? 0 : 1),
};

/** Where the front of a typed replacement is in its text, as `textLerp` sweeps it. */
export function typedFront(
  change: UnitChange,
  progress: number,
): {front: number; grows: boolean} {
  const lead = change.trail === 0 ? change.lead : 0;
  const oldLength = lead + change.removed;
  const newLength = lead + change.inserted;
  const grows = newLength >= oldLength;
  const front = grows
    ? Math.floor(newLength * progress)
    : Math.round(oldLength * (1 - progress));
  return {front: front - lead, grows};
}

/** The characters `[start, end)` of a unit the front shows: new characters it passed, and old ones it has not. */
function typedSpan(
  unit: UnitState,
  change: UnitChange,
  progress: number,
): Span {
  const own = unit.role === 'leaving' ? unit.before : unit.after;
  const length = own ? own.to - own.from : 0;
  const {front, grows} = typedFront(change, progress);
  const start = change.offset;
  const [first, last] =
    (unit.role === 'leaving') === grows
      ? [front, Infinity]
      : [-Infinity, front];
  const shown: Span = [
    Math.max(first, start) - start,
    Math.min(last, start + length) - start,
  ];
  return shown[1] > shown[0] ? shown : [0, 0];
}

/** The options of {@link typedTransitions}. */
export interface TypedOptions {
  /** Type each character, or each whole word once its first character shows. */
  readonly unit?: 'character' | 'word';
}

/**
 * Old text is erased and new text typed in reading order, as a text tween
 * types its string. A `Txt` wraps the text typed so far and keeps the breaks
 * of each line it has typed.
 */
export function typedTransitions({
  unit: step = 'character',
}: TypedOptions = {}): Transitions {
  const type = (pose: UnitPose, progress: number, unit: UnitState) => {
    if (!unit.change) return pose;
    const [start, end] = typedSpan(unit, unit.change, progress);
    const own = unit.role === 'leaving' ? unit.before : unit.after;
    const length = own ? own.to - own.from : 1;
    const shown: Span =
      step === 'word'
        ? start === 0 && end > 0
          ? [0, 1]
          : [0, 0]
        : [start / length, end / length];
    return {...pose, reveal: intersect(pose.reveal, shown)};
  };
  return {
    outgoing: (pose, progress, _, unit) => type(pose, progress, unit),
    incoming: (pose, progress, _, unit) => type(pose, progress, unit),
    move: (pose, progress, delta, unit) => {
      if (unit.role === 'arriving') return pose;
      if (unit.role === 'leaving' || progress <= 0) {
        return glideBy(pose, delta, 1);
      }
      if (!unit.span) return pose;
      const pulledBack =
        unit.before !== null &&
        unit.after !== null &&
        unit.after.from < unit.before.from;
      return pulledBack && progress < 1 ? glideBy(pose, delta, 1) : pose;
    },
    morph: progress => 1 - progress,
    layout: () => 'typed',
  };
}

/** Old text is erased and new text typed, character by character; see {@link typedTransitions}. */
export const TypedTransitions: Transitions = typedTransitions();
