import {
  BBox,
  SignalValue,
  SimpleSignal,
  Vector2,
  clamp,
  isReactive,
  unwrap,
  useLogger,
} from '@canvas-commons/core';
import {
  ContentBoxKey,
  ContentEditState,
  ContentLayout,
  ContentUnit,
  EditDiffer,
  LayoutOf,
  TypedTransitions,
  UnitChange,
  UnitKey,
  UnitPose,
  createUnitKey,
  editDiffer,
  joinText,
  restPose,
  typedFront,
  unitAt,
  unitStarts,
} from '../content';
import {
  CurveProfile,
  createCurveSampler,
  isClosedProfile,
} from '../curves/CurveProfile';
import {getPathProfile} from '../curves/getPathProfile';
import {Segment} from '../curves/Segment';
import {computed, initial, nodeName, signal} from '../decorators';
import {CanvasStyle, Gradient, Pattern} from '../partials';
import type {TextExclusion, TextShapeExclusion} from '../partials/types';
import {useScene2D} from '../scenes/useScene2D';
import {
  ADVANCE_SCALE_ERROR,
  AdvanceMeasurer,
  BrokenParagraph,
  FIT_TOLERANCE,
  FontBox,
  OBJECT_MARKER,
  OverflowWrapMode,
  OwnerSpan,
  PaintCall,
  ParagraphContent,
  ParagraphCursor,
  ParagraphItems,
  ParagraphMetrics,
  ParagraphVerticalMetrics,
  PlacedLine,
  PlacedParagraph,
  PlacedPiece,
  ProbeVerdict,
  SOFT_HYPHEN,
  SegmentGranularity,
  TextDirection,
  WhiteSpaceMode,
  advanceBoundHolds,
  breakParagraph,
  breakParagraphOptimally,
  buildCanvasFontString,
  buildParagraphContent,
  canvasFontSize,
  canvasParagraphMeasurer,
  leastLineCount,
  measureMinContentWidth,
  paintAnchorOf,
  paintCalls,
  paintsText,
  paragraphFitMiss,
  paragraphInk,
  placeParagraph,
  prepareMixedParagraph,
  rangeExtentOf,
  readVerticalMetrics,
  resolveLineHeight,
  scaledParagraphReader,
  searchFitSize,
  segment,
  textLocaleVersion,
} from '../text';
import {fontsVersion, is, requestFontLoad, resolveCanvasStyle} from '../utils';
import {sharedMeasurementContext} from '../utils/measurement';
import {RecentCache} from '../utils/RecentCache';
import {sameKey} from '../utils/sameKey';
import {MeasureMode} from '../utils/yoga';
import {Circle} from './Circle';
import {ContentFloors} from './contentFloors';
import {Curve} from './Curve';
import {Layout} from './Layout';
import {Node} from './Node';
import {LayoutSettlers, SettledBoxes} from './settledLayout';
import {Shape, ShapeProps} from './Shape';
import {
  DefaultTxtTransitions,
  TxtGhost,
  TxtPiece,
  TxtPieces,
  TxtTransitions,
  leafTexts,
} from './txtContent';
import {
  FontComponents,
  RunTypeface,
  TxtLayout,
  TxtRun,
  TxtRunStyle,
} from './TxtLayout';
import {TxtLeaf} from './TxtLeaf';
import {TxtSignal, textOf, txtSignal} from './TxtSignal';
import {ComponentChild, ComponentChildren} from './types';

type TxtChildren = string | Node | (string | Node)[];

export type TxtWrapMode = 'greedy' | 'knuth-plass';

export type {OverflowWrapMode};

/**
 * Function that splits a single word into syllable-like pieces. Pieces are
 * joined with U+00AD (soft hyphen), which the line breaker uses as optional
 * break points.
 */
export type HyphenateFn = (word: string) => string[];

/**
 * A path for {@link Txt.textPath}: SVG path data, a pre-built
 * {@link CurveProfile}, or a live {@link Curve} node. Strings and profiles are
 * read in the `Txt`'s own local space; a `Curve` node is sampled in its space
 * and mapped into the `Txt`'s automatically.
 */
export type TxtPath = CurveProfile | string | Curve;

/**
 * Where each glyph sits across {@link Txt.textPath}: the alphabetic `baseline`
 * (default), an edge keyword (`top` / `middle` / `bottom`), `'smooth'` to push
 * glyphs to the outside of every turn automatically, or a number in `[-1, 1]`
 * (`-1` top, `0` middle, `1` bottom). The number is the tweenable form — animate
 * it directly instead of switching states.
 */
export type PathAlign =
  'baseline' | 'top' | 'middle' | 'bottom' | 'smooth' | number;

/**
 * Unit the text breaks into when laid on {@link Txt.textPath}: `grapheme`
 * (default) places each glyph for the tightest curve following, `word` paints
 * each word as one run so contextual shaping and ligatures survive (at the cost
 * of words staying rigid through a bend).
 */
export type PathSplit = 'grapheme' | 'word';

/**
 * Resolve a non-`smooth` {@link PathAlign} to a normalized cross-path offset
 * (`-1` top, `0` middle, `1` bottom), or `null` for the alphabetic baseline.
 * `smooth` also returns `null` here — it is computed per glyph instead.
 */
function resolvePathAnchor(align: PathAlign): number | null {
  switch (align) {
    case 'baseline':
    case 'smooth':
      return null;
    case 'top':
      return -1;
    case 'middle':
      return 0;
    case 'bottom':
      return 1;
    default:
      return clamp(-1, 1, align);
  }
}

export interface TxtProps extends ShapeProps {
  children?: TxtChildren;
  text?: SignalValue<string>;
  transitions?: SignalValue<Partial<TxtTransitions>>;
  differ?: SignalValue<EditDiffer>;
  autoSize?: SignalValue<boolean>;
  wrapMode?: SignalValue<TxtWrapMode>;
  overflowWrap?: SignalValue<OverflowWrapMode>;
  hyphenate?: SignalValue<HyphenateFn | null>;
  exclusions?: SignalValue<TextExclusion[]>;
  textPath?: SignalValue<TxtPath | null>;
  pathOffset?: SignalValue<number>;
  pathAlign?: SignalValue<PathAlign>;
  pathSmoothness?: SignalValue<number>;
  pathSplit?: SignalValue<PathSplit>;
}

type FragmentStyle = RunTypeface & {
  fill: CanvasStyle;
  stroke: CanvasStyle;
  lineWidth: number;
  strokeFirst: boolean;
  /** Opacity of the owning node relative to the root `Txt`. */
  opacity: number;
};

/**
 * A single styled slice of laid-out text on one line of a {@link Txt}.
 *
 * @remarks
 * `x` is the fragment's left edge in block space (`0` is the left edge of the
 * text block, before the `Txt`'s own anchor is applied). `style` mirrors the
 * owning `Txt` node's text properties at layout time.
 */
export type StyledFragment = {
  text: string;
  x: number;
  style: FragmentStyle;
  /**
   * Set when this fragment is an inline non-text node placeholder. The owning
   * `Txt` derives `inline`'s position from the fragment's slot center.
   */
  inline?: Layout;
  /**
   * Slot width allocated to an inline element. Only set when `inline` is
   * present.
   */
  inlineWidth?: number;
};

/**
 * A single laid-out line of a {@link Txt} block.
 *
 * @remarks
 * `top` is the line box's top edge in block space (`0` is the top of the text
 * block). `height` is the line box height — the tallest line height the runs on
 * it ask for, grown by a taller inline element.
 */
export type TextLine = {
  fragments: StyledFragment[];
  top: number;
  height: number;
};

/**
 * Result of laying out a {@link Txt}.
 *
 * @remarks
 * Returned by {@link Txt.textLines}; the same shape backs the internal
 * measure pipeline used during yoga sizing and `draw()`.
 *
 * - `lines` is one entry per visual line, with its fragments and line box.
 * - `width` / `height` are the natural rendered size of the text block.
 * - `lineHeight` is the base per-line advance before any line grows.
 */
export type TextLayoutResult = {
  lines: TextLine[];
  width: number;
  height: number;
  lineHeight: number;
};

/**
 * A positioned slice of text within a {@link Txt}. Coordinates are in
 * Txt-local center-origin space (the same coordinate system used for `draw()`),
 * so the unit's center is at `(x, y)` relative to the `Txt`'s own position.
 */
export type TextUnit = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  lineIndex: number;
  indexInLine: number;
};

/** One paint of a unit: a range of one piece, under one owner. */
type UnitPart = {
  text: string;
  run: TxtRunStyle;
  /** Pen the part is painted from, relative to the unit's own center. */
  penOffset: number;
  /** Advance the part paints over, so a gap between parts is readable. */
  advance: number;
};

/** A unit of the placed layout, with every paint that covers it. */
type PlacedUnit = {
  unit: TextUnit;
  /** Baseline the unit sits on, in Txt-local coordinates. */
  baseline: number;
  /** Font box of the run the unit begins in, as the preparation read it. */
  box: FontBox;
  parts: UnitPart[];
};

/** A painted stretch of one line: part of one piece, under one owner. */
type PaintedSlice = {
  piece: PlacedPiece;
  span: TxtOwnerSpan;
  start: number;
  end: number;
};

type TxtOwnerSpan = OwnerSpan<Layout | null, TxtRunStyle>;

/** Everything one paragraph of text needs before a width is known. */
type OwnedParagraph = {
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
type PlannedPaint = {
  call: PaintCall;
  owner: number;
  letterSpacing: string;
  /** The unit an edit moves the call with. */
  unit?: number;
};

/** The offset in `text` that `cursor` of its `items` names. */
function cursorOffset(
  items: ParagraphItems,
  text: string,
  {segmentIndex, graphemeIndex}: ParagraphCursor,
): number {
  if (segmentIndex >= items.kinds.length) return text.length;
  const start = items.sourceStarts[segmentIndex];
  if (graphemeIndex === 0) return start;
  const end = items.sourceEnds[segmentIndex];
  const graphemes = segment(text.slice(start, end), 'grapheme');
  return start + (graphemes[graphemeIndex]?.index ?? end - start);
}

/** The cursor of `items` at `offset` in `text`, or `null` where no item or grapheme starts. */
function offsetCursor(
  items: ParagraphItems,
  text: string,
  offset: number,
): ParagraphCursor | null {
  if (offset >= text.length) {
    return {segmentIndex: items.kinds.length, graphemeIndex: 0};
  }
  const segmentIndex = items.sourceStarts.findIndex(
    (start, i) => start <= offset && offset < items.sourceEnds[i],
  );
  if (segmentIndex < 0) return null;
  const start = items.sourceStarts[segmentIndex];
  if (offset === start) return {segmentIndex, graphemeIndex: 0};
  if (!items.breakableFitAdvances[segmentIndex]) return null;
  const end = items.sourceEnds[segmentIndex];
  const graphemeIndex = segment(text.slice(start, end), 'grapheme').findIndex(
    grapheme => start + grapheme.index === offset,
  );
  return graphemeIndex < 0 ? null : {segmentIndex, graphemeIndex};
}

/** How many texts other than the current one a node keeps laid out. */
const TextCacheLimit = 16;

type TextCache<T> = RecentCache<T, readonly ContentUnit<TxtPiece>[]>;

/** A unit an edit moves: its paragraph range, its offset in the text, and where it rests. */
type MovingUnit = {
  key: UnitKey;
  from: number;
  to: number;
  offset: number;
  rest: Vector2;
};

type MovingPaint = {plan: PlannedPaint[]; units: MovingUnit[]};

/** A character run of the text the edits type, and where it sorts. */
type TypedPiece = {
  /** Where it sits in the text now; text an edit removed sits between two characters. */
  at: number;
  /** Where removed text starts in the text its edit removed, which orders the removed text in one place. */
  index: number;
  leaf: TxtLeaf;
  text: string;
  /** The unit of the text now, or the removed unit, it is drawn for. */
  key: UnitKey;
};

/** The text the edits in flight type now. */
type TypedText = {
  units: readonly ContentUnit<TxtPiece>[];
  /** The unit of the text now, or the removed unit, each unit is drawn for. */
  keys: readonly UnitKey[];
  /** The scale it is drawn at: its fit with the line ends it keeps, under {@link Txt.autoSize}. */
  scale: number;
  /** The units of the current text it shows, whose lines it keeps once typed. */
  target: readonly ContentUnit<TxtPiece>[];
  /** The first edit only appends, so the target is drawn with each unit revealed. */
  appends: boolean;
  /** The text differs from the source of the newest edit. */
  started: boolean;
};

/** A layout that places every unit at the origin, for a pose read only for what it reveals. */
const StillLayout: ContentLayout = {
  size: Vector2.zero,
  caret: () => Vector2.zero,
  position: () => Vector2.zero,
};

/** A text laid out against the box drawn now. */
type DrawnText = {
  paragraph: OwnedParagraph | null;
  placed: PlacedParagraph | null;
  /** Its layout from the block's top left, which only a new placement or size rebuilds. */
  block: TxtLayout;
  layout: TxtLayout;
};

/** One run of text to paint and the unit an edit draws it for. */
type TextStroke = {
  text: string;
  pen: Vector2;
  font: string;
  letterSpacing: string;
  style: RunPaint;
  pose: UnitPose | null;
  range: readonly [number, number] | null;
  /** Where the boundary before a character offset of `text` is drawn, from `pen`. */
  edge: (offset: number) => number;
};

/** How far a clip for part of a glyph run reaches above and below its baseline. */
const ClipReach = 1e4;

/** The part of a run of `length` characters at `start` that `reveal` of the unit `[from, to)` shows, or `null` for all of it. */
function shownWindow(
  reveal: readonly [number, number],
  from: number,
  to: number,
  start: number,
  length: number,
): [number, number] | null {
  if (reveal[0] <= 0 && reveal[1] >= 1) return null;
  const size = to - from;
  return [
    clamp(0, length, from + reveal[0] * size - start),
    clamp(0, length, from + reveal[1] * size - start),
  ];
}

/** The paragraph offset of the first character `call` draws; a hyphen draws the one before its break. */
function callStart(call: PaintCall): number {
  return call.hyphen ? call.start - 1 : call.start;
}

/** `offset`, moved back off the low half of a surrogate pair. */
function codePointStart(text: string, offset: number): number {
  const code = text.charCodeAt(offset);
  return offset > 0 && code >= 0xdc00 && code <= 0xdfff ? offset - 1 : offset;
}

/** An owner's paint as the canvas takes it: a colour is serialized once. */
type RunPaint = {
  fill: string | Gradient | Pattern;
  stroke: string | Gradient | Pattern;
  lineWidth: number;
  strokeFirst: boolean;
  opacity: number;
  /** The owner's transform against the painting root, or `null` at rest. */
  matrix: DOMMatrix | null;
};

/** A paragraph autoSize prepared, and the fits read from it, newest first. */
type Preparation = {
  key: unknown[];
  paragraph: OwnedParagraph;
  fits: {key: unknown[]; size: number}[];
};

type PlaceRequest = {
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

const LAYOUT_CACHE_SIZE = 6;

/**
 * Breaks an exclusion layout may take to agree with the box height it was
 * broken against; a layout that has not settled keeps the lowest box it saw.
 */
const EXCLUSION_HEIGHT_PASSES = 4;

type LeafText = (leaf: TxtLeaf) => string;

const CurrentLeafText: LeafText = leaf => textOf(leaf.text());

/** The layout root whose yoga pass places `node`. */
function layoutRootOf(node: Layout): Layout {
  let root = node;
  while (!root.isLayoutRoot()) {
    const parent = root.findAncestor(is(Layout));
    if (parent === null) break;
    root = parent;
  }
  return root;
}

const NO_BOX = {left: 0, top: 0, width: 0, height: 0};

/**
 * Center-origin box of a node yoga places, and its position in its parent, as
 * its layout root's last finished pass left them. Reading them subscribes to
 * nothing, so a pass that is still computing can ask.
 */
function settledGeometry(node: Layout): {position: Vector2; size: Vector2} {
  const box = SettledBoxes.get(node) ?? NO_BOX;
  const ancestor = node.findAncestor(is(Layout));
  const parent = ancestor ? SettledBoxes.get(ancestor) : undefined;
  const anchor = node.anchor();
  return {
    size: new Vector2(box.width, box.height),
    position: new Vector2(
      box.left + (box.width / 2) * (1 + anchor.x) - (parent?.width ?? 0) / 2,
      box.top + (box.height / 2) * (1 + anchor.y) - (parent?.height ?? 0) / 2,
    ),
  };
}

/** {@link Layout.localToParent} of a node yoga places, from its settled box. */
function settledLocalToParent(node: Layout): DOMMatrix {
  const {position, size} = settledGeometry(node);
  const matrix = new DOMMatrix();
  matrix.translateSelf(position.x, position.y);
  matrix.rotateSelf(0, 0, node.rotation());
  matrix.scaleSelf(node.scale.x(), node.scale.y());
  matrix.skewXSelf(node.skew.x());
  matrix.skewYSelf(node.skew.y());
  const translate = node.translate();
  matrix.translateSelf(translate.x, translate.y);
  const anchor = size.mul(node.anchor()).scale(-0.5);
  matrix.translateSelf(anchor.x, anchor.y);
  return matrix;
}

/** Points of an ellipse inside a centered box, no more than 8px apart. */
function ellipseOutline(size: Vector2): Vector2[] {
  const steps = Math.max(8, Math.ceil((Math.PI * (size.x + size.y)) / 2 / 8));
  const points: Vector2[] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    points.push(
      new Vector2(
        (Math.cos(angle) * size.x) / 2,
        (Math.sin(angle) * size.y) / 2,
      ),
    );
  }
  return points;
}

/** Nested nodes already warned that their sizing props do nothing. */
const WarnedSizing = new WeakSet<Txt>();

/**
 * A paragraph of text. A nested `Txt` is a span of its root's paragraph.
 *
 * @remarks
 * A nested `Txt` does not lay itself out, and ignores its `width`, `height`
 * and `padding`. Its `size()` is the extent of the pieces it owns in the
 * root's placement, from the first line's top to the last line's bottom, in
 * its own space, and its `cacheBBox()` is that box around its text. Its
 * `position()` is the offset its own `x` and `y` give from its parent's
 * center, as for any node outside a flex layout. Its text queries read the
 * root's placement: `textLines()` from the top left of its extent, and the
 * units of `textWords()` and `split()` in its own space.
 */
@nodeName('Txt')
export class Txt extends Shape {
  /**
   * Create a bold text node.
   *
   * @remarks
   * This is a shortcut for
   * ```tsx
   * <Txt fontWeight={700} />
   * ```
   *
   * @param props - Additional text properties.
   */
  public static b(props: TxtProps) {
    return new Txt({...props, fontWeight: 700});
  }

  /**
   * Create an italic text node.
   *
   * @remarks
   * This is a shortcut for
   * ```tsx
   * <Txt fontStyle={'italic'} />
   * ```
   *
   * @param props - Additional text properties.
   */
  public static i(props: TxtProps) {
    return new Txt({...props, fontStyle: 'italic'});
  }

  /**
   * How every text node shows its edits, unless a node or an edit says
   * otherwise.
   */
  public static defaultTransitions: TxtTransitions = DefaultTxtTransitions;

  /**
   * How every text node plans an edit that diffs, unless a node or an edit
   * says otherwise: a kept run of fewer than three words between two changes
   * is replaced with them.
   */
  public static defaultDiffer: EditDiffer = editDiffer({minKeptWords: 3});

  /**
   * The text of this node and of its spans; edit offsets count UTF-16 units of this node's own text.
   *
   * @example
   * ```ts
   * yield* txt().text.replace([6, 11], 'there', 1);
   * yield* txt().text.edit(1)`Hello ${replace('there', 'world')}!`;
   * ```
   */
  @initial('')
  @txtSignal()
  declare public readonly text: TxtSignal<this>;

  /** How this node shows its edits, over {@link Txt.defaultTransitions}; see {@link Code.transitions}. */
  @initial({})
  @signal()
  declare public readonly transitions: SimpleSignal<
    Partial<TxtTransitions>,
    this
  >;

  /** How this node plans an edit that diffs; see {@link Code.differ}. */
  @initial(() => Txt.defaultDiffer)
  @signal()
  declare public readonly differ: SimpleSignal<EditDiffer, this>;

  /** @internal The transitions of a whole-text tween: typed under the built-in default, else the class transitions, under those of the node. */
  public textTweenTransitions(): TxtTransitions {
    const base =
      Txt.defaultTransitions === DefaultTxtTransitions
        ? TypedTransitions
        : Txt.defaultTransitions;
    return {...base, ...this.transitions()};
  }

  /** The transitions this node uses, over the class defaults. */
  @computed()
  public resolvedTransitions(): TxtTransitions {
    return {...Txt.defaultTransitions, ...this.transitions()};
  }

  /** @internal The root that lays out and paints this node's text. */
  public textRoot(): Txt {
    return this.rootTxt();
  }

  /** @internal The leaves of this node and its spans, in reading order. */
  @computed()
  public textLeaves(): TxtLeaf[] {
    const leaves: TxtLeaf[] = [];
    const walk = (node: Node) => {
      for (const child of node.children()) {
        if (child instanceof TxtLeaf) {
          leaves.push(child);
        } else if (child instanceof Txt) {
          walk(child);
        }
      }
    };
    walk(this);
    return leaves;
  }

  /** @internal Where the units of this root's text are laid out now, from the top left of its block. */
  public layoutText(units: readonly ContentUnit<TxtPiece>[]): TxtLayout {
    return this.drawnText(units).block;
  }

  /** A text of this root laid out by the one layout of the node, against the box drawn now. */
  private drawnText(units: readonly ContentUnit<TxtPiece>[]): DrawnText {
    const texts = this.drawnTexts();
    let found = texts.get(units);
    if (!found) {
      found =
        units === this.text.context.units() &&
        this.drawnScale() === this.effectiveScale()
          ? this.drawn(
              this.paragraph(),
              this.placement(),
              this.placedTextLayout(),
            )
          : this.layOut(units, this.paragraphOf(units));
      texts.set(units, found);
    }
    return found;
  }

  private layOut(
    units: readonly ContentUnit<TxtPiece>[],
    paragraph: OwnedParagraph | null,
    forcedLineEnds: readonly ParagraphCursor[] = [],
  ): DrawnText {
    const placed = this.placeWith(paragraph, {
      ...this.placeRequest(),
      forcedLineEnds,
    });
    return this.drawn(
      paragraph,
      placed,
      this.textLayoutOf(units, paragraph, placed),
    );
  }

  private drawn(
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
    block: TxtLayout,
  ): DrawnText {
    return {
      paragraph,
      placed,
      block,
      layout: block.at(this.blockOrigin()),
    };
  }

  /** The texts laid out against the box drawn now, by their units. */
  @computed()
  private drawnTexts(): TextCache<DrawnText> {
    this.placement();
    this.blockOrigin();
    this.drawnScale();
    return new RecentCache(TextCacheLimit);
  }

  /** The motion key of the scale {@link autoSize} fits the text at, which glides as a point. */
  private readonly fitKey = createUnitKey();

  /** The layout of each placement from the block's top left, for the units and size it was laid out with. */
  private readonly blockLayouts = new WeakMap<PlacedParagraph, TxtLayout>();

  /** The scale every text of a frame is drawn at: the fit of the text, gliding while edits change it. */
  @computed()
  private drawnScale(): number {
    const scale = this.fitScaleOf(
      this.text.context.units(),
      this.drawnFitBox(),
    );
    const motion = this.text.context.motion;
    if (!this.fitBox() || !motion.entries.has(this.fitKey)) return scale;
    return motion.pose(
      this.fitKey,
      restPose(new Vector2(scale, 0)),
      this.resolvedTransitions(),
      units => ({
        size: Vector2.zero,
        caret: () => Vector2.zero,
        position: () => undefined,
        pivots: () => this.fitPivot(units),
      }),
    ).position.x;
  }

  /** The scale `units` fit at, keyed as a point for the motion. */
  private fitPivot(
    units: readonly ContentUnit<TxtPiece>[],
  ): Map<UnitKey, Vector2> {
    return this.fitBox()
      ? new Map([
          [
            this.fitKey,
            new Vector2(this.fitScaleOf(units, this.drawnFitBox()), 0),
          ],
        ])
      : new Map();
  }

  /** The box inside the padding drawn now, when {@link autoSize} fits the text. */
  private drawnFitBox(): Vector2 | null {
    return this.fitBox() && super.computedSize().sub(this.paddingTotal());
  }

  /** The scale `units` fit `box` at. */
  private fitScaleOf(
    units: readonly ContentUnit<TxtPiece>[],
    box: Vector2 | null,
  ): number {
    const set = this.fitBox();
    if (!box || !set) return this.effectiveScale();
    if (units === this.text.context.units() && box.exactlyEquals(set)) {
      return this.effectiveScale();
    }
    const fits = this.fits();
    const found = fits.get(units);
    if (found?.box.exactlyEquals(box)) return found.scale;
    const leaves = this.textLeaves();
    const texts = leafTexts(leaves, units);
    const scale = this.scaleWithText(
      leaf => texts[leaves.indexOf(leaf)] ?? '',
      box,
    );
    fits.set(units, {box, scale});
    return scale;
  }

  /** The scales texts fit a box at, by their units. */
  @computed()
  private fits(): TextCache<{box: Vector2; scale: number}> {
    this.effectiveScale();
    return new RecentCache(TextCacheLimit);
  }

  /** The prepared paragraph of `units` at `scale`. */
  private paragraphOf(
    units: readonly ContentUnit<TxtPiece>[],
    scale = this.drawnScale(),
  ): OwnedParagraph | null {
    if (
      units === this.text.context.units() &&
      scale === this.effectiveScale()
    ) {
      return this.paragraph();
    }
    const paragraphs = this.paragraphs();
    const found = paragraphs.get(units);
    if (found?.scale === scale) return found.paragraph;
    const leaves = this.textLeaves();
    const texts = leafTexts(leaves, units);
    const paragraph = this.paragraphWithScale(
      scale,
      leaf => texts[leaves.indexOf(leaf)] ?? '',
    );
    paragraphs.set(units, {scale, paragraph});
    return paragraph;
  }

  /** The paragraphs of texts other than the current one, by their units. */
  @computed()
  private paragraphs(): TextCache<{
    scale: number;
    paragraph: OwnedParagraph | null;
  }> {
    this.paragraph();
    return new RecentCache(TextCacheLimit);
  }

  /** The box `units` take when they wrap at `maxWidth`. */
  private naturalLayout(maxWidth: number): LayoutOf<TxtPiece> {
    return units => ({
      size: this.naturalSize(this.paragraphOf(units), maxWidth),
      caret: () => Vector2.zero,
      position: () => undefined,
    });
  }

  /** The box `paragraph` takes when it wraps at `maxWidth`, broken at `forcedLineEnds` too. */
  private naturalSize(
    paragraph: OwnedParagraph | null,
    maxWidth: number,
    forcedLineEnds: readonly ParagraphCursor[] = [],
  ): Vector2 {
    const placed = this.placeWith(paragraph, {
      ...this.naturalRequest(),
      maxWidth,
      forcedLineEnds,
    });
    return placed ? new Vector2(placed.width, placed.height) : Vector2.zero;
  }

  /** The layout of the text as it is placed now, from the block's top left. */
  @computed()
  private placedTextLayout(): TxtLayout {
    return this.textLayoutOf(
      this.text.context.units(),
      this.paragraph(),
      this.placement(),
    );
  }

  private textLayoutOf(
    units: readonly ContentUnit<TxtPiece>[],
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
  ): TxtLayout {
    const size = this.naturalSize(paragraph, this.layoutWrapWidth());
    const found = placed && this.blockLayouts.get(placed);
    if (found?.laysOut(units, size)) return found;
    const layout = new TxtLayout(
      units,
      paragraph?.runs ?? [],
      paragraph?.content ?? null,
      placed,
      Vector2.zero,
      size,
      at =>
        new Map([
          ...this.pivotsOf(this.extentsOf(paragraph, placed, at)),
          ...this.fitPivot(units),
        ]),
    );
    if (placed) this.blockLayouts.set(placed, layout);
    return layout;
  }

  /**
   * Automatically shrink the font to fit the configured `width` and `height`.
   *
   * @remarks
   * When `true`, the rendered font size is the largest whole pixel size at or
   * below `fontSize` whose layout fits the configured box. Requires both
   * `width` and `height` to resolve to concrete pixel numbers; falls back to
   * the raw `fontSize` otherwise.
   *
   * @example
   * ```tsx
   * <Txt autoSize width={400} height={120} fontSize={96}>
   *   This text shrinks to fit the box
   * </Txt>
   * ```
   */
  @initial(false)
  @signal()
  declare public readonly autoSize: SimpleSignal<boolean, this>;

  /**
   * Line-breaking algorithm.
   *
   * @remarks
   * - `'greedy'` (default) — first-fit, one line at a time. Fast.
   * - `'knuth-plass'` — dynamic-programming search for an optimal break
   *   sequence that minimizes a badness score (justification ratio, rivers,
   *   tight lines, soft-hyphen breaks). Each line is scored against the free
   *   segment its own {@link exclusions} bands leave.
   *
   * Named `wrapMode` rather than `wrap` to avoid clashing with the
   * `wrap: FlexWrap` flex signal inherited from {@link Layout}.
   *
   * @example
   * ```tsx
   * <Txt width={400} wrapMode={'knuth-plass'}>{loremIpsum}</Txt>
   * ```
   */
  @initial('greedy')
  @signal()
  declare public readonly wrapMode: SimpleSignal<TxtWrapMode, this>;

  /**
   * What a word wider than the line may do, as CSS `overflow-wrap`.
   *
   * @remarks
   * - `'normal'` (default) — the word stays whole and overflows the box. A
   *   break the word offers of its own (a dash, a soft hyphen) is still taken.
   * - `'anywhere'` — the word breaks at a grapheme so the line fits.
   *
   * @example
   * ```tsx
   * <Txt width={80} overflowWrap={'anywhere'}>indistinguishable</Txt>
   * ```
   */
  @initial('normal')
  @signal()
  declare public readonly overflowWrap: SimpleSignal<OverflowWrapMode, this>;

  /**
   * Word-level hyphenator. Receives a single word and returns an array of
   * syllable-like pieces; pieces are rejoined with U+00AD (soft hyphen), which
   * the line breaker treats as optional break points.
   *
   * @remarks
   * No bundled dictionary — wire in your own (Hyphenopoly, hypher, etc.) or
   * leave this `null` to disable hyphenation.
   *
   * Signals treat raw function values as reactive getters, so set this via a
   * thunk: `hyphenate={() => myHyphenator}` (JSX) or
   * `txt.hyphenate(() => myHyphenator)` (imperative). Calling `txt.hyphenate()`
   * then returns the hyphenator.
   */
  @initial(null)
  @signal()
  declare public readonly hyphenate: SimpleSignal<HyphenateFn | null, this>;

  /**
   * Shapes that text should flow around (CSS `shape-outside`-style obstacles),
   * in Txt-local center-origin coordinates. A `node` exclusion reads its shape
   * from a live {@link Node} and follows that node's transform and size.
   *
   * @remarks
   * Each line is broken against the free segment its own line box leaves, so a
   * taller run or a tall inline element flows around the same shape correctly.
   * A flex layout may place the text, the node, or both: the layout repeats
   * its pass until the text agrees with the boxes it placed. A node the same
   * pass places blocks its box, or the ellipse in it for a full {@link Circle}.
   * When the text's size moves the node (a flex sibling after a text that
   * shrinks, a root that grows around its center), the passes may find no
   * such boxes; the layout then keeps the boxes that give the text the least
   * height, and of those the widest: the text flows around the node where
   * those boxes put it, and the node paints where the text's size then moves
   * it. A tween through such states can jitter, because each frame keeps the
   * best boxes its own passes reach. {@link autoSize} fits the text to the
   * boxes the layout keeps. A node this text's own flow places throws,
   * because its place needs the lines it would shape.
   *
   * @example
   * ```tsx
   * <Rect ref={badge} size={[200, 140]} position={[200, -70]} />
   * <Txt width={800} exclusions={[{kind: 'node', node: badge}]}>
   *   {paragraph}
   * </Txt>
   * ```
   */
  @initial([])
  @signal()
  declare public readonly exclusions: SimpleSignal<TextExclusion[], this>;

  /**
   * Lay the text out along a curve instead of a straight baseline.
   *
   * @remarks
   * Accepts SVG path data, a {@link CurveProfile}, or a live {@link Curve} node.
   * Strings and profiles are read in this node's local (center-origin) space; a
   * `Curve` node is sampled in its own space and mapped into this node's
   * automatically, so the two may sit at different transforms. Only translation,
   * rotation, and uniform scale map correctly — non-uniform scale or shear
   * between the two distorts spacing.
   *
   * Setting a path forces a single line (wrapping, `autoSize`, and embedded
   * newlines are ignored) and disables {@link split} / {@link textWords} and
   * friends. On an open path, glyphs whose advance falls outside it are
   * clipped, not piled at the ends. On a closed path (start and end meet), the
   * text wraps around the loop. {@link pathOffset} slides the run along the
   * arc. `textAlign` anchors it. Reverse the path to flip the text onto the
   * other side (the tangent reverses, so glyphs read upside down along it).
   * Per-glyph rendering drops cross-glyph shaping — set {@link pathSplit} to
   * `word` for scripts that need it. The transforms of nested `Txt` nodes are
   * ignored.
   *
   * Prefer smooth curves. Like SVG `<textPath>`, a sharp corner crowds glyphs on
   * the inside of the turn — each glyph orients to the chord across its advance,
   * which softens the bend but cannot space glyphs evenly past a hard vertex.
   * {@link pathAlign} `'smooth'` leans glyphs to the outside of each turn.
   *
   * Pass a live {@link Curve} node to animate the curve itself — the text
   * re-samples it every frame:
   *
   * @example
   * ```tsx
   * const circle = createRef<Circle>();
   * view.add(<Circle ref={circle} size={400} />);
   * view.add(<Txt textPath={circle} fill={'white'}>orbit</Txt>);
   * ```
   */
  @initial(null)
  @signal()
  declare public readonly textPath: SimpleSignal<TxtPath | null, this>;

  /**
   * Distance in pixels to slide the text along {@link textPath} from its
   * anchored start. Animate this for a marquee-style crawl along the curve.
   * On a closed path the offset wraps around the loop.
   *
   * @example
   * ```tsx
   * yield * label().pathOffset(300, 2);
   * ```
   */
  @initial(0)
  @signal()
  declare public readonly pathOffset: SimpleSignal<number, this>;

  /**
   * Where each glyph rides {@link textPath} across the curve — `baseline`
   * (default), `top` / `middle` / `bottom`, `smooth`, or a number in `[-1, 1]`.
   *
   * @remarks
   * Anchoring to the outside of a turn keeps glyphs from crowding on the inside
   * of a corner. `smooth` does this automatically, biasing each glyph toward the
   * outside in proportion to how hard the path turns under it. The numeric form
   * (`-1` top, `0` middle, `1` bottom) is continuous, so it tweens cleanly —
   * prefer it over switching keyword states mid-animation.
   *
   * @example
   * ```tsx
   * <Txt textPath={wave} pathAlign={'smooth'}>over and under</Txt>
   * ```
   */
  @initial('baseline')
  @signal()
  declare public readonly pathAlign: SimpleSignal<PathAlign, this>;

  /**
   * How hard {@link pathAlign} `'smooth'` leans into a turn — the gain mapping a
   * vertex's signed turn (radians) to the `[-1, 1]` anchor.
   *
   * @remarks
   * At the default `1.4` a ~64° corner saturates to a full top/bottom anchor;
   * raise it to reach the edge on gentler turns, lower it for a subtler lean.
   * No effect unless `pathAlign` is `'smooth'`.
   */
  @initial(1.4)
  @signal()
  declare public readonly pathSmoothness: SimpleSignal<number, this>;

  /**
   * Unit the text breaks into along {@link textPath} — `grapheme` (default) for
   * the tightest curve following, or `word` to keep contextual shaping and
   * ligatures (e.g. Arabic) by painting each word as one run.
   *
   * @remarks
   * Per-glyph rendering paints each grapheme in isolation, which drops
   * cross-glyph shaping; `word` trades some curve fidelity (words stay rigid
   * through a bend) for correct shaping.
   */
  @initial('grapheme')
  @signal()
  declare public readonly pathSplit: SimpleSignal<PathSplit, this>;

  protected getText(): string {
    return this.innerText();
  }

  protected setText(value: SignalValue<string>) {
    const children = this.children();
    let leaf: TxtLeaf | null = null;
    for (const child of children) {
      if (leaf === null && child instanceof TxtLeaf) {
        leaf = child;
      } else {
        child.parent(null);
      }
    }

    if (leaf === null) {
      leaf = new TxtLeaf({text: value});
      leaf.parent(this);
      this.ownedLeaves = [leaf];
    } else {
      leaf.text(value);
      this.ownedLeaves = this.ownedLeaves.includes(leaf) ? [leaf] : [];
    }

    this.setParsedChildren([leaf]);
  }

  protected override setChildren(value: SignalValue<ComponentChildren>) {
    if (this.children.context.raw() === value) {
      return;
    }

    if (typeof value === 'string') {
      this.text(value);
    } else {
      super.setChildren(value);
    }
  }

  protected getLayout(): boolean {
    return true;
  }

  public constructor({children, text, ...props}: TxtProps) {
    super(props);
    if (text == null) {
      this.children(children);
    } else {
      this.text(text);
    }

    this.yogaNode.setMeasureFunc((width, widthMode) =>
      this.measureForYoga(width, widthMode),
    );
    this.measureFuncReady = true;
    ContentFloors.set(this, () => this.contentFloor());
    LayoutSettlers.set(this, {
      reads: () => this.exclusions().some(({kind}) => kind === 'node'),
      settle: () => this.settleExclusions(),
    });
  }

  @computed()
  public override layoutEnabled(): boolean {
    // Nested Txts fold into the outer Txt's inline stream, not yoga siblings.
    if (this.parentTxt()) {
      return false;
    }
    return super.layoutEnabled();
  }

  @computed()
  public override canLayoutChildren(): boolean {
    return false;
  }

  /** A nested Txt transforms about its laid-out box, at its `anchor`. */
  @computed()
  public override localToParent(): DOMMatrix {
    const matrix = super.localToParent();
    const pivot = this.parentTxt() && this.drawnPivot();
    if (!pivot) return matrix;
    const shift = this.size().mul(this.anchor()).scale(0.5).sub(pivot);
    return new DOMMatrix()
      .translateSelf(pivot.x, pivot.y)
      .multiplySelf(matrix)
      .translateSelf(shift.x, shift.y);
  }

  private lastMeasureKey: unknown[] | null = null;
  /** The widths the latest yoga measurements returned, newest first, with the width each wrapped at. */
  private readonly measuredWidths: {width: number; maxWidth: number}[] = [];
  /** Exclusion key the last yoga measurement read, until it is settled. */
  private measuredExclusionKey: unknown[] | null = null;
  private measureFuncReady = false;

  @computed()
  protected override updateLayout() {
    super.updateLayout();
    // The root lays out a nested Txt's text.
    if (this.parentTxt()) return;
    // Yoga caches measure-func results until the node is marked dirty, so a
    // change to any measurement input has to bust the cache.
    const key = [...this.paragraphLayoutKey(), ...this.textBoxKey()];
    const last = this.lastMeasureKey;
    if (
      !last ||
      last.length !== key.length ||
      key.some((value, i) => value !== last[i])
    ) {
      this.lastMeasureKey = key;
      // The super constructor lays out before setMeasureFunc runs; markDirty
      // on a measure-less yoga node aborts, so defer until the func is set.
      if (this.measureFuncReady) {
        this.yogaNode.markDirty();
      }
    }
  }

  @computed()
  protected innerText(): string {
    return this.children()
      .map(child =>
        child instanceof Txt || child instanceof TxtLeaf
          ? textOf(child.text())
          : '',
      )
      .join('');
  }

  @computed()
  protected parentTxt(): Txt | null {
    const parent = this.parent();
    return parent instanceof Txt ? parent : null;
  }

  @computed()
  public override resolvedLineHeight(): number {
    return resolveLineHeight(this.lineHeight(), this.effectiveFontSize());
  }

  @computed()
  public override canvasFont(): string {
    return buildCanvasFontString(
      this.fontStyle(),
      this.fontWeight(),
      this.effectiveFontSize(),
      this.fontFamily(),
    );
  }

  /**
   * Effective font size used for rendering this text block.
   *
   * @remarks
   * Equals {@link fontSize} unless {@link autoSize} is enabled with concrete
   * `width` and `height` — in which case it is {@link fitFontSize}.
   */
  @computed()
  public effectiveFontSize(): number {
    return this.fontSizeWithText(CurrentLeafText);
  }

  /** {@link effectiveFontSize} for the text `textOf` gives each leaf. */
  private fontSizeWithText(textOf: LeafText, box = this.fitBox()): number {
    if (!box) return this.fontSize();
    this.readSettledPass();
    return this.fitSizeWithText(box.x, box.y, textOf);
  }

  /** The box inside the padding {@link autoSize} fits the text to, or `null` when it does not. */
  private fitBox(): Vector2 | null {
    if (this.parentTxt() || this.pathProfile() || !this.autoSize()) return null;
    const width = this.width.context.getter();
    const height = this.height.context.getter();
    if (typeof width !== 'number' || typeof height !== 'number') return null;
    return new Vector2(width, height).sub(this.paddingTotal());
  }

  /** How much every font size of the tree is scaled by {@link autoSize}. */
  @computed()
  private effectiveScale(): number {
    return this.scaleOf(this.effectiveFontSize());
  }

  /** {@link effectiveScale} for the text `textOf` gives each leaf, fit to `box`. */
  private scaleWithText(textOf: LeafText, box: Vector2): number {
    return this.scaleOf(this.fontSizeWithText(textOf, box));
  }

  /** How much a root size of `size` scales every font size of the tree. */
  private scaleOf(size: number): number {
    const raw = this.fontSize();
    return raw > 0 ? size / raw : 1;
  }

  private static runStyleOf(
    owner: Txt,
    scale: number,
    leaf: TxtLeaf | null,
  ): TxtRunStyle {
    const fontComponents: FontComponents = {
      style: owner.fontStyle(),
      weight: owner.fontWeight(),
      size: owner.fontSize() * scale,
      family: owner.fontFamily(),
    };
    const font = buildCanvasFontString(
      fontComponents.style,
      fontComponents.weight,
      fontComponents.size,
      fontComponents.family,
    );
    requestFontLoad(font);
    return {
      node: owner,
      leaf,
      font,
      fontComponents,
      letterSpacing: owner.letterSpacing() * scale,
    };
  }

  /** Opacity of a run's owner relative to this one, which paints them all. */
  private relativeOpacity(owner: Txt): number {
    let value = 1;
    for (
      let node: Txt | null = owner;
      node !== null && node !== this;
      node = node.parentTxt()
    ) {
      value *= node.opacity();
    }
    return value;
  }

  /** The transform of `owner` against this node, or `null` if it adds none. */
  private relativeMatrix(owner: Txt): DOMMatrix | null {
    let matrix = new DOMMatrix();
    let node: Txt | null = owner;
    while (node !== null && node !== this) {
      matrix = node.localToParent().multiply(matrix);
      node = node.parentTxt();
    }
    return node === null || matrix.isIdentity ? null : matrix;
  }

  /** The full style of a run: its typeface and its owner's paint. */
  private styleOf(run: TxtRunStyle): FragmentStyle {
    const {node} = run;
    return {
      font: run.font,
      fontComponents: run.fontComponents,
      letterSpacing: run.letterSpacing,
      fill: node.fill(),
      stroke: node.stroke(),
      lineWidth: node.lineWidth(),
      strokeFirst: node.strokeFirst(),
      opacity: this.relativeOpacity(node),
    };
  }

  /** Every styled run this block paints, in reading order. */
  private runsWithScale(
    scale: number,
    textOf: LeafText = CurrentLeafText,
  ): TxtRun[] {
    // Neither a finished web font load nor a locale change has a signal of
    // its own, and both change what this collects.
    fontsVersion();
    textLocaleVersion();
    const onPath = this.textPath() !== null;
    const dropped = this.droppedObjects();
    const runs: TxtRun[] = [];

    const collect = (node: Node, owner: Txt) => {
      if (node instanceof TxtLeaf) {
        const style = Txt.runStyleOf(owner, scale, node);
        const source = textOf(node);
        // A path forces a single line, so newlines collapse to spaces.
        const raw = onPath ? source.replace(/\n/g, ' ') : source;
        runs.push({
          kind: 'text',
          owner: null,
          paint: style,
          metrics: {font: style.font, letterSpacing: style.letterSpacing},
          text: raw,
        });
      } else if (node instanceof Txt && node !== this) {
        for (const child of node.children()) {
          collect(child, node);
        }
      } else if (node instanceof Layout && !dropped.has(node)) {
        const style = Txt.runStyleOf(owner, scale, null);
        runs.push({
          kind: 'object',
          owner: node,
          paint: style,
          metrics: {font: style.font, letterSpacing: style.letterSpacing},
          width: node.size.x(),
          height: node.size.y(),
        });
      }
    };

    for (const child of this.children()) {
      collect(child, this);
    }

    const hyphenate = this.hyphenate();
    return hyphenate ? Txt.hyphenateRuns(runs, hyphenate) : runs;
  }

  protected override collectAsyncResources() {
    super.collectAsyncResources();
    this.runsWithScale(this.effectiveScale());
  }

  /** Hyphenate whole words across runs, then split them back per run. */
  private static hyphenateRuns(
    runs: readonly TxtRun[],
    hyphenate: HyphenateFn,
  ): TxtRun[] {
    const texts = runs.map(run => (run.kind === 'text' ? run.text : ''));
    const joined = texts.join('');
    const ends: number[] = [];
    let at = 0;
    for (const text of texts) {
      at += text.length;
      ends.push(at);
    }

    const out = texts.map(() => '');
    let run = 0;
    let source = 0;
    const place = (character: string) => {
      while (run < ends.length - 1 && source >= ends[run]) run++;
      out[run] += character;
    };
    for (const seg of segment(joined, 'word')) {
      const parts = seg.isWordLike ? hyphenate(seg.segment) : [seg.segment];
      const written = parts.length <= 1 ? seg.segment : parts.join(SOFT_HYPHEN);
      for (const character of written) {
        if (character === SOFT_HYPHEN && joined[source] !== SOFT_HYPHEN) {
          place(character);
          continue;
        }
        place(character);
        source += character.length;
      }
    }

    return runs.map((one, index) =>
      one.kind === 'text' ? {...one, text: out[index]} : one,
    );
  }

  /** How whitespace and line breaks of the source text are treated. */
  private whiteSpaceMode(): WhiteSpaceMode {
    const wrap = this.textWrap();
    if (wrap === 'pre') return 'pre-wrap';
    return wrap === false ? 'normal' : 'pre-line';
  }

  private paragraphWithScale(
    scale: number,
    textOf: LeafText = CurrentLeafText,
  ): OwnedParagraph | null {
    if (!this.measurementContext()) return null;
    const runs = this.runsWithScale(scale, textOf);
    return runs.length === 0 ? null : this.paragraphOfRuns(runs);
  }

  private paragraphOfRuns(runs: readonly TxtRun[]): OwnedParagraph {
    const whiteSpace = this.whiteSpaceMode();
    const content = buildParagraphContent(runs, whiteSpace);
    const mixed = prepareMixedParagraph(
      content,
      {whiteSpace, wordBreak: this.wordBreak(), metrics: runs[0].metrics},
      canvasParagraphMeasurer,
    );
    const metrics = mixed.preparations.map(one => one.metrics);
    return {
      runs,
      content,
      items: mixed.items,
      metrics,
      vertical: readVerticalMetrics(
        mixed.items,
        metrics,
        this.lineHeight(),
        canvasParagraphMeasurer,
      ),
      seams: Txt.paintSeams(content),
      broken: [],
      placed: [],
    };
  }

  /** Offsets where paint changes, snapped to grapheme boundaries. */
  private static paintSeams(
    content: ParagraphContent<Layout | null, TxtRunStyle>,
  ): number[] {
    if (content.ownerSpans.length < 2) return [];
    const boundaries = new Set(
      segment(content.text, 'grapheme').map(found => found.index),
    );
    boundaries.add(content.text.length);
    const seams: number[] = [];
    for (const span of content.ownerSpans.slice(1)) {
      let at = span.start;
      while (at < content.text.length && !boundaries.has(at)) at++;
      if (
        at > 0 &&
        at < content.text.length &&
        seams[seams.length - 1] !== at
      ) {
        seams.push(at);
      }
    }
    return seams;
  }

  /** The prepared paragraph of the current state, before a width is known. */
  @computed()
  private paragraph(): OwnedParagraph | null {
    const scale = this.effectiveScale();
    return this.fitBox()
      ? this.preparedWithScale(scale)
      : this.paragraphWithScale(scale);
  }

  /** {@link paragraph}, reading boxes settled so far during layout. */
  private passParagraph(): OwnedParagraph | null {
    const box = this.fitBox();
    if (!box || !this.readsSettledBoxes()) return this.paragraph();
    return this.preparedWithScale(this.scaleOf(this.fitFontSize(box.x, box.y)));
  }

  /** Min-content width: the widest unit the paragraph cannot break. */
  private contentFloorOf(textWrap: boolean): number {
    const paragraph = this.passParagraph();
    if (!paragraph) return 0;
    return measureMinContentWidth(paragraph.items, {
      textWrap,
      overflowWrap: this.overflowWrap(),
      inkFit: true,
    });
  }

  /** {@link contentFloorOf} for the wrapping this node really does. */
  @computed()
  private contentFloor(): number {
    return this.contentFloorOf(this.textWrap() !== false);
  }

  /** Every input a break and placement depend on. */
  @computed()
  private paragraphLayoutKey(): unknown[] {
    return [this.passParagraph(), ...this.layoutInputs()];
  }

  /** Every input of a break and a placement beside the paragraph and box. */
  private layoutInputs(): unknown[] {
    return [
      this.wrapMode(),
      this.overflowWrap(),
      this.textWrap(),
      this.textAlign(),
      this.textDirection(),
      this.verticalAlign(),
      ...this.exclusionKey(),
    ];
  }

  /** Why `node`'s shape can't be read yet, or `null` if it can. */
  private exclusionDependency(node: Node): string | null {
    for (
      let current: Node | null = node;
      current !== null && current !== this;
      current = current.parent()
    ) {
      if (
        current instanceof Layout &&
        !(current instanceof Txt) &&
        !(current instanceof TxtLeaf) &&
        current.parent() instanceof Txt &&
        isReactive(current.position.x.context.raw())
      ) {
        return (
          `${current.key} is placed by the text flow. Move ${current.key} ` +
          "out of the text's children"
        );
      }
    }
    return null;
  }

  /** Reject a `node` exclusion this node's own layout would produce. */
  private assertExclusionsIndependent(): void {
    const exclusions = this.exclusions();
    if (exclusions.length === 0) return;
    // Parsing the children is what binds an inline node to its slot.
    this.children();
    for (const exclusion of exclusions) {
      if (exclusion.kind !== 'node') continue;
      const reason = this.exclusionDependency(unwrap(exclusion.node));
      if (reason !== null) {
        throw new Error(
          `A node exclusion of ${this.key} cannot be resolved: ${reason}, ` +
            'or use a rect or polygon exclusion.',
        );
      }
    }
  }

  /** The exclusion set as plain values, for a memo key. */
  private exclusionKey(): unknown[] {
    const exclusions = this.readableExclusions();
    this.assertExclusionsIndependent();
    const key: unknown[] = [exclusions.length];
    for (const exclusion of exclusions) {
      key.push(
        exclusion.kind,
        exclusion.horizontalPadding ?? 0,
        exclusion.verticalPadding ?? 0,
      );
      if (exclusion.kind === 'rect') {
        key.push(exclusion.x, exclusion.y, exclusion.width, exclusion.height);
      } else if (exclusion.kind === 'polygon') {
        key.push(exclusion.points.length);
        for (const point of exclusion.points) key.push(point.x, point.y);
      } else {
        const node = unwrap(exclusion.node);
        const frame = this.relativeAnchorFrame(node);
        key.push(
          node,
          frame.a,
          frame.b,
          frame.c,
          frame.d,
          frame.e,
          frame.f,
          this.anchor.x(),
          this.anchor.y(),
          ...this.anchorShift(node, Vector2.zero),
        );
        for (const point of this.nodeOutline(node)) key.push(point.x, point.y);
      }
    }
    return key;
  }

  /** The exclusions a break reads now. */
  private readableExclusions(): readonly TextExclusion[] {
    const exclusions = this.exclusions();
    if (!this.placedBySameLayout(this) || SettledBoxes.has(this)) {
      return exclusions;
    }
    // Drop `node` exclusions until this layout's first pass settles a box.
    return exclusions.filter(({kind}) => kind !== 'node');
  }

  /** Run the layout pass that settles `node` exclusion boxes. */
  private readSettledPass(): void {
    if (this.readsSettledBoxes()) this.computedSize();
  }

  /** Whether a `node` exclusion reads the boxes of a pass that places this. */
  private readsSettledBoxes(): boolean {
    return (
      !this.isLayoutRoot() &&
      this.exclusions().some(({kind}) => kind === 'node')
    );
  }

  /** {@link Layout.localToParent} without the size-dependent anchor shift. */
  private anchorFreeLocalToParent(): DOMMatrix {
    const position = this.placedBySameLayout(this)
      ? settledGeometry(this).position
      : this.position();
    const matrix = new DOMMatrix();
    matrix.translateSelf(position.x, position.y);
    matrix.rotateSelf(0, 0, this.rotation());
    matrix.scaleSelf(this.scale.x(), this.scale.y());
    matrix.skewXSelf(this.skew.x());
    matrix.skewYSelf(this.skew.y());
    const translate = this.translate();
    if (!translate.exactlyEquals(Vector2.zero)) {
      matrix.translateSelf(translate.x, translate.y);
    }
    return matrix;
  }

  /** Whether `node` sits under this one in the scene graph. */
  private contains(node: Node): boolean {
    for (let current = node.parent(); current; current = current.parent()) {
      if (current === this) return true;
    }
    return false;
  }

  /** Whether `node` shares this pass; read its settled boxes, not signals. */
  private placedBySameLayout(node: Layout): boolean {
    return !node.isLayoutRoot() && layoutRootOf(node) === layoutRootOf(this);
  }

  private frameInParent(node: Node): DOMMatrix {
    return node instanceof Layout && this.placedBySameLayout(node)
      ? settledLocalToParent(node)
      : node.localToParent();
  }

  /** Compose the frames from `node` up to, but not including, `ancestor`. */
  private composeToAncestor(node: Node, ancestor: Node | null): DOMMatrix {
    let matrix = new DOMMatrix();
    let current: Node | null = node;
    while (current && current !== ancestor) {
      matrix = this.frameInParent(current).multiply(matrix);
      current = current.parent();
    }
    return matrix;
  }

  /** Map `node`-local coordinates into this node's anchor frame. */
  private relativeAnchorFrame(node: Node): DOMMatrix {
    if (this.contains(node)) return this.composeToAncestor(node, this);

    const ancestors = new Set<Node>([this]);
    for (let current = this.parent(); current; current = current.parent()) {
      ancestors.add(current);
    }
    let lca: Node | null = node;
    while (lca && !ancestors.has(lca)) lca = lca.parent();

    let txtToLca = this.anchorFreeLocalToParent();
    for (
      let current = this.parent();
      current && current !== lca;
      current = current.parent()
    ) {
      txtToLca = this.frameInParent(current).multiply(txtToLca);
    }

    return txtToLca.inverse().multiply(this.composeToAncestor(node, lca));
  }

  /** The outline a `node` exclusion blocks, in its own coordinates. */
  private nodeOutline(node: Node): Vector2[] {
    if (node instanceof Layout && this.placedBySameLayout(node)) {
      const {size} = settledGeometry(node);
      if (
        node instanceof Circle &&
        Math.abs(node.endAngle() - node.startAngle()) >= 360
      ) {
        return ellipseOutline(size);
      }
      return BBox.fromSizeCentered(size).corners;
    }
    if (node instanceof Curve) {
      const points: Vector2[] = [];
      node.profile().segments.forEach((segment, index) => {
        const steps = Math.max(1, Math.ceil(segment.arcLength / 8));
        for (let i = index === 0 ? 0 : 1; i <= steps; i++) {
          points.push(segment.getPoint(i / steps).position);
        }
      });
      return points;
    }
    return node.cacheBBox().corners;
  }

  /** Sample a `node` exclusion's outline into a block-space polygon. */
  private sampleNodeExclusion(node: Node, size: Vector2): Vector2[] {
    const frame = this.relativeAnchorFrame(node);
    return this.nodeOutline(node).map(point =>
      point.transformAsPoint(frame).add(this.anchorShift(node, size)),
    );
  }

  /** Anchor-free point to center-origin coordinates of a `size` block. */
  private anchorShift(node: Node, size: Vector2): Vector2 {
    if (this.contains(node)) return Vector2.zero;
    const anchor = this.anchor();
    if (!this.placedBySameLayout(this)) return anchor.mul(size).scale(0.5);
    const settled = settledGeometry(this).size;
    return settled.mul(anchor.add(Vector2.one)).sub(size).scale(0.5);
  }

  /** Exclusions converted into the block space the break pass reads. */
  private blockExclusions(
    exclusions: readonly TextExclusion[],
    size: Vector2,
  ): TextShapeExclusion[] {
    const {top, right, bottom, left} = this.padding();
    const half = size.sub(new Vector2(left - right, top - bottom)).scale(0.5);
    const toBlock = (point: Vector2) => point.add(half);
    const resolved: TextShapeExclusion[] = [];

    for (const exclusion of exclusions) {
      const padding = {
        horizontalPadding: exclusion.horizontalPadding,
        verticalPadding: exclusion.verticalPadding,
      };
      if (exclusion.kind === 'rect') {
        const topLeft = toBlock(
          new Vector2(
            exclusion.x - exclusion.width / 2,
            exclusion.y - exclusion.height / 2,
          ),
        );
        resolved.push({
          kind: 'rect',
          x: topLeft.x,
          y: topLeft.y,
          width: exclusion.width,
          height: exclusion.height,
          ...padding,
        });
        continue;
      }
      const points =
        exclusion.kind === 'polygon'
          ? exclusion.points.map(point => new Vector2(point))
          : this.sampleNodeExclusion(unwrap(exclusion.node), size);
      if (points.length === 0) continue;
      resolved.push({kind: 'polygon', points: points.map(toBlock), ...padding});
    }

    return resolved;
  }

  /** Break the paragraph at `maxWidth`, memoized on its inputs. */
  private breakAt(
    paragraph: OwnedParagraph,
    maxWidth: number,
    textWrap = this.textWrap() !== false,
    forcedLineEnds: readonly ParagraphCursor[] = [],
  ): BrokenParagraph {
    const exclusions = this.readableExclusions();
    const key: unknown[] = [
      maxWidth,
      textWrap,
      forcedLineEnds
        .map(
          ({segmentIndex, graphemeIndex}) => `${segmentIndex}:${graphemeIndex}`,
        )
        .join(),
      this.wrapMode(),
      this.overflowWrap(),
      this.textAlign() === 'justify',
      ...this.exclusionKey(),
    ];
    const converge = exclusions.length > 0 && Number.isFinite(maxWidth);
    if (converge) {
      key.push(
        this.height.context.getter(),
        this.minHeight.context.getter(),
        this.maxHeight.context.getter(),
      );
    }
    for (const found of paragraph.broken) {
      if (sameKey(found.key, key)) return found.broken;
    }

    const broken = converge
      ? this.breakConverged(
          paragraph,
          maxWidth,
          exclusions,
          textWrap,
          forcedLineEnds,
        )
      : this.breakAround(paragraph, maxWidth, [], textWrap, forcedLineEnds);
    paragraph.broken.unshift({key, broken});
    paragraph.broken.length = Math.min(
      paragraph.broken.length,
      LAYOUT_CACHE_SIZE,
    );
    return broken;
  }

  private breakAround(
    paragraph: OwnedParagraph,
    maxWidth: number,
    exclusions: readonly TextShapeExclusion[],
    textWrap: boolean,
    forcedLineEnds: readonly ParagraphCursor[],
  ): BrokenParagraph {
    const overflowWrap = this.overflowWrap();
    if (this.wrapMode() === 'knuth-plass' && Number.isFinite(maxWidth)) {
      return breakParagraphOptimally(paragraph.items, {
        maxWidth,
        textWrap,
        overflowWrap,
        justify: this.textAlign() === 'justify',
        exclusions,
        vertical: paragraph.vertical,
        inkFit: true,
        forcedLineEnds,
      });
    }
    return breakParagraph(paragraph.items, {
      maxWidth,
      textWrap,
      overflowWrap,
      exclusions,
      vertical: paragraph.vertical,
      inkFit: true,
      forcedLineEnds,
    });
  }

  /** Break against exclusions placed on this node's own box. */
  private breakConverged(
    paragraph: OwnedParagraph,
    maxWidth: number,
    exclusions: readonly TextExclusion[],
    textWrap: boolean,
    forcedLineEnds: readonly ParagraphCursor[],
  ): BrokenParagraph {
    const declaredHeight = this.height.context.getter();
    const declaredMin = this.minHeight.context.getter();
    const declaredMax = this.maxHeight.context.getter();

    const attempt = (at: number) =>
      this.breakAround(
        paragraph,
        maxWidth,
        this.blockExclusions(exclusions, new Vector2(maxWidth, at)),
        textWrap,
        forcedLineEnds,
      );

    if (typeof declaredHeight === 'number') {
      return attempt(declaredHeight);
    }

    const bound = (at: number) =>
      clamp(
        typeof declaredMin === 'number' ? declaredMin : -Infinity,
        typeof declaredMax === 'number' ? declaredMax : Infinity,
        at,
      );

    let height = bound(paragraph.vertical.lineHeight);
    let broken = attempt(height);
    if (broken.lines.length === 0) return broken;
    let best = broken;
    let bestHeight = Math.max(height, broken.height);
    // Repeat until the box height and the broken content agree, since an
    // auto-height box takes its height from the very content broken against it.
    for (let pass = 1; pass < EXCLUSION_HEIGHT_PASSES; pass++) {
      if (broken.height <= height + 0.5) return {...broken, height};
      height = bound(broken.height);
      broken = attempt(height);
      if (Math.max(height, broken.height) < bestHeight) {
        bestHeight = Math.max(height, broken.height);
        best = broken;
      }
    }
    return broken.height <= height + 0.5
      ? {...broken, height}
      : {...best, height: bestHeight};
  }

  /** The edge an alignment really picks, once the direction resolves it. */
  private static resolvedAlign(
    align: CanvasTextAlign | 'justify',
    direction: TextDirection,
  ): string {
    if (align === 'start') return direction === 'rtl' ? 'right' : 'left';
    if (align === 'end') return direction === 'rtl' ? 'left' : 'right';
    return align;
  }

  private placeWith(
    paragraph: OwnedParagraph | null,
    request: PlaceRequest,
  ): PlacedParagraph | null {
    if (!paragraph) return null;

    const broken = this.breakAt(
      paragraph,
      request.maxWidth,
      request.textWrap,
      request.forcedLineEnds,
    );
    const aligned = Txt.resolvedAlign(request.textAlign, request.direction);
    // A leading-edge line ignores the block width, and a top-aligned block
    // ignores its height, so the node size and the paint share one placement.
    const key: unknown[] = [
      broken,
      aligned === 'left' ? 0 : request.blockWidth,
      request.verticalAlign === 'top' ? 0 : request.blockHeight,
      aligned,
      request.direction,
      request.verticalAlign,
    ];
    for (const found of paragraph.placed) {
      if (sameKey(found.key, key)) return found.placed;
    }

    const placed = placeParagraph(paragraph.items, broken, {
      text: paragraph.content.text,
      metrics: paragraph.metrics,
      vertical: paragraph.vertical,
      textAlign: request.textAlign,
      direction: request.direction,
      verticalAlign: request.verticalAlign,
      blockWidth: request.blockWidth,
      blockHeight: request.blockHeight,
      measurer: canvasParagraphMeasurer,
      keepEndSpaces: this.textWrap() === 'pre',
    });
    paragraph.placed.unshift({key, placed, paint: null});
    paragraph.placed.length = Math.min(
      paragraph.placed.length,
      LAYOUT_CACHE_SIZE,
    );
    return placed;
  }

  /** The layout at its natural size, with no alignment applied. */
  private naturalPlacement(
    maxWidth: number,
    textWrap = this.textWrap() !== false,
  ): PlacedParagraph | null {
    this.readSettledPass();
    return this.placeNaturally(maxWidth, textWrap);
  }

  /** {@link naturalPlacement} inside the layout pass, which settles nothing. */
  private placeNaturally(
    maxWidth: number,
    textWrap: boolean,
  ): PlacedParagraph | null {
    return this.placeWith(this.passParagraph(), {
      ...this.naturalRequest(),
      maxWidth,
      textWrap,
    });
  }

  /** A request for the natural size, with no alignment applied. */
  private naturalRequest(): PlaceRequest {
    return {
      maxWidth: Number.POSITIVE_INFINITY,
      textWrap: this.textWrap() !== false,
      blockWidth: Number.POSITIVE_INFINITY,
      blockHeight: 0,
      textAlign: 'left',
      direction: 'ltr',
      verticalAlign: 'top',
    };
  }

  private textDirectionValue(): TextDirection {
    return this.textDirection() === 'rtl' ? 'rtl' : 'ltr';
  }

  /**
   * The layout with alignment resolved against the node's own box. Paint,
   * queries, `split` and inline children all read this.
   */
  @computed()
  private placement(): PlacedParagraph | null {
    return this.placeWith(this.drawnParagraph(), this.placeRequest());
  }

  /** {@link paragraph} at the scale the frame draws, which a layout transition of {@link autoSize} changes. */
  @computed()
  private drawnParagraph(): OwnedParagraph | null {
    return this.paragraphOf(this.text.context.units());
  }

  /** A request for the placement against the node's own box. */
  private placeRequest(): PlaceRequest {
    const {x: blockWidth, y: blockHeight} = this.blockSize();
    return {
      maxWidth: this.effectiveMaxWidth(),
      textWrap: this.textWrap() !== false,
      blockWidth,
      blockHeight,
      textAlign: this.textAlign(),
      direction: this.textDirectionValue(),
      verticalAlign: this.verticalAlign(),
    };
  }

  protected positionedLines(): readonly PlacedLine[] {
    return this.placement()?.lines ?? [];
  }

  /** The shared measurement context, or `null` when unavailable. */
  private measurementContext(): CanvasRenderingContext2D | null {
    // Single availability gate: callers branch on this instead of
    // swallowing errors, so a real measurement bug still throws.
    return sharedMeasurementContext();
  }

  private static readonly emptyLayout: TextLayoutResult = {
    lines: [],
    width: 0,
    height: 0,
    lineHeight: 0,
  };

  /** The ink a paint call carries. */
  private static paintOwnerOf(
    paragraph: OwnedParagraph,
    text: string,
    start: number,
    hyphen = false,
  ): number {
    const spans = paragraph.content.ownerSpans;
    // Whitespace has no ink of its own; it takes the ink of the run ahead. A
    // hyphen takes the ink of the run it ends.
    const at = hyphen
      ? start - 1
      : text.trim() === ''
        ? start + text.length
        : start;
    return Txt.ownerIndexAt(spans, Math.min(at, spans[spans.length - 1].start));
  }

  /** Style a fragment carries: {@link paintOwnerOf}'s ink plus its font. */
  private fragmentStyleOf(
    paragraph: OwnedParagraph,
    text: string,
    start: number,
  ): FragmentStyle {
    const spans = paragraph.content.ownerSpans;
    const ink = this.styleOf(
      spans[Txt.paintOwnerOf(paragraph, text, start)].paint,
    );
    const own = Txt.ownerSpanAt(spans, start).paint;
    return {
      ...ink,
      font: own.font,
      fontComponents: own.fontComponents,
      letterSpacing: own.letterSpacing,
    };
  }

  /** The owner span that paints the character at `offset`. */
  private static ownerSpanAt(
    spans: readonly TxtOwnerSpan[],
    offset: number,
  ): TxtOwnerSpan {
    return spans[Txt.ownerIndexAt(spans, offset)];
  }

  private static ownerIndexAt(
    spans: readonly TxtOwnerSpan[],
    offset: number,
  ): number {
    let lo = 0;
    let hi = spans.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (spans[mid].start <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  }

  /** Every painted stretch of one line, cut at pieces and paint seams. */
  private static paintedSlices(
    paragraph: OwnedParagraph,
    piece: PlacedPiece,
  ): PaintedSlice[] {
    if (!paintsText(paragraph.items, piece)) return [];
    const slices: PaintedSlice[] = [];
    let from = piece.sourceStart;
    const cuts = [
      ...paragraph.seams.filter(at => at > from && at < piece.sourceEnd),
      piece.sourceEnd,
    ];
    for (const to of cuts) {
      slices.push({
        piece,
        span: Txt.ownerSpanAt(paragraph.content.ownerSpans, from),
        start: from,
        end: to,
      });
      from = to;
    }
    return slices;
  }

  /** Font box the preparation read for the run a placed piece belongs to. */
  private static fontBoxOf(
    paragraph: OwnedParagraph,
    piece: PlacedPiece,
  ): FontBox {
    return {
      ascent: paragraph.vertical.ascents[piece.item],
      descent: paragraph.vertical.descents[piece.item],
    };
  }

  /** One fragment per owner span of a placed line, as the line reads. */
  private fragmentsOf(
    paragraph: OwnedParagraph,
    line: PlacedLine,
  ): StyledFragment[] {
    const {text, ownerSpans} = paragraph.content;
    const fragments: StyledFragment[] = [];
    let open: {
      span: TxtOwnerSpan;
      start: number;
      text: string;
      x: number;
    } | null = null;
    const flush = () => {
      if (!open) return;
      fragments.push({
        text: open.text,
        x: open.x,
        style: this.fragmentStyleOf(paragraph, open.text, open.start),
      });
      open = null;
    };

    for (const piece of line.pieces) {
      if (paragraph.items.kinds[piece.item] === 'inline-box') {
        flush();
        const span = Txt.ownerSpanAt(ownerSpans, piece.sourceStart);
        if (!this.ownsSpan(span)) continue;
        fragments.push({
          text: '',
          x: piece.x,
          style: this.styleOf(span.paint),
          inline: span.owner ?? undefined,
          inlineWidth: piece.advance,
        });
        continue;
      }
      for (const slice of Txt.paintedSlices(paragraph, piece)) {
        if (!this.ownsSpan(slice.span)) continue;
        const x = paintAnchorOf(piece, slice.start, slice.end).penX;
        if (open && open.span === slice.span) {
          open.text += text.slice(slice.start, slice.end);
          open.x = Math.min(open.x, x);
          continue;
        }
        flush();
        open = {
          span: slice.span,
          start: slice.start,
          text: text.slice(slice.start, slice.end),
          x,
        };
      }
      const hyphenSpan = Txt.ownerSpanAt(
        ownerSpans,
        Math.max(piece.sourceStart - 1, 0),
      );
      if (piece.hyphen > 0 && this.ownsSpan(hyphenSpan)) {
        flush();
        fragments.push({
          text: '-',
          x: piece.hyphenX,
          style: this.styleOf(hyphenSpan.paint),
        });
      }
    }
    flush();
    return fragments;
  }

  private layoutResultOf(placed: PlacedParagraph): TextLayoutResult {
    const paragraph = this.paragraph();
    if (!paragraph) return Txt.emptyLayout;
    return {
      lines: placed.lines.map(line => ({
        fragments: this.fragmentsOf(paragraph, line),
        top: line.top,
        height: line.height,
      })),
      width: placed.width,
      height: placed.height,
      lineHeight: paragraph.vertical.lineHeight,
    };
  }

  /**
   * Resolve {@link textPath} to a curve profile, or `null` when unset. For
   * a {@link Curve} node the profile is in the curve's own space; pair it with
   * {@link pathTransform} to map into this node's local space.
   */
  @computed()
  protected pathProfile(): CurveProfile | null {
    const path = this.textPath();
    if (path === null) {
      return null;
    }
    if (typeof path === 'string') {
      return getPathProfile(path);
    }
    if (path instanceof Curve) {
      return path.profile();
    }
    return path;
  }

  /**
   * Matrix mapping {@link pathProfile} coordinates into this node's local space.
   * Identity for string and profile paths (already local); the curve→Txt
   * transform for a live {@link Curve} node.
   */
  @computed()
  protected pathTransform(): DOMMatrix {
    const path = this.textPath();
    if (path instanceof Curve) {
      return this.worldToLocal().multiply(path.localToWorld());
    }
    return new DOMMatrix();
  }

  /**
   * Linear scale of {@link pathTransform} — local pixels per unit of path arc
   * length. Keeps glyph advances (px) in step with path distance when the curve
   * sits at a different scale. Non-uniform scale and shear are unsupported.
   */
  @computed()
  protected pathScale(): number {
    const m = this.pathTransform();
    return (Math.hypot(m.a, m.b) + Math.hypot(m.c, m.d)) / 2 || 1;
  }

  /**
   * Arc length of the resolved {@link textPath} in this node's local pixels, or
   * `0` when no path is set.
   */
  @computed()
  public pathArcLength(): number {
    const profile = this.pathProfile();
    return profile ? profile.arcLength * this.pathScale() : 0;
  }

  /**
   * Bounding box of the resolved {@link textPath} in this node's local space, or
   * `null` when no path is set. Sampled along the arc so curved segments are
   * bounded by the curve itself, not its control hull.
   */
  @computed()
  protected pathBBox(): BBox | null {
    const profile = this.pathProfile();
    if (!profile || profile.segments.length === 0) {
      return null;
    }
    const matrix = this.pathTransform();
    const sample = createCurveSampler(profile);
    const steps = clamp(16, 256, Math.ceil(profile.arcLength / 8));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i <= steps; i++) {
      const point = sample(
        (profile.arcLength * i) / steps,
      ).position.transformAsPoint(matrix);
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    return new BBox(minX, minY, maxX - minX, maxY - minY);
  }

  /** The motion key of the point this node turns about inside its root. */
  private readonly pivotKey = createUnitKey();

  /** The width the text wraps at in the box drawn now, a layout transition included. */
  @computed()
  protected effectiveMaxWidth(): number {
    return this.wrapWidthOf(this.drawnWidth());
  }

  /** The width yoga measures the text at, inside the padding. */
  private layoutWrapWidth(): number {
    return this.wrapWidthOf(this.layoutSize().x);
  }

  /** The width the text wraps at in a box `boxWidth` wide. */
  private wrapWidthOf(boxWidth: number): number {
    if (this.pathProfile() || this.textWrap() === false) {
      return Number.POSITIVE_INFINITY;
    }
    const width = boxWidth - this.paddingTotal().x;
    // A box that shrinks to its text is narrower than the width it wrapped at.
    const measured = this.measuredWidths.find(
      one => Math.abs(one.width - width) < 0.5 && one.maxWidth >= width,
    );
    return measured?.maxWidth ?? width;
  }

  /** The width of the box drawn now, a layout transition included. */
  private drawnWidth(): number {
    return super.computedSize().x;
  }

  /** The padding of each axis, which only a root lays its text inside. */
  private paddingTotal(): Vector2 {
    const {top, right, bottom, left} = this.padding();
    return new Vector2(left + right, top + bottom);
  }

  /** The top left of the box the text is laid out in, in this node's space. */
  private blockOrigin(): Vector2 {
    const {top, left} = this.padding();
    return this.size().scale(-0.5).add(new Vector2(left, top));
  }

  /** The size of the box the text is laid out in. */
  private blockSize(): Vector2 {
    return this.size().sub(this.paddingTotal());
  }

  @computed()
  protected textLayout(): TextLayoutResult {
    if (this.parentTxt()) return this.ownedLayout();
    const placed = this.naturalPlacement(this.effectiveMaxWidth());
    return placed ? this.layoutResultOf(placed) : Txt.emptyLayout;
  }

  private measureForYoga(
    width: number,
    widthMode: number,
  ): {width: number; height: number} {
    if (this.parentTxt()) return {width: 0, height: 0};
    const pathBBox = this.pathBBox();
    if (pathBBox) {
      return {width: pathBBox.width, height: pathBBox.height};
    }
    const maxWidth =
      widthMode === MeasureMode.Undefined ? Number.POSITIVE_INFINITY : width;
    const effectiveMax =
      this.textWrap() === false ? Number.POSITIVE_INFINITY : maxWidth;
    const placed = this.placeNaturally(effectiveMax, this.textWrap() !== false);
    this.measuredExclusionKey = this.exclusionKey();
    if (!placed) return {width: 0, height: 0};
    const box = this.textBox(
      new Vector2(placed.width, placed.height),
      effectiveMax,
    );
    const measured = widthMode === MeasureMode.Exactly ? width : box.x;
    this.measuredWidths.unshift({width: measured, maxWidth: effectiveMax});
    this.measuredWidths.length = Math.min(this.measuredWidths.length, 4);
    return {width: measured, height: box.y};
  }

  /** The box the text edits in flight draw, from the box it measures when it wraps at `maxWidth`. */
  private textBox(measured: Vector2, maxWidth: number): Vector2 {
    const typed = this.typedText();
    if (typed && !typed.appends) return this.typedSize(typed, maxWidth);
    const motion = this.text.context.motion;
    if (!motion.entries.has(ContentBoxKey)) return measured;
    return motion.pose(
      ContentBoxKey,
      restPose(measured),
      this.resolvedTransitions(),
      this.naturalLayout(maxWidth),
    ).position;
  }

  /** What the box of the text edits in flight depends on. */
  private textBoxKey(): unknown[] {
    return [
      this.typedText()?.units,
      ...this.text.context.motion.entries
        .entries(ContentBoxKey)
        .flatMap(entry => [entry, entry.progress()]),
    ];
  }

  /** Mark this node dirty when its exclusion geometry has moved. */
  private settleExclusions(): boolean {
    const measured = this.measuredExclusionKey;
    if (measured === null || sameKey(measured, this.exclusionKey())) {
      return false;
    }
    this.measuredExclusionKey = null;
    this.yogaNode.markDirty();
    return true;
  }

  private ownedLeaves: TxtLeaf[] = [];

  // Exclude explicit children so one leaf cannot occupy two slots.
  private reusableLeaves(array: ComponentChild[]): TxtLeaf[] {
    const explicit = new Set<Node>(
      array.filter((child): child is Node => child instanceof Node),
    );
    const scene = useScene2D();
    return this.ownedLeaves.filter(
      leaf =>
        this.realChildren.includes(leaf) &&
        !explicit.has(leaf) &&
        scene.getNode(leaf.key) === leaf,
    );
  }

  /** Raw reads keep the leaf out of the dependencies of reactive children. */
  private static leafFor(
    reusable: TxtLeaf[],
    index: number,
    text: string,
  ): TxtLeaf {
    const leaf = reusable[index];
    if (!leaf) {
      return new TxtLeaf({text});
    }
    if (leaf.text.context.raw() !== text) {
      leaf.text(text);
    }
    return leaf;
  }

  protected override parseChildren(children: ComponentChildren): Node[] {
    const result: Node[] = [];
    const array = Array.isArray(children) ? children : [children];
    // Only a string child needs a leaf, and only a leaf needs the scene.
    const reusable = array.some(child => typeof child === 'string')
      ? this.reusableLeaves(array)
      : [];
    const usedLeaves: TxtLeaf[] = [];
    for (const child of array) {
      if (child instanceof Txt || child instanceof TxtLeaf) {
        result.push(child);
      } else if (child instanceof Layout) {
        // Bind position to the text slot; an explicit position() later opts
        // the child out of the flow.
        child.position(() => this.inlinePositionOf(child));
        result.push(child);
      } else if (typeof child === 'string') {
        const leaf = Txt.leafFor(reusable, usedLeaves.length, child);
        usedLeaves.push(leaf);
        result.push(leaf);
      }
    }

    this.ownedLeaves = usedLeaves;
    return result;
  }

  @computed()
  protected rootTxt(): Txt {
    return this.parentTxt()?.rootTxt() ?? this;
  }

  /** @internal The inline objects of this node and its spans. */
  public inlineObjects(): Layout[] {
    return this.children().flatMap(child =>
      child instanceof Txt
        ? child.inlineObjects()
        : child instanceof Layout
          ? [child]
          : [],
    );
  }

  /** The offset in the text of `units` before which each inline object sits. */
  private objectSlots(
    units: readonly ContentUnit<TxtPiece>[],
  ): Map<Node, number> {
    const leaves = this.textLeaves();
    const texts = leafTexts(leaves, units);
    const slots = new Map<Node, number>();
    let at = 0;
    const collect = (node: Node) => {
      if (node instanceof TxtLeaf) at += texts[leaves.indexOf(node)].length;
      else if (node instanceof Txt) node.children().forEach(collect);
      else slots.set(node, at);
    };
    this.children().forEach(collect);
    return slots;
  }

  /** The inline objects in text a typed whole-text tween replaces, once its front has passed their slot. */
  @computed()
  private droppedObjects(): ReadonlySet<Node> {
    const {motion} = this.text.context;
    const transitions = this.resolvedTransitions();
    const dropped = new Set<Node>();
    for (const edit of motion.edits.entries('edits')) {
      const removed = this.text.context.removedBy(edit.progress);
      const [replacement] = edit.replacements;
      const layout = {...transitions, ...edit.transitions}.layout;
      if (
        removed.length === 0 ||
        !replacement ||
        layout?.(edit.shape) !== 'typed'
      ) {
        continue;
      }
      const slots = this.objectSlots(edit.source);
      const {front, grows} = typedFront(
        {
          offset: 0,
          removed: replacement.to - replacement.from,
          inserted: replacement.length,
          lead: replacement.from,
          trail: joinText(TxtPieces, edit.source).length - replacement.to,
        },
        edit.progress(),
      );
      for (const object of removed) {
        const slot = slots.get(object);
        if (
          slot === undefined ||
          slot < replacement.from ||
          slot >= replacement.to
        ) {
          continue;
        }
        const at = slot - replacement.from;
        if (grows ? front > at : front <= at) dropped.add(object);
      }
    }
    return dropped;
  }

  /** The pose of each inline object an edit moves: that of the unit that holds its slot. */
  @computed()
  private objectPoses(): ReadonlyMap<Node, {rest: Vector2; pose: UnitPose}> {
    const poses = new Map<Node, {rest: Vector2; pose: UnitPose}>();
    if (this.text.context.motion.entries.size() === 0) return poses;
    for (const [object, slot] of this.objectSlots(this.text.context.units())) {
      const posed = this.offsetPose(slot);
      if (posed) poses.set(object, posed);
    }
    return poses;
  }

  protected override drawChildren(context: CanvasRenderingContext2D) {
    const root = this.rootTxt();
    const dropped = root.droppedObjects();
    const poses = root.objectPoses();
    for (const child of this.sortedChildren()) {
      if (dropped.has(child)) continue;
      const posed = poses.get(child);
      if (!posed) {
        child.render(context);
        continue;
      }
      const {rest, pose} = posed;
      if (pose.opacity <= 0) continue;
      const at = child.position();
      const to = pose.position.add(at.sub(rest).scale(pose.scale));
      context.save();
      context.globalAlpha *= pose.opacity;
      context.translate(to.x, to.y);
      context.scale(pose.scale, pose.scale);
      context.translate(-at.x, -at.y);
      child.render(context);
      context.restore();
    }
  }

  /** Position of an inline child, from its laid-out slot in the root. */
  protected inlinePositionOf(child: Layout): Vector2 {
    const root = this.rootTxt();
    const typed = root.typedLayout();
    const paragraph = typed ? typed.paragraph : root.drawnParagraph();
    if (!paragraph) return Vector2.zero;
    const object = paragraph.content.objects.find(one => one.owner === child);
    if (!object) return Vector2.zero;

    const origin = root.blockOrigin();
    const lines = typed ? (typed.placed?.lines ?? []) : root.positionedLines();
    for (const line of lines) {
      for (const piece of line.pieces) {
        if (piece.sourceStart !== object.at) continue;
        return origin.add(new Vector2(piece.center, line.middle));
      }
    }
    return Vector2.zero;
  }

  /**
   * Every draw the placed layout makes, kept with its placement. A paint-only
   * change re-reads the styles and leaves this list alone.
   */
  @computed()
  private paintPlan(): PlannedPaint[] {
    const paragraph = this.drawnParagraph();
    const placed = this.placement();
    if (!paragraph || !placed) return [];
    const build = () =>
      paintCalls(
        paragraph.items,
        placed,
        paragraph.metrics,
        paragraph.seams,
      ).map(call => ({
        call,
        owner: Txt.paintOwnerOf(
          paragraph,
          call.anchor.text,
          call.start,
          call.hyphen,
        ),
        letterSpacing: `${call.anchor.metrics.letterSpacing}px`,
      }));
    const entry = paragraph.placed.find(one => one.placed === placed);
    if (!entry) return build();
    entry.paint ??= build();
    return entry.paint;
  }

  /** The paint of every owner span, indexed as the paint plan reads it. */
  @computed()
  private runPaints(): RunPaint[] {
    const spans = this.paragraph()?.content.ownerSpans ?? [];
    return spans.map(({paint: {node}}) => this.runPaintOf(node));
  }

  private runPaintOf(node: Txt): RunPaint {
    return {
      fill: Txt.inkOf(node.fill()),
      stroke: Txt.inkOf(node.stroke()),
      lineWidth: node.lineWidth(),
      strokeFirst: node.strokeFirst(),
      opacity: this.relativeOpacity(node),
      matrix: this.relativeMatrix(node),
    };
  }

  private static inkOf(style: CanvasStyle): string | Gradient | Pattern {
    if (style instanceof Gradient || style instanceof Pattern) return style;
    return style === null ? '' : style.serialize();
  }

  protected override applyText(context: CanvasRenderingContext2D) {
    super.applyText(context);
    context.textAlign = 'left';
  }

  protected override draw(context: CanvasRenderingContext2D) {
    if (this.parentTxt()) {
      // The root Txt paints all text; a nested Txt only renders its own
      // inline children (positioned reactively off the root's layout).
      this.drawChildren(context);
      return;
    }

    this.assertExclusionsIndependent();
    this.requestFontUpdate();
    const profile = this.pathProfile();
    if (profile) {
      this.drawAlongPath(context, profile);
      this.drawChildren(context);
      return;
    }

    const strokes = this.strokes();
    if (strokes.length === 0) {
      this.drawChildren(context);
      return;
    }

    context.save();
    this.applyStyle(context);
    this.applyText(context);
    context.textBaseline = 'alphabetic';
    const alpha = context.globalAlpha;
    const resolve = (ink: string | Gradient | Pattern) =>
      typeof ink === 'string' ? ink : resolveCanvasStyle(ink, context);
    // A canvas parses a font or a colour on each set, so an unchanged value
    // is not set again.
    let font: string | null = null;
    let spacing: string | null = null;
    let opacity: number | null = null;
    let fill: ReturnType<typeof resolve> | null = null;
    let stroke: ReturnType<typeof resolve> | null = null;
    let lineWidth: number | null = null;

    for (const {
      text,
      pen,
      font: callFont,
      letterSpacing,
      style,
      pose,
      range,
      edge,
    } of strokes) {
      if (font !== callFont) {
        font = callFont;
        context.font = font;
      }
      if (spacing !== letterSpacing) {
        spacing = letterSpacing;
        context.letterSpacing = spacing;
      }
      const shown = style.opacity * (pose?.opacity ?? 1);
      if (opacity !== shown) {
        opacity = shown;
        context.globalAlpha = alpha * opacity;
      }
      const nextFill = resolve(style.fill);
      if (fill !== nextFill) {
        fill = nextFill;
        context.fillStyle = fill;
      }
      const nextStroke = resolve(style.stroke);
      if (stroke !== nextStroke) {
        stroke = nextStroke;
        context.strokeStyle = stroke;
      }
      if (lineWidth !== style.lineWidth) {
        lineWidth = style.lineWidth;
        context.lineWidth = lineWidth;
      }

      const [start, end] = range ?? [0, text.length];
      const first = codePointStart(text, Math.floor(start));
      const last = codePointStart(text, Math.ceil(end));
      if (last <= first) continue;
      const whole = first === 0 && last === text.length;
      const shownText = whole ? text : text.slice(first, last);
      const {matrix} = style;
      let {x, y} = pen;
      if (matrix) {
        context.save();
        context.transform(
          matrix.a,
          matrix.b,
          matrix.c,
          matrix.d,
          matrix.e,
          matrix.f,
        );
      }
      const scaled = pose !== null && pose.scale !== 1;
      if (scaled) {
        context.save();
        context.translate(x, y);
        context.scale(pose.scale, pose.scale);
        x = 0;
        y = 0;
      }
      const clipped = start % 1 !== 0 || end % 1 !== 0;
      if (clipped) {
        const [left, right] = [edge(start), edge(end)].sort((a, b) => a - b);
        context.save();
        context.beginPath();
        context.rect(x + left, y - ClipReach, right - left, 2 * ClipReach);
        context.clip();
      }
      if (!whole) x += Math.min(edge(first), edge(last));
      if (style.lineWidth <= 0) {
        context.fillText(shownText, x, y);
      } else if (style.strokeFirst) {
        context.strokeText(shownText, x, y);
        context.fillText(shownText, x, y);
      } else {
        context.fillText(shownText, x, y);
        context.strokeText(shownText, x, y);
      }
      if (clipped) context.restore();
      if (scaled) context.restore();
      if (matrix) context.restore();
    }

    context.restore();
    this.drawChildren(context);
  }

  /** Every run of text the frame paints: the text the edits type, or each text placed and posed. */
  private strokes(): TextStroke[] {
    const typed = this.typedText();
    if (typed && !typed.appends) return this.typedStrokes(typed);
    const moving = this.movingPaint();
    const plan = moving?.plan ?? this.paintPlan();
    if (plan.length === 0) return moving ? this.ghostStrokes() : [];
    const paints = this.runPaints();
    const layout = moving
      ? this.drawnText(this.text.context.units()).layout
      : this.placedTextLayout().at(this.blockOrigin());
    const poses = moving && this.movingPoses(moving);
    const strokes: TextStroke[] = [];
    for (const paint of plan) {
      const {unit} = paint;
      const posed =
        unit === undefined || !moving
          ? null
          : (this.fragmentPose(moving.units[unit], paint.call, layout) ??
            poses?.[unit] ??
            null);
      if (posed && posed.pose.opacity <= 0) continue;
      const span = unit === undefined ? undefined : moving?.units[unit];
      strokes.push(
        Txt.strokeOf(paint, layout, paints[paint.owner], posed, span),
      );
    }
    if (moving) strokes.push(...this.ghostStrokes());
    return strokes;
  }

  /** The stroke of `paint` placed by `layout`, moved from `rest` to `pose` and cut to what it reveals of `span`. */
  private static strokeOf(
    {call, letterSpacing}: PlannedPaint,
    layout: TxtLayout,
    style: RunPaint,
    posed: {rest: Vector2; pose: UnitPose} | null = null,
    span?: {from: number; to: number},
  ): TextStroke {
    const pen = layout.origin.add(
      new Vector2(call.anchor.penX, call.line.baseline),
    );
    return {
      text: call.anchor.text,
      pen: posed
        ? posed.pose.position.add(pen.sub(posed.rest).scale(posed.pose.scale))
        : pen,
      font: call.anchor.metrics.font,
      letterSpacing,
      style,
      pose: posed?.pose ?? null,
      range:
        posed && span
          ? shownWindow(
              posed.pose.reveal,
              span.from,
              span.to,
              callStart(call),
              call.anchor.text.length,
            )
          : null,
      edge: Txt.edgeOf(layout, call, pen.x),
    };
  }

  /** Where each character boundary of `call` is drawn, from its pen at `pen`. */
  private static edgeOf(
    layout: TxtLayout,
    call: PaintCall,
    pen: number,
  ): (offset: number) => number {
    if (call.hyphen) return offset => (offset > 0 ? call.anchor.advance : 0);
    const {length} = call.anchor.text;
    const first = layout.paragraphEdge(call.start) - pen;
    // The edge after the last character can be where the next line starts.
    const last =
      Math.abs(first) < Math.abs(first - call.anchor.advance)
        ? call.anchor.advance
        : 0;
    const at = (index: number) =>
      index >= length ? last : layout.paragraphEdge(call.start + index) - pen;
    return offset => {
      const index = Math.floor(offset);
      const before = at(index);
      return offset === index
        ? before
        : before + (offset - index) * (at(index + 1) - before);
    };
  }

  /** The paint plan cut at the units edits move, or `null` with no edit in flight. */
  @computed()
  private movingPaint(): MovingPaint | null {
    const motion = this.text.context.motion;
    if (motion.entries.size() === 0) return null;
    const units = this.text.context.units();
    const drawn = this.drawnText(units);
    const {paragraph, placed, layout} = drawn;
    if (!paragraph || !placed) return {plan: [], units: []};

    const keys = new Set(motion.entries.keys());
    const moving: MovingUnit[] = [];
    let offset = 0;
    for (const {key, piece} of units) {
      const end = offset + piece.text.length;
      if (keys.has(key)) {
        const from = layout.paragraphOffset(offset);
        const to = layout.paragraphOffset(end);
        if (to > from) {
          moving.push({key, from, to, offset, rest: layout.caret(offset)});
        }
      }
      offset = end;
    }
    const unitOf = (call: PaintCall) => {
      const at = callStart(call);
      let low = 0;
      let high = moving.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (moving[middle].from <= at) low = middle;
        else high = middle - 1;
      }
      const found = moving[low];
      return found && found.from <= at && at < found.to ? low : undefined;
    };
    return {
      units: moving,
      plan: this.cutPlan(
        paragraph,
        placed,
        moving.flatMap(({from, to}) => [from, to]),
      ).map(paint => ({...paint, unit: unitOf(paint.call)})),
    };
  }

  /** The paint calls of `placed`, cut at `seams` too. */
  private static plannedPaints(
    paragraph: OwnedParagraph,
    placed: PlacedParagraph,
    seams: readonly number[],
  ): PlannedPaint[] {
    const cuts = [...new Set([...paragraph.seams, ...seams])].sort(
      (a, b) => a - b,
    );
    return paintCalls(paragraph.items, placed, paragraph.metrics, cuts).map(
      call => ({
        call,
        owner: Txt.paintOwnerOf(
          paragraph,
          call.anchor.text,
          call.start,
          call.hyphen,
        ),
        letterSpacing: `${call.anchor.metrics.letterSpacing}px`,
      }),
    );
  }

  /** How a paint call that starts inside its unit, on a later line, is drawn: from its own place in each layout. */
  private fragmentPose(
    unit: MovingUnit,
    call: PaintCall,
    layout: TxtLayout,
  ): {rest: Vector2; pose: UnitPose} | null {
    const within = callStart(call) - unit.from;
    if (within <= 0) return null;
    const rest = layout.caret(unit.offset + within);
    return {
      rest,
      pose: this.text.context.motion.pose(
        unit.key,
        restPose(rest),
        this.resolvedTransitions(),
        undefined,
        within,
      ),
    };
  }

  /** How each unit an edit moves is drawn now. */
  private movingPoses(moving: MovingPaint): {rest: Vector2; pose: UnitPose}[] {
    const motion = this.text.context.motion;
    const transitions = this.resolvedTransitions();
    return moving.units.map(({key, rest}) => ({
      rest,
      pose: motion.pose(key, restPose(rest), transitions),
    }));
  }

  /** How the unit of the current text that holds `offset` is drawn now, or `null` unless edits move the units in place. */
  private offsetPose(offset: number): {rest: Vector2; pose: UnitPose} | null {
    const motion = this.text.context.motion;
    const typed = this.typedText();
    if (motion.entries.size() === 0 || (typed && !typed.appends)) return null;
    const units = this.text.context.units();
    const {layout} = this.drawnText(units);
    let start = 0;
    for (const [index, {key, piece}] of units.entries()) {
      const end = start + piece.text.length;
      if (offset < end || index === units.length - 1) {
        const rest = layout.caret(start);
        return {
          rest,
          pose: motion.pose(key, restPose(rest), this.resolvedTransitions()),
        };
      }
      start = end;
    }
    return null;
  }

  /** The text edits removed, each drawn where the layout of its own source places it. */
  private ghostStrokes(): TextStroke[] {
    const motion = this.text.context.motion;
    const transitions = this.resolvedTransitions();
    const sources = new Map<
      readonly ContentUnit<TxtPiece>[],
      [UnitKey, TxtGhost][]
    >();
    for (const [key, {snapshot}] of motion.ghosts()) {
      const ghosts = sources.get(snapshot.units);
      if (ghosts) ghosts.push([key, snapshot]);
      else sources.set(snapshot.units, [[key, snapshot]]);
    }
    const strokes: TextStroke[] = [];
    for (const [units, ghosts] of sources) {
      const {paragraph, placed, layout} = this.drawnText(units);
      if (!paragraph || !placed) continue;
      const ranges = ghosts.map(([key, {from, to}]) => ({
        key,
        rest: layout.caret(from),
        start: layout.paragraphOffset(from),
        end: layout.paragraphOffset(to),
      }));
      const plan = this.cutPlan(
        paragraph,
        placed,
        ranges.flatMap(({start, end}) => [start, end]),
      );
      for (const {key, rest, start, end} of ranges) {
        const pose = motion.pose(key, restPose(rest), transitions);
        if (pose.opacity <= 0) continue;
        for (const paint of plan) {
          const at = callStart(paint.call);
          if (at < start || at >= end) continue;
          strokes.push(
            Txt.strokeOf(
              paint,
              layout,
              this.ownerPaint(paragraph, paint.owner),
              {rest, pose},
              {from: start, to: end},
            ),
          );
        }
      }
    }
    return strokes;
  }

  /** The text the edits in flight type now, or `null` unless every one of them types. */
  @computed()
  private typedText(): TypedText | null {
    const motion = this.text.context.motion;
    const edits = motion.edits.entries('edits');
    if (edits.length === 0) return null;
    const transitions = this.resolvedTransitions();
    const types = (edit: (typeof edits)[number]) =>
      ({...transitions, ...edit.transitions}).layout?.(edit.shape) === 'typed';
    const [oldest] = edits;
    if (!types(oldest)) return null;

    const shown = (key: UnitKey, text: string) => {
      const {reveal, opacity} = motion.pose(
        key,
        restPose(Vector2.zero),
        transitions,
        () => StillLayout,
      );
      const [first, last] =
        opacity > 0
          ? reveal.map(share =>
              codePointStart(text, Math.round(share * text.length)),
            )
          : [0, 0];
      return {first, last, opacity};
    };
    const pieces: TypedPiece[] = [];
    const current = this.text.context.units();
    const visible: ContentUnit<TxtPiece>[] = [];
    let offset = 0;
    for (const unit of current) {
      const {key, piece} = unit;
      const {length} = piece.text;
      const {first, last, opacity} = motion.entries.has(key)
        ? shown(key, piece.text)
        : {first: 0, last: length, opacity: 1};
      if (opacity > 0) visible.push(unit);
      if (last > first) {
        pieces.push({
          at: offset + first,
          index: 0,
          leaf: piece.leaf,
          text: piece.text.slice(first, last),
          key,
        });
      }
      offset += length;
    }
    for (const [key, {snapshot}] of motion.ghosts()) {
      const {units, from, to} = snapshot;
      const starts = unitStarts(TxtPieces, units);
      const index = unitAt(starts, from);
      const text = units[index].piece.text.slice(
        from - starts[index],
        to - starts[index],
      );
      const {first, last} = shown(key, text);
      const removed = edits.findIndex(
        edit => edit.trips.get(key)?.role === 'leaving',
      );
      const change = edits[removed]?.trips.get(key)?.change;
      if (last <= first || !change) continue;
      pieces.push({
        at: Txt.ghostPlace(edits, removed, change, types(edits[removed])),
        index: change.offset + first,
        leaf: units[index].piece.leaf,
        text: text.slice(first, last),
        key,
      });
    }
    pieces.sort((a, b) => a.at - b.at || a.index - b.index);

    const leaves = this.textLeaves();
    const signature = pieces
      .map(({leaf, text}) => `${leaves.indexOf(leaf)}:${text}`)
      .join('\u0000');
    const units =
      this.typedUnits.get(signature) ??
      pieces.map(({leaf, text}) => ({
        key: createUnitKey(),
        piece: {leaf, text},
      }));
    this.typedUnits.set(signature, units);
    const typedOnce = edits[edits.length - 1].source;
    const shownSignature = visible.map(unit => current.indexOf(unit)).join();
    const kept = this.typedTargets.get(shownSignature);
    const target =
      visible.length === current.length
        ? current
        : kept?.current === current
          ? kept.target
          : visible;
    this.typedTargets.set(shownSignature, {current, target});
    const box = this.fitBox();
    const typed = {
      units,
      target,
      keys: pieces.map(piece => piece.key),
      scale: this.fitScaleOf(units, box),
      appends: oldest.shape.appends,
      started: joinText(TxtPieces, units) !== joinText(TxtPieces, typedOnce),
    };
    return box && typed.started
      ? {...typed, scale: this.typedFit(typed, box)}
      : typed;
  }

  /** The largest scale up to its own fit at which `typed`, kept to the line ends of its target, stays inside `box`. */
  private typedFit(typed: TypedText, box: Vector2): number {
    const step = 1 / this.fontSize();
    const floor = Math.min(typed.scale, this.fitScaleOf(typed.target, box));
    let scale = typed.scale;
    while (
      scale > floor &&
      this.typedSize({...typed, scale}, box.x).y > box.y
    ) {
      scale = Math.max(floor, scale - step);
    }
    return scale;
  }

  /** Where text the edit `removed` took out sits now: before the inserted text a typed front has not passed. */
  private static ghostPlace<TChange>(
    edits: readonly ContentEditState<TxtPiece, TChange>[],
    removed: number,
    change: UnitChange,
    typed: boolean,
  ): number {
    const edit = edits[removed];
    const replacement = edit.replacements.findIndex(
      one => one.from === change.lead,
    );
    const passed = typed
      ? clamp(0, change.inserted, typedFront(change, edit.progress()).front)
      : 0;
    let at = (edit.starts[replacement] ?? 0) + passed - 0.5;
    for (const later of edits.slice(removed + 1)) {
      let shift = 0;
      for (const {from, to, length} of later.replacements) {
        if (at >= to) shift += length - (to - from);
        else if (at > from) shift += Math.min(at - from, length) - (at - from);
      }
      at += shift;
    }
    return at;
  }

  /** The units of the current text each typed text shows, by which units they are. */
  private readonly typedTargets = new RecentCache<{
    current: readonly ContentUnit<TxtPiece>[];
    target: readonly ContentUnit<TxtPiece>[];
  }>(TextCacheLimit);

  /** The units of each typed text, by its text. */
  private readonly typedUnits = new RecentCache<
    readonly ContentUnit<TxtPiece>[]
  >(TextCacheLimit);

  /** The paint plan of each placement cut at the seams read last. */
  private readonly cuts = new WeakMap<
    PlacedParagraph,
    {seams: readonly number[]; plan: PlannedPaint[]}
  >();

  /** The line ends of the target a typed text keeps, for lines the sweep has finished, at `maxWidth`. */
  private typedLineEnds(
    typed: TypedText,
    paragraph: OwnedParagraph,
    maxWidth: number,
  ): ParagraphCursor[] {
    if (!typed.started) return [];
    const kept = this.paragraphOf(typed.target, typed.scale);
    if (!kept) return [];
    const ends: ParagraphCursor[] = [];
    const text = paragraph.content.text;
    const keptText = kept.content.text;
    let common = 0;
    while (
      common < text.length &&
      common < keptText.length &&
      text[common] === keptText[common]
    ) {
      common++;
    }
    for (const {end} of this.breakAt(kept, maxWidth).lines) {
      const at = cursorOffset(kept.items, keptText, end);
      if (at > common) break;
      const cursor = offsetCursor(paragraph.items, text, at);
      if (!cursor) break;
      ends.push(cursor);
    }
    return ends;
  }

  /** The typed text drawn now, or `null` unless the edits in flight lay out a half-typed text. */
  private typedLayout(): DrawnText | null {
    const typed = this.typedText();
    return typed && !typed.appends ? this.typedDrawn(typed) : null;
  }

  /** The typed text laid out by the one layout of the node, against the box drawn now. */
  private typedDrawn(typed: TypedText): DrawnText {
    const texts = this.drawnTexts();
    let found = texts.get(typed.units);
    if (!found) {
      const paragraph = this.paragraphOf(typed.units, typed.scale);
      found = this.layOut(
        typed.units,
        paragraph,
        paragraph
          ? this.typedLineEnds(typed, paragraph, this.placeRequest().maxWidth)
          : [],
      );
      texts.set(typed.units, found);
    }
    return found;
  }

  /** The box the typed text takes when it wraps at `maxWidth`. */
  private typedSize(typed: TypedText, maxWidth: number): Vector2 {
    const paragraph = this.paragraphOf(typed.units, typed.scale);
    return this.naturalSize(
      paragraph,
      maxWidth,
      paragraph ? this.typedLineEnds(typed, paragraph, maxWidth) : [],
    );
  }

  /** The runs of the typed text, each drawn where its own layout places it and posed by its unit, which the layout moves. */
  private typedStrokes(typed: TypedText): TextStroke[] {
    const {paragraph, placed, layout} = this.typedDrawn(typed);
    if (!paragraph || !placed) return [];
    const motion = this.text.context.motion;
    const transitions = this.resolvedTransitions();
    const ends: number[] = [];
    let offset = 0;
    const poses = typed.units.map(({piece}, i) => {
      const rest = layout.caret(offset);
      offset += piece.text.length;
      ends.push(layout.paragraphOffset(offset));
      const pose = motion.pose(
        typed.keys[i],
        restPose(rest),
        transitions,
        () => StillLayout,
      );
      return {rest, pose: {...pose, reveal: restPose(rest).reveal}};
    });
    const strokes: TextStroke[] = [];
    for (const paint of this.cutPlan(paragraph, placed, ends)) {
      const at = callStart(paint.call);
      const posed = poses[ends.findIndex(end => end > at)] ?? null;
      if (posed && posed.pose.opacity <= 0) continue;
      strokes.push(
        Txt.strokeOf(
          paint,
          layout,
          this.ownerPaint(paragraph, paint.owner),
          posed,
        ),
      );
    }
    return strokes;
  }

  /** The paint plan of `placed` cut at `seams` too. */
  private cutPlan(
    paragraph: OwnedParagraph,
    placed: PlacedParagraph,
    seams: readonly number[],
  ): PlannedPaint[] {
    const found = this.cuts.get(placed);
    if (found && sameKey(found.seams, seams)) return found.plan;
    const plan = Txt.plannedPaints(paragraph, placed, seams);
    this.cuts.set(placed, {seams, plan});
    return plan;
  }

  private ownerPaint(paragraph: OwnedParagraph, owner: number): RunPaint {
    return this.runPaintOf(paragraph.content.ownerSpans[owner].paint.node);
  }

  /** Distance along the path where the run begins. */
  private pathAlignBase(arcLength: number, textWidth: number): number {
    const rtl = this.textDirection() === 'rtl';
    const toEnd = arcLength - textWidth;
    switch (this.textAlign()) {
      case 'center':
        return toEnd / 2;
      case 'right':
        return toEnd;
      case 'left':
        return 0;
      case 'end':
        return rtl ? 0 : toEnd;
      case 'start':
        return rtl ? toEnd : 0;
      default:
        // Justify is unsupported on a path and falls back to start.
        return rtl ? toEnd : 0;
    }
  }

  /** Build the `pathAlign: 'smooth'` offset by arc distance. */
  private buildSmoothAnchor(
    profile: CurveProfile,
    matrix: DOMMatrix,
    scale: number,
  ): (distance: number) => number {
    const segments = profile.segments;
    const gain = this.pathSmoothness();
    const tangent = (segment: Segment, t: number) =>
      segment.getPoint(t).normal.flipped.perpendicular.transform(matrix);
    const turnBetween = (incoming: Vector2, outgoing: Vector2) =>
      clamp(
        -1,
        1,
        gain *
          Math.atan2(
            incoming.x * outgoing.y - incoming.y * outgoing.x,
            incoming.x * outgoing.x + incoming.y * outgoing.y,
          ),
      );

    const endAnchor = isClosedProfile(profile)
      ? turnBetween(
          tangent(segments[segments.length - 1], 1),
          tangent(segments[0], 0),
        )
      : 0;

    const distances = [0];
    const anchors = [endAnchor];
    let accumulated = 0;
    for (let i = 0; i < segments.length; i++) {
      if (i > 0) {
        const incoming = tangent(segments[i - 1], 1);
        const outgoing = tangent(segments[i], 0);
        distances.push(accumulated * scale);
        anchors.push(turnBetween(incoming, outgoing));
      }
      accumulated += segments[i].arcLength;
    }
    distances.push(accumulated * scale);
    anchors.push(endAnchor);

    return distance => {
      for (let i = 1; i < distances.length; i++) {
        if (distance <= distances[i]) {
          const span = distances[i] - distances[i - 1] || 1;
          const t = clamp(0, 1, (distance - distances[i - 1]) / span);
          return anchors[i - 1] + (anchors[i] - anchors[i - 1]) * t;
        }
      }
      return anchors[anchors.length - 1];
    };
  }

  private drawAlongPath(
    context: CanvasRenderingContext2D,
    profile: CurveProfile,
  ) {
    const scale = this.pathScale();
    const arcLength = profile.arcLength * scale;
    if (arcLength <= 0 || profile.segments.length === 0) {
      return;
    }

    const matrix = this.pathTransform();
    const lines = this.positionedLines();
    const blockWidth = this.size().x;
    const alignBase = this.pathAlignBase(arcLength, this.textLayout().width);
    const offset = this.pathOffset();
    const sample = createCurveSampler(profile);
    const closed = isClosedProfile(profile);
    const wrap = (distance: number) =>
      ((distance % arcLength) + arcLength) % arcLength;

    // Cross-path anchor: -1 top, 0 middle, 1 bottom; null = alphabetic baseline.
    const align = this.pathAlign();
    const smoothAnchorAt =
      align === 'smooth'
        ? this.buildSmoothAnchor(profile, matrix, scale)
        : null;
    const staticAnchor = resolvePathAnchor(align);
    const glyphBaseline = (box: FontBox, anchor: number | null) => {
      if (anchor === null) return 0;
      const {ascent, descent} = box;
      return (ascent - descent) / 2 - (anchor * (ascent + descent)) / 2;
    };

    context.save();
    this.applyStyle(context);
    this.applyText(context);
    context.textBaseline = 'alphabetic';
    const alpha = context.globalAlpha;

    for (const {unit, box, parts} of this.walkUnits(this.pathSplit(), true)) {
      // `unit.x` is aligned against the node's box; the run is aligned again
      // along the arc, so measure the unit from its own line's left edge.
      const lineLeft = (lines[unit.lineIndex]?.left ?? 0) - blockWidth / 2;
      const rawCenter = unit.x - lineLeft + alignBase + offset;
      // Clip overflow rather than letting the sampler clamp glyphs onto the ends.
      if (!closed && (rawCenter < 0 || rawCenter > arcLength)) {
        continue;
      }
      const center = closed ? wrap(rawCenter) : rawCenter;
      // A unit wider than the loop is capped so its chord cannot point backward.
      const half = closed
        ? Math.min(unit.width / 2, arcLength / 2)
        : unit.width / 2;
      const dStart = closed
        ? wrap(center - half)
        : clamp(0, arcLength, center - half);
      const dEnd = closed
        ? wrap(center + half)
        : clamp(0, arcLength, center + half);

      // Sample in increasing order so the sampler's cursor moves forward.
      const startSample = sample(dStart / scale);
      const midPoint = sample(center / scale);
      const endSample = sample(dEnd / scale);
      const startRaw = startSample.position.transformAsPoint(matrix);
      const midRaw = midPoint.position.transformAsPoint(matrix);
      const endRaw = endSample.position.transformAsPoint(matrix);

      // Displace along the raw chord's perpendicular: the chord stays
      // continuous across a sharp vertex (the tangent doesn't), so a glyph
      // sliding through a corner doesn't pop.
      const rawChord = endRaw.sub(startRaw);
      const rawLength = rawChord.magnitude;
      const up =
        rawLength > 0
          ? new Vector2(-rawChord.y / rawLength, rawChord.x / rawLength)
          : Vector2.zero;

      // Orient by the chord between the displaced points, so a ramping `smooth`
      // offset tilts glyphs to follow it (a constant offset stays parallel). The
      // offset rides the position, so the glyph paints at y = 0.
      const offsetFor = (distance: number) =>
        glyphBaseline(
          box,
          smoothAnchorAt ? smoothAnchorAt(distance) : staticAnchor,
        );
      const startP = startRaw.add(up.scale(offsetFor(dStart)));
      const position = midRaw.add(up.scale(offsetFor(center)));
      const endP = endRaw.add(up.scale(offsetFor(dEnd)));

      const chord = endP.sub(startP);
      const angle =
        chord.magnitude > 0.001
          ? chord.radians
          : midPoint.normal.flipped.perpendicular.transform(matrix).radians;

      context.save();
      context.translate(position.x, position.y);
      context.rotate(angle);
      for (const {text, run, penOffset} of parts) {
        const style = this.styleOf(run);
        context.font = style.font;
        context.letterSpacing = `${style.letterSpacing}px`;
        context.globalAlpha = alpha * style.opacity;
        context.fillStyle = resolveCanvasStyle(style.fill, context);
        context.strokeStyle = resolveCanvasStyle(style.stroke, context);
        context.lineWidth = style.lineWidth;

        if (style.lineWidth <= 0) {
          context.fillText(text, penOffset, 0);
        } else if (style.strokeFirst) {
          context.strokeText(text, penOffset, 0);
          context.fillText(text, penOffset, 0);
        } else {
          context.fillText(text, penOffset, 0);
          context.strokeText(text, penOffset, 0);
        }
      }
      context.restore();
    }

    context.restore();
  }

  protected override getCacheBBox(): BBox {
    const lineWidth = this.lineWidth();
    // We take the default value of the miterLimit as 10.
    const miterLimitCoefficient = this.lineJoin() === 'miter' ? 0.5 * 10 : 0.5;
    const stroke = lineWidth * miterLimitCoefficient;

    const pathBBox = this.pathBBox();
    if (pathBBox) {
      // Glyphs rotate with the path, so they overshoot the arc in any
      // direction; pad uniformly by a glyph's height plus the stroke.
      return pathBBox.expand(this.fontSize() + stroke);
    }

    const box = this.parentTxt()
      ? (this.ownedExtent() ?? new BBox())
      : BBox.fromSizeCentered(this.computedSize());
    // Pad vertically for glyphs that overshoot the line box.
    return box.expand([0, this.fontSize() * 0.5]).expand(stroke);
  }

  protected override layoutSize(): Vector2 {
    return this.parentTxt() ? this.computedSize() : super.layoutSize();
  }

  @computed()
  protected override computedSize(): Vector2 {
    if (!this.parentTxt()) return this.rootSize();
    this.warnIgnoredSizing();
    return this.ownedExtent()?.size ?? Vector2.zero;
  }

  /** The box drawn now: in a layout transition, as tall as the text it wraps at the drawn width, unless the height is set. */
  private rootSize(): Vector2 {
    const drawn = super.computedSize();
    if (
      drawn.x === this.layoutSize().x ||
      this.pathProfile() ||
      this.desiredSize().y !== null
    ) {
      return drawn;
    }
    const maxWidth = this.effectiveMaxWidth();
    const placed = this.placeNaturally(maxWidth, this.textWrap() !== false);
    if (!placed) return drawn;
    const box = this.textBox(
      new Vector2(placed.width, placed.height),
      maxWidth,
    );
    return new Vector2(drawn.x, box.y + this.paddingTotal().y);
  }

  /** The position drawn now, which keeps the top of the box {@link rootSize} gives where the layout transition draws it. */
  @computed()
  public override computedPosition(): Vector2 {
    const position = super.computedPosition();
    if (this.parentTxt()) return position;
    const grown = this.computedSize().y - super.computedSize().y;
    if (grown === 0) return position;
    const shift = new Vector2(0, (grown / 2) * (1 + this.anchor.y()));
    return position.add(shift.transform(this.scalingRotationMatrix()));
  }

  /** Warn once when a sizing prop is set on this nested node. */
  private warnIgnoredSizing(): void {
    const {x, y} = this.desiredSize();
    const {top, right, bottom, left} = this.padding();
    const sized =
      x !== null || y !== null || [top, right, bottom, left].some(Boolean);
    if (!sized || WarnedSizing.has(this)) return;
    WarnedSizing.add(this);
    useLogger().warn({
      message: 'A nested Txt ignores width, height and padding.',
      remarks: 'Its root Txt lays out its text. Size the root instead.',
      inspect: this.key,
    });
  }

  /** The box, in root space, of pieces this node or its children own. */
  private ownedExtent(): BBox | null {
    return this.rootTxt().ownedExtents().get(this) ?? null;
  }

  /** Whether this node or a node under it owns `span`. */
  private ownsSpan(span: TxtOwnerSpan): boolean {
    const node = span.paint.node;
    return node === this || this.contains(node);
  }

  /** The root's placed lines that hold ink this node owns. */
  private ownedLines(): readonly PlacedLine[] {
    const root = this.rootTxt();
    const lines = root.positionedLines();
    const spans = root.paragraph()?.content.ownerSpans;
    if (root === this || !spans) return lines;
    return lines.filter(line =>
      line.pieces.some(piece => {
        if (piece.hanging) return false;
        for (
          let index = Txt.ownerIndexAt(spans, piece.sourceStart);
          index < spans.length && spans[index].start < piece.sourceEnd;
          index++
        ) {
          if (this.ownsSpan(spans[index])) return true;
        }
        return false;
      }),
    );
  }

  /** This nested node's owned lines, from its {@link ownedExtent}. */
  private ownedLayout(): TextLayoutResult {
    const root = this.rootTxt();
    const paragraph = root.drawnParagraph();
    const extent = this.ownedExtent();
    if (!paragraph || !extent) return Txt.emptyLayout;
    const corner = extent.position.sub(root.blockOrigin());
    return {
      lines: this.ownedLines().map(line => ({
        fragments: this.fragmentsOf(paragraph, line).map(fragment => ({
          ...fragment,
          x: fragment.x - corner.x,
        })),
        top: line.top - corner.y,
        height: line.height,
      })),
      width: extent.width,
      height: extent.height,
      lineHeight: paragraph.vertical.lineHeight,
    };
  }

  /** The root whose placement a unit query reads. */
  private unitsRoot(): Txt {
    const root = this.rootTxt();
    root.assertExclusionsIndependent();
    return root;
  }

  /** Reject a query that only a root Txt, which lays out the text, answers. */
  private assertRoot(query: string): void {
    if (!this.parentTxt()) return;
    throw new Error(
      `${query}() of ${this.key} has no meaning for a nested Txt, whose ` +
        'root Txt lays out its text. Call it on the root.',
    );
  }

  /** {@link ownedExtent} of every nested node, from one pass on the root. */
  @computed()
  private ownedExtents(): Map<Txt, BBox> {
    return this.extentsOf(
      this.drawnParagraph(),
      this.placement(),
      this.blockOrigin(),
    );
  }

  /** The box of each nested node in `placed`, for a block whose top left is `origin`. */
  private extentsOf(
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
    origin: Vector2,
  ): Map<Txt, BBox> {
    const extents = new Map<Txt, BBox>();
    if (!paragraph || !placed) return extents;
    const spans = paragraph.content.ownerSpans;

    const edges = new Map<Txt, [number, number, number, number]>();
    const credit = (owner: Txt, box: [number, number, number, number]) => {
      for (
        let node: Txt | null = owner;
        node !== null && node !== this;
        node = node.parentTxt()
      ) {
        const edge = edges.get(node);
        if (!edge) {
          edges.set(node, [...box]);
          continue;
        }
        edge[0] = Math.min(edge[0], box[0]);
        edge[1] = Math.max(edge[1], box[1]);
        edge[2] = Math.min(edge[2], box[2]);
        edge[3] = Math.max(edge[3], box[3]);
      }
    };

    for (const line of placed.lines) {
      const top = line.top;
      const bottom = line.top + line.height;
      for (const piece of line.pieces) {
        if (piece.hanging) continue;
        const {sourceStart, sourceEnd} = piece;
        for (
          let index = Txt.ownerIndexAt(spans, sourceStart);
          index < spans.length && spans[index].start < sourceEnd;
          index++
        ) {
          const span = spans[index];
          const whole = span.start <= sourceStart && sourceEnd <= span.end;
          const range = whole
            ? {left: piece.x, right: piece.x + piece.advance}
            : rangeExtentOf(
                piece,
                Math.max(span.start, sourceStart),
                Math.min(span.end, sourceEnd),
              );
          credit(span.paint.node, [range.left, range.right, top, bottom]);
        }
        if (piece.hyphen > 0) {
          const owner = spans[Txt.ownerIndexAt(spans, sourceEnd - 1)];
          credit(owner.paint.node, [
            piece.hyphenX,
            piece.hyphenX + piece.hyphen,
            top,
            bottom,
          ]);
        }
      }
    }

    for (const [node, [left, right, top, bottom]] of edges) {
      extents.set(
        node,
        new BBox(left + origin.x, top + origin.y, right - left, bottom - top),
      );
    }
    return extents;
  }

  private pivotsOf(extents: ReadonlyMap<Txt, BBox>): Map<UnitKey, Vector2> {
    const pivots = new Map<UnitKey, Vector2>();
    for (const [node, box] of extents) {
      pivots.set(node.pivotKey, node.pivotOf(box));
    }
    return pivots;
  }

  /** The point of `box` at this node's `anchor`, which it turns about. */
  private pivotOf(box: BBox): Vector2 {
    return box.center.add(box.size.mul(this.anchor()).scale(0.5));
  }

  /** {@link pivotOf} the owned box, where the root's edits draw it. */
  private drawnPivot(): Vector2 | null {
    const root = this.rootTxt();
    const typed = root.typedLayout();
    if (typed) {
      const box = root
        .extentsOf(typed.paragraph, typed.placed, root.blockOrigin())
        .get(this);
      return box ? this.pivotOf(box) : null;
    }
    const box = this.ownedExtent();
    if (!box) return null;
    return root.text.context.motion.pose(
      this.pivotKey,
      restPose(this.pivotOf(box)),
      root.resolvedTransitions(),
    ).position;
  }

  /**
   * Get the computed lines of the text layout.
   *
   * @remarks
   * Useful for querying word positions, line counts, and other layout data.
   */
  public textLines(): TextLayoutResult {
    this.rootTxt().assertExclusionsIndependent();
    return this.textLayout();
  }

  /**
   * Get the number of lines in the current text layout.
   */
  public lineCount(): number {
    return this.textLines().lines.length;
  }

  /** Walk every line, pairing segmented units with the paints on them. */
  private walkUnits(
    granularity: SegmentGranularity,
    keepPunctuation: boolean,
  ): PlacedUnit[] {
    const root = this.rootTxt();
    const paragraph = root.drawnParagraph();
    const lines = this.ownedLines();
    if (!paragraph) return [];

    const {text, ownerSpans} = paragraph.content;
    const origin = root.blockOrigin().scale(-1);
    const result: PlacedUnit[] = [];

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx];
      const y = line.middle - origin.y;
      const baseline = line.baseline - origin.y;

      const slices: PaintedSlice[] = [];
      const sliceOfPiece: number[] = [];
      const sliceAt: number[] = [];
      let logical = '';
      for (let p = 0; p < line.pieces.length; p++) {
        const inline = line.pieces[p];
        // The slot an inline child holds stands in the segmented text, so no
        // word reaches across it and the gap it leaves survives.
        if (paragraph.items.kinds[inline.item] === 'inline-box') {
          if (this.ownsSpan(Txt.ownerSpanAt(ownerSpans, inline.sourceStart))) {
            logical += OBJECT_MARKER;
          }
          continue;
        }
        for (const slice of Txt.paintedSlices(paragraph, inline)) {
          if (!this.ownsSpan(slice.span)) continue;
          slices.push(slice);
          sliceOfPiece.push(p);
          sliceAt.push(logical.length);
          logical += text.slice(slice.start, slice.end);
        }
      }

      const pending: {unit: PlacedUnit; lastPiece: number}[] = [];
      for (const seg of segment(logical, granularity)) {
        if (seg.segment.length === 0) continue;
        if (granularity === 'word' && !seg.isWordLike) {
          // keepPunctuation keeps units like '.'; split() needs them so no
          // ink is lost, other callers (textWords, etc.) drop them.
          if (/^\s+$/.test(seg.segment) || !keepPunctuation) continue;
        }
        const from = seg.index;
        const to = from + seg.segment.length;

        const covered: {slice: PaintedSlice; start: number; end: number}[] = [];
        let lo = Infinity;
        let hi = -Infinity;
        let lastPiece = 0;
        for (let s = 0; s < slices.length; s++) {
          const slice = slices[s];
          const at = sliceAt[s];
          const length = slice.end - slice.start;
          if (at >= to || at + length <= from) continue;
          const start = slice.start + Math.max(from, at) - at;
          const end = slice.start + Math.min(to, at + length) - at;
          const extent = rangeExtentOf(slice.piece, start, end);
          lo = Math.min(lo, extent.left);
          hi = Math.max(hi, extent.right);
          lastPiece = sliceOfPiece[s];
          covered.push({slice, start, end});
        }
        if (covered.length === 0) continue;

        const center = (lo + hi) / 2;
        pending.push({
          lastPiece,
          unit: {
            box: Txt.fontBoxOf(paragraph, covered[0].slice.piece),
            unit: {
              text: seg.segment,
              x: center - origin.x,
              y,
              width: hi - lo,
              height: line.height,
              lineIndex: lineIdx,
              indexInLine: 0,
            },
            baseline,
            parts: covered.map(({slice, start, end}) => {
              const anchor = paintAnchorOf(slice.piece, start, end);
              return {
                text: text.slice(start, end),
                run: slice.span.paint,
                penOffset: anchor.penX - center,
                advance: anchor.advance,
              };
            }),
          },
        });
      }

      let indexInLine = 0;
      let cursor = 0;
      const emit = (placed: PlacedUnit) => {
        result.push({...placed, unit: {...placed.unit, indexInLine}});
        indexInLine++;
      };
      for (let p = 0; p < line.pieces.length; p++) {
        while (cursor < pending.length && pending[cursor].lastPiece <= p) {
          emit(pending[cursor++].unit);
        }
        const piece = line.pieces[p];
        const run = Txt.ownerSpanAt(ownerSpans, piece.sourceStart);
        if (piece.hyphen <= 0 || !this.ownsSpan(run)) continue;
        emit({
          unit: {
            text: '-',
            x: piece.hyphenX + piece.hyphen / 2 - origin.x,
            y,
            width: piece.hyphen,
            height: line.height,
            lineIndex: lineIdx,
            indexInLine: 0,
          },
          baseline,
          box: Txt.fontBoxOf(paragraph, piece),
          parts: [
            {
              text: '-',
              run: run.paint,
              penOffset: -piece.hyphen / 2,
              advance: piece.hyphen,
            },
          ],
        });
      }
      while (cursor < pending.length) emit(pending[cursor++].unit);
    }

    return result;
  }

  private splitLayout(granularity: SegmentGranularity): TextUnit[] {
    if (this.rootTxt().positionedLines().length === 0) {
      // No real 2D canvas context (e.g. jsdom): widths fall back to zero so
      // callers can still inspect text and order.
      return this.fallbackSplit(granularity);
    }
    return this.walkUnits(granularity, false).map(entry => entry.unit);
  }

  /** Cheap segment-only split for headless environments. */
  private fallbackSplit(granularity: SegmentGranularity): TextUnit[] {
    const runs = this.runsWithScale(1);
    if (runs.length === 0) return [];
    const joined = runs
      .map(run => (run.kind === 'text' ? run.text : ''))
      .join('');
    const lh = this.resolvedLineHeight();
    const result: TextUnit[] = [];
    let indexInLine = 0;
    for (const seg of segment(joined, granularity)) {
      if (granularity === 'word' && seg.isWordLike === false) continue;
      if (seg.segment.length === 0) continue;
      result.push({
        text: seg.segment,
        x: 0,
        y: 0,
        width: 0,
        height: lh,
        lineIndex: 0,
        indexInLine: indexInLine++,
      });
    }
    return result;
  }

  /**
   * Word-level layout info. Each entry is one word with its center position
   * (Txt-local), width, and line index. Whitespace runs are skipped.
   *
   * @remarks
   * {@link textGlyphs} and {@link textSentences} mirror this at grapheme and
   * sentence granularity.
   *
   * @example
   * ```tsx
   * for (const word of label().textWords()) {
   *   view.add(<Circle position={label().position().add(word)} size={8} />);
   * }
   * ```
   */
  public textWords(): TextUnit[] {
    return this.unitsRoot().pathProfile() ? [] : this.wordUnits();
  }

  /**
   * Grapheme-level layout info. One entry per Unicode grapheme cluster, with
   * its center position and width.
   *
   * @remarks
   * Operates at the grapheme level (via `Intl.Segmenter`), not at the
   * rendered-glyph level — rendered ligatures (e.g. `fi` shaped as one glyph)
   * still produce two entries.
   */
  public textGlyphs(): TextUnit[] {
    return this.unitsRoot().pathProfile() ? [] : this.graphemeUnits();
  }

  /**
   * Sentence-level layout info. One entry per sentence span, in reading order.
   */
  public textSentences(): TextUnit[] {
    return this.unitsRoot().pathProfile() ? [] : this.sentenceUnits();
  }

  /**
   * Explode this text into one standalone {@link Txt} per unit, each
   * positioned to reproduce the source render exactly so the pieces can be
   * animated independently.
   *
   * @remarks
   * Each piece is a center-anchored `Txt` in this node's local space carrying
   * its run's font and paint. Mount them under a node that shares this node's
   * transform, then hide the source:
   *
   * ```tsx
   * const pieces = label().split('word');
   * view.add(
   *   <Node
   *     position={label().position()}
   *     rotation={label().rotation()}
   *     scale={label().scale()}
   *   >
   *     {pieces}
   *   </Node>,
   * );
   * label().opacity(0);
   * ```
   *
   * Returns an empty array in headless environments without a 2D canvas (e.g.
   * jsdom). Caveats: grapheme splitting breaks ligature shaping; `'sentence'`
   * on justified lines is sub-pixel-approximate; per-node `filters`, `shadow*`,
   * `cache`, and the transforms of nested `Txt` nodes are not transferred.
   *
   * @param granularity - `'grapheme'` (default), `'word'`, or `'sentence'`.
   */
  public split(granularity: SegmentGranularity = 'grapheme'): Txt[] {
    const root = this.unitsRoot();
    if (root.pathProfile() || root.positionedLines().length === 0) {
      return [];
    }
    return this.walkUnits(granularity, true).map(entry =>
      this.createPiece(entry),
    );
  }

  /** Everything a split piece needs of one owner's paint and typeface. */
  private static pieceStyle(style: FragmentStyle): TxtProps {
    return {
      fontFamily: style.fontComponents.family,
      fontSize: style.fontComponents.size,
      fontStyle: style.fontComponents.style,
      fontWeight: style.fontComponents.weight,
      letterSpacing: style.letterSpacing,
      fill: style.fill,
      stroke: style.stroke,
      lineWidth: style.lineWidth,
      strokeFirst: style.strokeFirst,
      opacity: style.opacity,
    };
  }

  private createPiece(entry: PlacedUnit): Txt {
    // Centering via the piece's own box keeps the center anchor (for
    // rotate/scale) while the pen pins the unit where the source drew it.
    const {unit, parts} = entry;
    const shared: TxtProps = {
      lineCap: this.lineCap(),
      lineJoin: this.lineJoin(),
      lineDash: this.lineDash(),
      lineDashOffset: this.lineDashOffset(),
      textDirection: this.textDirection(),
      textWrap: false,
      textAlign: 'left',
      lineHeight: unit.height,
    };
    const styles = parts.map(part => this.styleOf(part.run));
    // A slot the text flow gave an inline child sits between two parts as a
    // gap, and an empty box of that width holds it open.
    const gapBefore = (index: number) =>
      index === 0
        ? 0
        : parts[index].penOffset -
          (parts[index - 1].penOffset + parts[index - 1].advance);
    const piece =
      parts.length === 1
        ? new Txt({
            ...Txt.pieceStyle(styles[0]),
            ...shared,
            text: parts[0].text,
          })
        : new Txt({
            ...Txt.pieceStyle(styles[0]),
            ...shared,
            opacity: 1,
            children: parts.flatMap((part, index) => {
              const own = new Txt({
                ...Txt.pieceStyle(styles[index]),
                text: part.text,
              });
              const gap = gapBefore(index);
              return gap > FIT_TOLERANCE
                ? [new Layout({width: gap, height: 0}), own]
                : [own];
            }),
          });

    const size = piece.size();
    const penLeft = unit.x + Math.min(...parts.map(part => part.penOffset));
    const own = piece.positionedLines()[0]?.baseline ?? size.y / 2;
    piece.position([penLeft + size.x / 2, entry.baseline - own + size.y / 2]);
    return piece;
  }

  @computed()
  private wordUnits(): TextUnit[] {
    return this.splitLayout('word');
  }

  @computed()
  private graphemeUnits(): TextUnit[] {
    return this.splitLayout('grapheme');
  }

  @computed()
  private sentenceUnits(): TextUnit[] {
    return this.splitLayout('sentence');
  }

  /**
   * Find the tightest container width that still fits all the text.
   *
   * @example
   * ```ts
   * label().width(label().shrinkWrapWidth());
   * ```
   */
  public shrinkWrapWidth(): number {
    this.assertRoot('shrinkWrapWidth');
    this.assertExclusionsIndependent();
    return this.naturalPlacement(Number.POSITIVE_INFINITY)?.width ?? 0;
  }

  /**
   * Binary search for a balanced text width where lines are roughly equal.
   *
   * @param targetLineCount - Optional target line count. If not provided,
   *   uses the natural (single-line) layout count.
   *
   * @example
   * ```ts
   * label().width(label().balancedWidth(2));
   * ```
   */
  public balancedWidth(targetLineCount?: number): number {
    this.assertRoot('balancedWidth');
    this.assertExclusionsIndependent();
    // The probes ask what a wrapping layout would do, whatever `textWrap` is.
    const natural = this.naturalPlacement(Number.POSITIVE_INFINITY, true);
    if (!natural) return 0;

    const target = targetLineCount ?? natural.lines.length;
    if (target <= 1) return natural.width;

    let lo = Math.max(1, this.contentFloorOf(true));
    let hi = natural.width;
    if (hi <= lo) return Math.ceil(hi);

    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const lines = this.naturalPlacement(mid, true)?.lines.length ?? 0;
      if (lines <= target) {
        hi = mid;
      } else {
        lo = mid;
      }
    }

    return Math.ceil(hi);
  }

  /** Place one paragraph in the box and measure how far it reaches past it. */
  private fitMissOf(
    paragraph: OwnedParagraph,
    measurer: AdvanceMeasurer,
    maxWidth: number,
    maxHeight: number,
  ): number {
    const placed = placeParagraph(
      paragraph.items,
      this.breakAt(paragraph, maxWidth),
      {
        text: paragraph.content.text,
        metrics: paragraph.metrics,
        vertical: paragraph.vertical,
        textAlign: this.textAlign(),
        direction: this.textDirectionValue(),
        verticalAlign: this.verticalAlign(),
        blockWidth: maxWidth,
        blockHeight: maxHeight,
        measurer,
        keepEndSpaces: this.textWrap() === 'pre',
      },
    );
    return paragraphFitMiss(
      paragraph.items,
      placed,
      paragraph.metrics,
      paragraph.seams,
      {width: maxWidth, height: maxHeight},
    );
  }

  /** Whether the whole paragraph, really laid out at `size`, fits the box. */
  private fitsAtSize(
    size: number,
    maxWidth: number,
    maxHeight: number,
    textOf: LeafText,
  ): boolean {
    const paragraph = this.paragraphWithScale(this.scaleOf(size), textOf);
    if (!paragraph) return true;
    return (
      this.fitMissOf(paragraph, canvasParagraphMeasurer, maxWidth, maxHeight) <=
      FIT_TOLERANCE
    );
  }

  /** Paragraphs autoSize prepared, newest first, keyed on every input. */
  private preparations: Preparation[] = [];

  private preparedWithScale(scale: number): OwnedParagraph | null {
    return this.preparationWithScale(scale)?.paragraph ?? null;
  }

  private preparationWithScale(
    scale: number,
    textOf: LeafText = CurrentLeafText,
  ): Preparation | null {
    if (!this.measurementContext()) return null;
    const runs = this.runsWithScale(scale, textOf);
    if (runs.length === 0) return null;

    const key: unknown[] = [
      fontsVersion(),
      textLocaleVersion(),
      this.whiteSpaceMode(),
      this.wordBreak(),
      this.lineHeight(),
      runs.length,
    ];
    for (const run of runs) {
      key.push(
        run.kind,
        run.owner,
        run.paint.node,
        run.paint.leaf,
        run.metrics.font,
        run.metrics.letterSpacing,
        run.kind === 'text' ? run.text : run.width,
        run.kind === 'text' ? '' : run.height,
      );
    }

    for (const found of this.preparations) {
      if (sameKey(found.key, key)) return found;
    }
    const prepared: Preparation = {
      key,
      paragraph: this.paragraphOfRuns(runs),
      fits: [],
    };
    this.preparations.unshift(prepared);
    this.preparations.length = Math.min(
      this.preparations.length,
      LAYOUT_CACHE_SIZE,
    );
    return prepared;
  }

  /** A probe that answers a fit by scaling the ceiling preparation. */
  private scaledFitProbe(
    prepared: OwnedParagraph,
    ceiling: number,
    maxWidth: number,
    maxHeight: number,
  ): (size: number) => ProbeVerdict {
    const read = scaledParagraphReader({
      items: prepared.items,
      metrics: prepared.metrics,
      vertical: prepared.vertical,
      lineHeight: this.lineHeight(),
      measurer: canvasParagraphMeasurer,
    });
    const missAt = (scale: number, slack: number) => {
      const scaled = read(scale, slack);
      return this.fitMissOf(
        {
          runs: prepared.runs,
          content: prepared.content,
          seams: prepared.seams,
          items: scaled.items,
          metrics: scaled.metrics,
          vertical: scaled.vertical,
          broken: [],
          placed: [],
        },
        scaled.measurer,
        maxWidth,
        maxHeight,
      );
    };

    const bounded = advanceBoundHolds(prepared.items);
    const tooTall = this.heightFloorProbe(prepared, maxWidth, maxHeight);
    return size => {
      const scale = size / ceiling;
      if (tooTall(scale)) return {fits: false, final: true};
      if (missAt(scale, 0) <= FIT_TOLERANCE) return {fits: true, final: false};
      // Final only if it still misses at the narrowest advances allowed;
      // a size-stepped face could otherwise move a break at a wider one.
      return {
        fits: false,
        final: bounded && missAt(scale, ADVANCE_SCALE_ERROR) > FIT_TOLERANCE,
      };
    };
  }

  /** Whether a scale leaves more ink than the box can hold. */
  private heightFloorProbe(
    prepared: OwnedParagraph,
    maxWidth: number,
    maxHeight: number,
  ): (scale: number) => boolean {
    const wraps = this.textWrap() !== false;
    if (!wraps || !Number.isFinite(maxWidth) || !Number.isFinite(maxHeight)) {
      return () => false;
    }
    const ink = paragraphInk(prepared.items);
    const lineHeight = this.lineHeight();
    const capSizes = prepared.metrics.map(one => canvasFontSize(one.font));
    return scale => {
      const narrowest = ink.scalable * scale * (1 - ADVANCE_SCALE_ERROR);
      const lines = leastLineCount(narrowest + ink.fixed, maxWidth);
      const shortest = Math.min(
        ...capSizes.map(size => resolveLineHeight(lineHeight, size * scale)),
      );
      return lines * shortest > maxHeight + FIT_TOLERANCE;
    };
  }

  /** Largest size the box height alone allows, bounded by the declared cap. */
  private fitCeiling(maxHeight: number): number {
    const size = Math.floor(this.fontSize());
    const lineHeight = this.lineHeight();
    if (typeof lineHeight !== 'string') return size;
    const ratio = resolveLineHeight(lineHeight, 1);
    if (ratio <= 0) return size;
    return Math.min(size, Math.floor((maxHeight + FIT_TOLERANCE) / ratio));
  }

  /**
   * Largest whole-pixel font size at or below {@link fontSize} whose layout
   * fits the given box, or `1` when nothing fits.
   *
   * @remarks
   * Reads each leaf at its raw (unscaled) size, so this method is safe to
   * call from inside {@link effectiveFontSize} without creating a dependency
   * cycle. The size returned is always one a real layout accepted, so the
   * answer depends only on the current state.
   *
   * @example
   * ```ts
   * label().fontSize(label().fitFontSize(400, 120));
   * ```
   */
  public fitFontSize(maxWidth: number, maxHeight: number): number {
    return this.fitSizeWithText(maxWidth, maxHeight, CurrentLeafText);
  }

  /** {@link fitFontSize} for the text `textOf` gives each leaf. */
  private fitSizeWithText(
    maxWidth: number,
    maxHeight: number,
    textOf: LeafText,
  ): number {
    this.assertRoot('fitFontSize');
    this.assertExclusionsIndependent();
    if (!this.measurementContext()) return this.fontSize();
    const ceiling = this.fitCeiling(maxHeight);
    if (ceiling < 1) return 1;
    const real = (size: number) =>
      this.fitsAtSize(size, maxWidth, maxHeight, textOf);
    const prepared = this.preparationWithScale(this.scaleOf(ceiling), textOf);
    if (!prepared) return searchFitSize(ceiling, null, real);

    const key: unknown[] = [
      ceiling,
      maxWidth,
      maxHeight,
      this.height.context.getter(),
      this.minHeight.context.getter(),
      this.maxHeight.context.getter(),
      ...this.layoutInputs(),
    ];
    for (const found of prepared.fits) {
      if (sameKey(found.key, key)) return found.size;
    }
    const size = searchFitSize(
      ceiling,
      this.scaledFitProbe(prepared.paragraph, ceiling, maxWidth, maxHeight),
      real,
    );
    prepared.fits.unshift({key, size});
    prepared.fits.length = Math.min(prepared.fits.length, LAYOUT_CACHE_SIZE);
    return size;
  }

  // Nested runs inherit fill / stroke / line settings from the parent Txt.

  protected getDefaultFill(initial: unknown): unknown {
    return this.parentTxt()?.fill() ?? initial;
  }

  protected getDefaultStroke(initial: unknown): unknown {
    return this.parentTxt()?.stroke() ?? initial;
  }

  protected getDefaultLineWidth(initial: unknown): unknown {
    return this.parentTxt()?.lineWidth() ?? initial;
  }

  protected getDefaultStrokeFirst(initial: unknown): unknown {
    return this.parentTxt()?.strokeFirst() ?? initial;
  }

  protected getDefaultLineCap(initial: unknown): unknown {
    return this.parentTxt()?.lineCap() ?? initial;
  }

  protected getDefaultLineJoin(initial: unknown): unknown {
    return this.parentTxt()?.lineJoin() ?? initial;
  }

  protected getDefaultLineDash(initial: unknown): unknown {
    return this.parentTxt()?.lineDash() ?? initial;
  }

  protected getDefaultLineDashOffset(initial: unknown): unknown {
    return this.parentTxt()?.lineDashOffset() ?? initial;
  }
}
