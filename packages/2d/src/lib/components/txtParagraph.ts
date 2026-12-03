import type {Gradient, Pattern} from '../partials';
import type {
  BrokenParagraph,
  PaintCall,
  ParagraphContent,
  ParagraphCursor,
  ParagraphItems,
  ParagraphMetrics,
  ParagraphVerticalMetrics,
  PlacedParagraph,
  TextDirection,
} from '../text';
import type {Layout} from './Layout';
import type {TxtRun, TxtRunStyle} from './TxtLayout';
import type {TxtLeaf} from './TxtLeaf';

/** Everything one paragraph of text needs before a width is known. */
export type OwnedParagraph = {
  runs: readonly TxtRun[];
  content: ParagraphContent<Layout | null, TxtRunStyle>;
  items: ParagraphItems;
  metrics: readonly ParagraphMetrics[];
  vertical: ParagraphVerticalMetrics;
  /** Offsets a paint change begins at, which split a piece into paint calls. */
  seams: readonly number[];
  /** Breaks and placements of this paragraph, newest first. */
  broken: {key: unknown[]; broken: BrokenParagraph}[];
  placed: {
    key: unknown[];
    placed: PlacedParagraph;
    paint: PlannedPaint[] | null;
  }[];
};

/** A paint call, the owner span whose paint it takes, and its spacing. */
export type PlannedPaint = {
  call: PaintCall;
  owner: number;
  letterSpacing: string;
  /** The unit an edit moves the call with. */
  unit?: number;
};

/** An owner's paint as the canvas takes it: a colour is serialized once. */
export type RunPaint = {
  fill: string | Gradient | Pattern;
  stroke: string | Gradient | Pattern;
  lineWidth: number;
  strokeFirst: boolean;
  opacity: number;
  /** The owner's transform against the painting root, or `null` at rest. */
  matrix: DOMMatrix | null;
};

export type PlaceRequest = {
  maxWidth: number;
  /** Whether the break pass may wrap, which a probe asks for on its own. */
  textWrap: boolean;
  blockWidth: number;
  blockHeight: number;
  textAlign: CanvasTextAlign | 'justify';
  direction: TextDirection;
  verticalAlign: 'top' | 'middle' | 'bottom';
  /** Where the first lines end, in order. */
  forcedLineEnds?: readonly ParagraphCursor[];
};

export type LeafText = (leaf: TxtLeaf) => string;
