import {
  DEFAULT,
  InterpolationFunction,
  Signal,
  SignalContext,
  SignalExtensions,
  SignalValue,
  SimpleSignal,
  ThreadGenerator,
  TimingFunction,
  createComputed,
  createSignal,
  deepLerp,
  isReactive,
  linear,
  textLerp,
  unwrap,
  waitFor,
} from '@canvas-commons/core';
import {
  ContentAdapter,
  ContentChange,
  ContentEdit,
  ContentMotion,
  ContentUnit,
  EditDiffer,
  EditOptions,
  OverwriteDiffer,
  TypedTransitions,
  defaultTokenize,
  editCall,
  spliceContent,
} from '../content';
import {addInitializer, getPropertyMetaOrCreate} from '../decorators';
import {makeSignalExtensions} from '../utils/makeSignalExtensions';
import type {Layout} from './Layout';
import type {Node} from './Node';
import {Txt} from './Txt';
import {TxtLeaf} from './TxtLeaf';
import {
  LeafSpan,
  TxtChange,
  TxtGhost,
  TxtKeys,
  TxtPiece,
  TxtPieces,
  TxtRange,
  TxtTag,
  TxtTransitions,
  leafSpans,
  leafTexts,
  templateReplacements,
  txtPieces,
  txtSplices,
  txtUnits,
} from './txtContent';

export type TxtMotion = ContentMotion<TxtPiece, TxtGhost, TxtChange>;

type EditTransitions = Partial<TxtTransitions>;

/** The transitions and the differ of one `Txt` edit. */
export type TxtEditOptions = EditOptions<TxtTransitions>;

type TxtEdit = ContentEdit<TxtRange>;

type TagGenerator = (
  strings: TemplateStringsArray,
  ...tags: TxtTag[]
) => TxtEdit;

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
  public readonly motion: TxtMotion;

  private readonly keys = createSignal<TxtKeys | null>(null);

  /** The whole-text tween started last, which alone sets its target when it ends. */
  private newestTween: object | null = null;

  /** The inline objects each whole-text tween removes, by the progress of its edit. */
  private readonly removals = new WeakMap<
    SimpleSignal<number>,
    readonly Layout[]
  >();

  /** The units of the text this node lays out, keyed by the last edit. */
  public readonly units = createComputed(() => {
    const leaves = this.node.textLeaves();
    return txtUnits(leaves, this.texts(leaves), this.keys());
  });

  public constructor(
    initial: SignalValue<string>,
    owner: TOwner,
    private readonly node: Txt,
    extensions: Partial<SignalExtensions<string, string>>,
    interpolation: InterpolationFunction<string> = deepLerp,
  ) {
    super(initial, interpolation, owner, undefined, extensions);
    const adapter: ContentAdapter<TxtPiece, TxtGhost, TxtChange> = {
      ...TxtPieces,
      layout: units => this.node.layoutText(units),
      measures: 'frame',
      change: (removed, inserted) => ({removed, inserted}),
      snapshots: units => (from, to) => ({units, from, to}),
      morphs: () => [],
    };
    this.motion = new ContentMotion(adapter, () =>
      this.node.resolvedTransitions(),
    );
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
    return super.isTweening() || this.root().motion.entries.size() > 0;
  }

  /** Tween as one edit, typed unless the node has transitions, or interpolate on a path or with the caller's interpolation. */
  protected override *tween(
    value: SignalValue<string> | typeof DEFAULT,
    duration: number,
    timingFunction: TimingFunction,
    interpolationFunction: InterpolationFunction<string>,
  ): ThreadGenerator {
    const typed = interpolationFunction === textLerp;
    if (
      this.node.textRoot().textPath() !== null ||
      (interpolationFunction !== deepLerp && !typed)
    ) {
      yield* super.tween(
        value,
        duration,
        timingFunction,
        interpolationFunction,
      );
      return;
    }
    const resolved = value === DEFAULT ? (this.getInitial() ?? '') : value;
    const target = textOf(unwrap(resolved));
    const tween = {};
    this.newestTween = tween;
    if (target === this.get()) {
      yield* waitFor(duration);
    } else {
      const edit = this.animate(
        units => this.overwrite(units, target),
        duration,
        typed ? TypedTransitions : this.node.textTweenTransitions(),
        timingFunction,
        () => {
          if (isReactive(resolved)) this.follow(resolved);
        },
      );
      this.root().removals.set(edit.progress, this.node.inlineObjects());
      yield* edit;
    }
    if (this.newestTween !== tween || this.get() !== target) return;
    const children = this.node.children();
    if (
      isReactive(resolved) ||
      children.length !== 1 ||
      !(children[0] instanceof TxtLeaf)
    ) {
      this.set(resolved);
    }
  }

  /**
   * Overwrite the text from the first word that differs, or from the first
   * span before it: removed text keeps its style, and the target is typed into
   * a leaf of this node.
   */
  private overwrite(
    units: readonly ContentUnit<TxtPiece>[],
    target: string,
  ): ContentChange<TxtPiece> {
    const spans = this.ownSpans();
    const current = this.texts(spans.map(span => span.leaf)).join('');
    const base = spans[0]?.start ?? 0;
    const [differs] = OverwriteDiffer.diff(
      current,
      target,
      defaultTokenize,
    ).replacements;
    const styled = spans.find(span => span.leaf.parent() !== this.node);
    const from = Math.min(
      differs?.from ?? current.length,
      styled ? styled.start - base : current.length,
    );
    const at = base + from;
    const own = spans.find(
      span =>
        span.leaf.parent() === this.node && span.start <= at && at <= span.end,
    );
    const leaf = own?.leaf ?? this.ownLeafBefore(spans, at);
    return spliceContent(TxtPieces, units, [
      {
        from: base + from,
        to: base + current.length,
        inserted: txtPieces(leaf, target.slice(from)),
      },
    ]);
  }

  /** Bind each leaf of this node to its part of `value`, and the last leaf that holds text to the rest. */
  private follow(value: SignalValue<string>) {
    const read = () => textOf(unwrap(value));
    const spans = this.ownSpans();
    const base = spans[0]?.start ?? 0;
    const own = spans.filter(span => span.leaf.parent() === this.node);
    const last = [...own].reverse().find(span => span.end > span.start);
    for (const {leaf, start, end} of own) {
      const [from, to] = [start - base, end - base];
      if (leaf === last?.leaf) leaf.text(() => read().slice(from));
      else if (to > from) leaf.text(() => read().slice(from, to));
    }
  }

  /** A new leaf of this node, before the child that holds the text at `at`. */
  private ownLeafBefore(spans: readonly LeafSpan[], at: number): TxtLeaf {
    const leaf = new TxtLeaf({});
    let child: Node | null = spans.find(span => span.end > at)?.leaf ?? null;
    while (child && child.parent() !== this.node) child = child.parent();
    const children = this.node.children();
    const index = child ? children.indexOf(child) : children.length;
    this.node.insert(leaf, index);
    return leaf;
  }

  public edit(
    duration: number = 0.6,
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
    first: string | number = 0.6,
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
    first: string | number = 0.6,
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
    first: string | number = 0.6,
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
    first: string | number = 0.6,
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
    this.units.context.dispose();
    this.keys.context.dispose();
    this.motion.entries.dispose();
    super.dispose();
  }

  public override toSignal(): TxtSignal<TOwner> {
    return this.invokable;
  }

  /** The inline objects the edit that runs on `progress` removes. */
  public removedBy(progress: SimpleSignal<number>): readonly Layout[] {
    return this.removals.get(progress) ?? [];
  }

  /** The text signal of the root `Txt`, which holds the motion. */
  private root(): TxtSignalContext<Txt> {
    return this.node.textRoot().text.context;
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
    root.write(root.motion.apply(units, plan(units)));
    return this.owner;
  }

  private animate(
    plan: TxtPlan,
    duration: number,
    transitions: EditTransitions = {},
    timing: TimingFunction = linear,
    written: () => void = () => {},
  ): TxtEdit {
    const root = this.root();
    const own =
      this.node.textRoot() === this.node ? {} : this.node.transitions();
    return root.motion.animate(
      () => root.units(),
      units => {
        root.write(units);
        written();
      },
      plan,
      (_, from, to): TxtRange => {
        const start = this.ownSpans()[0]?.start ?? 0;
        return [from - start, to - start];
      },
      duration,
      timing,
      {...own, ...transitions},
    );
  }

  private write(units: readonly ContentUnit<TxtPiece>[]) {
    const settled = this.motion.settle(units);
    const leaves = this.node.textLeaves();
    const texts = leafTexts(leaves, settled);
    this.keys({leaves, texts, units: settled});
    leaves.forEach((leaf, i) => {
      if (textOf(leaf.text()) !== texts[i]) leaf.text(texts[i]);
    });
  }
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
