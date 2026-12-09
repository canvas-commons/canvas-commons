import {
  DEFAULT,
  HeldMotion,
  InterpolationFunction,
  Signal,
  SignalContext,
  SignalExtensions,
  SignalValue,
  SimpleSignal,
  ThreadGenerator,
  TimingFunction,
  createComputed,
  createMotionStack,
  createSignal,
  deepLerp,
  easeInOutCubic,
  runHeld,
} from '@canvas-commons/core';
import {
  ContentChange,
  ContentEdit,
  ContentEdits,
  ContentUnit,
  DefaultEditDuration,
  EditDiffer,
  EditOptions,
  EmbeddedContent,
  OverwriteDiffer,
  defaultTokenize,
  editCall,
  joinText,
  spliceContent,
} from '../content';
import {addInitializer, getPropertyMetaOrCreate} from '../decorators';
import {makeSignalExtensions} from '../utils/makeSignalExtensions';
import {Txt} from './Txt';
import {
  LeafSpan,
  TxtChange,
  TxtKeys,
  TxtPiece,
  TxtPieces,
  TxtRange,
  TxtTag,
  TxtTransitions,
  leafSpans,
  leafTexts,
  spanTransitions,
  templateReplacements,
  txtPieces,
  txtSplices,
  txtUnits,
} from './txtContent';
import type {TxtInline, TxtLeft, TxtSpanStyle} from './txtInlines';
import {TxtLeaf} from './TxtLeaf';

type EditTransitions = Partial<TxtTransitions>;

/** An edit in flight, by its progress, and the edits of the root that holds its record. */
interface Started {
  readonly progress: SimpleSignal<number>;
  readonly edits: TxtEdits;
}

/** The transitions and the differ of one `Txt` edit. */
export type TxtEditOptions = EditOptions<TxtTransitions>;

type TxtEdit = ContentEdit<TxtRange>;

type TagGenerator = (
  strings: TemplateStringsArray,
  ...tags: TxtTag[]
) => TxtEdit;

/** What a whole-text tween reads before its write. */
interface TxtBefore {
  readonly units: readonly ContentUnit<TxtPiece>[];
  /** The leaves of the node, where they sit in the root's text. */
  readonly spans: readonly LeafSpan[];
  /** Where the first leaf of a span starts in the text of the node, or the length of that text. */
  readonly styled: number;
  readonly inlines: readonly TxtInline[];
  readonly styles: ReadonlyMap<Txt, TxtSpanStyle>;
}

type TxtPlan = (
  units: readonly ContentUnit<TxtPiece>[],
) => ContentChange<TxtPiece>;

interface TxtModifier<TOwner> {
  (text: string): TOwner;
  (text: string, duration: number, transitions?: EditTransitions): TxtEdit;
  (duration?: number, transitions?: EditTransitions): TagGenerator;
}

interface TxtInsert<TOwner> {
  (offset: number, text: string): TOwner;
  (
    offset: number,
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  (
    offset: number,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
}

interface TxtReplace<TOwner> {
  (range: TxtRange, text: string): TOwner;
  (
    range: TxtRange,
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  (
    range: TxtRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
}

interface TxtRemove<TOwner> {
  (range: TxtRange): TOwner;
  (range: TxtRange, duration: number, transitions?: EditTransitions): TxtEdit;
}

export interface TxtSignalHelpers<TOwner> {
  edit(duration?: number, options?: TxtEditOptions): TagGenerator;
  append: TxtModifier<TOwner>;
  prepend: TxtModifier<TOwner>;
  insert: TxtInsert<TOwner>;
  replace: TxtReplace<TOwner>;
  remove: TxtRemove<TOwner>;
}

export type TxtSignal<TOwner> = Signal<
  string,
  string,
  TOwner,
  TxtSignalContext<TOwner>
> &
  TxtSignalHelpers<TOwner>;

/**
 * The text of a `Txt`. Its value is always the target of the edits in
 * flight; their motion belongs to the root `Txt`, which draws it.
 */
export class TxtSignalContext<TOwner>
  extends SignalContext<string, string, TOwner>
  implements TxtSignalHelpers<TOwner>
{
  /** The edits in flight, when this node is a root `Txt`. */
  public readonly edits = new TxtEdits(TxtPieces);

  private readonly keys = createSignal<TxtKeys | null>(null);

  /** The edits this signal started, which can be in flight on a root it has left. */
  private readonly started = createSignal<readonly Started[]>([]);

  /** The units of the text this node lays out, keyed by the last edit. */
  public readonly units = createComputed(() => {
    const leaves = this.node.textLeaves();
    return this.root().edits.settle(
      txtUnits(leaves, this.texts(leaves), this.keys()),
    );
  });

  /** The units of the text and the edits in flight, when this node is a root `Txt`. */
  public readonly content = createComputed<
    EmbeddedContent<TxtPiece, TxtChange>
  >(() => ({
    units: this.units(),
    edits: this.edits.inFlight(),
    facts: this.edits.facts(),
  }));

  public constructor(
    initial: SignalValue<string>,
    owner: TOwner,
    private readonly node: Txt,
    extensions: Partial<SignalExtensions<string, string>>,
    interpolation: InterpolationFunction<string> = deepLerp,
  ) {
    super(initial, interpolation, owner, undefined, extensions);
    for (const method of [
      'edit',
      'append',
      'prepend',
      'insert',
      'remove',
      'replace',
    ] as const) {
      Object.defineProperty(this.invokable, method, {
        value: this[method].bind(this),
      });
    }
  }

  public override isTweening(): boolean {
    return super.isTweening() || this.ownEdits().length > 0;
  }

  /** End the edits this signal started; on a root, which holds the whole paragraph, every edit. */
  public override set(value: SignalValue<string> | typeof DEFAULT): TOwner {
    this.releaseOwn();
    return super.set(value);
  }

  /** Tween as one held edit, or interpolate when the caller passes an interpolation. */
  protected override *tween(
    value: SignalValue<string> | typeof DEFAULT,
    duration: number,
    timingFunction?: TimingFunction,
    interpolationFunction?: InterpolationFunction<string>,
  ): ThreadGenerator {
    if (interpolationFunction) {
      yield* super.tween(
        value,
        duration,
        timingFunction,
        interpolationFunction,
      );
      return;
    }
    const resolved = value === DEFAULT ? this.defaultValue() : value;
    const root = this.root();
    this.supersede();
    const motion: HeldMotion<TxtBefore> = {
      capture: () => this.before(),
      plan: (before, progress, _, timing) =>
        this.overwrite(root, before, progress, timing ?? easeInOutCubic),
      release: progress => root.edits.release(progress),
      releaseAll: () => this.releaseOwn(),
    };
    yield* runHeld(
      motion,
      () => this.assign(resolved),
      duration,
      timingFunction,
    );
  }

  private before(): TxtBefore {
    const spans = this.ownSpans();
    const base = spans[0]?.start ?? 0;
    const end = spans[spans.length - 1]?.end ?? base;
    const styled = spans.find(span => span.leaf.parent() !== this.node);
    return {
      units: this.root().units(),
      spans,
      styled: (styled?.start ?? end) - base,
      inlines: this.node.textRoot().inlines(),
      styles: this.node.spanStyles(),
    };
  }

  /** Record the write as one edit from the first word that differs. */
  private overwrite(
    root: TxtSignalContext<Txt>,
    before: TxtBefore,
    progress: SimpleSignal<number>,
    timing: TimingFunction,
  ): void {
    const {units, spans, inlines, styles} = before;
    const base = spans[0]?.start ?? 0;
    const end = spans[spans.length - 1]?.end ?? base;
    const whole = joinText(TxtPieces, units);
    const current = whole.slice(base, end);
    const target = textOf(this.get());
    const [differs] = OverwriteDiffer.diff(
      current,
      target,
      defaultTokenize,
    ).replacements;
    const from = Math.min(differs?.from ?? current.length, before.styled);
    const tree = this.node.textRoot();
    const live = new Set<object>([
      ...tree.textLeaves(),
      ...tree.inlineObjects(),
    ]);
    const left = inlines.filter(inline => !live.has(inline.node));
    if (current === target && base + from === end && left.length === 0) return;
    const [leaf] = this.node.textLeaves();
    const own = new Set(spans.map(span => span.leaf));
    const change = spliceContent(TxtPieces, units, [
      {
        from: base + from,
        to: end,
        inserted: txtPieces(leaf, target.slice(from)),
      },
    ]);
    this.track(progress, root.edits);
    const keyed = root.edits.apply(
      units,
      {
        ...change,
        next: change.next.map(piece =>
          own.has(piece.leaf) ? {leaf, text: piece.text} : piece,
        ),
      },
      {
        progress,
        transitions: spanTransitions(
          this.node.textTweenTransitions(),
          base,
          whole.length - end,
        ),
        timing,
      },
    );
    root.record(keyed);
    if (left.length === 0) return;
    const spansLeft = new Map(
      [...styles].filter(([span]) => span.textRoot() !== tree),
    );
    const lengths = new Map<TxtLeaf, number>();
    for (const {piece} of units) {
      lengths.set(
        piece.leaf,
        (lengths.get(piece.leaf) ?? 0) + piece.text.length,
      );
    }
    const draws = (unit: ContentUnit<TxtPiece>) =>
      left.some(inline => inline.node === unit.piece.leaf);
    for (const edit of root.edits.inFlight()) {
      if (
        edit.progress === progress ||
        edit.source.some(draws) ||
        edit.target.some(draws)
      ) {
        root.edits.keep({
          progress: edit.progress,
          inlines,
          lengths,
          spans: spansLeft,
        });
      }
    }
  }

  public edit(
    duration: number = DefaultEditDuration,
    {differ, ...transitions}: TxtEditOptions = {},
  ): TagGenerator {
    return (strings, ...tags) =>
      this.animate(
        units =>
          this.template(
            units,
            strings.flatMap((string, i) =>
              i < tags.length ? [string, tags[i]] : [string],
            ),
            differ ?? this.node.differ(),
          ),
        duration,
        transitions,
      );
  }

  public append(text: string): TOwner;
  public append(
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  public append(duration?: number, transitions?: EditTransitions): TagGenerator;
  public append(
    first: string | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | TxtEdit | TagGenerator {
    return this.modify(
      (units, text) => {
        const end = this.ownLength();
        return this.splice(units, [end, end], text);
      },
      first,
      second,
      third,
    );
  }

  public prepend(text: string): TOwner;
  public prepend(
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  public prepend(
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public prepend(
    first: string | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | TxtEdit | TagGenerator {
    return this.modify(
      (units, text) => this.splice(units, [0, 0], text),
      first,
      second,
      third,
    );
  }

  public insert(offset: number, text: string): TOwner;
  public insert(
    offset: number,
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  public insert(
    offset: number,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public insert(
    offset: number,
    first: string | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | TxtEdit | TagGenerator {
    return this.modify(
      (units, text) => this.splice(units, [offset, offset], text),
      first,
      second,
      third,
    );
  }

  public remove(range: TxtRange): TOwner;
  public remove(
    range: TxtRange,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  public remove(
    range: TxtRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TOwner | TxtEdit {
    const plan: TxtPlan = units => this.splice(units, range, '');
    return duration === undefined
      ? this.change(plan)
      : this.animate(plan, duration, transitions);
  }

  public replace(range: TxtRange, text: string): TOwner;
  public replace(
    range: TxtRange,
    text: string,
    duration: number,
    transitions?: EditTransitions,
  ): TxtEdit;
  public replace(
    range: TxtRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public replace(
    range: TxtRange,
    first: string | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | TxtEdit | TagGenerator {
    return this.modify(
      (units, text) => this.splice(units, range, text),
      first,
      second,
      third,
    );
  }

  public override dispose() {
    this.content.context.dispose();
    this.units.context.dispose();
    this.keys.context.dispose();
    this.started.context.dispose();
    this.edits.dispose();
    super.dispose();
  }

  public override toSignal(): TxtSignal<TOwner> {
    return this.invokable;
  }

  /** End the edits this signal started, and what they keep of what left the tree. */
  private releaseOwn() {
    for (const {progress, edits} of this.ownEdits()) edits.release(progress);
  }

  /** The text signal of the root `Txt`, which holds the edits. */
  private root(): TxtSignalContext<Txt> {
    return this.node.textRoot().text.context;
  }

  /** The edits in flight this signal started; on a root, every edit of its paragraph too. */
  private ownEdits(): readonly Started[] {
    const started = this.started().filter(inFlight);
    if (this.node.textRoot() !== this.node) return started;
    const {edits} = this;
    return [
      ...started.filter(one => one.edits !== edits),
      ...edits.inFlight().map(({progress}) => ({progress, edits})),
    ];
  }

  private track(progress: SimpleSignal<number>, edits: TxtEdits) {
    this.started([...this.started().filter(inFlight), {progress, edits}]);
  }

  private texts(leaves: readonly TxtLeaf[]): string[] {
    return leaves.map(leaf => textOf(leaf.text()));
  }

  /** The leaves of this node in the root's text, made when it has none. */
  private ownSpans() {
    let own = this.node.textLeaves();
    if (own.length === 0) {
      this.node.add(new TxtLeaf({}));
      own = this.node.textLeaves();
    }
    const leaves = this.node.textRoot().textLeaves();
    const spans = leafSpans(leaves, this.texts(leaves));
    return spans.filter(span => own.includes(span.leaf));
  }

  private ownLength(): number {
    const spans = this.ownSpans();
    return spans.length === 0
      ? 0
      : spans[spans.length - 1].end - spans[0].start;
  }

  private splice(
    units: readonly ContentUnit<TxtPiece>[],
    [from, to]: TxtRange,
    text: string,
  ): ContentChange<TxtPiece> {
    const length = this.ownLength();
    const start = Math.max(0, Math.min(from, to, length));
    const end = Math.min(length, Math.max(from, to));
    return spliceContent(
      TxtPieces,
      units,
      txtSplices(this.ownSpans(), [{from: start, to: end, text}]),
    );
  }

  private template(
    units: readonly ContentUnit<TxtPiece>[],
    all: readonly TxtTag[],
    differ: EditDiffer,
  ): ContentChange<TxtPiece> {
    const spans = this.ownSpans();
    const current = this.texts(spans.map(span => span.leaf)).join('');
    const {replacements, moves} = templateReplacements(current, all, differ);
    const base = spans[0]?.start ?? 0;
    return {
      ...spliceContent(TxtPieces, units, txtSplices(spans, replacements)),
      moves: moves.map(({from, to, at}) => ({
        from: base + from,
        to: base + to,
        at: base + at,
      })),
    };
  }

  private modify(
    plan: (
      units: readonly ContentUnit<TxtPiece>[],
      text: string,
    ) => ContentChange<TxtPiece>,
    first: string | number,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | TxtEdit | TagGenerator {
    return editCall(
      {
        change: p => this.change(p),
        animate: (p, duration, transitions) =>
          this.animate(p, duration, transitions),
      },
      plan,
      (strings, tags) =>
        strings.reduce((text, string, i) => {
          const tag = tags[i] ?? '';
          return text + string + (typeof tag === 'string' ? tag : tag.after);
        }, ''),
      first,
      second,
      third,
    );
  }

  private change(plan: TxtPlan): TOwner {
    const root = this.root();
    const units = root.units();
    const change = plan(units);
    const keyed = root.edits.apply(units, change);
    root.write(change.next);
    root.record(keyed);
    return this.owner;
  }

  private animate(
    plan: TxtPlan,
    duration: number,
    transitions: EditTransitions = {},
  ): TxtEdit {
    const root = this.root();
    const own =
      this.node.textRoot() === this.node ? {} : this.node.transitions();
    const call = {...own, ...transitions};
    return root.edits.animate(
      () => root.units(),
      next => root.write(next),
      units => root.record(units),
      plan,
      (_, from, to): TxtRange => {
        const start = this.ownSpans()[0]?.start ?? 0;
        return [from - start, to - start];
      },
      duration,
      units => {
        const spans = this.ownSpans();
        const base = spans[0]?.start ?? 0;
        const end = spans[spans.length - 1]?.end ?? base;
        return spanTransitions(
          {...this.node.textRoot().resolvedTransitions(), ...call},
          base,
          joinText(TxtPieces, units).length - end,
        );
      },
      {started: progress => this.track(progress, root.edits)},
    );
  }

  private write(pieces: readonly TxtPiece[]) {
    const leaves = this.node.textLeaves();
    const texts = leafTexts(
      leaves,
      pieces.map(piece => ({piece})),
    );
    leaves.forEach((leaf, i) => {
      if (textOf(leaf.text()) !== texts[i]) leaf.text(texts[i]);
    });
  }

  private record(units: readonly ContentUnit<TxtPiece>[]) {
    const leaves = this.node.textLeaves();
    this.keys({leaves, texts: leafTexts(leaves, units), units});
  }
}

/** The edits in flight of a root `Txt`, and what each keeps of what its write took out of the tree. */
class TxtEdits extends ContentEdits<TxtPiece, TxtChange> {
  private readonly kept = createMotionStack<'left', TxtLeft>();

  public left(): readonly TxtLeft[] {
    return this.kept.entries('left');
  }

  public keep(left: TxtLeft) {
    this.kept.push('left', left);
  }

  public override release(progress: SimpleSignal<number>) {
    super.release(progress);
    this.kept.release(progress);
  }

  public override releaseAll() {
    super.releaseAll();
    this.kept.releaseAll();
  }

  public override dispose() {
    super.dispose();
    this.kept.dispose();
  }
}

function inFlight({progress, edits}: Started): boolean {
  return edits.inFlight().some(edit => edit.progress === progress);
}

/** Untyped callers pass values a `string` signal cannot hold. */
export function textOf(value: string): string {
  return value === null || value === undefined ? '' : String(value);
}

export function txtSignal(): PropertyDecorator {
  return (target: object, key) => {
    const meta = getPropertyMetaOrCreate<string>(target, key);
    addInitializer(target, (instance: object) => {
      if (!(instance instanceof Txt)) {
        throw new Error('txtSignal() decorates the text of a Txt.');
      }
      Reflect.set(
        instance,
        key,
        new TxtSignalContext(
          meta.default ?? '',
          instance,
          instance,
          makeSignalExtensions(meta, instance, String(key)),
        ).toSignal(),
      );
    });
  };
}
