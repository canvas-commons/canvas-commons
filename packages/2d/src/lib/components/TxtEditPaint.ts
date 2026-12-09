import {Vector2, clamp} from '@canvas-commons/core';
import {
  ContentUnit,
  UnitChange,
  UnitKey,
  UnitPlace,
  UnitPose,
  createUnitKey,
  graphemeEnd,
  joinText,
  restPose,
  unitAt,
  unitStarts,
} from '../content';
import {computed} from '../decorators';
import {initialize} from '../decorators/initializers';
import {
  FontBox,
  PaintCall,
  ParagraphCursor,
  ParagraphItems,
  PlacedParagraph,
  segment,
} from '../text';
import {RecentCache} from '../utils/RecentCache';
import {sameKey} from '../utils/sameKey';
import {TxtPiece, TxtPieces} from './txtContent';
import {endpoint, oneLine} from './txtEditParts';
import {
  TxtRemoved,
  TxtStep,
  TxtSteps,
  objectPose,
  txtSteps,
  unitPose,
} from './txtEditSteps';
import {
  DrawnText,
  TextCache,
  TextCacheLimit,
  TxtFrameLayouts,
  TxtHost,
} from './TxtFrameLayouts';
import {TxtLayout} from './TxtLayout';
import type {TxtLeaf} from './TxtLeaf';
import type {OwnedParagraph, PlannedPaint, RunPaint} from './txtParagraph';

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

/** A unit an edit moves: its paragraph range, its offset in the text, and where it rests. */
type MovingUnit = {
  key: UnitKey;
  from: number;
  to: number;
  offset: number;
  rest: Vector2;
};

type MovingPaint = {plan: PlannedPaint[]; units: MovingUnit[]};

/** The characters `[first, last)` of a unit the edits draw, and its opacity. */
export type TypedShown = {first: number; last: number; opacity: number};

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

/** The offset of `place` in the text of `units`. */
function offsetOf(
  units: readonly ContentUnit<TxtPiece>[],
  place: UnitPlace,
): number {
  if (place === null) return 0;
  const starts = unitStarts(TxtPieces, units);
  const index = units.findIndex(unit => unit.key === place.key);
  return (starts[index] ?? 0) + place.within;
}

/** A unit's pose and the place it rests, which the pose moves things drawn for it from. */
export type PosedUnit = {rest: Vector2; pose: UnitPose};

/** One run of text to paint and the unit an edit draws it for. */
export type TextStroke = {
  text: string;
  pen: Vector2;
  font: string;
  letterSpacing: string;
  style: RunPaint;
  /** The font box of the run the call begins in. */
  box: FontBox;
  pose: UnitPose | null;
  range: readonly [number, number] | null;
  /** Where the boundary before a character offset of `text` is drawn, from `pen`. */
  edge: (offset: number) => number;
  /** Where the pen that draws `[from, to)` of `text` stands, its visual left edge, from `pen`. */
  origin: (from: number, to: number) => number;
};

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

function isLowSurrogate(text: string, offset: number): boolean {
  const code = text.charCodeAt(offset);
  return code >= 0xdc00 && code <= 0xdfff;
}

/** `offset`, moved back off the low half of a surrogate pair. */
export function codePointStart(text: string, offset: number): number {
  return offset > 0 && isLowSurrogate(text, offset) ? offset - 1 : offset;
}

/** An exclusive end `offset`, moved forward off the low half of a surrogate pair. */
export function codePointEnd(text: string, offset: number): number {
  return isLowSurrogate(text, offset) ? offset + 1 : offset;
}

/** How a root paints the edits in flight: the text they type, the units they move and the text they removed. */
export class TxtEditPaint {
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

  public constructor(
    private readonly host: TxtHost,
    private readonly frame: TxtFrameLayouts,
  ) {
    initialize(this);
  }

  /** Every run of text the frame paints: the text the edits type, or each text placed and posed. */
  public strokes(): TextStroke[] {
    const typed = this.typedText();
    if (typed && !typed.appends) return this.typedStrokes(typed);
    const motion = this.frame.drawnSteps();
    const moving = this.movingPaint();
    const plan = moving?.plan ?? this.host.paintPlan();
    if (plan.length === 0) return motion ? this.ghostStrokes(motion) : [];
    const paints = this.host.runPaints();
    const layout = moving
      ? this.frame.drawnText(this.host.units()).layout
      : this.frame.currentLayout();
    const poses = motion && moving && this.movingPoses(moving, motion);
    const strokes: TextStroke[] = [];
    for (const paint of plan) {
      const {unit} = paint;
      const posed =
        unit === undefined || !moving || !motion
          ? null
          : (this.fragmentPose(
              moving.units[unit],
              paint.call,
              layout,
              motion,
            ) ??
            poses?.[unit] ??
            null);
      if (posed && posed.pose.opacity <= 0) continue;
      const span = unit === undefined ? undefined : moving?.units[unit];
      strokes.push(
        TxtEditPaint.strokeOf(paint, layout, paints[paint.owner], posed, span),
      );
    }
    if (motion) strokes.push(...this.ghostStrokes(motion));
    return strokes;
  }

  /** The stroke of `paint` placed by `layout`, moved from `rest` to `pose` and cut to what it reveals of `span`. */
  private static strokeOf(
    {call, letterSpacing, box}: PlannedPaint,
    layout: TxtLayout,
    style: RunPaint,
    posed: PosedUnit | null = null,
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
      box,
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
      edge: TxtEditPaint.edgeOf(layout, call, pen.x),
      origin: TxtEditPaint.originOf(layout, call, pen.x),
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

  /** Where the pen of each range of `call` stands, from its pen at `pen`. */
  private static originOf(
    layout: TxtLayout,
    call: PaintCall,
    pen: number,
  ): (from: number, to: number) => number {
    if (call.hyphen) return () => 0;
    return (from, to) =>
      layout.paragraphPen(call.start + from, call.start + to) - pen;
  }

  /** The paint plan cut at the units edits move, or `null` with no edit in flight. */
  @computed()
  private movingPaint(): MovingPaint | null {
    const motion = this.frame.drawnSteps();
    if (!motion) return null;
    const units = this.host.units();
    const drawn = this.frame.drawnText(units);
    const {paragraph, placed, layout} = drawn;
    if (!paragraph || !placed) return {plan: [], units: []};

    const moving: MovingUnit[] = [];
    let offset = 0;
    for (const {key, piece} of units) {
      const end = offset + piece.text.length;
      if (motion.held.has(key)) {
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

  /** How a paint call that starts inside its unit, on a later line, is drawn: from its own place in each layout. */
  private fragmentPose(
    unit: MovingUnit,
    call: PaintCall,
    layout: TxtLayout,
    motion: TxtSteps,
  ): PosedUnit | null {
    const within = callStart(call) - unit.from;
    if (within <= 0) return null;
    const rest = layout.caret(unit.offset + within);
    return {rest, pose: unitPose(motion, unit.key, restPose(rest), within)};
  }

  /** How each unit an edit moves is drawn now. */
  private movingPoses(moving: MovingPaint, motion: TxtSteps): PosedUnit[] {
    return moving.units.map(({key, rest}) => ({
      rest,
      pose: unitPose(motion, key, restPose(rest)),
    }));
  }

  /** How an inline object at `offset` of the current text is drawn now, or `null` unless edits move the units in place. */
  public slotPose(offset: number): PosedUnit | null {
    const motion = this.frame.drawnSteps();
    const typed = this.typedText();
    if (!motion || (typed && !typed.appends)) return null;
    const units = this.host.units();
    const {layout} = this.frame.drawnText(units);
    let start = 0;
    for (const [index, {key, piece}] of units.entries()) {
      const end = start + piece.text.length;
      if (offset < end || index === units.length - 1) {
        const rest = layout.caret(start);
        return {rest, pose: objectPose(motion, key, restPose(rest))};
      }
      start = end;
    }
    return null;
  }

  /** The text edits removed, each drawn where the layout of its own source places it. */
  private ghostStrokes(motion: TxtSteps): TextStroke[] {
    const sources = new Map<readonly ContentUnit<TxtPiece>[], TxtRemoved[]>();
    for (const ghost of motion.removed) {
      const ghosts = sources.get(ghost.units);
      if (ghosts) ghosts.push(ghost);
      else sources.set(ghost.units, [ghost]);
    }
    const strokes: TextStroke[] = [];
    for (const [units, ghosts] of sources) {
      const {paragraph, placed, layout} = this.frame.drawnText(units);
      if (!paragraph || !placed) continue;
      const ranges = ghosts.flatMap(ghost =>
        ghost.rest
          ? [
              {
                ghost,
                resting: ghost.rest,
                rest: layout.caret(ghost.from),
                start: layout.paragraphOffset(ghost.from),
                end: layout.paragraphOffset(ghost.to),
              },
            ]
          : [],
      );
      const plan = this.cutPlan(
        paragraph,
        placed,
        ranges.flatMap(({start, end}) => [start, end]),
      );
      const ownerPaint = this.ownerPaints(paragraph);
      for (const {ghost, resting, rest, start, end} of ranges) {
        const pose = unitPose(motion, ghost.key, restPose(resting));
        if (pose.opacity <= 0) continue;
        for (const paint of plan) {
          const at = callStart(paint.call);
          if (at < start || at >= end) continue;
          strokes.push(
            TxtEditPaint.strokeOf(
              paint,
              layout,
              ownerPaint(paint.owner),
              {rest, pose},
              {from: start, to: end},
            ),
          );
        }
      }
    }
    return strokes;
  }

  /** Whether an edit does more to a unit than move it, which a typed text draws in place. */
  private changes(motion: TxtSteps, key: UnitKey): boolean {
    return (motion.held.get(key) ?? []).some(
      ({trip}) => trip.role === 'arriving' || trip.role === 'leaving',
    );
  }

  /** The edits in flight of the text, from their records alone. */
  @computed()
  public typedSteps(): TxtSteps | null {
    const content = this.host.content();
    return content.edits.length === 0
      ? null
      : txtSteps(content, this.host.transitions(), units =>
          endpoint(units, oneLine),
        );
  }

  /** The text the edits in flight type now, or `null` unless every one of them types. */
  @computed()
  public typedText(): TypedText | null {
    const motion = this.typedSteps();
    if (!motion) return null;
    const {steps} = motion;
    const transitions = this.host.transitions();
    const types = ({edit, shape}: TxtStep) =>
      ({...transitions, ...edit.call}).layout?.(shape) === 'typed';
    const [oldest] = steps;
    if (!types(oldest)) return null;

    const pieces: TypedPiece[] = [];
    const current = this.host.units();
    const visible: ContentUnit<TxtPiece>[] = [];
    const shownOf = new Map<UnitKey, TypedShown>();
    let offset = 0;
    for (const unit of current) {
      const {key, piece} = unit;
      const {length} = piece.text;
      const {first, last, opacity} = this.changes(motion, key)
        ? this.shownBy(motion, key, piece.text)
        : {first: 0, last: length, opacity: 1};
      shownOf.set(key, {first, last, opacity});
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
    const sourceStarts = new Map<readonly ContentUnit<TxtPiece>[], number[]>();
    for (const ghost of motion.removed) {
      const {key, step: removed} = ghost;
      const {units, from, to} = ghost;
      const starts = sourceStarts.get(units) ?? unitStarts(TxtPieces, units);
      sourceStarts.set(units, starts);
      const index = unitAt(starts, from);
      const text = units[index].piece.text.slice(
        from - starts[index],
        to - starts[index],
      );
      const {first, last} = this.shownBy(motion, key, text);
      const {change} = ghost.trip;
      if (last <= first || !change) continue;
      pieces.push({
        at: TxtEditPaint.ghostPlace(
          motion,
          current,
          ghost,
          change,
          types(steps[removed]) ? shownOf : null,
        ),
        index: change.offset + first,
        leaf: units[index].piece.leaf,
        text: text.slice(first, last),
        key,
      });
    }
    pieces.sort((a, b) => a.at - b.at || a.index - b.index);

    const signature = pieces
      .map(({leaf, text}) => `${leaf.key}:${text}`)
      .join('\u0000');
    const units =
      this.typedUnits.get(signature) ??
      pieces.map(({leaf, text}) => ({
        key: createUnitKey(),
        piece: {leaf, text},
      }));
    this.typedUnits.set(signature, units);
    const typedOnce = steps[steps.length - 1].edit.source;
    const shownSignature = visible.map(unit => current.indexOf(unit)).join();
    const kept = this.typedTargets.get(shownSignature);
    const target =
      visible.length === current.length
        ? current
        : kept?.current === current
          ? kept.target
          : visible;
    this.typedTargets.set(shownSignature, {current, target});
    const box = this.host.fitBox();
    const typed = {
      units,
      target,
      keys: pieces.map(piece => piece.key),
      scale: this.frame.fitScaleOf(units, box),
      appends: oldest.shape.appends,
      started: joinText(TxtPieces, units) !== joinText(TxtPieces, typedOnce),
    };
    return box && typed.started
      ? {...typed, scale: this.typedFit(typed, box)}
      : typed;
  }

  /** The largest scale up to its own fit at which `typed`, kept to the line ends of its target, stays inside `box`. */
  private typedFit(typed: TypedText, box: Vector2): number {
    const step = 1 / this.host.fontSize();
    const floor = Math.min(
      typed.scale,
      this.frame.fitScaleOf(typed.target, box),
    );
    let scale = typed.scale;
    while (
      scale > floor &&
      this.typedSize({...typed, scale}, box.x).y > box.y
    ) {
      scale = Math.max(floor, scale - step);
    }
    return scale;
  }

  /** How much of the text of `key` the edits in flight type now, as character offsets. */
  public typedShown(key: UnitKey, text: string): TypedShown {
    const motion = this.typedSteps();
    return motion
      ? this.shownBy(motion, key, text)
      : {first: 0, last: text.length, opacity: 1};
  }

  private shownBy(motion: TxtSteps, key: UnitKey, text: string): TypedShown {
    const {reveal, opacity} = unitPose(motion, key, restPose(Vector2.zero));
    const [first, last] =
      opacity > 0
        ? reveal.map(share =>
            graphemeEnd(text, Math.round(share * text.length)),
          )
        : [0, 0];
    return {first, last, opacity};
  }

  /**
   * Where text the edit `removed` took out sits now: where the typed part of
   * the inserted text meets the part not typed yet, as `shownOf` draws it.
   */
  private static ghostPlace(
    motion: TxtSteps,
    current: readonly ContentUnit<TxtPiece>[],
    ghost: TxtRemoved,
    change: UnitChange,
    shownOf: ReadonlyMap<UnitKey, TypedShown> | null,
  ): number {
    const {edit} = motion.steps[ghost.step];
    const replacement = edit.replacements.find(
      one => offsetOf(edit.source, one.from) === change.lead,
    );
    let start = Infinity;
    let end = 0;
    for (const {key} of current) {
      const shown = shownOf?.get(key);
      if (!shown || shown.last <= shown.first) continue;
      for (const {step, trip} of motion.held.get(key) ?? []) {
        if (
          step !== ghost.step ||
          trip.role !== 'arriving' ||
          trip.change?.lead !== change.lead
        ) {
          continue;
        }
        start = Math.min(start, trip.change.offset + shown.first);
        end = Math.max(end, trip.change.offset + shown.last);
      }
    }
    const passed = start > 0 && start < Infinity ? start : end;
    let at =
      (replacement ? offsetOf(edit.target, replacement.at) : 0) + passed - 0.5;
    for (const {edit: later} of motion.steps.slice(ghost.step + 1)) {
      let shift = 0;
      for (const {from: place, removed, inserted} of later.replacements) {
        const from = offsetOf(later.source, place);
        const to = from + removed.length;
        const length = inserted.length;
        if (at >= to) shift += length - (to - from);
        else if (at > from) shift += Math.min(at - from, length) - (at - from);
      }
      at += shift;
    }
    return at;
  }

  /** The line ends of the target a typed text keeps, for lines the sweep has finished, at `maxWidth`. */
  private typedLineEnds(
    typed: TypedText,
    paragraph: OwnedParagraph,
    maxWidth: number,
  ): readonly ParagraphCursor[] {
    if (!typed.started) return [];
    const cache = this.lineEnds();
    const found = cache
      .get(typed.units)
      ?.find(
        one =>
          one.maxWidth === maxWidth &&
          one.target === typed.target &&
          one.scale === typed.scale,
      );
    if (found) return found.ends;
    const ends = this.lineEndsAt(typed, paragraph, maxWidth);
    cache.set(typed.units, [
      ...(cache.get(typed.units) ?? []).slice(-1),
      {maxWidth, target: typed.target, scale: typed.scale, ends},
    ]);
    return ends;
  }

  /** The line ends a typed text keeps, by its units, at the widths a frame reads. */
  @computed()
  private lineEnds(): TextCache<
    {
      maxWidth: number;
      target: readonly ContentUnit<TxtPiece>[];
      scale: number;
      ends: readonly ParagraphCursor[];
    }[]
  > {
    this.host.paragraph();
    return new RecentCache(TextCacheLimit);
  }

  /** {@link typedLineEnds}, measured. */
  private lineEndsAt(
    typed: TypedText,
    paragraph: OwnedParagraph,
    maxWidth: number,
  ): ParagraphCursor[] {
    const kept = this.frame.paragraphOf(typed.target, typed.scale);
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
    for (const {end} of this.host.breakAt(kept, maxWidth).lines) {
      const at = cursorOffset(kept.items, keptText, end);
      if (at > common) break;
      const cursor = offsetCursor(paragraph.items, text, at);
      if (!cursor) break;
      ends.push(cursor);
    }
    return ends;
  }

  /** The typed text drawn now, or `null` unless the edits in flight lay out a half-typed text. */
  public typedLayout(): DrawnText | null {
    const typed = this.typedText();
    return typed && !typed.appends ? this.typedDrawn(typed) : null;
  }

  /** The typed text laid out by the one layout of the node, against the box drawn now. */
  private typedDrawn(typed: TypedText): DrawnText {
    const texts = this.frame.drawnTexts();
    let found = texts.get(typed.units);
    if (!found) {
      const paragraph = this.frame.paragraphOf(typed.units, typed.scale);
      found = this.frame.layOut(
        typed.units,
        paragraph,
        paragraph
          ? this.typedLineEnds(
              typed,
              paragraph,
              this.host.placeRequest().maxWidth,
            )
          : [],
      );
      texts.set(typed.units, found);
    }
    return found;
  }

  /** The box the typed text takes when it wraps at `maxWidth`. */
  public typedSize(typed: TypedText, maxWidth: number): Vector2 {
    const paragraph = this.frame.paragraphOf(typed.units, typed.scale);
    return this.frame.naturalSize(
      paragraph,
      maxWidth,
      paragraph ? this.typedLineEnds(typed, paragraph, maxWidth) : [],
    );
  }

  /** The runs of the typed text, each drawn where its own layout places it and posed by its unit, which the layout moves. */
  private typedStrokes(typed: TypedText): TextStroke[] {
    const {paragraph, placed, layout} = this.typedDrawn(typed);
    if (!paragraph || !placed) return [];
    const motion = this.typedSteps();
    const ends: number[] = [];
    let offset = 0;
    const poses = typed.units.map(({piece}, i) => {
      const rest = layout.caret(offset);
      offset += piece.text.length;
      ends.push(layout.paragraphOffset(offset));
      const key = typed.keys[i];
      const rested = restPose(rest);
      if (!motion || !this.changes(motion, key)) return {rest, pose: rested};
      const pose = unitPose(motion, key, rested);
      return {rest, pose: {...pose, reveal: rested.reveal}};
    });
    const ownerPaint = this.ownerPaints(paragraph);
    const strokes: TextStroke[] = [];
    for (const paint of this.cutPlan(paragraph, placed, ends)) {
      const at = callStart(paint.call);
      const posed = poses[ends.findIndex(end => end > at)] ?? null;
      if (posed && posed.pose.opacity <= 0) continue;
      strokes.push(
        TxtEditPaint.strokeOf(paint, layout, ownerPaint(paint.owner), posed),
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
    const plan = this.host.plannedPaints(paragraph, placed, seams);
    this.cuts.set(placed, {seams, plan});
    return plan;
  }

  /** The paint of an owner of `paragraph`, read once per owner. */
  private ownerPaints(paragraph: OwnedParagraph): (owner: number) => RunPaint {
    const paints = new Map<number, RunPaint>();
    return owner => {
      const known = paints.get(owner);
      if (known) return known;
      const paint = this.host.runPaintOf(
        paragraph.content.ownerSpans[owner].paint.node,
      );
      paints.set(owner, paint);
      return paint;
    };
  }
}
