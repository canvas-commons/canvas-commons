import {
  ContentUnit,
  EditRecord,
  LinedPlace,
  LinedUnit,
  SourceSpan,
  UnitChange,
  UnitKey,
  UnitPlace,
  UnitRole,
  joinText,
  lineFacts,
  lineStarts,
  sourceSpan,
  unitStarts,
} from '../content';
import {TxtChange, TxtPiece, TxtPieces, TxtTransitions} from './txtContent';
import type {TxtLayout} from './TxtLayout';

export type TxtUnits = readonly ContentUnit<TxtPiece>[];
export type TxtEdit = EditRecord<TxtPiece, TxtChange>;

/** The units of one endpoint of an edit, with the line and row of each offset, and the layout that draws them, if any. */
export interface Endpoint {
  readonly units: TxtUnits;
  readonly starts: ReadonlyMap<UnitKey, number>;
  readonly lines: readonly number[];
  readonly lined: (offset: number) => LinedPlace;
  readonly layout: TxtLayout | null;
}

/** A unit of one edit, in offsets of its endpoints. */
export interface Part {
  readonly key: UnitKey;
  /** The edit records it. */
  readonly owned: boolean;
  readonly role: UnitRole;
  /** Its offset before the edit; for an arriving unit, where its replacement was. */
  readonly from: number | null;
  readonly to: number | null;
  readonly text: string;
  readonly change: UnitChange | null;
  readonly replacement: number | null;
}

export type Spans = {before: SourceSpan | null; after: SourceSpan | null};

/** The units each edit goes from, oldest first, then the units the last one goes to. */
export function editEndpoints(edits: readonly TxtEdit[]): TxtUnits[] {
  return edits.length === 0
    ? []
    : [...edits.map(({source}) => source), edits[edits.length - 1].target];
}

/** `units` with each offset on the line and row `lined` gives. */
export function endpoint(
  units: TxtUnits,
  lined: (offset: number, lines: readonly number[]) => LinedPlace,
  layout: TxtLayout | null = null,
): Endpoint {
  const starts = unitStarts(TxtPieces, units);
  const lines = lineStarts(joinText(TxtPieces, units));
  return {
    units,
    starts: new Map(units.map(({key}, i) => [key, starts[i]])),
    lines,
    lined: offset => lined(offset, lines),
    layout,
  };
}

/** `units` where `layout` draws them. */
export function laidOut(units: TxtUnits, layout: TxtLayout): Endpoint {
  return endpoint(
    units,
    offset => ({
      offset,
      line: layout.lineAt(offset),
      row: layout.rowAt(offset),
    }),
    layout,
  );
}

/** Each hard line of the text is one line. */
export function hardLine(offset: number, lines: readonly number[]): LinedPlace {
  const [line] = sourceSpan(lines, offset, offset).start;
  return {offset, line, row: line};
}

/** The records place every unit on one line: no move and no change of line from geometry. */
export function oneLine(offset: number): LinedPlace {
  return {offset, line: 0, row: 0};
}

export function offsetIn({starts}: Endpoint, place: UnitPlace): number | null {
  if (place === null) return 0;
  const start = starts.get(place.key);
  return start === undefined ? null : start + place.within;
}

export function spanIn(
  side: Endpoint,
  offset: number | null,
  length: number,
): SourceSpan | null {
  return offset === null
    ? null
    : sourceSpan(side.lines, offset, offset + length);
}

/** The units of `edit` from `before` to `after`: each unit of `after`, then each part it removes. */
function partsOf(edit: TxtEdit, before: Endpoint, after: Endpoint): Part[] {
  const parts: Part[] = after.units.map(({key, piece: {text}}) => {
    const record = edit.units.get(key);
    const base = {key, to: after.starts.get(key) ?? null, text};
    return record
      ? {
          ...base,
          owned: true,
          role: record.role,
          from: offsetIn(before, record.from),
          change: record.change,
          replacement: record.replacement,
        }
      : {
          ...base,
          owned: false,
          role: 'staying',
          from: before.starts.get(key) ?? null,
          change: null,
          replacement: null,
        };
  });
  for (const [key, record] of edit.units) {
    if (record.role !== 'leaving' || record.replacement === null) continue;
    const replacement = edit.replacements[record.replacement];
    const from = offsetIn(before, record.from);
    if (
      from === null ||
      offsetIn(before, replacement.from) === null ||
      offsetIn(after, replacement.at) === null
    ) {
      continue;
    }
    parts.push({
      key,
      owned: true,
      role: 'leaving',
      from,
      to: null,
      text: joinText(TxtPieces, before.units).slice(from, from + record.length),
      change: record.change,
      replacement: record.replacement,
    });
  }
  return parts;
}

/** The parts of `edit` with their lines: an exit and an entry where a unit changes line, as the look allows. */
export function measure(
  edit: TxtEdit,
  before: Endpoint,
  after: Endpoint,
  look: TxtTransitions,
) {
  const parts = partsOf(edit, before, after);
  const kept = (part: Part) => (part.role === 'arriving' ? null : part.from);
  const spans = parts.map(part => ({
    before: spanIn(before, kept(part), part.text.length),
    after: spanIn(after, part.to, part.text.length),
  }));
  const lined: LinedUnit[] = parts.map((part, key) => {
    const from = kept(part);
    return {
      key,
      role: part.role,
      text: part.text,
      before: from === null ? null : before.lined(from),
      after: part.to === null ? null : after.lined(part.to),
    };
  });
  return {parts, spans, lined, ...lineFacts(edit, look, lined, spans)};
}
