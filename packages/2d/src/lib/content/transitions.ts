import {
  SimpleSignal,
  TimingFunction,
  Vector2,
  clamp,
  easeInOutSine,
} from '@canvas-commons/core';
import {segment} from '../text/segmenter';
import {
  DefaultEditPhases,
  PhaseProgress,
  Phases,
  WholeEditPhases,
  linearPhases,
  phaseProgress,
  phaseSequence,
  phaseWindows,
} from './phases';
import type {EditShape, KeptUnit, UnitChange, UnitState} from './unitState';

/** How a unit is drawn, in the units of its content's layout. */
export interface UnitPose {
  readonly position: Vector2;
  readonly opacity: number;
  readonly scale: number;
  /**
   * The part `[start, end]` of the unit's characters drawn, as shares of its
   * length in reading order. A fractional end clips its character.
   */
  readonly reveal: readonly [number, number];
}

/**
 * `typed` lays out the text typed so far, as it stands; `posed` places the
 * target and poses each unit.
 */
export type EditLayout = 'typed' | 'posed';

/** A unit as a transition hook gets it, with how far each phase of its edit is. */
export interface EditUnit extends UnitState {
  readonly phases: PhaseProgress;
}

/**
 * Pure functions from a drawn pose and the progress of a phase to the next pose.
 *
 * @remarks `outgoing` must return the pose it gets at progress 0, `incoming` at progress 1, and `move` that pose plus `delta` at 0 and the pose itself at 1.
 */
export interface ContentTransitions<TChange, TUnit = EditUnit> {
  incoming(
    pose: UnitPose,
    progress: number,
    change: TChange,
    unit: TUnit,
  ): UnitPose;
  outgoing(
    pose: UnitPose,
    progress: number,
    change: TChange,
    unit: TUnit,
  ): UnitPose;
  move(pose: UnitPose, progress: number, delta: Vector2, unit: TUnit): UnitPose;
  /** How much of the snapshot a morphing unit still shows. */
  morph(progress: number, unit: TUnit): number;
  /** How a content that can lay out the text typed so far draws an edit of `shape`; `posed` when absent. */
  layout?(shape: EditShape): EditLayout;
  /** When each phase runs; every phase over the whole edit when absent. */
  readonly phases?: Phases;
  /** Whether a kept unit that would cross text or change line glides; it hides and shows when absent. */
  travels?(unit: KeptUnit): boolean;
}

export interface EntryBase<TChange, TUnit = EditUnit> {
  readonly progress: SimpleSignal<number>;
  readonly transitions: Partial<ContentTransitions<TChange, TUnit>>;
}

export interface IncomingEntry<TChange, TUnit = EditUnit> extends EntryBase<
  TChange,
  TUnit
> {
  readonly kind: 'incoming';
  readonly change: TChange;
}

export interface MovedEntry<
  TChange,
  TUnit = EditUnit,
  TDelta = Vector2,
> extends EntryBase<TChange, TUnit> {
  readonly kind: 'moved';
  readonly delta: TDelta;
}

export interface MorphEntry<
  TSnapshot,
  TChange,
  TUnit = EditUnit,
> extends EntryBase<TChange, TUnit> {
  readonly kind: 'morph';
  readonly from: TSnapshot;
}

/**
 * The phases of an edit: those its call gave, else those of the look. They
 * carry the easing unless the caller gave a timing.
 */
export function editPhases<TChange>(
  call: Partial<ContentTransitions<TChange>>,
  look: Partial<ContentTransitions<TChange>>,
  timing: TimingFunction | null,
): Phases {
  const phases = call.phases ?? look.phases ?? WholeEditPhases;
  return timing ? linearPhases(phases) : phases;
}

export function restPose(position: Vector2): UnitPose {
  return {position, opacity: 1, scale: 1, reveal: [0, 1]};
}

/** An entry that `entryPose` reads, whatever it keys. */
export type PoseEntry<TChange, TUnit = EditUnit> = EntryBase<TChange, TUnit> &
  (
    | {readonly kind: 'incoming' | 'outgoing'; readonly change: TChange}
    | {readonly kind: 'moved'; readonly delta: Vector2}
    | {readonly kind: 'morph'}
  );

/** Apply `entries` to `rest`, oldest first, each hook with the progress of its phase. */
export function entryPose<TChange, TUnit>(
  entries: readonly PoseEntry<TChange, TUnit>[],
  rest: UnitPose,
  transitions: ContentTransitions<TChange, TUnit>,
  unit: (entry: PoseEntry<TChange, TUnit>) => TUnit,
  phases: (
    entry: PoseEntry<TChange, TUnit>,
    unit: TUnit,
  ) => PhaseProgress = entry =>
    phaseProgress(
      entry.transitions.phases ?? transitions.phases ?? WholeEditPhases,
      entry.progress(),
      null,
    ),
): UnitPose {
  let pose = rest;
  for (const entry of entries) {
    if (entry.kind === 'morph') continue;
    const state = unit(entry);
    const at = phases(entry, state);
    switch (entry.kind) {
      case 'incoming':
        pose = (entry.transitions.incoming ?? transitions.incoming)(
          pose,
          at.in,
          entry.change,
          state,
        );
        break;
      case 'outgoing':
        pose = (entry.transitions.outgoing ?? transitions.outgoing)(
          pose,
          at.out,
          entry.change,
          state,
        );
        break;
      case 'moved':
        pose = (entry.transitions.move ?? transitions.move)(
          pose,
          at.move,
          entry.delta,
          state,
        );
        break;
    }
  }
  return pose;
}

type Transitions = ContentTransitions<unknown, EditUnit>;
type Span = readonly [number, number];

/** How far a unit's own sweep is when its phase is `done`: the unit takes `share` of the phase, widened to at least `minSweep` of it. */
function sweep(done: number, share: Span | null, minSweep: number): number {
  if (!share) return done;
  const start = share[0] * (1 - minSweep);
  const end = share[1] * (1 - minSweep) + minSweep;
  return clamp(0, 1, (done - start) / (end - start));
}

function intersect(a: Span, b: Span): Span {
  const start = Math.max(a[0], b[0]);
  return [start, Math.max(start, Math.min(a[1], b[1]))];
}

function glideBy(pose: UnitPose, delta: Vector2, left: number): UnitPose {
  return {...pose, position: pose.position.add(delta.scale(left))};
}

/** The share of the phase a unit's wipe takes at least, so a short word in a long edit still wipes rather than snaps. */
const WipeMinSweep = 0.08;

/** How a line-stable look hides a unit at its old place and shows it at its new one. */
interface LineLook {
  hide(pose: UnitPose, done: number, unit: EditUnit): UnitPose;
  show(pose: UnitPose, done: number, unit: EditUnit): UnitPose;
  /** The share of a phase each unit's own sweep takes, at least. */
  readonly minSweep: number;
  readonly phases: Phases;
}

/** Hide leaving units, glide kept ones, then show arriving ones; a kept unit the edit hides at its old place shows at its new one. */
function lineStable(look: LineLook): Transitions {
  const hide = (pose: UnitPose, done: number, unit: EditUnit) =>
    look.hide(pose, sweep(done, unit.lines?.exit ?? null, look.minSweep), unit);
  const show = (pose: UnitPose, done: number, unit: EditUnit) =>
    look.show(
      pose,
      sweep(done, unit.lines?.entry ?? null, look.minSweep),
      unit,
    );
  return {
    outgoing: (pose, done, _, unit) => hide(pose, done, unit),
    incoming: (pose, done, _, unit) => show(pose, done, unit),
    move: (pose, done, delta, unit) => {
      if (unit.role === 'arriving') return pose;
      if (unit.role === 'leaving') return glideBy(pose, delta, 1);
      if (unit.lines?.exit) {
        const {out, in: entry} = unit.phases;
        // A fade draws the unit equally at both places when out + in = 1.
        return out + entry < 1
          ? hide(glideBy(pose, delta, 1), out, unit)
          : show(pose, entry, unit);
      }
      // A move the edit did not plan comes from the layout changing under it,
      // so it is drawn where the arriving text is placed.
      if (unit.shape?.glides === false) return pose;
      return glideBy(pose, delta, 1 - done);
    },
    morph: done => 1 - done,
    layout: () => 'posed',
    phases: look.phases,
  };
}

const Fade = {
  hide: (pose: UnitPose, done: number) => ({
    ...pose,
    opacity: pose.opacity * (1 - done),
  }),
  show: (pose: UnitPose, done: number) => ({
    ...pose,
    opacity: pose.opacity * done,
  }),
};

/** Leaving text fades out, kept text glides along its line, then arriving text fades in. */
export const FadeTransitions: Transitions = lineStable({
  ...Fade,
  minSweep: 1,
  phases: DefaultEditPhases,
});

/** As {@link FadeTransitions}, with text wiped out and in, in reading order. */
export const WipeTransitions: Transitions = lineStable({
  minSweep: WipeMinSweep,
  phases: phaseSequence({
    out: {timing: easeInOutSine},
    in: {timing: easeInOutSine},
  }),
  hide: (pose, done) => ({...pose, reveal: intersect(pose.reveal, [done, 1])}),
  show: (pose, done) => ({...pose, reveal: intersect(pose.reveal, [0, done])}),
});

/** Every phase at the start of the edit, so it completes on the first frame after it. */
const SnapPhases = phaseWindows({
  out: {window: [0, 0]},
  move: {window: [0, 0]},
  in: {window: [0, 0]},
});

/** Everything takes its place at the start of the edit. */
export const SnapTransitions: Transitions = lineStable({
  ...Fade,
  minSweep: 1,
  phases: SnapPhases,
});

/** The last grapheme boundary of `text` at or before `offset`. */
export function graphemeStart(text: string, offset: number): number {
  if (offset <= 0 || offset >= text.length) {
    return clamp(0, text.length, offset);
  }
  let start = 0;
  for (const {index} of segment(text, 'grapheme')) {
    if (index > offset) break;
    start = index;
  }
  return start;
}

/** The first grapheme boundary of `text` at or after `offset`, so a typed reveal never splits a character. */
export function graphemeEnd(text: string, offset: number): number {
  if (offset <= 0 || offset >= text.length) {
    return clamp(0, text.length, offset);
  }
  const next = segment(text, 'grapheme').find(({index}) => index >= offset);
  return next?.index ?? text.length;
}

/** Where the front of a typed replacement is in its text, as `textLerp` sweeps it. */
function typedFront(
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
function typedSpan(unit: EditUnit, change: UnitChange, progress: number): Span {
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
  /** Where the front starts: the `start` of the text, or the `change`. */
  readonly from?: 'start' | 'change';
}

/** Erase and type over the whole edit; kept text takes its place on the first frame. */
const TypedPhases = phaseWindows({move: {window: [0, 0]}});

/**
 * Old text is erased and new text typed in reading order. A `Txt` wraps the
 * text typed so far and keeps the breaks of each line it has typed.
 */
export function typedTransitions({
  unit: step = 'character',
  from = 'start',
}: TypedOptions = {}): Transitions {
  const type = (pose: UnitPose, done: number, unit: EditUnit) => {
    if (!unit.change) return pose;
    const leaving = unit.role === 'leaving';
    const change =
      from === 'start'
        ? unit.change
        : {
            ...unit.change,
            lead: 0,
            removed: leaving ? unit.change.removed : 0,
            inserted: leaving ? 0 : unit.change.inserted,
          };
    const [start, end] = typedSpan(unit, change, done);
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
    outgoing: (pose, done, _, unit) => type(pose, done, unit),
    incoming: (pose, done, _, unit) => type(pose, done, unit),
    move: (pose, done, delta, unit) => {
      if (unit.role === 'arriving') return pose;
      if (unit.role === 'leaving') return glideBy(pose, delta, 1);
      const pulledBack =
        unit.before !== null &&
        unit.after !== null &&
        unit.after.from < unit.before.from;
      return glideBy(
        pose,
        delta,
        pulledBack && unit.phases.out < 1 ? 1 : 1 - done,
      );
    },
    morph: done => 1 - done,
    layout: () => 'typed',
    phases: from === 'start' ? TypedPhases : DefaultEditPhases,
  };
}

/** Old text is erased and new text typed, character by character; see {@link typedTransitions}. */
export const TypedTransitions: Transitions = typedTransitions();
