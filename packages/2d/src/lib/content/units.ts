import type {Move} from './moves';
import {replacementStarts} from './moves';

export type UnitKey = number;

let LastKey: UnitKey = 0;

export function createUnitKey(): UnitKey {
  return ++LastKey;
}

/** A piece of the content source with an identity that edits keep. */
export interface ContentUnit<TPiece> {
  readonly key: UnitKey;
  readonly piece: TPiece;
}

/** The old source `[from, to)` becomes `length` characters of the new one. */
export interface Replacement {
  readonly from: number;
  readonly to: number;
  readonly length: number;
}

/** What the core needs to know about the pieces of a content type. */
export interface ContentPieces<TPiece> {
  text(piece: TPiece): string;
  /** The pieces that show `text(piece).slice(from, to)`. */
  slice(piece: TPiece, from: number, to: number): readonly TPiece[];
  /** Whether the piece must stay whole to keep its meaning. */
  atomic(piece: TPiece): boolean;
  /** One piece that shows both, or `null` when they must stay apart. */
  join(first: TPiece, second: TPiece): TPiece | null;
}

/** Where a new unit was in the old source. */
export interface UnitOrigin {
  readonly offset: number;
  /** The replacement that inserted the unit. */
  readonly inserted: number | null;
  /** Whether a move took the unit out of order. */
  readonly moved: boolean;
}

/** An old part that a replacement removed, in old offsets. */
export interface RemovedPart {
  readonly key: UnitKey;
  readonly from: number;
  readonly to: number;
  readonly replacement: number;
}

export interface Rekeyed<TPiece> {
  readonly units: ContentUnit<TPiece>[];
  readonly origins: Map<UnitKey, UnitOrigin>;
  readonly removed: RemovedPart[];
  /** Where each replacement starts in the new source. */
  readonly starts: readonly number[];
}

export function joinText<TPiece>(
  pieces: ContentPieces<TPiece>,
  units: readonly ContentUnit<TPiece>[],
): string {
  let text = '';
  for (const unit of units) {
    text += pieces.text(unit.piece);
  }
  return text;
}

/** The start offset of each unit, and the end of the source last. */
export function unitStarts<TPiece>(
  pieces: ContentPieces<TPiece>,
  units: readonly ContentUnit<TPiece>[],
): number[] {
  const starts = [0];
  for (const unit of units) {
    starts.push(starts[starts.length - 1] + pieces.text(unit.piece).length);
  }
  return starts;
}

/** The last index below `count` whose `startAt` is at most `offset`, or 0. */
export function lastAtMost(
  count: number,
  startAt: (index: number) => number,
  offset: number,
): number {
  let low = 0;
  let high = Math.max(0, count - 1);
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (startAt(middle) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** The index of the unit that holds `offset`; the last unit holds the end. */
export function unitAt(starts: readonly number[], offset: number): number {
  return lastAtMost(starts.length - 1, i => starts[i], offset);
}

/** The old source `[from, to)` becomes the `inserted` pieces. */
export interface Splice<TPiece> {
  readonly from: number;
  readonly to: number;
  readonly inserted: readonly TPiece[];
}

/** The pieces of `units` with each splice made. */
export function spliceContent<TPiece>(
  pieces: ContentPieces<TPiece>,
  units: readonly ContentUnit<TPiece>[],
  splices: readonly Splice<TPiece>[],
): {next: TPiece[]; replacements: Replacement[]} {
  const next: TPiece[] = [];
  const replacements: Replacement[] = [];
  let splice = 0;
  let offset = 0;
  const insert = () => {
    const {from, to, inserted} = splices[splice++];
    next.push(...inserted);
    replacements.push({
      from,
      to,
      length: inserted.reduce((sum, one) => sum + pieces.text(one).length, 0),
    });
  };
  const hasText = joinText(pieces, units).length > 0;
  for (const {piece} of units) {
    const length = pieces.text(piece).length;
    if (length === 0) {
      // Text inserted at an empty unit goes after it, except a prepend.
      while (hasText && splice < splices.length && splices[splice].to === 0) {
        insert();
      }
      if (splice === splices.length || splices[splice].from >= offset) {
        next.push(piece);
      }
      continue;
    }
    const end = offset + length;
    let kept = offset;
    while (splice < splices.length && splices[splice].from < end) {
      const {from, to} = splices[splice];
      if (from > kept) {
        next.push(...pieces.slice(piece, kept - offset, from - offset));
      }
      kept = Math.max(kept, Math.min(to, end));
      if (to > end) break;
      insert();
    }
    if (kept === offset) {
      next.push(piece);
    } else if (kept < end) {
      next.push(...pieces.slice(piece, kept - offset, length));
    }
    offset = end;
  }
  while (splice < splices.length) insert();
  return {next, replacements};
}

interface Cut {
  readonly at: number;
  readonly replacementEdge: boolean;
}

/** Throw unless each move takes text from one removed range to equal text in one inserted range, without overlaps. */
function checkMoves(
  replacements: readonly Replacement[],
  starts: readonly number[],
  moves: readonly Move[],
  oldText: string,
  newText: string,
) {
  const inside = (from: number, to: number, start: number, end: number) =>
    start <= from && to <= end;
  const byOld = [...moves].sort((a, b) => a.from - b.from);
  const byNew = [...moves].sort((a, b) => a.at - b.at);
  moves.forEach(({from, to, at}) => {
    const length = to - from;
    if (
      length <= 0 ||
      !replacements.some(r => inside(from, to, r.from, r.to)) ||
      !replacements.some((r, i) =>
        inside(at, at + length, starts[i], starts[i] + r.length),
      ) ||
      oldText.slice(from, to) !== newText.slice(at, at + length)
    ) {
      throw new Error(
        `The move of [${from}, ${to}) to ${at} must take removed text to equal inserted text.`,
      );
    }
  });
  for (let i = 1; i < moves.length; i++) {
    const length = byNew[i - 1].to - byNew[i - 1].from;
    if (
      byOld[i].from < byOld[i - 1].to ||
      byNew[i].at < byNew[i - 1].at + length
    ) {
      throw new Error('Moves must not overlap.');
    }
  }
}

/** Key the `next` pieces from the `old` units; `moves` keep the keys of the text they carry. */
export function rekey<TPiece>(
  pieces: ContentPieces<TPiece>,
  old: readonly ContentUnit<TPiece>[],
  next: readonly TPiece[],
  replacements: readonly Replacement[],
  moves: readonly Move[] = [],
): Rekeyed<TPiece> {
  const oldStarts = unitStarts(pieces, old);
  const starts = replacementStarts(replacements);
  if (moves.length > 0) {
    checkMoves(
      replacements,
      starts,
      moves,
      joinText(pieces, old),
      next.map(piece => pieces.text(piece)).join(''),
    );
  }

  const mapOffset = (offset: number) => {
    for (let i = replacements.length - 1; i >= 0; i--) {
      const {from, to, length} = replacements[i];
      if (offset >= from) {
        return offset >= to ? offset + starts[i] + length - to : starts[i];
      }
    }
    return offset;
  };
  const toOld = (offset: number) => {
    for (let i = replacements.length - 1; i >= 0; i--) {
      const end = starts[i] + replacements[i].length;
      if (offset >= end) {
        return offset - end + replacements[i].to;
      }
    }
    return offset;
  };
  const replacementAt = (offset: number) =>
    replacements.findIndex(
      ({length}, i) => starts[i] <= offset && offset < starts[i] + length,
    );
  const moveTo = (offset: number) =>
    moves.find(({from, to, at}) => at <= offset && offset < at + to - from);

  const parts: RemovedPart[] = [];
  replacements.forEach(({from, to}, replacement) => {
    for (let i = unitAt(oldStarts, from); i < old.length; i++) {
      const start = oldStarts[i];
      const end = oldStarts[i + 1];
      if (start >= to) break;
      const edges = [
        Math.max(start, from),
        ...moves
          .flatMap(move => [move.from, move.to])
          .filter(
            edge => edge > Math.max(start, from) && edge < Math.min(end, to),
          ),
        Math.min(end, to),
      ].sort((a, b) => a - b);
      for (let edge = 1; edge < edges.length; edge++) {
        const partFrom = edges[edge - 1];
        const partTo = edges[edge];
        if (partFrom >= partTo) continue;
        const whole = partFrom === start && partTo === end;
        parts.push({
          key: whole ? old[i].key : createUnitKey(),
          from: partFrom,
          to: partTo,
          replacement,
        });
      }
    }
  });
  const carrierOf = (part: RemovedPart) =>
    moves.find(({from, to}) => from <= part.from && part.to <= to);

  const cuts: Cut[] = [];
  replacements.forEach(({length}, i) => {
    cuts.push({at: starts[i], replacementEdge: true});
    cuts.push({at: starts[i] + length, replacementEdge: true});
  });
  for (let i = 1; i < oldStarts.length - 1; i++) {
    cuts.push({at: mapOffset(oldStarts[i]), replacementEdge: false});
  }
  for (const part of parts) {
    const move = carrierOf(part);
    if (move) {
      cuts.push({at: move.at + part.from - move.from, replacementEdge: true});
      cuts.push({at: move.at + part.to - move.from, replacementEdge: true});
    }
  }
  cuts.sort((a, b) => a.at - b.at);

  const units: ContentUnit<TPiece>[] = [];
  const origins = new Map<UnitKey, UnitOrigin>();
  const reused = new Set<UnitKey>();
  /** The first unit not yet reused among those that start at `offset`. */
  const emptyAt = (offset: number) => {
    let index = offset === 0 ? 0 : unitAt(oldStarts, offset - 1) + 1;
    while (
      index < old.length &&
      oldStarts[index + 1] === offset &&
      reused.has(old[index].key)
    ) {
      index++;
    }
    return index;
  };
  const emit = (piece: TPiece, offset: number) => {
    const length = pieces.text(piece).length;
    const move = moveTo(offset);
    if (move) {
      const from = move.from + offset - move.at;
      const part = parts.find(one => one.from <= from && from < one.to);
      const exact =
        part &&
        part.from === from &&
        part.to === from + length &&
        !reused.has(part.key);
      const key = exact ? part.key : createUnitKey();
      if (exact) reused.add(part.key);
      units.push({key, piece});
      origins.set(key, {
        offset: from,
        inserted: null,
        moved: true,
      });
      return;
    }
    const from = toOld(offset);
    const index = length === 0 ? emptyAt(from) : unitAt(oldStarts, from);
    const source = old[index];
    const to = from + length;
    const kept =
      source &&
      !reused.has(source.key) &&
      oldStarts[index] === from &&
      oldStarts[index + 1] === to;
    const inserted = replacementAt(offset);
    if (inserted !== -1 && !(length === 0 && kept)) {
      const key = createUnitKey();
      units.push({key, piece});
      origins.set(key, {
        offset: replacements[inserted].from,
        inserted,
        moved: false,
      });
      return;
    }
    if (kept) {
      reused.add(source.key);
      units.push({key: source.key, piece});
      origins.set(source.key, {
        offset: from,
        inserted: null,
        moved: false,
      });
      return;
    }
    const key = createUnitKey();
    units.push({key, piece});
    origins.set(key, {
      offset: from,
      inserted: null,
      moved: false,
    });
  };

  let offset = 0;
  let cut = 0;
  for (const piece of next) {
    const end = offset + pieces.text(piece).length;
    while (cut < cuts.length && cuts[cut].at <= offset) cut++;
    const inside: Cut[] = [];
    for (let i = cut; i < cuts.length && cuts[i].at < end; i++) {
      inside.push(cuts[i]);
    }
    const keepWhole = pieces.atomic(piece)
      ? !inside.some(({replacementEdge}) => replacementEdge)
      : inside.length === 0;
    if (keepWhole) {
      emit(piece, offset);
    } else {
      let from = 0;
      for (const to of [
        ...new Set(inside.map(({at}) => at - offset)),
        end - offset,
      ]) {
        let partOffset = offset + from;
        for (const part of pieces.slice(piece, from, to)) {
          emit(part, partOffset);
          partOffset += pieces.text(part).length;
        }
        from = to;
      }
    }
    offset = end;
  }

  return {
    units,
    origins,
    removed: parts.filter(part => !carrierOf(part)),
    starts,
  };
}
