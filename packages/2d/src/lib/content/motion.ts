import {
  SimpleSignal,
  ThreadGenerator,
  TimingFunction,
  Vector2,
  createMotionStack,
  createSignal,
} from '@canvas-commons/core';
import {Move, replacementStarts} from './moves';
import {
  ContentBoxKey,
  ContentPieces,
  ContentUnit,
  Replacement,
  UnitKey,
  joinText,
  rekey,
  unitAt,
  unitStarts,
} from './units';
import {
  EditShape,
  EditTrips,
  LinedPlace,
  LinedUnit,
  SourceSpan,
  UnitChange,
  UnitLines,
  UnitRole,
  UnitState,
  UnitTrail,
  UnitTrip,
  lineStarts,
  sourceSpan,
  unitLines,
  unitState,
} from './unitState';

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
 * Pure functions from a drawn pose and the progress of an edit to the next
 * pose. Each one must return the pose it gets at progress 0, plus `delta`
 * for `move`, so an edit starts where the content is drawn. `unit` is what
 * the same edit does to the unit.
 */
/**
 * `typed` lays out the text typed so far, as it stands; `posed` places the
 * target and poses each unit.
 */
export type EditLayout = 'typed' | 'posed';

export interface ContentTransitions<TChange, TUnit = UnitState> {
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
}

export interface EntryBase<TChange, TUnit = UnitState> {
  readonly progress: SimpleSignal<number>;
  readonly transitions: Partial<ContentTransitions<TChange, TUnit>>;
}

export interface IncomingEntry<TChange, TUnit = UnitState> extends EntryBase<
  TChange,
  TUnit
> {
  readonly kind: 'incoming';
  readonly change: TChange;
}

export interface OutgoingEntry<TSnapshot, TChange> extends EntryBase<TChange> {
  readonly kind: 'outgoing';
  readonly change: TChange;
  readonly snapshot: TSnapshot;
  /** The source offset the unit left from. */
  readonly anchor: number;
  /** Where the unit sits from the caret at `anchor`. */
  readonly relative: Vector2;
}

export interface MovedEntry<
  TChange,
  TUnit = UnitState,
  TDelta = Vector2,
> extends EntryBase<TChange, TUnit> {
  readonly kind: 'moved';
  readonly delta: TDelta;
}

export interface MorphEntry<
  TSnapshot,
  TChange,
  TUnit = UnitState,
> extends EntryBase<TChange, TUnit> {
  readonly kind: 'morph';
  readonly from: TSnapshot;
}

/** The layout of some units of a content, as one frame draws them. */
export type LayoutOf<TPiece> = (
  units: readonly ContentUnit<TPiece>[],
) => ContentLayout;

/** How far an edit carries a unit, for its characters from `within` on, measured in the layouts of `layoutOf`. */
export type GlideDelta<TPiece> = (
  layoutOf: LayoutOf<TPiece>,
  within: number,
) => Vector2;

export type ContentEntry<TSnapshot, TChange, TPiece = never> =
  | IncomingEntry<TChange>
  | OutgoingEntry<TSnapshot, TChange>
  | MovedEntry<TChange, UnitState, GlideDelta<TPiece>>
  | MorphEntry<TSnapshot, TChange>;

/** An edit in flight: where it takes each unit, and the units it goes from and to. */
export interface ContentEditState<TPiece, TChange> extends EditTrips {
  readonly source: readonly ContentUnit<TPiece>[];
  readonly target: readonly ContentUnit<TPiece>[];
  /** The ranges of the source it replaces, and where each replacement starts in the target. */
  readonly replacements: readonly Replacement[];
  readonly starts: readonly number[];
  readonly transitions: Partial<ContentTransitions<TChange>>;
  /** Each unit with its offsets in the source and target, and its lines when the edit started. */
  readonly lined: readonly LinedUnit[];
  /** The source of the first edit that started with this one; edits that start together find their lines together. */
  readonly start: readonly ContentUnit<TPiece>[];
}

/** Rest positions of a laid out content. */
export interface ContentLayout {
  position(key: UnitKey): Vector2 | undefined;
  caret(offset: number): Vector2;
  readonly size: Vector2;
  /** Keyed points that are not units and glide with an edit. */
  pivots?(): ReadonlyMap<UnitKey, Vector2>;
  /** The index of the drawn line that holds `offset`. */
  lineAt?(offset: number): number;
  /** Where the line that holds `offset` is drawn, equal in two layouts for lines drawn in one place; {@link lineAt} when absent. */
  rowAt?(offset: number): number;
}

/** A unit whose text an edit kept, with its offsets before and after. */
export interface Survivor {
  readonly key: UnitKey;
  readonly before: number;
  readonly after: number;
  readonly length: number;
}

export interface ContentAdapter<
  TPiece,
  TSnapshot,
  TChange,
> extends ContentPieces<TPiece> {
  layout(units: readonly ContentUnit<TPiece>[]): ContentLayout;
  /**
   * When an edit measures its moves: `'frame'` reads {@link layout} of the
   * frame drawn now, so a unit follows a box that changes during the edit;
   * `'start'` reads where each unit is drawn when the edit starts.
   */
  readonly measures: 'frame' | 'start';
  change(removed: string, inserted: string): TChange;
  /** How parts of `source` look, for units that leave it. */
  snapshots(
    source: readonly ContentUnit<TPiece>[],
  ): (from: number, to: number, at: Vector2) => TSnapshot;
  /** The survivors that look different after the edit, with how they looked. */
  morphs(
    before: string,
    after: string,
    survivors: readonly Survivor[],
  ): Iterable<[UnitKey, TSnapshot]>;
}

/** The target pieces of an edit, which old ranges they replace, and which of those move. */
export interface ContentChange<TPiece> {
  readonly next: readonly TPiece[];
  readonly replacements: readonly Replacement[];
  readonly moves?: readonly Move[];
}

/**
 * A running edit. Its data is known before the first frame: `leaving` holds
 * the ranges of the source text the edit removes or replaces, `arriving` the
 * ranges of the target text it inserts or replaces, `moving` the text it
 * carries from one place to another, and `progress` goes from 0 to 1 as the
 * edit plays.
 */
export type ContentEdit<TRange> = ThreadGenerator & {
  readonly progress: SimpleSignal<number>;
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

export interface EditMotion<TChange> {
  readonly progress: SimpleSignal<number>;
  readonly transitions: Partial<ContentTransitions<TChange>>;
}

export function restPose(position: Vector2): UnitPose {
  return {position, opacity: 1, scale: 1, reveal: [0, 1]};
}

/** An entry that `entryPose` reads, whatever it keys. */
export type PoseEntry<TChange, TUnit = UnitState> = EntryBase<TChange, TUnit> &
  (
    | {readonly kind: 'incoming' | 'outgoing'; readonly change: TChange}
    | {readonly kind: 'moved'; readonly delta: Vector2}
    | {readonly kind: 'morph'}
  );

/** Apply `entries` to `rest`, oldest first. */
export function entryPose<TChange, TUnit>(
  entries: readonly PoseEntry<TChange, TUnit>[],
  rest: UnitPose,
  transitions: ContentTransitions<TChange, TUnit>,
  unit: (entry: PoseEntry<TChange, TUnit>) => TUnit,
): UnitPose {
  let pose = rest;
  for (const entry of entries) {
    switch (entry.kind) {
      case 'incoming':
        pose = (entry.transitions.incoming ?? transitions.incoming)(
          pose,
          entry.progress(),
          entry.change,
          unit(entry),
        );
        break;
      case 'outgoing':
        pose = (entry.transitions.outgoing ?? transitions.outgoing)(
          pose,
          entry.progress(),
          entry.change,
          unit(entry),
        );
        break;
      case 'moved':
        pose = (entry.transitions.move ?? transitions.move)(
          pose,
          entry.progress(),
          entry.delta,
          unit(entry),
        );
        break;
    }
  }
  return pose;
}

const EntryRoles: Record<PoseEntry<unknown>['kind'], UnitRole> = {
  incoming: 'arriving',
  outgoing: 'leaving',
  moved: 'staying',
  morph: 'staying',
};

/**
 * The motion of a content whose value always holds its target. Each edit adds
 * entries owned by its own progress signal and releases them by it.
 */
export class ContentMotion<TPiece, TSnapshot, TChange> {
  public readonly entries = createMotionStack<
    UnitKey,
    ContentEntry<TSnapshot, TChange, TPiece>
  >();
  /** Where each edit in flight takes its units, oldest first. */
  public readonly edits = createMotionStack<
    'edits',
    ContentEditState<TPiece, TChange>
  >();

  private readonly lineCache = new WeakMap<
    ContentEditState<TPiece, TChange>,
    {
      before: ContentLayout;
      after: ContentLayout;
      lines: ReadonlyMap<UnitKey, UnitLines>;
    }
  >();

  /** The target of the newest edit that started from each `start`. */
  private readonly reached = new WeakMap<
    readonly ContentUnit<TPiece>[],
    readonly ContentUnit<TPiece>[]
  >();

  public constructor(
    private readonly adapter: ContentAdapter<TPiece, TSnapshot, TChange>,
    private readonly transitions: () => ContentTransitions<TChange>,
  ) {}

  private readonly drawnLayoutOf: LayoutOf<TPiece> = units =>
    this.adapter.layout(units);

  /**
   * Apply the entries of `key` to `rest`, oldest first, with moves measured
   * in the layouts of `layoutOf` for the characters of the unit from `within`.
   */
  public pose(
    key: UnitKey,
    rest: UnitPose,
    transitions: ContentTransitions<TChange>,
    layoutOf: LayoutOf<TPiece> = this.drawnLayoutOf,
    within = 0,
  ): UnitPose {
    return entryPose(
      this.entries
        .entries(key)
        .map(entry =>
          entry.kind === 'moved'
            ? {...entry, delta: entry.delta(layoutOf, within)}
            : entry,
        ),
      rest,
      transitions,
      entry => this.unitIn(key, entry, layoutOf),
    );
  }

  /** The unit as the newest edit in flight that holds it sees it, now at `span`; `null` when no edit holds it. */
  public unit(key: UnitKey, span: SourceSpan | null): UnitTrail | null {
    const edits = this.edits.entries('edits');
    for (let i = edits.length - 1; i >= 0; i--) {
      const trip = edits[i].trips.get(key);
      if (trip) {
        return {
          ...trip,
          after: trip.role === 'leaving' ? null : (span ?? trip.after),
          progress: edits[i].progress(),
          shape: edits[i].shape,
        };
      }
    }
    return null;
  }

  /** The unit as the edit that owns `entry` sees it, on the lines of `layoutOf`. */
  private unitIn(
    key: UnitKey,
    entry: Pick<PoseEntry<TChange>, 'kind' | 'progress'>,
    layoutOf: LayoutOf<TPiece>,
  ): UnitState {
    const progress = entry.progress();
    const edit = this.edits
      .entries('edits')
      .find(edit => edit.progress === entry.progress);
    const trip = edit?.trips.get(key);
    const shape = edit?.shape ?? null;
    return unitState(
      edit && trip
        ? {
            progress,
            ...trip,
            lines: this.linesIn(edit, layoutOf)?.get(key) ?? trip.lines,
            shape,
          }
        : {
            progress,
            role: EntryRoles[entry.kind],
            before: null,
            after: null,
            change: null,
            lines: null,
            shape,
          },
    );
  }

  /** The snapshots a unit blends from, newest first, with their weights. */
  public morphs(
    key: UnitKey,
    transitions: ContentTransitions<TChange>,
  ): {from: TSnapshot; weight: number}[] {
    const morphs: {from: TSnapshot; weight: number}[] = [];
    const entries = this.entries.get(key) ?? [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.kind === 'morph') {
        morphs.push({
          from: entry.from,
          weight: (entry.transitions.morph ?? transitions.morph)(
            entry.progress(),
            this.unitIn(key, entry, this.drawnLayoutOf),
          ),
        });
      }
    }
    return morphs;
  }

  /** The lines of the units of `edit`, from the start to the target of the edits that started with it, in the layouts of `layoutOf`; `null` unless the adapter measures each frame and they draw lines. */
  private linesIn(
    edit: ContentEditState<TPiece, TChange>,
    layoutOf: LayoutOf<TPiece>,
  ): ReadonlyMap<UnitKey, UnitLines> | null {
    if (this.adapter.measures !== 'frame') return null;
    const target = this.reached.get(edit.start) ?? edit.target;
    const before = layoutOf(edit.start);
    const after = layoutOf(target);
    if (!before.lineAt && !after.lineAt) return null;
    const cached = this.lineCache.get(edit);
    if (cached?.before === before && cached.after === after) {
      return cached.lines;
    }
    const offsetsIn = (units: readonly ContentUnit<TPiece>[]) => {
      const starts = unitStarts(this.adapter, units);
      return new Map(units.map(({key}, i) => [key, starts[i]]));
    };
    const startOffsets =
      edit.start === edit.source ? null : offsetsIn(edit.start);
    const targetOffsets = target === edit.target ? null : offsetsIn(target);
    const placed = (
      layout: ContentLayout,
      own: LinedPlace | null,
      offset: number | undefined,
    ) =>
      own && offset !== undefined ? (placeIn(layout, offset) ?? own) : null;
    const live = unitLines(
      edit.lined.map(unit => {
        const from = placed(
          before,
          unit.before,
          startOffsets ? startOffsets.get(unit.key) : unit.before?.offset,
        );
        const to = placed(
          after,
          unit.after,
          targetOffsets ? targetOffsets.get(unit.key) : unit.after?.offset,
        );
        return {
          ...unit,
          before: from ?? (unit.before && to),
          after: to ?? (unit.after && from),
        };
      }),
    );
    const alone = startOffsets === null && targetOffsets === null;
    const lines = new Map(
      [...live].map(([key, line]) => [
        key,
        alone
          ? {...line, crosses: edit.trips.get(key)?.lines?.crosses ?? false}
          : line,
      ]),
    );
    this.lineCache.set(edit, {before, after, lines});
    return lines;
  }

  /** The units that left the content and are still drawn. */
  public ghosts(): [UnitKey, OutgoingEntry<TSnapshot, TChange>][] {
    const ghosts: [UnitKey, OutgoingEntry<TSnapshot, TChange>][] = [];
    for (const key of this.entries.keys()) {
      const outgoing = this.outgoing(key);
      if (outgoing) {
        ghosts.push([key, outgoing]);
      }
    }
    return ghosts;
  }

  private ghostRest(
    ghost: OutgoingEntry<TSnapshot, TChange>,
    layout: ContentLayout,
  ): UnitPose {
    return restPose(layout.caret(ghost.anchor).add(ghost.relative));
  }

  /** Key `change.next` from `old` and add the entries that start the edit where `old` is drawn. */
  public apply(
    old: readonly ContentUnit<TPiece>[],
    {next, replacements, moves}: ContentChange<TPiece>,
    motion?: EditMotion<TChange>,
  ): ContentUnit<TPiece>[] {
    const {adapter, entries} = this;
    const live = adapter.measures === 'frame';
    const layoutOf = this.drawnLayoutOf;
    const transitions = this.transitions();
    const oldText = joinText(adapter, old);
    const oldLayout = adapter.layout(old);
    const oldStarts = unitStarts(adapter, old);
    const drawn = (key: UnitKey, rest: Vector2) =>
      this.pose(key, restPose(rest), transitions).position;
    const drawnCaret = (offset: number) => {
      const unit = old[unitAt(oldStarts, offset)];
      const caret = oldLayout.caret(offset);
      const rest = unit && oldLayout.position(unit.key);
      return unit && rest ? caret.add(drawn(unit.key, rest).sub(rest)) : caret;
    };
    const ghosts = this.ghosts().map(([key]) => key);
    // Text an edit removed stays where its own source draws it.
    const ghostsBefore = new Map<UnitKey, Vector2>();
    if (!live) {
      for (const [key, ghost] of this.ghosts()) {
        ghostsBefore.set(
          key,
          drawn(key, this.ghostRest(ghost, oldLayout).position),
        );
      }
    }
    const boxBefore = live ? null : drawn(ContentBoxKey, oldLayout.size);

    const rekeyed = rekey(adapter, old, next, replacements, moves);
    const heirs = new Map<UnitKey, UnitKey>();
    const inherit = (key: UnitKey, heir: UnitKey | null) => {
      if (heir === null) return;
      heirs.set(key, heir);
      const inherited = entries.get(heir);
      if (inherited) entries.set(key, inherited);
    };
    for (const [key, {heir}] of rekeyed.origins) inherit(key, heir);
    for (const {key, heir} of rekeyed.removed) inherit(key, heir);
    this.inheritTrips(heirs);
    for (const key of ghosts) {
      entries.set(
        key,
        entries
          .entries(key)
          .map(entry =>
            entry.kind === 'outgoing'
              ? {...entry, anchor: rekeyed.mapOffset(entry.anchor)}
              : entry,
          ),
      );
    }
    if (!motion) {
      return rekeyed.units;
    }
    const pivotsBefore = new Map<UnitKey, Vector2>();
    for (const [key, rest] of oldLayout.pivots?.() ?? []) {
      pivotsBefore.set(key, live ? rest : drawn(key, rest));
    }

    const newText = joinText(adapter, rekeyed.units);
    const oldLines = lineStarts(oldText);
    const newLines = lineStarts(newText);
    const trips = new Map<UnitKey, Omit<UnitTrip, 'lines'>>();
    const lined: LinedUnit[] = [];
    const lineOf = placeIn;
    const layout = adapter.layout(rekeyed.units);
    const unitChange = (index: number, offset: number): UnitChange => {
      const {from, to, length} = replacements[index];
      return {
        offset,
        removed: to - from,
        inserted: length,
        lead: from,
        trail: oldText.length - to,
      };
    };
    const changes = replacements.map(({from, to, length}, i) =>
      adapter.change(
        oldText.slice(from, to),
        newText.slice(rekeyed.starts[i], rekeyed.starts[i] + length),
      ),
    );
    const befores = rekeyed.units.map(({key}) => {
      const origin = rekeyed.origins.get(key);
      if (!origin) return null;
      return live ? oldLayout.caret(origin.offset) : drawnCaret(origin.offset);
    });
    const snapshot = adapter.snapshots(old);
    for (const part of rekeyed.removed) {
      const {from} = replacements[part.replacement];
      if (!live) ghostsBefore.set(part.key, drawnCaret(part.from));
      trips.set(part.key, {
        role: 'leaving',
        before: sourceSpan(oldLines, part.from, part.to),
        after: null,
        change: unitChange(part.replacement, part.from - from),
      });
      lined.push({
        key: part.key,
        role: 'leaving',
        length: part.to - part.from,
        before: lineOf(oldLayout, part.from),
        after: null,
      });
      entries.push(part.key, {
        ...motion,
        kind: 'outgoing',
        change: changes[part.replacement],
        snapshot: snapshot(part.from, part.to, oldLayout.caret(part.from)),
        anchor: rekeyed.starts[part.replacement],
        relative: oldLayout.caret(part.from).sub(oldLayout.caret(from)),
      });
    }

    let glides = false;
    const glide = (key: UnitKey, delta: GlideDelta<TPiece>) => {
      const now = delta(layoutOf, 0);
      const moves = !now.exactlyEquals(Vector2.zero);
      // A frame layout can move a unit later that does not move now.
      if (!moves && !live) return false;
      entries.push(key, {
        ...motion,
        kind: 'moved',
        delta: live ? delta : () => now,
      });
      return moves;
    };
    const target = rekeyed.units;
    const move = (key: UnitKey, before: Vector2, rest: Vector2) =>
      glide(key, () => before.sub(drawn(key, rest)));
    const survivors: Survivor[] = [];
    let offset = 0;
    rekeyed.units.forEach(({key, piece}, i) => {
      const length = adapter.text(piece).length;
      const origin = rekeyed.origins.get(key);
      const rest = layout.position(key);
      const before = befores[i];
      if (origin) {
        const after = sourceSpan(newLines, offset, offset + length);
        const role: UnitRole =
          origin.inserted !== null
            ? 'arriving'
            : origin.moved
              ? 'moving'
              : 'staying';
        trips.set(
          key,
          origin.inserted === null
            ? {
                role,
                before: sourceSpan(
                  oldLines,
                  origin.offset,
                  origin.offset + length,
                ),
                after,
                change: null,
              }
            : {
                role,
                before: null,
                after,
                change: unitChange(
                  origin.inserted,
                  offset - rekeyed.starts[origin.inserted],
                ),
              },
        );
        lined.push({
          key,
          role,
          length,
          before:
            origin.inserted === null ? lineOf(oldLayout, origin.offset) : null,
          after: lineOf(layout, offset),
        });
      }
      if (origin && rest && before) {
        const from = origin.offset;
        const to = offset;
        const moved = live
          ? glide(key, (at, within) =>
              at(old)
                .caret(from + within)
                .sub(at(target).caret(to + within)),
            )
          : move(key, before, rest);
        if (origin.inserted === null) glides ||= moved;
        if (origin.inserted !== null) {
          entries.push(key, {
            ...motion,
            kind: 'incoming',
            change: changes[origin.inserted],
          });
        } else {
          survivors.push({key, before: origin.offset, after: offset, length});
        }
      }
      offset += length;
    });
    const lines = oldLayout.lineAt && layout.lineAt ? unitLines(lined) : null;
    for (const [key, before] of ghostsBefore) {
      const ghost = this.outgoing(key);
      if (ghost) {
        move(key, before, this.ghostRest(ghost, layout).position);
      }
    }
    glides =
      (boxBefore
        ? move(ContentBoxKey, boxBefore, layout.size)
        : glide(ContentBoxKey, at => at(old).size.sub(at(target).size))) ||
      glides;
    const roles = [...trips.values()].map(trip => trip.role);
    const jumps = [...(lines?.values() ?? [])].some(
      line => line.exit !== null && line.after !== null,
    );
    const shape: EditShape = {
      exits: jumps || roles.includes('leaving'),
      glides,
      entries: jumps || roles.includes('arriving'),
      appends:
        replacements.length > 0 &&
        replacements.every(
          ({from, to}) => from === oldText.length && to === from,
        ),
    };
    const edits = this.edits.entries('edits');
    const newest = edits[edits.length - 1];
    const start =
      newest?.target === old && newest.progress() === 0 ? newest.start : old;
    this.reached.set(start, target);
    this.edits.push('edits', {
      progress: motion.progress,
      source: old,
      start,
      replacements,
      starts: rekeyed.starts,
      target,
      transitions: motion.transitions,
      lined,
      trips: new Map(
        [...trips].map(([key, trip]) => [
          key,
          {...trip, lines: lines?.get(key) ?? null},
        ]),
      ),
      shape,
    });
    for (const [key, rest] of layout.pivots?.() ?? []) {
      const before = pivotsBefore.get(key);
      if (!before) continue;
      if (!live) {
        move(key, before, rest);
        continue;
      }
      glide(key, at => {
        const from = at(old).pivots?.().get(key);
        const to = at(target).pivots?.().get(key);
        return from && to ? from.sub(to) : Vector2.zero;
      });
    }
    for (const [key, from] of adapter.morphs(oldText, newText, survivors)) {
      entries.push(key, {...motion, kind: 'morph', from});
    }

    return rekeyed.units;
  }

  /** Plan one edit now and run it from where the content is drawn when it starts. */
  public animate<TRange>(
    read: () => readonly ContentUnit<TPiece>[],
    write: (units: readonly ContentUnit<TPiece>[]) => void,
    plan: (units: readonly ContentUnit<TPiece>[]) => ContentChange<TPiece>,
    range: RangeOf<TRange>,
    duration: number,
    timing: TimingFunction,
    transitions: Partial<ContentTransitions<TChange>> = {},
  ): ContentEdit<TRange> {
    const progress = createSignal(0);
    const leaving: TRange[] = [];
    const arriving: TRange[] = [];
    const moving: {before: TRange; after: TRange}[] = [];
    const planned = (units: readonly ContentUnit<TPiece>[]) => {
      const change = plan(units);
      const oldText = joinText(this.adapter, units);
      const newText = change.next
        .map(piece => this.adapter.text(piece))
        .join('');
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
    const source = read();
    const change = planned(source);
    return Object.assign(
      this.run(
        read,
        write,
        source,
        change,
        planned,
        progress,
        duration,
        timing,
        transitions,
      ),
      {progress, leaving, arriving, moving},
    );
  }

  /** Replans when other edits changed the units since the plan was made. */
  private *run(
    read: () => readonly ContentUnit<TPiece>[],
    write: (units: readonly ContentUnit<TPiece>[]) => void,
    source: readonly ContentUnit<TPiece>[],
    change: ContentChange<TPiece>,
    replan: (units: readonly ContentUnit<TPiece>[]) => ContentChange<TPiece>,
    progress: SimpleSignal<number>,
    duration: number,
    timing: TimingFunction,
    transitions: Partial<ContentTransitions<TChange>>,
  ): ThreadGenerator {
    const units = read();
    write(
      this.apply(units, units === source ? change : replan(units), {
        progress,
        transitions,
      }),
    );
    try {
      yield* progress(1, duration, timing);
    } finally {
      this.entries.release(progress);
      this.edits.release(progress);
      const units = read();
      const settled = this.settle(units);
      if (settled !== units) write(settled);
    }
  }

  /** Join adjacent units that no entry moves, or answer `units` when nothing joins. */
  public settle(
    units: readonly ContentUnit<TPiece>[],
  ): readonly ContentUnit<TPiece>[] {
    const settled: ContentUnit<TPiece>[] = [];
    for (const unit of units) {
      const last = settled[settled.length - 1];
      const piece =
        last && !this.entries.has(last.key) && !this.entries.has(unit.key)
          ? this.adapter.join(last.piece, unit.piece)
          : null;
      if (last && piece !== null) {
        settled[settled.length - 1] = {key: last.key, piece};
      } else {
        settled.push(unit);
      }
    }
    return settled.length === units.length ? units : settled;
  }

  /** Give each unit an edit split the trips of the unit it came from. */
  private inheritTrips(heirs: ReadonlyMap<UnitKey, UnitKey>) {
    const edits = this.edits.entries('edits');
    if (heirs.size === 0 || edits.length === 0) return;
    this.edits.set(
      'edits',
      edits.map(edit => {
        const trips = new Map(edit.trips);
        const lined = [...edit.lined];
        for (const [key, heir] of heirs) {
          const trip = edit.trips.get(heir);
          if (trip) trips.set(key, trip);
          const unit = edit.lined.find(one => one.key === heir);
          if (unit) lined.push({...unit, key});
        }
        return {...edit, trips, lined};
      }),
    );
  }

  private outgoing(key: UnitKey): OutgoingEntry<TSnapshot, TChange> | null {
    for (const entry of this.entries.entries(key)) {
      if (entry.kind === 'outgoing') return entry;
    }
    return null;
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

/** Where `offset` is in `layout`, or `null` when it has no lines. */
function placeIn(layout: ContentLayout, offset: number): LinedPlace | null {
  if (!layout.lineAt) return null;
  const line = layout.lineAt(offset);
  return {offset, line, row: layout.rowAt?.(offset) ?? line};
}
