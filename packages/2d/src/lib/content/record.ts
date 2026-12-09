import {
  HeldMotion,
  MotionEntry,
  SimpleSignal,
  ThreadGenerator,
  TimingFunction,
  createComputed,
  createMotionStack,
  linear,
  runMotion,
} from '@canvas-commons/core';
import {EditFacts, editFacts} from './editFacts';
import {Move, replacementStarts} from './moves';
import {ContentTransitions} from './transitions';
import {
  ContentPieces,
  ContentUnit,
  Replacement,
  UnitKey,
  joinText,
  rekey,
  unitAt,
  unitStarts,
} from './units';
import type {UnitChange, UnitRole} from './unitState';

/** The target pieces of an edit, which old ranges they replace, and which of those move. */
export interface ContentChange<TPiece> {
  readonly next: readonly TPiece[];
  readonly replacements: readonly Replacement[];
  readonly moves?: readonly Move[];
}

/** A running edit: the source ranges that leave, the target ranges that arrive, the text that moves, and its progress from 0 to 1. */
export type ContentEdit<TRange> = ThreadGenerator & {
  progress(): number;
  readonly leaving: TRange[];
  readonly arriving: TRange[];
  readonly moving: {readonly before: TRange; readonly after: TRange}[];
};

/** The range that `text.slice(from, to)` covers, in the coordinates of a content type. */
export type RangeOf<TRange> = (
  text: string,
  from: number,
  to: number,
) => TRange;

/** The transitions an edit call gives, or how to find them from the units the edit starts from. */
export type CallTransitions<TPiece, TChange> =
  | Partial<ContentTransitions<TChange>>
  | ((
      units: readonly ContentUnit<TPiece>[],
    ) => Partial<ContentTransitions<TChange>>);

/** What an edit waits for before it starts, and what it calls when it starts. */
export interface EditHooks {
  readonly prepare?: () => ThreadGenerator;
  readonly started?: (progress: SimpleSignal<number>) => void;
}

/** The progress of an edit, the transitions its call gave, and the timing its caller gave. */
export interface EditMotion<TChange> {
  readonly progress: SimpleSignal<number>;
  readonly transitions: Partial<ContentTransitions<TChange>>;
  readonly timing: TimingFunction | null;
}

/** `within` characters into the unit `key` of a content; `null` is the start of a content with no units. */
export type UnitPlace = {readonly key: UnitKey; readonly within: number} | null;

/** What one edit does to one unit, in places of its own content. */
export interface UnitRecord {
  readonly role: UnitRole;
  /** Where its text was before the edit; for an arriving unit, where its replacement was. */
  readonly from: UnitPlace;
  readonly length: number;
  /** The replacement that removed or inserted it, or `null` when the edit keeps it. */
  readonly replacement: number | null;
  readonly change: UnitChange | null;
}

/** The text one replacement removes and inserts, and where it is before and after the edit. */
export interface ReplacementRecord {
  readonly removed: string;
  readonly inserted: string;
  readonly from: UnitPlace;
  readonly at: UnitPlace;
  /** Where the inserted text ends after the edit. */
  readonly end: UnitPlace;
}

/** An edit in flight as data: the units it goes from and to, and what it does to each. */
export interface EditRecord<TPiece, TChange> extends MotionEntry {
  /** Where it started among every edit recorded; an edit that starts later has a greater one. */
  readonly order: number;
  /** The order of the first edit of its content that started with it; edits that start together find their lines together. */
  readonly start: number;
  readonly source: readonly ContentUnit<TPiece>[];
  readonly target: readonly ContentUnit<TPiece>[];
  /** Each unit of the target, and each part of the source it removes. */
  readonly units: ReadonlyMap<UnitKey, UnitRecord>;
  readonly replacements: readonly ReplacementRecord[];
  /** The transitions the edit call gave. */
  readonly call: Partial<ContentTransitions<TChange>>;
  /** The timing the caller gave, which replaces the easing of the phases; `null` when it gave none. */
  readonly timing: TimingFunction | null;
  /** Every replacement adds text at the end and removes none. */
  readonly appends: boolean;
}

/** A content as its host reads it: its units, and its edits in flight, oldest first. */
export interface EmbeddedContent<TPiece, TChange> {
  readonly units: readonly ContentUnit<TPiece>[];
  readonly edits: readonly EditRecord<TPiece, TChange>[];
  readonly facts: EditFacts;
}

function placeIn<TPiece>(
  units: readonly ContentUnit<TPiece>[],
  starts: readonly number[],
  offset: number,
): UnitPlace {
  if (units.length === 0) return null;
  const index = unitAt(starts, offset);
  return {key: units[index].key, within: offset - starts[index]};
}

let Recorded = 0;

/** Key `change.next` from `old`, and the record of the edit that `motion` runs. */
export function recordEdit<TPiece, TChange>(
  pieces: ContentPieces<TPiece>,
  old: readonly ContentUnit<TPiece>[],
  {next, replacements, moves}: ContentChange<TPiece>,
  motion: EditMotion<TChange>,
): EditRecord<TPiece, TChange> {
  const rekeyed = rekey(pieces, old, next, replacements, moves);
  const target = rekeyed.units;
  const oldText = joinText(pieces, old);
  const newText = joinText(pieces, target);
  const oldStarts = unitStarts(pieces, old);
  const newStarts = unitStarts(pieces, target);
  const changeOf = (index: number, offset: number): UnitChange => {
    const {from, to, length} = replacements[index];
    return {
      offset,
      removed: to - from,
      inserted: length,
      lead: from,
      trail: oldText.length - to,
    };
  };
  const units = new Map<UnitKey, UnitRecord>();
  for (const part of rekeyed.removed) {
    const {from} = replacements[part.replacement];
    units.set(part.key, {
      role: 'leaving',
      from: placeIn(old, oldStarts, part.from),
      length: part.to - part.from,
      replacement: part.replacement,
      change: changeOf(part.replacement, part.from - from),
    });
  }
  target.forEach(({key}, i) => {
    const origin = rekeyed.origins.get(key);
    if (!origin) return;
    const {inserted} = origin;
    units.set(key, {
      role:
        inserted !== null ? 'arriving' : origin.moved ? 'moving' : 'staying',
      from: placeIn(old, oldStarts, origin.offset),
      length: newStarts[i + 1] - newStarts[i],
      replacement: inserted,
      change:
        inserted === null
          ? null
          : changeOf(inserted, newStarts[i] - rekeyed.starts[inserted]),
    });
  });
  const order = Recorded++;
  return {
    progress: motion.progress,
    order,
    start: order,
    source: old,
    target,
    units,
    replacements: replacements.map(({from, to, length}, i) => ({
      removed: oldText.slice(from, to),
      inserted: newText.slice(rekeyed.starts[i], rekeyed.starts[i] + length),
      from: placeIn(old, oldStarts, from),
      at: placeIn(target, newStarts, rekeyed.starts[i]),
      end: placeIn(target, newStarts, rekeyed.starts[i] + length),
    })),
    call: motion.transitions,
    timing: motion.timing,
    appends:
      replacements.length > 0 &&
      replacements.every(
        ({from, to}) => from === oldText.length && to === from,
      ),
  };
}

/** The edits in flight of one content, as data its hosts derive their motion from. */
export class ContentEdits<TPiece, TChange> {
  private readonly stack = createMotionStack<
    'edits',
    EditRecord<TPiece, TChange>
  >();

  public readonly facts = createComputed(() => editFacts(this.inFlight()));

  public constructor(public readonly pieces: ContentPieces<TPiece>) {}

  /** Plan one edit now and run it from the units it finds when it starts. */
  public animate<TRange>(
    read: () => readonly ContentUnit<TPiece>[],
    write: (next: readonly TPiece[]) => void,
    record: (units: readonly ContentUnit<TPiece>[]) => void,
    plan: (units: readonly ContentUnit<TPiece>[]) => ContentChange<TPiece>,
    range: RangeOf<TRange>,
    duration: number,
    transitions: CallTransitions<TPiece, TChange> = {},
    {started, prepare}: EditHooks = {},
  ): ContentEdit<TRange> {
    const {pieces} = this;
    const leaving: TRange[] = [];
    const arriving: TRange[] = [];
    const moving: {before: TRange; after: TRange}[] = [];
    const planned = (units: readonly ContentUnit<TPiece>[]) => {
      const change = plan(units);
      const oldText = joinText(pieces, units);
      const newText = change.next.map(piece => pieces.text(piece)).join('');
      const moves = change.moves ?? [];
      const starts = replacementStarts(change.replacements);
      leaving.length = 0;
      arriving.length = 0;
      moving.length = 0;
      for (const {from, to, at} of moves) {
        moving.push({
          before: range(oldText, from, to),
          after: range(newText, at, at + to - from),
        });
      }
      change.replacements.forEach(({from, to, length}, i) => {
        for (const [start, end] of without(
          from,
          to,
          moves.map(move => [move.from, move.to]),
        )) {
          leaving.push(range(oldText, start, end));
        }
        for (const [start, end] of without(
          starts[i],
          starts[i] + length,
          moves.map(move => [move.at, move.at + move.to - move.from]),
        )) {
          arriving.push(range(newText, start, end));
        }
      });
      return change;
    };
    planned(read());
    return Object.assign(
      runMotion(
        {
          prepare,
          start: progress => {
            started?.(progress);
            const units = read();
            const edit = planned(units);
            const keyed = this.apply(units, edit, {
              progress,
              transitions:
                typeof transitions === 'function'
                  ? transitions(units)
                  : transitions,
              timing: null,
            });
            write(edit.next);
            record(keyed);
          },
          release: progress => this.release(progress),
        },
        duration,
        linear,
      ),
      {leaving, arriving, moving},
    );
  }

  /** The motion of a content whose target is written before it is planned. */
  public held<TValue>(
    read: () => readonly ContentUnit<TPiece>[],
    record: (units: readonly ContentUnit<TPiece>[]) => void,
    change: (units: readonly ContentUnit<TPiece>[]) => ContentChange<TPiece>,
    prepare?: () => ThreadGenerator,
  ): HeldMotion<readonly ContentUnit<TPiece>[], TValue> {
    return {
      prepare,
      capture: read,
      defaultTiming: linear,
      plan: (units, progress, _, timing) =>
        record(
          this.apply(units, change(units), {
            progress,
            transitions: {},
            timing: timing ?? null,
          }),
        ),
      release: progress => this.release(progress),
      releaseAll: () => this.releaseAll(),
    };
  }

  public inFlight(): readonly EditRecord<TPiece, TChange>[] {
    return this.stack.entries('edits');
  }

  public apply(
    old: readonly ContentUnit<TPiece>[],
    change: ContentChange<TPiece>,
    motion?: EditMotion<TChange>,
  ): readonly ContentUnit<TPiece>[] {
    if (!motion) {
      return rekey(
        this.pieces,
        old,
        change.next,
        change.replacements,
        change.moves,
      ).units;
    }
    const record = recordEdit(this.pieces, old, change, motion);
    const edits = this.inFlight();
    const newest = edits[edits.length - 1];
    this.stack.push(
      'edits',
      newest?.target === old && newest.progress() === 0
        ? {...record, start: newest.start}
        : record,
    );
    return record.target;
  }

  /** Join adjacent units while no edit is in flight, or answer `units` when nothing joins. */
  public settle(
    units: readonly ContentUnit<TPiece>[],
  ): readonly ContentUnit<TPiece>[] {
    if (this.inFlight().length > 0) return units;
    const settled: ContentUnit<TPiece>[] = [];
    for (const unit of units) {
      const last = settled[settled.length - 1];
      const piece = last ? this.pieces.join(last.piece, unit.piece) : null;
      if (last && piece !== null) {
        settled[settled.length - 1] = {key: last.key, piece};
      } else {
        settled.push(unit);
      }
    }
    return settled.length === units.length ? units : settled;
  }

  public release(progress: SimpleSignal<number>) {
    this.stack.release(progress);
  }

  public releaseAll() {
    this.stack.releaseAll();
  }

  public dispose() {
    this.facts.context.dispose();
    this.stack.dispose();
  }
}

/** The parts of `[from, to)` outside every one of `holes`. */
function without(
  from: number,
  to: number,
  holes: readonly (readonly [number, number])[],
): [number, number][] {
  const parts: [number, number][] = [];
  let start = from;
  for (const [holeFrom, holeTo] of [...holes].sort((a, b) => a[0] - b[0])) {
    if (holeTo <= start || holeFrom >= to) continue;
    if (holeFrom > start) parts.push([start, holeFrom]);
    start = Math.max(start, holeTo);
  }
  if (start < to) parts.push([start, to]);
  return parts;
}
