import type {UnitKey} from './units';
import {lastAtMost} from './units';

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
  /** Where the unit sits in the text its replacement removes or inserts, or `null` when it stays. */
  readonly change: UnitChange | null;
  /** The drawn lines of the unit, or `null` when the layout has no lines. */
  readonly lines: UnitLines | null;
  /** What the whole edit does, or `null` when no edit holds the unit. */
  readonly shape: EditShape | null;
}

/** Where a unit that an edit removes or inserts sits in its replacement. */
export interface UnitChange {
  /** The offset of the unit in the removed or inserted text. */
  readonly offset: number;
  readonly removed: number;
  readonly inserted: number;
  /** The characters of the source before the replacement. */
  readonly lead: number;
  /** The characters of the source after the replacement. */
  readonly trail: number;
}

/** The drawn line of a unit before and after an edit. */
export interface UnitLines {
  /** The line before the edit, or `null` when the unit arrives. */
  readonly before: number | null;
  /** The line after the edit, or `null` when the unit leaves. */
  readonly after: number | null;
  /** The unit's line holds the same staying units before and after the edit. */
  readonly kept: boolean;
  /** The unit moves along its line past text that stays or moves on that line. */
  readonly crosses: boolean;
  /** Its share `[start, end]` of the text that hides at its old place, in old reading order. */
  readonly exit: readonly [number, number] | null;
  /** Its share `[start, end]` of the text that shows at its new place, in new reading order. */
  readonly entry: readonly [number, number] | null;
}

/** Which kinds of change one edit holds. */
export interface EditShape {
  /** Some unit hides at its old place. */
  readonly exits: boolean;
  /** Some unit or the box moves. */
  readonly glides: boolean;
  /** Some unit shows at its new place. */
  readonly entries: boolean;
  /** Every replacement of the edit adds text at the end and removes none. */
  readonly appends: boolean;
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
  readonly change: UnitChange | null;
  readonly lines: UnitLines | null;
}

/** Where a unit is in one layout: its offset, its line, and where that line is drawn. */
export interface LinedPlace {
  readonly offset: number;
  readonly line: number;
  /** Equal in two layouts for lines drawn in one place. */
  readonly row: number;
}

/** A unit of an edit with its drawn lines, as {@link unitLines} reads it. */
export interface LinedUnit {
  readonly key: UnitKey;
  readonly role: UnitRole;
  readonly text: string;
  /** Its place before the edit, or `null` when it arrives. */
  readonly before: LinedPlace | null;
  /** Its place after the edit, or `null` when it leaves. */
  readonly after: LinedPlace | null;
}

/** A kept unit whose straight glide would cross other text or change line, as a look's `travels` gets it. */
export interface KeptUnit {
  readonly text: string;
  readonly role: 'staying' | 'moving';
  readonly before: SourceSpan;
  readonly after: SourceSpan;
  /** Its drawn line before and after the edit. */
  readonly lines: {readonly before: number; readonly after: number};
  /** It would glide along its line past text that stays or moves on that line. */
  readonly crosses: boolean;
}

/** Whether a kept unit that would cross text or change line travels rather than hide and show. */
export type TravelsOf = (unit: LinedUnit, crosses: boolean) => boolean;

/** The lines of each unit of one edit: kept lines, and the reading order of what hides and shows. */
export function unitLines(
  units: readonly LinedUnit[],
  travels: TravelsOf = () => false,
): Map<UnitKey, UnitLines> {
  const group = (side: 'before' | 'after') => {
    const lines = new Map<number, LinedUnit[]>();
    for (const unit of units) {
      const place = unit[side];
      if (!place) continue;
      const line = lines.get(place.row);
      if (line) line.push(unit);
      else lines.set(place.row, [unit]);
    }
    return lines;
  };
  const oldLines = group('before');
  const newLines = group('after');
  const kept = (unit: LinedUnit) => {
    if (!unit.before || !unit.after) return false;
    const was = oldLines.get(unit.before.row) ?? [];
    const is = newLines.get(unit.after.row) ?? [];
    return (
      was.length === is.length &&
      was.every((one, i) => one === is[i] && one.role === 'staying')
    );
  };
  const keptUnits = new Set(units.filter(kept));
  const crossing = new Set(units.filter(unit => crosses(unit, units)));
  const jumping = new Set(
    units.filter(unit => {
      const crossed = crossing.has(unit);
      return (
        (crossed ||
          (!keptUnits.has(unit) &&
            unit.before !== null &&
            unit.after !== null &&
            unit.before.row !== unit.after.row)) &&
        !travels(unit, crossed)
      );
    }),
  );
  const exits = readingShares(
    units.filter(unit => unit.role === 'leaving' || jumping.has(unit)),
    'before',
  );
  const entries = readingShares(
    units.filter(unit => unit.role === 'arriving' || jumping.has(unit)),
    'after',
  );
  const lines = new Map<UnitKey, UnitLines>();
  for (const unit of units) {
    lines.set(unit.key, {
      before: unit.before?.line ?? null,
      after: unit.after?.line ?? null,
      kept: keptUnits.has(unit),
      crosses: crossing.has(unit),
      exit: exits.get(unit) ?? null,
      entry: entries.get(unit) ?? null,
    });
  }
  return lines;
}

/** `unit` at the places `first` and `last` its edit group gives it, each missing end at the other. */
export function groupedUnit(
  unit: LinedUnit,
  first: LinedPlace | null,
  last: LinedPlace | null,
): LinedUnit {
  const from = unit.before && first;
  const to = unit.after && last;
  return {
    ...unit,
    before: from ?? (unit.before && to),
    after: to ?? (unit.after && from),
  };
}

/** Whether `unit` moves along its row past a unit that stays or moves on that row. */
function crosses(unit: LinedUnit, units: readonly LinedUnit[]): boolean {
  const {before, after} = unit;
  if (unit.role !== 'moving' || !before || !after || before.row !== after.row) {
    return false;
  }
  return units.some(
    other =>
      other !== unit &&
      other.role !== 'leaving' &&
      other.role !== 'arriving' &&
      other.before?.row === before.row &&
      other.after?.row === after.row &&
      other.before.offset < before.offset !== other.after.offset < after.offset,
  );
}

/** Each unit's share of the characters of `units`, in reading order on `side`. */
function readingShares(
  units: LinedUnit[],
  side: 'before' | 'after',
): Map<LinedUnit, [number, number]> {
  units.sort((a, b) => (a[side]?.offset ?? 0) - (b[side]?.offset ?? 0));
  const total = units.reduce((sum, unit) => sum + unit.text.length, 0) || 1;
  const shares = new Map<LinedUnit, [number, number]>();
  let at = 0;
  for (const unit of units) {
    shares.set(unit, [at / total, (at + unit.text.length) / total]);
    at += unit.text.length;
  }
  return shares;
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
  const row = lastAtMost(starts.length, i => starts[i], offset);
  return [row, offset - starts[row]];
}

/** The span `[from, to)` of a text whose lines start at `starts`. */
export function sourceSpan(
  starts: readonly number[],
  from: number,
  to: number,
): SourceSpan {
  return {from, to, start: pointAt(starts, from), end: pointAt(starts, to)};
}
