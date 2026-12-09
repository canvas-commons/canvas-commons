import {Vector2} from '@canvas-commons/core';
import {ContentUnit, UnitKey, unitAt, unitStarts} from '../content';
import {
  ContentRun,
  ParagraphContent,
  PlacedLine,
  PlacedParagraph,
  PlacedPiece,
  SOFT_HYPHEN,
  paintAnchorOf,
  rangeExtentOf,
} from '../text';
import type {Layout} from './Layout';
import type {Txt} from './Txt';
import type {TxtLeaf} from './TxtLeaf';
import {TxtPiece, TxtPieces} from './txtContent';

export type FontComponents = {
  style: string;
  weight: number;
  size: number;
  family: string;
};

/** What a run measures with; no paint value may reach it. */
export type RunTypeface = {
  font: string;
  fontComponents: FontComponents;
  letterSpacing: number;
};

/** A run's typeface, the node whose paint it takes, and the leaf it shows. */
export type TxtRunStyle = RunTypeface & {node: Txt; leaf: TxtLeaf | null};
export type TxtRun = ContentRun<Layout | null, TxtRunStyle>;
export type TxtContent = ParagraphContent<Layout | null, TxtRunStyle>;

/** The points of a layout that glide with an edit, keyed for the motion, for a block at `origin`. */
export type TxtPivots = (origin: Vector2) => ReadonlyMap<UnitKey, Vector2>;

interface LinePiece {
  readonly piece: PlacedPiece;
  readonly line: PlacedLine;
  readonly ordinal: number;
}

/** The pieces of a placement in source order. */
class PieceIndex {
  private readonly pieces: LinePiece[] = [];

  public constructor(placed: PlacedParagraph) {
    placed.lines.forEach((line, ordinal) => {
      for (const piece of line.pieces) this.pieces.push({piece, line, ordinal});
    });
    this.pieces.sort((a, b) => a.piece.sourceStart - b.piece.sourceStart);
  }

  /** The index of the last piece that starts at or before `offset`. */
  public indexAt(offset: number): number {
    let low = 0;
    let high = this.pieces.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.pieces[middle].piece.sourceStart <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }

  /** Where the boundary at `offset` is drawn, from the block's top left. */
  public edge(offset: number): Vector2 {
    const found = this.pieces[this.indexAt(offset)];
    if (!found) return Vector2.zero;
    const {piece, line} = found;
    const start = piece.rtl ? piece.x + piece.advance : piece.x;
    const end = piece.rtl ? piece.x : piece.x + piece.advance;
    const x =
      offset <= piece.sourceStart
        ? start
        : offset >= piece.sourceEnd
          ? end
          : rangeExtentOf(piece, offset, offset).left;
    return new Vector2(x, line.baseline);
  }

  /** Where the pen that draws `[from, to)` stands, its visual left edge, from the block's top left. */
  public pen(from: number, to: number): number {
    let pen = Infinity;
    for (let index = this.indexAt(from); index < this.pieces.length; index++) {
      const {piece} = this.pieces[index];
      if (piece.sourceStart >= to && pen < Infinity) break;
      const start = Math.max(from, piece.sourceStart);
      const end = Math.min(to, piece.sourceEnd);
      pen = Math.min(pen, paintAnchorOf(piece, start, end).penX);
    }
    return pen < Infinity ? pen : 0;
  }

  /** The ordinal of the line that draws the boundary at `offset`. */
  public lineAt(offset: number): number {
    return this.pieces[this.indexAt(offset)]?.ordinal ?? 0;
  }
}

const Indices = new WeakMap<PlacedParagraph, PieceIndex>();

function indexOf(placed: PlacedParagraph): PieceIndex {
  let index = Indices.get(placed);
  if (!index) {
    index = new PieceIndex(placed);
    Indices.set(placed, index);
  }
  return index;
}

/** The offset in a hyphenated run of an offset in the text of its leaf. */
function runOffset(run: string, leaf: string, offset: number): number {
  if (run === leaf) return offset;
  let at = 0;
  for (let i = 0; i < offset && at < run.length; at++) {
    if (run[at] !== SOFT_HYPHEN || leaf[i] === SOFT_HYPHEN) i++;
  }
  return at;
}

/** How many characters of `leaf` from `from` a hyphenated run covers. */
function leafCovered(run: string, leaf: string, from: number): number {
  let i = from;
  for (let at = 0; at < run.length; at++) {
    if (run[at] !== SOFT_HYPHEN || leaf[i] === SOFT_HYPHEN) i++;
  }
  return i - from;
}

/** A text run, and the part of the text of its leaf it shows. */
interface LeafRun {
  readonly run: number;
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

/** Where each unit starts, how much text of its leaf comes before it, and the runs of each leaf. */
interface UnitIndex {
  readonly starts: readonly number[];
  readonly leafBefore: readonly number[];
  readonly leafRuns: ReadonlyMap<TxtLeaf, readonly LeafRun[]>;
}

function unitIndexOf(
  units: readonly ContentUnit<TxtPiece>[],
  runs: readonly TxtRun[],
): UnitIndex {
  const starts = unitStarts(TxtPieces, units);
  const texts = new Map<TxtLeaf, string>();
  const leafBefore = units.map(({piece}) => {
    const before = texts.get(piece.leaf) ?? '';
    texts.set(piece.leaf, before + piece.text);
    return before.length;
  });
  const leafRuns = new Map<TxtLeaf, LeafRun[]>();
  runs.forEach((one, run) => {
    if (one.kind !== 'text' || !one.paint.leaf) return;
    const text = texts.get(one.paint.leaf) ?? '';
    const found = leafRuns.get(one.paint.leaf) ?? [];
    const from = found[found.length - 1]?.to ?? 0;
    found.push({run, text, from, to: from + leafCovered(one.text, text, from)});
    leafRuns.set(one.paint.leaf, found);
  });
  return {starts, leafBefore, leafRuns};
}

/**
 * Where the units of a text are drawn, in the space of the root `Txt` that
 * lays them out.
 */
export class TxtLayout {
  /**
   * @param origin - The top left of the text block in the root's space.
   * @param size - The box the text measures, before an edit moves it.
   */
  public constructor(
    private readonly units: readonly ContentUnit<TxtPiece>[],
    private readonly runs: readonly TxtRun[],
    private readonly content: TxtContent | null,
    private readonly placed: PlacedParagraph | null,
    public readonly origin: Vector2,
    public readonly size: Vector2,
    private readonly pivotsAt: TxtPivots = () => new Map(),
    private readonly index: UnitIndex = unitIndexOf(units, runs),
  ) {}

  /** A layout of the same text whose block starts at `origin`. */
  public at(origin: Vector2): TxtLayout {
    return new TxtLayout(
      this.units,
      this.runs,
      this.content,
      this.placed,
      origin,
      this.size,
      this.pivotsAt,
      this.index,
    );
  }

  public pivots(): ReadonlyMap<UnitKey, Vector2> {
    return this.pivotsAt(this.origin);
  }

  public lineAt(offset: number): number {
    return this.placed
      ? indexOf(this.placed).lineAt(this.paragraphOffset(offset))
      : 0;
  }

  public rowAt(offset: number): number {
    return Math.round(this.caret(offset).y * 64) / 64;
  }

  public caret(offset: number): Vector2 {
    return this.placed
      ? this.origin.add(indexOf(this.placed).edge(this.paragraphOffset(offset)))
      : this.origin;
  }

  /** Where the boundary at the paragraph offset `offset` is drawn, across its line. */
  public paragraphEdge(offset: number): number {
    return this.placed
      ? this.origin.x + indexOf(this.placed).edge(offset).x
      : this.origin.x;
  }

  /** Where the pen that draws the paragraph range `[from, to)` stands, across its line. */
  public paragraphPen(from: number, to: number): number {
    return this.placed
      ? this.origin.x + indexOf(this.placed).pen(from, to)
      : this.origin.x;
  }

  /** The offset in the paragraph text of an offset in the text of the units. */
  public paragraphOffset(offset: number): number {
    const {content, units} = this;
    const {starts, leafBefore, leafRuns} = this.index;
    if (!content || units.length === 0) return 0;
    const index = unitAt(starts, offset);
    const runs = leafRuns.get(units[index].piece.leaf) ?? [];
    const inLeaf = leafBefore[index] + offset - starts[index];
    const found =
      runs.find(({from, to}) => from <= inLeaf && inLeaf < to) ??
      runs[runs.length - 1];
    const run = found && this.runs[found.run];
    if (!run || run.kind !== 'text') return 0;
    const within = Math.min(inLeaf, found.to) - found.from;
    return content.source.toParagraph(
      found.run,
      run.text.length === found.to - found.from
        ? within
        : runOffset(run.text, found.text.slice(found.from), within),
    );
  }
}
