import {Vector2} from '@canvas-commons/core';
import {ContentUnit, EmbeddedContent, UnitKey} from '../content';
import {computed} from '../decorators';
import {initialize} from '../decorators/initializers';
import type {BrokenParagraph, ParagraphCursor, PlacedParagraph} from '../text';
import {RecentCache} from '../utils/RecentCache';
import type {Txt} from './Txt';
import {TxtChange, TxtPiece, TxtTransitions} from './txtContent';
import {editEndpoints, laidOut} from './txtEditParts';
import {TxtSteps, txtFit, txtSteps} from './txtEditSteps';
import {TxtLayout} from './TxtLayout';
import type {
  OwnedParagraph,
  PlaceRequest,
  PlannedPaint,
  RunPaint,
} from './txtParagraph';

/** How many texts other than the current one a node keeps laid out. */
export const TextCacheLimit = 16;

export type TextCache<T> = RecentCache<T, readonly ContentUnit<TxtPiece>[]>;

/** A text laid out against the box drawn now. */
export type DrawnText = {
  paragraph: OwnedParagraph | null;
  placed: PlacedParagraph | null;
  /** Its layout from the block's top left, which only a new placement or size rebuilds, or along its path. */
  block: TxtLayout;
  layout: TxtLayout;
};

/** What the per-frame layouts and the edit paint of a root read from it. */
export interface TxtHost {
  content(): EmbeddedContent<TxtPiece, TxtChange>;
  units(): readonly ContentUnit<TxtPiece>[];
  transitions(): TxtTransitions;
  paragraph(): OwnedParagraph | null;
  placement(): PlacedParagraph | null;
  blockOrigin(): Vector2;
  /** Where a run of a width starts along the path of the text, or `null` with no path. */
  pathStart(): ((textWidth: number) => number) | null;
  effectiveScale(): number;
  /** The font size of the root, which {@link Txt.autoSize} fits in whole steps. */
  fontSize(): number;
  fitBox(): Vector2 | null;
  /** The box inside the padding drawn now, a layout transition included. */
  drawnBox(): Vector2;
  scaleWithText(units: readonly ContentUnit<TxtPiece>[], box: Vector2): number;
  paragraphWithScale(
    scale: number,
    units: readonly ContentUnit<TxtPiece>[],
  ): OwnedParagraph | null;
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

  /** `block` drawn now: moved to the block origin, or onto a path at the arc distance its run begins, with its line on the path. */
  private drawn(
    paragraph: OwnedParagraph | null,
    placed: PlacedParagraph | null,
    block: TxtLayout,
  ): DrawnText {
    const start = this.host.pathStart();
    const line = placed?.lines[0];
    if (start && line) {
      const layout = block.at(
        new Vector2(start(block.size.x) - line.left, -line.baseline),
      );
      return {paragraph, placed, block: layout, layout};
    }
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
    this.host.pathStart();
    this.drawnScale();
    return new RecentCache(TextCacheLimit);
  }

  /** The edits in flight as the frame draws them, or `null` with no edit in flight. */
  @computed()
  public drawnSteps(): TxtSteps | null {
    const content = this.host.content();
    if (content.edits.length === 0) return null;
    return txtSteps(content, this.host.transitions(), units =>
      laidOut(units, this.drawnText(units).layout),
    );
  }

  /** The scale every text of a frame is drawn at: the fit of the text, gliding while edits change it. */
  @computed()
  private drawnScale(): number {
    const box = this.drawnFitBox();
    const scale = this.fitScaleOf(this.host.units(), box);
    if (!box) return scale;
    const {edits} = this.host.content();
    return txtFit(edits, this.host.transitions(), scale, this.endpointFits());
  }

  /** The scale each endpoint of the edits in flight fits the box drawn now at. */
  @computed()
  private endpointFits(): number[] {
    const box = this.drawnFitBox();
    return editEndpoints(this.host.content().edits).map(units =>
      this.fitScaleOf(units, box),
    );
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
    return this.host.scaleWithText(units, box);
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
    const paragraph = this.host.paragraphWithScale(scale, units);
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

  /** `units` placed at their natural size, wrapped at `maxWidth`, at the drawn scale. */
  public naturalText(
    units: readonly ContentUnit<TxtPiece>[],
    maxWidth: number,
  ): TxtLayout {
    const paragraph = this.paragraphOf(units);
    const placed = this.host.placeWith(paragraph, {
      ...this.host.naturalRequest(),
      maxWidth,
    });
    return new TxtLayout(
      units,
      paragraph?.runs ?? [],
      paragraph?.content ?? null,
      placed,
      Vector2.zero,
      placed ? new Vector2(placed.width, placed.height) : Vector2.zero,
    );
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

  /** The layout of the text as it is placed now, in the box drawn now. */
  public currentLayout(): TxtLayout {
    return this.drawn(
      this.host.paragraph(),
      this.host.placement(),
      this.placedTextLayout(),
    ).layout;
  }

  /** The layout of the text as it is placed now, from the block's top left. */
  @computed()
  private placedTextLayout(): TxtLayout {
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
    return new TxtLayout(
      units,
      paragraph?.runs ?? [],
      paragraph?.content ?? null,
      placed,
      Vector2.zero,
      this.naturalSize(paragraph, this.host.layoutWrapWidth()),
      at => this.host.spanPivots(paragraph, placed, at),
    );
  }
}
