import {Vector2} from '@canvas-commons/core';
import {
  ContentUnit,
  LayoutOf,
  UnitKey,
  createUnitKey,
  restPose,
} from '../content';
import {computed} from '../decorators';
import {initialize} from '../decorators/initializers';
import type {BrokenParagraph, ParagraphCursor, PlacedParagraph} from '../text';
import {RecentCache} from '../utils/RecentCache';
import type {Txt} from './Txt';
import {TxtPiece, TxtTransitions, leafTexts} from './txtContent';
import {TxtLayout} from './TxtLayout';
import type {TxtLeaf} from './TxtLeaf';
import type {
  LeafText,
  OwnedParagraph,
  PlaceRequest,
  PlannedPaint,
  RunPaint,
} from './txtParagraph';
import type {TxtMotion} from './TxtSignal';

/** How many texts other than the current one a node keeps laid out. */
export const TextCacheLimit = 16;

export type TextCache<T> = RecentCache<T, readonly ContentUnit<TxtPiece>[]>;

/** A text laid out against the box drawn now. */
export type DrawnText = {
  paragraph: OwnedParagraph | null;
  placed: PlacedParagraph | null;
  /** Its layout from the block's top left, which only a new placement or size rebuilds. */
  block: TxtLayout;
  layout: TxtLayout;
};

/** What the per-frame layouts and the edit paint of a root read from it. */
export interface TxtHost {
  motion(): TxtMotion;
  units(): readonly ContentUnit<TxtPiece>[];
  transitions(): TxtTransitions;
  paragraph(): OwnedParagraph | null;
  placement(): PlacedParagraph | null;
  blockOrigin(): Vector2;
  effectiveScale(): number;
  /** The font size of the root, which {@link Txt.autoSize} fits in whole steps. */
  fontSize(): number;
  fitBox(): Vector2 | null;
  /** The box inside the padding drawn now, a layout transition included. */
  drawnBox(): Vector2;
  textLeaves(): TxtLeaf[];
  scaleWithText(textOf: LeafText, box: Vector2): number;
  paragraphWithScale(scale: number, textOf: LeafText): OwnedParagraph | null;
  placeWith(
    paragraph: OwnedParagraph | null,
    request: PlaceRequest,
  ): PlacedParagraph | null;
  placeRequest(): PlaceRequest;
  naturalRequest(): PlaceRequest;
  layoutWrapWidth(): number;
  /** The points the spans of `placed` turn about, for a block at `origin`. */
  spanPivots(
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
    origin: Vector2,
  ): Map<UnitKey, Vector2>;
  breakAt(paragraph: OwnedParagraph, maxWidth: number): BrokenParagraph;
  paintPlan(): PlannedPaint[];
  plannedPaints(
    paragraph: OwnedParagraph,
    placed: PlacedParagraph,
    seams: readonly number[],
  ): PlannedPaint[];
  runPaints(): RunPaint[];
  runPaintOf(node: Txt): RunPaint;
}

/** The texts a root lays out against the box drawn now: the current one, and the sources and partial texts of edits. */
export class TxtFrameLayouts {
  /** The motion key of the scale {@link Txt.autoSize} fits the text at, which glides as a point. */
  private readonly fitKey = createUnitKey();

  /** The layout of each placement from the block's top left, for the units and size it was laid out with. */
  private readonly blockLayouts = new WeakMap<PlacedParagraph, TxtLayout>();

  public constructor(private readonly host: TxtHost) {
    initialize(this);
  }

  /** A text of this root laid out by the one layout of the node, against the box drawn now. */
  public drawnText(units: readonly ContentUnit<TxtPiece>[]): DrawnText {
    const texts = this.drawnTexts();
    let found = texts.get(units);
    if (!found) {
      found =
        units === this.host.units() &&
        this.drawnScale() === this.host.effectiveScale()
          ? this.drawn(
              this.host.paragraph(),
              this.host.placement(),
              this.placedTextLayout(),
            )
          : this.layOut(units, this.paragraphOf(units));
      texts.set(units, found);
    }
    return found;
  }

  public layOut(
    units: readonly ContentUnit<TxtPiece>[],
    paragraph: OwnedParagraph | null,
    forcedLineEnds: readonly ParagraphCursor[] = [],
  ): DrawnText {
    const placed = this.host.placeWith(paragraph, {
      ...this.host.placeRequest(),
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
      layout: block.at(this.host.blockOrigin()),
    };
  }

  /** The texts laid out against the box drawn now, by their units. */
  @computed()
  public drawnTexts(): TextCache<DrawnText> {
    this.host.placement();
    this.host.blockOrigin();
    this.drawnScale();
    return new RecentCache(TextCacheLimit);
  }

  /** The scale every text of a frame is drawn at: the fit of the text, gliding while edits change it. */
  @computed()
  private drawnScale(): number {
    const scale = this.fitScaleOf(this.host.units(), this.drawnFitBox());
    const motion = this.host.motion();
    if (!this.host.fitBox() || !motion.entries.has(this.fitKey)) return scale;
    return motion.pose(
      this.fitKey,
      restPose(new Vector2(scale, 0)),
      this.host.transitions(),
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
    return this.host.fitBox()
      ? new Map([
          [
            this.fitKey,
            new Vector2(this.fitScaleOf(units, this.drawnFitBox()), 0),
          ],
        ])
      : new Map();
  }

  /** The box inside the padding drawn now, when {@link Txt.autoSize} fits the text. */
  private drawnFitBox(): Vector2 | null {
    return this.host.fitBox() && this.host.drawnBox();
  }

  /** The scale `units` fit `box` at. */
  public fitScaleOf(
    units: readonly ContentUnit<TxtPiece>[],
    box: Vector2 | null,
  ): number {
    const set = this.host.fitBox();
    if (!box || !set) return this.host.effectiveScale();
    if (units === this.host.units() && box.exactlyEquals(set)) {
      return this.host.effectiveScale();
    }
    const fits = this.fits();
    const found = fits.get(units);
    if (found?.box.exactlyEquals(box)) return found.scale;
    const leaves = this.host.textLeaves();
    const texts = leafTexts(leaves, units);
    const scale = this.host.scaleWithText(
      leaf => texts[leaves.indexOf(leaf)] ?? '',
      box,
    );
    fits.set(units, {box, scale});
    return scale;
  }

  /** The scales texts fit a box at, by their units. */
  @computed()
  private fits(): TextCache<{box: Vector2; scale: number}> {
    this.host.effectiveScale();
    return new RecentCache(TextCacheLimit);
  }

  /** The prepared paragraph of `units` at `scale`. */
  public paragraphOf(
    units: readonly ContentUnit<TxtPiece>[],
    scale = this.drawnScale(),
  ): OwnedParagraph | null {
    if (units === this.host.units() && scale === this.host.effectiveScale()) {
      return this.host.paragraph();
    }
    const paragraphs = this.paragraphs();
    const found = paragraphs.get(units);
    if (found?.scale === scale) return found.paragraph;
    const leaves = this.host.textLeaves();
    const texts = leafTexts(leaves, units);
    const paragraph = this.host.paragraphWithScale(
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
    this.host.paragraph();
    return new RecentCache(TextCacheLimit);
  }

  /** The box `units` take when they wrap at `maxWidth`. */
  public naturalLayout(maxWidth: number): LayoutOf<TxtPiece> {
    return units => ({
      size: this.naturalSize(this.paragraphOf(units), maxWidth),
      caret: () => Vector2.zero,
      position: () => undefined,
    });
  }

  /** The box `paragraph` takes when it wraps at `maxWidth`, broken at `forcedLineEnds` too. */
  public naturalSize(
    paragraph: OwnedParagraph | null,
    maxWidth: number,
    forcedLineEnds: readonly ParagraphCursor[] = [],
  ): Vector2 {
    const placed = this.host.placeWith(paragraph, {
      ...this.host.naturalRequest(),
      maxWidth,
      forcedLineEnds,
    });
    return placed ? new Vector2(placed.width, placed.height) : Vector2.zero;
  }

  /** The layout of the text as it is placed now, from the block's top left. */
  @computed()
  public placedTextLayout(): TxtLayout {
    return this.textLayoutOf(
      this.host.units(),
      this.host.paragraph(),
      this.host.placement(),
    );
  }

  private textLayoutOf(
    units: readonly ContentUnit<TxtPiece>[],
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
  ): TxtLayout {
    const size = this.naturalSize(paragraph, this.host.layoutWrapWidth());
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
          ...this.host.spanPivots(paragraph, placed, at),
          ...this.fitPivot(units),
        ]),
    );
    if (placed) this.blockLayouts.set(placed, layout);
    return layout;
  }
}
