import {
  BBox,
  Computed,
  HeldMotion,
  PossibleVector2,
  SerializedVector2,
  Signal,
  SignalValue,
  SimpleSignal,
  TimingFunction,
  Vector2,
  clampRemap,
  createComputed,
  createMotionStack,
  createSignal,
  easeInOutCubic,
  lazy,
  map,
  runHeld,
  threadable,
  unwrap,
  useLogger,
} from '@canvas-commons/core';
import {OptionList} from 'mathjax-full/js/util/Options.js';
import {
  ContentTransitions,
  DefaultEditDuration,
  EntryBase,
  IncomingEntry,
  MorphEntry,
  MovedEntry,
  PhaseProgress,
  UnitKey,
  UnitPose,
  WholeEditPhases,
  createUnitKey,
  entryPose,
  linearPhases,
  phaseProgress,
  restPose,
} from '../content';
import {cloneable, computed, initial, parser, signal} from '../decorators';
import {alignSequences} from '../utils/diff';
import {RecentCache} from '../utils/RecentCache';
import {
  applyReplacements,
  morph,
  resolveSlots,
  type LatexEditFragment,
  type LatexEditGenerator,
} from './latexEdit';
import {BoxDelta, TurnOffset, offsetTurn, turnDelta} from './layoutMotion';
import {MotionStart, captureNodes, offsetFrom} from './layoutTransition';
import {Node} from './Node';
import {Path} from './Path';
import {Rect} from './Rect';
import {SVGDocument, SVG as SVGNode, SVGProps, SVGShapeData} from './SVG';
import {MAX_TEX_REPAIRS, balanceTex, convertTex, repairTex} from './texToSVG';
import {Txt} from './Txt';

export {fade, morph, partialFade} from './latexEdit';
export type {LatexEditFragment, LatexEditGenerator} from './latexEdit';

// A reactive tex makes a new formula on every frame it changes.
const MAX_FORMULAS = 256;

/** The tex of the fragments on each side of a change. */
export interface LatexChange {
  readonly before: string;
  readonly after: string;
}

/** A glyph as a transition sees it: `id` names the character it draws. */
export interface LatexGlyphId {
  readonly id: string;
}

export interface LatexGlyphPair<T> {
  from: T | null;
  to: T | null;
}

/**
 * How a Latex node shows its edits: `pair` matches the glyphs of a fragment to
 * those of its replacement, and the rest leave or arrive.
 */
export interface LatexTransitions extends ContentTransitions<
  LatexChange,
  void
> {
  pair<T extends LatexGlyphId>(
    from: readonly T[],
    to: readonly T[],
  ): LatexGlyphPair<T>[];
}

/**
 * How a fragment animates into the fragment that replaced it.
 *
 * @remarks
 * An object overrides the hooks it names.
 */
export type LatexTransition =
  'morph' | 'partialFade' | 'fade' | Partial<LatexTransitions>;

export interface LatexProps extends Omit<SVGProps, 'svg'> {
  tex?: SignalValue<string[] | string>;
  renderProps?: SignalValue<OptionList>;
  fragmentTransition?: SignalValue<LatexTransition>;
  debugFragments?: SignalValue<boolean>;
}

const LABEL_SIZE = 16;

/** Tex already split into fragments, which the `tex` parser keeps as they are. */
class TexFragments extends Array<string> {}

// Everything that leaves a formula does so at the start of a tween and
// everything that arrives does so at the end, leaving the middle to the glyphs
// that are moving.
const FADE_PORTION = 0.3;

function isSameGlyph(from: LatexGlyphId, to: LatexGlyphId) {
  return from.id === to.id;
}

function pairMorphing<T extends LatexGlyphId>(
  from: readonly T[],
  to: readonly T[],
): LatexGlyphPair<T>[] {
  return alignSequences(from, to, isSameGlyph);
}
/** Fade a fragment out at the start of an edit and in at its end. */
export const DefaultLatexTransitions: LatexTransitions = {
  incoming: (pose, progress) => ({
    ...pose,
    opacity: pose.opacity * clampRemap(1 - FADE_PORTION, 1, 0, 1, progress),
  }),
  outgoing: (pose, progress) => ({
    ...pose,
    opacity: pose.opacity * clampRemap(0, FADE_PORTION, 1, 0, progress),
  }),
  move: (pose, progress, delta) => ({
    ...pose,
    position: pose.position.add(Vector2.lerp(delta, Vector2.zero, progress)),
  }),
  morph: progress => 1 - progress,
  pair: pairMorphing,
};

const LatexTransitionPresets: Record<
  'morph' | 'partialFade' | 'fade',
  Partial<LatexTransitions>
> = {
  morph: {pair: pairMorphing},
  partialFade: {
    pair: (from, to) =>
      pairMorphing(from, to).flatMap(pair =>
        pair.from && pair.to && !isSameGlyph(pair.from, pair.to)
          ? [
              {from: pair.from, to: null},
              {from: null, to: pair.to},
            ]
          : [pair],
      ),
  },
  fade: {
    pair: (from, to) => [
      ...from.map(glyph => ({from: glyph, to: null})),
      ...to.map(glyph => ({from: null, to: glyph})),
    ],
  },
};

function transitionOverrides(
  transition: LatexTransition | undefined,
): Partial<LatexTransitions> {
  if (transition === undefined) return {};
  return typeof transition === 'string'
    ? LatexTransitionPresets[transition]
    : transition;
}

/** Where a glyph is when no edit moves it. */
interface GlyphRest {
  readonly position: Vector2;
  readonly scale: Vector2;
  readonly rotation: number;
  readonly skew: Vector2;
  readonly size: Vector2 | null;
  readonly data: string | null;
  readonly opacity: number;
}

interface LatexGlyph extends LatexGlyphId {
  /** The place of the glyph in the formula. */
  readonly index: number;
  readonly data: SVGShapeData;
  readonly rest: GlyphRest;
  /** Everything the glyph draws except where it sits. */
  readonly look: string;
}

/** The document size drawn when an edit began. */
interface SizeStart {
  readonly progress: SimpleSignal<number>;
  readonly from: Vector2;
}

/** What a group motion starts from: the formula drawn and its glyphs and nodes. */
interface GroupStart {
  readonly layout: LatexLayout;
  readonly parts: readonly LatexPart[];
  readonly source: LatexLayout;
  readonly glyphs: ReadonlyMap<Node, GlyphStart>;
  readonly nodes: ReadonlyMap<Node, MotionStart>;
  readonly documentSize: Vector2;
}

/** The glyphs of one tex part, or the ones no part claims when `tex` is null. */
interface LatexGroup {
  readonly tex: string | null;
  readonly glyphs: readonly LatexGlyph[];
}

interface LatexLayout {
  readonly size: Vector2;
  /** One group per tex part, then the unclaimed glyphs. */
  readonly groups: readonly LatexGroup[];
  readonly ids: readonly string[];
}

interface LatexPart {
  readonly key: UnitKey;
  readonly group: LatexGroup;
  readonly node: Node;
  readonly glyphs: readonly Node[];
}

/** The parts the last edit built for its target layout. */
interface LatexRecord {
  readonly layout: LatexLayout;
  readonly parts: readonly LatexPart[];
}

/** Groups of two layouts that one edit pairs, by index. */
interface LatexGroupPair {
  readonly from: number | null;
  readonly to: number | null;
  readonly transitions: LatexTransitions;
}

interface GlyphPlan {
  readonly from: LatexGlyph | null;
  readonly change: LatexChange;
  readonly transitions: LatexTransitions;
}

/** A source glyph that moves onto a target glyph another source already became. */
interface GlyphMerge {
  readonly to: number;
  readonly index: number;
  readonly plan: GlyphPlan;
}

/** How a glyph was drawn when an edit began. */
interface GlyphStart {
  readonly matrix: DOMMatrix;
  readonly opacity: number;
  readonly data: string | null;
  readonly size: Vector2 | null;
  readonly rest: GlyphRest;
}

interface GlyphGhost extends EntryBase<LatexChange, void> {
  readonly kind: 'outgoing';
  readonly change: LatexChange;
  readonly rest: GlyphRest;
}

/** Where a glyph was drawn when an edit began, from where the edit places it. */
interface GlyphMove
  extends MovedEntry<LatexChange, void>, Omit<TurnOffset, 'progress'> {
  readonly size: Vector2;
}

type GlyphEntry =
  | IncomingEntry<LatexChange, void>
  | GlyphGhost
  | GlyphMove
  | MorphEntry<string, LatexChange, void>;

/** What the entries of a glyph add to its rest. */
interface GlyphMotion {
  readonly pose: UnitPose;
  readonly turn: Pick<BoxDelta, 'rotation' | 'scale' | 'shear'>;
}

function isGlyphMove(entry: GlyphEntry): entry is GlyphMove {
  return entry.kind === 'moved';
}

/** `skew` with the shear tangent added along x, as a skew before it would draw. */
function shearSkew(skew: Vector2, shear: number): Vector2 {
  if (shear === 0) return skew;
  const tangent = Math.tan((skew.x * Math.PI) / 180) + shear;
  return new Vector2((Math.atan(tangent) * 180) / Math.PI, skew.y);
}

function characterId({id}: SVGShapeData) {
  return id.includes('-') ? id.substring(id.lastIndexOf('-') + 1) : id;
}

function vector(
  value: SignalValue<PossibleVector2> | undefined,
  fallback: number,
): Vector2 {
  return new Vector2(value === undefined ? fallback : unwrap(value));
}

function glyphRest(shape: SVGShapeData): GlyphRest {
  const {props} = shape;
  const width = props.width === undefined ? null : unwrap(props.width);
  const height = props.height === undefined ? null : unwrap(props.height);
  return {
    position: vector(props.position, 0),
    scale: vector(props.scale, 1),
    rotation: props.rotation === undefined ? 0 : unwrap(props.rotation),
    skew: vector(props.skew, 0),
    size:
      typeof width === 'number' && typeof height === 'number'
        ? new Vector2(width, height)
        : null,
    data: shape.kind === 'path' ? unwrap(shape.props.data) : null,
    opacity: props.opacity === undefined ? 1 : unwrap(props.opacity),
  };
}

const PoseProps = new Set([
  'position',
  'scale',
  'rotation',
  'skew',
  'width',
  'height',
]);

function glyphLook({props, children}: SVGShapeData): string {
  const look = Object.entries(props).filter(([key]) => !PoseProps.has(key));
  return JSON.stringify({look, children: children ?? []});
}

function sameGlyphs(a: readonly LatexGlyph[], b: readonly LatexGlyph[]) {
  return (
    a.length === b.length &&
    a.every((glyph, i) => glyph.id === b[i].id && glyph.look === b[i].look)
  );
}

/**
 * A node for animating equations with LaTeX.
 *
 * @preview
 * ```tsx editor
 * import {Latex, makeScene2D} from '@canvas-commons/2d';
 * import {createRef, waitFor} from '@canvas-commons/core';
 *
 * export default makeScene2D(function* (view) {
 *   const tex = createRef<Latex>();
 *   view.add(<Latex ref={tex} tex="{{y=}}{{a}}{{x^2}}" fill="white" />);
 *
 *   yield* waitFor(0.2);
 *   yield* tex().tex('{{y=}}{{a}}{{x^2}} + {{bx}}', 1);
 *   yield* waitFor(0.2);
 *   yield* tex().tex(
 *     '{{y=}}{{\\left(}}{{a}}{{x^2}} + {{bx}}{{\\over 1}}{{\\right)}}',
 *     1,
 *   );
 *   yield* waitFor(0.2);
 *   yield* tex().tex('{{y=}}{{a}}{{x^2}}', 1);
 * });
 * ```
 */
export class Latex extends SVGNode {
  @lazy(() => {
    return parseFloat(
      window.getComputedStyle(SVGNode.containerElement).fontSize,
    );
  })
  private static containerFontSize: number;
  private static svgContentsPool = new RecentCache<string>(MAX_FORMULAS);
  private static layoutPool = new RecentCache<LatexLayout>(MAX_FORMULAS);

  /**
   * How every Latex node shows its edits, unless a node or a fragment says
   * otherwise.
   */
  public static defaultTransitions: LatexTransitions = DefaultLatexTransitions;

  private readonly partRecord = createSignal<LatexRecord | null>(null);
  /** Every part node and glyph built that is not disposed yet. */
  private readonly built = new Set<Node>();
  private readonly glyphPoses = new Map<Node, Computed<GlyphMotion>>();
  /** The edits in flight. The tex is always their target. */
  private readonly glyphMotion = createMotionStack<Node, GlyphEntry>();
  /** The document size each edit in flight starts from, oldest first. */
  private readonly sizeMotion = createMotionStack<'document', SizeStart>();
  private readonly glyphMorphs = new WeakMap<
    GlyphEntry,
    {to: string; at: (progress: number) => string}
  >();

  /** Follows {@link tex}; save, restore, and clone carry the tex instead. */
  @cloneable(false)
  @signal()
  declare public readonly svg: SimpleSignal<string, this>;

  @initial({})
  @signal()
  declare public readonly options: SimpleSignal<OptionList, this>;

  /**
   * How a fragment animates into the fragment that replaced it.
   *
   * @remarks
   * {@link edit} overrides it per fragment.
   */
  @initial({})
  @signal()
  declare public readonly fragmentTransition: SimpleSignal<
    LatexTransition,
    this
  >;

  /**
   * Outline and label each fragment with the index it has in {@link map}.
   */
  @initial(false)
  @signal()
  declare public readonly debugFragments: SimpleSignal<boolean, this>;

  /**
   * The formula, as one string or as a list of fragments marked with `{{}}`;
   * during a tween, the formula the tween ends with.
   */
  @initial('')
  @parser(function (this: Latex, value: string[] | string): string[] {
    if (value instanceof TexFragments) return value;
    const array = typeof value === 'string' ? [value] : value;
    return array
      .reduce<string[]>((prev, current) => {
        prev.push(...current.split(/{{(.*?)}}/));
        return prev;
      }, [])
      .filter(sub => sub.trim().length > 0);
  })
  @signal()
  declare public readonly tex: Signal<string[] | string, string[], this>;

  public constructor(props: LatexProps) {
    super({
      fontSize: 48,
      ...props,
      svg: '',
    });
    this.svg(this.latexSVG);

    const ghosts = new Node({});
    ghosts.children(this.ghostNodes);
    ghosts.scale(this.wrapperScale);
    this.addOwned(ghosts);

    const overlay = new Node({});
    overlay.children(this.fragmentOverlay);
    overlay.scale(this.wrapperScale);
    this.addOwned(overlay);
  }

  protected override calculateWrapperScale(
    documentSize: Vector2,
    parentSize: SerializedVector2<number | null>,
  ): Vector2 {
    if (parentSize.x || parentSize.y) {
      return super.calculateWrapperScale(documentSize, parentSize);
    }
    return new Vector2(this.fontSize() / Latex.containerFontSize);
  }

  @computed()
  protected override wrapperScale(): Vector2 {
    return this.calculateWrapperScale(
      this.drawnTexSize(),
      this.getCurrentSize(),
    );
  }

  private drawnTexSize(): Vector2 {
    return this.sizeMotion
      .entries('document')
      .reduce(
        (size, {from, progress}) => Vector2.lerp(from, size, progress()),
        this.document().size,
      );
  }

  @computed()
  protected latexSVG() {
    return this.singleTexToSVG(this.tex().join(''));
  }

  /** The transitions of this node, over the class defaults. */
  @computed()
  public resolvedTransitions(): LatexTransitions {
    return {
      ...Latex.defaultTransitions,
      ...transitionOverrides(this.fragmentTransition()),
    };
  }

  private transitionsOf(transition?: LatexTransition): LatexTransitions {
    return {
      ...this.resolvedTransitions(),
      ...transitionOverrides(transition),
    };
  }

  @computed()
  private texLayout(): LatexLayout {
    return this.layoutOf(this.tex());
  }

  /** The parts of the last edit while its layout is drawn, else new parts. */
  @computed()
  private parts(): readonly LatexPart[] {
    const layout = this.texLayout();
    const record = this.partRecord();
    return record?.layout === layout
      ? record.parts
      : layout.groups.map(group => this.buildPart(createUnitKey(), group));
  }

  @computed()
  private glyphRests(): Map<Node, GlyphRest> {
    const rests = new Map<Node, GlyphRest>();
    for (const {group, glyphs} of this.parts()) {
      glyphs.forEach((node, index) =>
        rests.set(node, group.glyphs[index].rest),
      );
    }
    return rests;
  }

  @computed()
  protected override document(): SVGDocument {
    return {
      size: this.texLayout().size,
      nodes: this.parts()
        .filter(({glyphs}) => glyphs.length > 0)
        .map(({group, node}) => ({
          id: group.tex ?? '__structural__',
          shape: node,
        })),
    };
  }

  /** The glyphs that left the formula and are still drawn. */
  @computed()
  private ghostNodes(): Node[] {
    return this.glyphMotion.keys().filter(node => this.ghostOf(node));
  }

  private ghostOf(node: Node): GlyphGhost | null {
    for (const entry of this.glyphMotion.entries(node)) {
      if (entry.kind === 'outgoing') return entry;
    }
    return null;
  }

  private buildPart(
    key: UnitKey,
    group: LatexGroup,
    kept?: ReadonlyMap<number, Node>,
  ): LatexPart {
    const glyphs = group.glyphs.map(
      glyph => kept?.get(glyph.index) ?? this.buildGlyph(glyph),
    );
    const node = new Node({children: glyphs});
    [node, ...glyphs].forEach(built => this.built.add(built));
    return {key, group, glyphs, node};
  }

  /** Build a glyph whose pose and shape follow its rest and its entries. */
  private buildGlyph(glyph: LatexGlyph): Node {
    const {shape} = this.buildShape(glyph.data);
    const rest = () =>
      this.glyphRests().get(shape) ?? this.ghostOf(shape)?.rest ?? glyph.rest;
    const motion = createComputed((): GlyphMotion => {
      const entries = this.glyphMotion.entries(shape);
      return {
        pose: entryPose(
          entries,
          {...restPose(Vector2.zero), opacity: rest().opacity},
          this.resolvedTransitions(),
          () => undefined,
          entry => this.glyphPhases(entry),
        ),
        turn: offsetTurn(
          entries.filter(isGlyphMove).map(entry => ({
            ...entry,
            progress: () => this.glyphPhases(entry).move,
          })),
        ),
      };
    });
    this.glyphPoses.set(shape, motion);
    shape.position(() => rest().position.add(motion().pose.position));
    shape.rotation(() => rest().rotation + motion().turn.rotation);
    shape.scale(() =>
      rest().scale.mul(motion().pose.scale).mul(motion().turn.scale),
    );
    shape.skew(() => shearSkew(rest().skew, motion().turn.shear));
    shape.opacity(() => motion().pose.opacity);
    if (shape instanceof Path) {
      shape.data(() => this.drawnData(shape, rest().data ?? ''));
    }
    if (shape instanceof Rect) {
      shape.size(() => this.glyphSize(shape, rest().size ?? Vector2.zero));
    }
    return shape;
  }

  /** The progress of each phase; a move without phases keeps the overshoot of its easing. */
  private glyphPhases({
    progress,
    transitions,
  }: EntryBase<LatexChange, void>): PhaseProgress {
    const phases = transitions.phases ?? this.resolvedTransitions().phases;
    const at = phaseProgress(
      linearPhases(phases ?? WholeEditPhases),
      progress(),
      null,
    );
    return phases ? at : {...at, move: progress()};
  }

  private glyphSize(node: Node, target: Vector2): Vector2 {
    let size = target;
    for (const entry of this.glyphMotion.entries(node)) {
      if (entry.kind !== 'moved' || entry.size.exactlyEquals(Vector2.zero)) {
        continue;
      }
      const morph = entry.transitions.morph ?? this.resolvedTransitions().morph;
      size = size.add(entry.size.scale(morph(this.glyphPhases(entry).move)));
    }
    return size;
  }

  private drawnData(node: Node, target: string): string {
    let data = target;
    for (const entry of this.glyphMotion.entries(node)) {
      if (entry.kind !== 'morph') continue;
      const weight = (
        entry.transitions.morph ?? this.resolvedTransitions().morph
      )(this.glyphPhases(entry).move);
      if (weight <= 0) continue;
      if (weight >= 1) {
        data = entry.from;
        continue;
      }
      let morph = this.glyphMorphs.get(entry);
      if (morph?.to !== data) {
        morph = {
          to: data,
          at: this.morpher.createInterpolator(entry.from, data),
        };
        this.glyphMorphs.set(entry, morph);
      }
      data = morph.at(1 - weight);
    }
    return data;
  }

  @computed()
  private fragmentOverlay(): Node[] {
    if (!this.debugFragments()) {
      return [];
    }

    const scale = this.wrapperScale();
    const labelSize = LABEL_SIZE / scale.y;
    const nodes = this.document().nodes;

    return nodes.flatMap(({shape}, index) => {
      const box = BBox.fromPoints(
        ...shape.cacheBBox().transformCorners(shape.localToParent()),
      );
      if (box.width === 0 && box.height === 0) {
        return [];
      }

      const color = `hsl(${Math.round((index * 360) / nodes.length)}, 100%, 50%)`;
      // Alternate sides and heights so neighboring labels miss each other.
      const offset = labelSize * (1 + (index % 3));
      return [
        new Rect({
          position: box.center,
          size: box.size,
          stroke: color,
          lineWidth: 1 / scale.x,
          fill: null,
        }),
        new Txt({
          text: `${index}`,
          fill: color,
          fontSize: labelSize,
          position: [
            box.center.x,
            index % 2 === 0 ? box.top - offset : box.bottom + offset,
          ],
        }),
      ];
    });
  }

  /** Lay out `parts` and claim the glyphs of the formula for each part. */
  private layoutOf(parts: readonly string[]): LatexLayout {
    const subTexs = parts.map(sub => sub.trim());
    const key = `${JSON.stringify(subTexs)}::${JSON.stringify(this.options())}`;
    const cached = Latex.layoutPool.get(key);
    if (cached) {
      return cached;
    }

    const whole = SVGNode.parseSVGData(this.singleTexToSVG(parts.join('')));
    const remaining = whole.nodes.map((data, index): LatexGlyph => ({
      id: characterId(data),
      index,
      data,
      rest: glyphRest(data),
      look: glyphLook(data),
    }));
    const groups: LatexGroup[] = subTexs.map(tex => ({
      tex,
      glyphs: this.claimGlyphs(tex, remaining),
    }));
    groups.push({tex: null, glyphs: remaining});

    const layout = {
      size: whole.size,
      groups,
      ids: whole.nodes.map(characterId),
    };
    if (layout.size.x > 0 || layout.size.y > 0) {
      Latex.layoutPool.set(key, layout);
    }
    return layout;
  }

  private claimGlyphs(tex: string, remaining: LatexGlyph[]): LatexGlyph[] {
    // MathJax does not always emit a fragment's glyphs together: the radical
    // of a `\sqrt` trails its radicand.
    const claimed: LatexGlyph[] = [];
    let cursor = 0;
    for (const node of SVGNode.parseSVGData(this.subTexToSVG(tex)).nodes) {
      const id = characterId(node);
      const index = remaining.findIndex(
        (glyph, at) => at >= cursor && glyph.id === id,
      );
      if (index === -1) continue;
      claimed.push(...remaining.splice(index, 1));
      cursor = index;
    }
    return claimed;
  }

  private subTexToSVG(subTex: string) {
    let tex = balanceTex(subTex);

    // A fragment is a piece of a formula, so it can be missing the arguments or
    // the `\end` that its commands need. MathJax names what it wants, which
    // repairs any command rather than a list of the ones seen so far. A fragment
    // that cannot be repaired, such as an `\end` without its `\begin`, renders
    // nothing and leaves its glyphs to the fragments around it.
    let attempt = this.renderTex(tex);
    for (let repair = 0; attempt.error && repair < MAX_TEX_REPAIRS; repair++) {
      const repaired = repairTex(tex, attempt.error);
      if (!repaired) break;
      tex = repaired;
      attempt = this.renderTex(tex);
    }

    return attempt.error ? this.renderTex('').svg : attempt.svg;
  }

  private renderTex(tex: string): {svg: string; error: string | null} {
    const options = this.options();
    const src = `${tex}::${JSON.stringify(options)}`;
    const svg = Latex.svgContentsPool.get(src) ?? convertTex(tex, options);
    Latex.svgContentsPool.set(src, svg);

    return {svg, error: svg.match(/data-mjx-error="(.*?)"/)?.[1] ?? null};
  }

  private singleTexToSVG(tex: string): string {
    const {svg, error} = this.renderTex(tex);
    if (error) {
      useLogger().error({message: `Invalid MathJax: ${error}`, object: {tex}});
    }
    return svg;
  }

  protected motionTex(): HeldMotion<GroupStart> {
    return this.groupMotion((source, target) =>
      this.alignGroups(source, target),
    );
  }

  /** Pair the parts of two layouts by their tex, as a whole-value tween does. */
  private alignGroups(
    source: LatexLayout,
    target: LatexLayout,
  ): LatexGroupPair[] {
    const parts = (layout: LatexLayout) =>
      layout.groups.slice(0, -1).map((_, index) => index);
    const pairs = alignSequences(
      parts(source),
      parts(target),
      (a, b) => source.groups[a].tex === target.groups[b].tex,
    );

    // A part that moved past others is one part, not a removal and an insertion.
    const insertions = pairs.filter(pair => pair.from === null);
    for (const deletion of pairs) {
      const from = deletion.from;
      if (deletion.to !== null || from === null) continue;
      const insertion = insertions.find(
        ({to}) =>
          to !== null && target.groups[to].tex === source.groups[from].tex,
      );
      if (!insertion) continue;
      deletion.to = insertion.to;
      insertion.to = null;
    }

    const transitions = this.resolvedTransitions();
    return [
      ...pairs
        .filter(({from, to}) => from !== null || to !== null)
        .map(pair => ({...pair, transitions})),
      this.unclaimedPair(source, target),
    ];
  }

  private unclaimedPair(
    source: LatexLayout,
    target: LatexLayout,
  ): LatexGroupPair {
    return {
      from: source.groups.length - 1,
      to: target.groups.length - 1,
      transitions: this.resolvedTransitions(),
    };
  }

  /** Move from the drawn formula to the tex written after it is captured, pairing groups by `pairing`. */
  private groupMotion(
    pairing: (source: LatexLayout, target: LatexLayout) => LatexGroupPair[],
    sourceTex?: readonly string[],
  ): HeldMotion<GroupStart> {
    return {
      capture: () => this.captureGroups(sourceTex ?? this.tex()),
      plan: (start, progress) => this.planGroups(start, pairing, progress),
      release: progress => this.releaseGroups(progress),
      releaseAll: () => {
        const owners = new Set(
          [
            ...this.glyphMotion
              .keys()
              .flatMap(node => this.glyphMotion.entries(node)),
            ...this.sizeMotion.entries('document'),
          ].map(entry => entry.progress),
        );
        owners.forEach(progress => this.releaseGroups(progress));
      },
    };
  }

  private releaseGroups(progress: SimpleSignal<number>) {
    this.sizeMotion.release(progress);
    this.view().boxOffsets.release(progress);
    this.glyphMotion.release(progress);
    this.disposeRetired();
  }

  /** Dispose the part nodes and glyphs that no part and no edit in flight holds. */
  private disposeRetired() {
    if (this.built.size === 0) return;
    const live = new Set<Node>([
      ...this.glyphMotion.keys(),
      ...[...this.parts(), ...(this.partRecord()?.parts ?? [])].flatMap(
        ({node, glyphs}) => [node, ...glyphs],
      ),
    ]);
    for (const node of this.built) {
      if (!live.has(node)) this.disposeBuilt(node);
    }
  }

  private disposeBuilt(node: Node) {
    this.built.delete(node);
    const pose = this.glyphPoses.get(node);
    if (pose) {
      pose.context.dispose();
      this.glyphPoses.delete(node);
    } else {
      // A part node can hold glyphs that a newer part keeps.
      node.removeChildren();
    }
    node.dispose();
  }

  public override dispose() {
    for (const node of this.built) this.disposeBuilt(node);
    this.partRecord.context.dispose();
    this.glyphMotion.dispose();
    this.sizeMotion.dispose();
    super.dispose();
  }

  private captureGroups(sourceTex: readonly string[]): GroupStart {
    const parts = this.parts();
    const glyphs = new Map<Node, GlyphStart>();
    for (const {group, glyphs: nodes} of parts) {
      nodes.forEach((node, index) => {
        const {rest} = group.glyphs[index];
        glyphs.set(node, {
          matrix: node.localToParent(),
          opacity: node.opacity(),
          data: rest.data === null ? null : this.drawnData(node, rest.data),
          size: rest.size === null ? null : this.glyphSize(node, rest.size),
          rest,
        });
      });
    }
    return {
      layout: this.texLayout(),
      parts,
      source: this.layoutOf(sourceTex),
      glyphs,
      nodes: captureNodes(this.flexTree()),
      documentSize: this.drawnTexSize(),
    };
  }

  private planGroups(
    {
      layout,
      parts,
      source,
      glyphs: starts,
      nodes: nodeStarts,
      documentSize,
    }: GroupStart,
    pairing: (source: LatexLayout, target: LatexLayout) => LatexGroupPair[],
    progress: SimpleSignal<number>,
  ) {
    const target = this.texLayout();
    const pairs = pairing(source, target);

    const drawn = new Map<number, Node>();
    parts.forEach(({group, glyphs}) =>
      glyphs.forEach((node, index) =>
        drawn.set(group.glyphs[index].index, node),
      ),
    );
    const sourceIndex = new Map<number, number>();
    for (const {from, to} of alignSequences(
      [...source.ids.keys()],
      [...layout.ids.keys()],
      (a, b) => source.ids[a] === layout.ids[b],
    )) {
      if (from !== null && to !== null && source.ids[from] === layout.ids[to]) {
        sourceIndex.set(from, to);
      }
    }
    const nodeOf = (glyph: LatexGlyph) => {
      const index = sourceIndex.get(glyph.index);
      return index === undefined ? undefined : drawn.get(index);
    };

    const keys = this.keepKeys(parts, layout, source, target, pairs, glyph =>
      sourceIndex.get(glyph.index),
    );
    const {plans, leaving, merging} = this.planGlyphs(source, target, pairs);
    const nodes = new Map<number, Node>();
    const kept = new Set(
      parts.filter(({key}) => keys.includes(key)).flatMap(({glyphs}) => glyphs),
    );
    target.groups.forEach(({glyphs}, groupIndex) =>
      glyphs.forEach((glyph, index) => {
        const from = plans[groupIndex][index]?.from;
        const node = from?.look === glyph.look ? nodeOf(from) : undefined;
        if (node && !kept.has(node)) {
          kept.add(node);
          nodes.set(glyph.index, node);
        }
      }),
    );

    const drawnParts = new Map(parts.map(part => [part.key, part]));
    const targetParts = target.groups.map((group, index) => {
      const part = drawnParts.get(keys[index]);
      return part && sameGlyphs(part.group.glyphs, group.glyphs)
        ? {...part, group}
        : this.buildPart(keys[index], group, nodes);
    });
    this.partRecord({layout: target, parts: targetParts});
    this.sizeMotion.push('document', {progress, from: documentSize});
    offsetFrom(this.view(), this, nodeStarts, progress, Vector2.lerp);

    const handed = new Set<Node>();
    targetParts.forEach(({group, glyphs}, groupIndex) =>
      glyphs.forEach((node, index) => {
        const glyphPlan = plans[groupIndex][index] ?? {
          from: null,
          change: {before: '', after: group.tex ?? ''},
          transitions: this.resolvedTransitions(),
        };
        const own = starts.get(node);
        const sourceNode = glyphPlan.from ? nodeOf(glyphPlan.from) : undefined;
        const start = own ?? (sourceNode && starts.get(sourceNode));
        if (!start) {
          this.glyphMotion.push(node, {
            kind: 'incoming',
            progress,
            transitions: glyphPlan.transitions,
            change: glyphPlan.change,
          });
          return;
        }
        handed.add(own ? node : (sourceNode ?? node));
        this.moveGlyph(
          node,
          start,
          group.glyphs[index].rest,
          progress,
          glyphPlan.transitions,
        );
        if (!own) {
          this.carryGlyph(
            node,
            start,
            group.glyphs[index].rest,
            progress,
            glyphPlan,
          );
        }
      }),
    );

    for (const [glyph, {to, index, plan}] of merging) {
      const node = nodeOf(glyph);
      const start = node && starts.get(node);
      if (!node || !start || handed.has(node)) continue;
      handed.add(node);
      const {rest} = target.groups[to].glyphs[index];
      this.glyphMotion.push(node, {
        kind: 'outgoing',
        progress,
        transitions: {outgoing: pose => pose},
        change: plan.change,
        rest,
      });
      this.moveGlyph(node, start, rest, progress, plan.transitions);
    }

    const leavingNodes = new Map<Node, GlyphPlan>();
    for (const [glyph, glyphPlan] of leaving) {
      const node = nodeOf(glyph);
      if (node) leavingNodes.set(node, glyphPlan);
    }
    for (const [node, start] of starts) {
      if (handed.has(node)) continue;
      const glyphPlan = leavingNodes.get(node);
      this.glyphMotion.push(node, {
        kind: 'outgoing',
        progress,
        transitions: glyphPlan?.transitions ?? this.resolvedTransitions(),
        change: glyphPlan?.change ?? {before: '', after: ''},
        rest: start.rest,
      });
    }
  }

  /** The target group keys; a kept group reuses the key of its drawn group. */
  private keepKeys(
    parts: readonly LatexPart[],
    layout: LatexLayout,
    source: LatexLayout,
    target: LatexLayout,
    pairs: readonly LatexGroupPair[],
    drawnIndex: (glyph: LatexGlyph) => number | undefined,
  ): UnitKey[] {
    const signature = (tex: string | null, indices: (number | undefined)[]) =>
      `${JSON.stringify(tex)}:${indices.join(',')}`;
    const owners = new Map<string, number>();
    layout.groups.forEach(({tex, glyphs}, index) =>
      owners.set(
        signature(
          tex,
          glyphs.map(glyph => glyph.index),
        ),
        index,
      ),
    );

    const keys = target.groups.map(() => createUnitKey());
    const kept = new Set<number>();
    for (const {from, to} of pairs) {
      if (from === null || to === null) continue;
      const {tex, glyphs} = source.groups[from];
      if (tex !== target.groups[to].tex) continue;
      const owner = owners.get(signature(tex, glyphs.map(drawnIndex)));
      if (owner !== undefined && !kept.has(owner)) {
        kept.add(owner);
        keys[to] = parts[owner].key;
      }
    }
    return keys;
  }

  /** Which source glyph each target glyph starts from, and which ones leave. */
  private planGlyphs(
    source: LatexLayout,
    target: LatexLayout,
    pairs: readonly LatexGroupPair[],
  ): {
    plans: (GlyphPlan | undefined)[][];
    leaving: Map<LatexGlyph, GlyphPlan>;
    merging: Map<LatexGlyph, GlyphMerge>;
  } {
    const plans = target.groups.map(({glyphs}): (GlyphPlan | undefined)[] =>
      glyphs.map(() => undefined),
    );
    const leaving = new Map<LatexGlyph, GlyphPlan>();
    const merging = new Map<LatexGlyph, GlyphMerge>();
    for (const {from, to, transitions} of pairs) {
      const fromGroup = from === null ? null : source.groups[from];
      const toGroup = to === null ? null : target.groups[to];
      const change = {before: fromGroup?.tex ?? '', after: toGroup?.tex ?? ''};
      const fromGlyphs = fromGroup?.glyphs ?? [];
      const toGlyphs = toGroup?.glyphs ?? [];
      // An unchanged fragment has nothing to cross over with.
      const glyphPairs =
        fromGroup && toGroup && fromGroup.tex === toGroup.tex
          ? pairMorphing(fromGlyphs, toGlyphs)
          : transitions.pair(fromGlyphs, toGlyphs);
      for (const pair of glyphPairs) {
        const paired =
          pair.from && pair.to && pair.from.data.kind === pair.to.data.kind
            ? pair.from
            : null;
        if (to !== null && pair.to) {
          const index = toGlyphs.indexOf(pair.to);
          const plan = {from: paired, change, transitions};
          if (paired && plans[to][index]?.from) {
            merging.set(paired, {to, index, plan});
          } else {
            plans[to][index] = plan;
          }
        }
        if (pair.from && !paired) {
          leaving.set(pair.from, {from: pair.from, change, transitions});
        }
      }
    }
    return {plans, leaving, merging};
  }

  /** Move `node` back to the pose of `start`, from where it is drawn now. */
  private moveGlyph(
    node: Node,
    start: GlyphStart,
    rest: GlyphRest,
    progress: SimpleSignal<number>,
    transitions: LatexTransitions,
  ) {
    const after = node.localToParent();
    this.glyphMotion.push(node, {
      kind: 'moved',
      progress,
      transitions,
      delta: new Vector2(start.matrix.e - after.e, start.matrix.f - after.f),
      ...turnDelta(start.matrix, after),
      size:
        start.size && rest.size
          ? start.size.sub(this.glyphSize(node, rest.size))
          : Vector2.zero,
    });
  }

  /** Start a new glyph from the opacity and shape of the one it replaces. */
  private carryGlyph(
    node: Node,
    start: GlyphStart,
    rest: GlyphRest,
    progress: SimpleSignal<number>,
    {change, transitions}: GlyphPlan,
  ) {
    if (rest.opacity > 0 && start.opacity !== rest.opacity) {
      const ratio = start.opacity / rest.opacity;
      this.glyphMotion.push(node, {
        kind: 'incoming',
        progress,
        transitions: {
          incoming: (pose, value) => ({
            ...pose,
            opacity: pose.opacity * map(ratio, 1, value),
          }),
        },
        change,
      });
    }
    if (rest.data !== null && start.data !== null && start.data !== rest.data) {
      this.glyphMotion.push(node, {
        kind: 'morph',
        progress,
        transitions,
        from: start.data,
      });
    }
  }

  /**
   * Animate between two formulas written as one template of fragments.
   *
   * @remarks
   * The template is read raw, so LaTeX commands need no escaping. The `{{}}`
   * syntax is not recognised; the holes take its place.
   *
   * @example
   * ```tsx
   * yield* tex().edit(1)`d=\sqrt{${fade('x', '(-54.934)')}^2}${insert('=3')}`;
   * ```
   */
  public edit(
    time = DefaultEditDuration,
    timingFunction: TimingFunction = easeInOutCubic,
  ): LatexEditGenerator {
    return (strings, ...fragments) => {
      const slots: LatexEditFragment[] = [];
      for (let i = 0; i < strings.raw.length; i++) {
        slots.push(morph(strings.raw[i], strings.raw[i]));
        const fragment = fragments[i];
        if (fragment) {
          slots.push(fragment);
        }
      }
      return this.tweenEdit(slots, time, timingFunction);
    };
  }

  /**
   * Animate a change to part of the current formula, leaving the rest alone.
   *
   * @remarks
   * A match may not span two sub-tex parts; such a match is ignored, with a
   * warning. A replacement with an empty `before` is added at the end.
   *
   * @example
   * ```tsx
   * yield* tex().replace(1, fade('x', '(-54.934)'), morph('^2', ''));
   * ```
   */
  @threadable()
  public *replace(time: number, ...replacements: LatexEditFragment[]) {
    yield* this.tweenEdit(
      applyReplacements(this.tex(), replacements),
      time,
      easeInOutCubic,
    );
  }

  @threadable()
  protected *tweenEdit(
    slots: LatexEditFragment[],
    time: number,
    timingFunction: TimingFunction,
  ) {
    const source = resolveSlots(slots, 'before');
    const target = resolveSlots(slots, 'after');
    const sourceTex = source.map(({tex}) => tex);
    const targetTex = target.map(({tex}) => tex);

    if (this.tex().join('') !== sourceTex.join('')) {
      useLogger().warn({
        message: 'Latex: the current tex differs from the one being edited.',
        object: {current: this.tex().join(''), before: sourceTex.join('')},
      });
    }

    yield* runHeld(
      this.groupMotion((sourceLayout, targetLayout) => {
        const pairs: LatexGroupPair[] = [];
        slots.forEach((fragment, slot) => {
          const from = source.findIndex(part => part.slot === slot);
          const to = target.findIndex(part => part.slot === slot);
          if (from !== -1 || to !== -1) {
            pairs.push({
              from: from === -1 ? null : from,
              to: to === -1 ? null : to,
              transitions: this.transitionsOf(fragment.transition),
            });
          }
        });
        pairs.push(this.unclaimedPair(sourceLayout, targetLayout));
        return pairs;
      }, sourceTex),
      () => this.tex.context.setter(TexFragments.from(targetTex)),
      time,
      timingFunction,
    );
  }

  /**
   * Animate from the current tex to a new value using a fragment-to-fragment
   * mapping.
   *
   * @remarks
   * Prefer {@link edit} unless you need one fragment to feed several others;
   * it describes the same correspondence without the indices.
   *
   * @param value - The new tex value.
   * @param mapping - A mapping from source fragment indices to target fragment
   *   indices. For example, `[[0], [1, 2]]` maps source fragment 0 to target
   *   fragment 0, and source fragment 1 to both target fragments 1 and 2.
   * @param time - The duration of the animation.
   * @param timingFunction - The timing function.
   */
  @threadable()
  public *map(
    value: string[] | string,
    mapping: number[][],
    time: number,
    timingFunction: TimingFunction = easeInOutCubic,
  ) {
    const fragments = (layout: LatexLayout) =>
      layout.groups.flatMap(({glyphs}, index) =>
        glyphs.length > 0 ? [index] : [],
      );

    yield* runHeld(
      this.groupMotion((source, target) => {
        const sourceFragments = fragments(source);
        const targetFragments = fragments(target);
        const transitions = this.resolvedTransitions();
        const pairs: LatexGroupPair[] = [];
        mapping.forEach((targets, sourceIndex) => {
          const from = sourceFragments[sourceIndex];
          if (from === undefined) return;
          for (const targetIndex of targets) {
            const to = targetFragments[targetIndex];
            if (to === undefined) {
              useLogger().warn(
                `texMap: target index ${targetIndex} is out of bounds (0-${targetFragments.length - 1})`,
              );
              continue;
            }
            pairs.push({from, to, transitions});
          }
        });
        return pairs;
      }),
      () => this.tex.context.setter(value),
      time,
      timingFunction,
    );
  }
}
