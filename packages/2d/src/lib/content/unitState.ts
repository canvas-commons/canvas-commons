import type {MotionEntry} from '@canvas-commons/core';
import type {UnitKey} from './units';

/** What the edit does to a unit: `moving` carries it to a new place out of order. */
export type UnitRole = 'staying' | 'moving' | 'arriving' | 'leaving';

/** A part of a content's source, with the line and column of each end. */
export interface SourceSpan {
  readonly from: number;
  readonly to: number;
  readonly start: [number, number];
  readonly end: [number, number];
}

/** What an edit in flight does to one unit of a content. */
export interface UnitTrail {
  readonly role: UnitRole;
  /** Where the unit was in the source of the edit, or `null` when it arrives. */
  readonly before: SourceSpan | null;
  /** Where the unit is in the target of the edit, or `null` when it leaves. */
  readonly after: SourceSpan | null;
  /** The progress of the edit, or 1 when no edit holds the unit. */
  readonly progress: number;
}

/** One unit of a content, as an edit in flight sees it. */
export interface UnitState extends UnitTrail {
  /** Where the unit is now: `after`, or `before` when it leaves; `null` only for the whole content's box. */
  readonly span: SourceSpan | null;
  /** The line `span` starts on. */
  readonly line: number | null;
}

/** A unit as a draw hook gets it: it always has a place in the drawn code. */
export interface DrawnUnit extends UnitState {
  readonly span: SourceSpan;
  readonly line: number;
}

/** The unit with `span` and `line` derived from where it goes or where it left. */
export function unitState(state: UnitTrail): UnitState {
  const span = state.after ?? state.before;
  return {...state, span, line: span ? span.start[0] : null};
}

/** The unit as drawn, placed at `at` when no edit gives it a span. */
export function drawnUnit(state: UnitTrail, at: SourceSpan): DrawnUnit {
  const span = state.after ?? state.before ?? at;
  return {...state, span, line: span.start[0]};
}

/** Where one edit takes one unit. */
export interface UnitTrip {
  readonly role: UnitRole;
  readonly before: SourceSpan | null;
  readonly after: SourceSpan | null;
}

/** The trips of every unit one edit holds. */
export interface EditTrips extends MotionEntry {
  readonly trips: ReadonlyMap<UnitKey, UnitTrip>;
}

/** The offset each line of `text` starts at. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1);
  }
  return starts;
}

function pointAt(starts: readonly number[], offset: number): [number, number] {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return [low, offset - starts[low]];
}

/** The span `[from, to)` of a text whose lines start at `starts`. */
export function sourceSpan(
  starts: readonly number[],
  from: number,
  to: number,
): SourceSpan {
  return {from, to, start: pointAt(starts, from), end: pointAt(starts, to)};
}
