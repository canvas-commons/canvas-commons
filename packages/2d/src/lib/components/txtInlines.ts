import type {MotionEntry} from '@canvas-commons/core';
import type {ContentUnit} from '../content';
import type {CanvasStyle} from '../partials';
import type {Layout} from './Layout';
import type {Txt} from './Txt';
import type {FontComponents} from './TxtLayout';
import type {TxtLeaf} from './TxtLeaf';
import type {TxtPiece} from './txtContent';

/** A leaf or an inline object of a root's tree, and the `Txt` it sits in. */
export type TxtInline =
  | {readonly kind: 'leaf'; readonly node: TxtLeaf; readonly owner: Txt}
  | {readonly kind: 'object'; readonly node: Layout; readonly owner: Txt};

export type TxtObject = Extract<TxtInline, {kind: 'object'}>;

/** The font of a `Txt` at scale 1. */
export type TxtFont = FontComponents & {letterSpacing: number};

/** The paint of a `Txt` that its children inherit. */
export interface TxtInk {
  fill: CanvasStyle;
  stroke: CanvasStyle;
  lineWidth: number;
  strokeFirst: boolean;
}

/** What a span that left the tree is drawn with: what it set over the closest `Txt` still under the root. */
export interface TxtSpanStyle {
  readonly base: Txt;
  readonly font: Partial<TxtFont>;
  readonly ink: Partial<TxtInk>;
  readonly opacity: number;
  /** Its transform against `base`, as it was drawn when it left. */
  readonly matrix: DOMMatrix;
}

/** What an edit in flight draws of what a write took out of the tree. */
export interface TxtLeft extends MotionEntry {
  /** The leaves and inline objects of the root before the write, in reading order. */
  readonly inlines: readonly TxtInline[];
  /** The length of the text of each leaf before the write. */
  readonly lengths: ReadonlyMap<TxtLeaf, number>;
  readonly spans: ReadonlyMap<Txt, TxtSpanStyle>;
}

/** A run of a paragraph: the text of one leaf, or an inline object, and the offset in the text of its units where it sits. */
export type TxtInlineRun = TxtInline & {
  readonly text: string;
  readonly at: number;
};

/** The runs of `units` in order, one per stretch of a leaf, with the inline objects at their slots. */
export function inlineRuns(
  units: readonly ContentUnit<TxtPiece>[],
  live: readonly TxtInline[],
  left: readonly Pick<TxtLeft, 'inlines' | 'lengths'>[],
): TxtInlineRun[] {
  const stretches = new Map<TxtLeaf, [number, number][]>();
  let offset = 0;
  for (const {piece} of units) {
    const stretch: [number, number] = [offset, offset + piece.text.length];
    const found = stretches.get(piece.leaf);
    if (found) found.push(stretch);
    else stretches.set(piece.leaf, [stretch]);
    offset = stretch[1];
  }
  /** The offset after the first `length` characters of `leaf`, or after all of them. */
  const after = (leaf: TxtLeaf, length = Infinity) => {
    const found = stretches.get(leaf);
    if (!found) return undefined;
    let rest = length;
    let at = found[0][0];
    for (const [from, to] of found) {
      at = from + Math.min(rest, to - from);
      rest -= to - from;
      if (rest <= 0) break;
    }
    return at;
  };
  const owners = new Map<TxtLeaf, Txt>();
  const slots: TxtInlineRun[] = [];
  const placed = new Set<Layout | TxtLeaf>();
  const sequences = [{inlines: live, lengths: null}, ...left];
  for (const [index, {inlines, lengths}] of sequences.entries()) {
    let at = 0;
    for (const inline of inlines) {
      const end =
        inline.kind === 'leaf'
          ? after(inline.node, lengths?.get(inline.node))
          : undefined;
      if (inline.kind === 'leaf' && !owners.has(inline.node)) {
        owners.set(inline.node, inline.owner);
      }
      if (end !== undefined) {
        at = Math.max(at, end);
      } else if (
        (index === 0 || inline.kind === 'object') &&
        !placed.has(inline.node)
      ) {
        placed.add(inline.node);
        slots.push({...inline, text: '', at});
      }
    }
  }
  slots.sort((a, b) => a.at - b.at);

  const runs: TxtInlineRun[] = [];
  let slot = 0;
  let start = 0;
  units.forEach(({piece}) => {
    const end = start + piece.text.length;
    while (slot < slots.length && slots[slot].at <= start) {
      runs.push(slots[slot++]);
    }
    const last = runs[runs.length - 1];
    const owner = owners.get(piece.leaf);
    if (last?.kind === 'leaf' && last.node === piece.leaf) {
      runs[runs.length - 1] = {...last, text: last.text + piece.text};
    } else if (owner) {
      runs.push({
        kind: 'leaf',
        node: piece.leaf,
        owner,
        text: piece.text,
        at: start,
      });
    }
    start = end;
  });
  runs.push(...slots.slice(slot));
  return runs;
}

/** The values of `signals` that were set rather than left to their default. */
export function overrides<T>(signals: {
  [K in keyof T]: {(): T[K]; isInitial(): boolean};
}): Partial<T> {
  const set: Partial<T> = {};
  for (const key in signals) {
    if (!signals[key].isInitial()) set[key] = signals[key]();
  }
  return set;
}
