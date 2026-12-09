import {
  DEFAULT,
  DependencyContext,
  Signal,
  SignalContext,
  SignalValue,
  ThreadGenerator,
  createComputed,
  createSignal,
  deepLerp,
  unwrap,
} from '@canvas-commons/core';
import {
  ContentChange,
  ContentEdit,
  ContentEdits,
  ContentTransitions,
  ContentUnit,
  DefaultEditDiffer,
  DefaultEditDuration,
  EditDiffer,
  EditOptions,
  editCall,
} from '../content';
import {addInitializer, getPropertyMetaOrCreate} from '../decorators';
import {
  CodeKeys,
  CodePiece,
  CodePieces,
  codePieces,
  codeRange,
  codeUnits,
  codeValue,
  pieceText,
  replaceRange,
  spliceUnits,
  templateChange,
} from './CodeContent';
import {CodeHighlighter} from './CodeHighlighter';
import {CodeChange, CodeContent} from './CodeLayout';
import {CodePoint, CodeRange} from './CodeRange';
import {
  CODE,
  CodeScope,
  CodeTag,
  PossibleCodeScope,
  parseCodeScope,
} from './CodeScope';
import {CodeTokenizer, defaultTokenize} from './CodeTokenizer';

export type CodeTransitions = ContentTransitions<CodeChange>;

type EditTransitions = Partial<CodeTransitions>;

/** The transitions and the differ of one `Code` edit. */
export type CodeEditOptions = EditOptions<CodeTransitions>;

type CodeEdit = ContentEdit<CodeRange>;

interface CodeModifier<TOwner> {
  (code: CodeTag): TOwner;
  (code: CodeTag, duration: number, transitions?: EditTransitions): CodeEdit;
  (duration?: number, transitions?: EditTransitions): TagGenerator;
}

interface CodeInsert<TOwner> {
  (point: CodePoint, code: CodeTag): TOwner;
  (
    point: CodePoint,
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  (
    point: CodePoint,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
}

interface CodeRemove<TOwner> {
  (range: CodeRange): TOwner;
  (range: CodeRange, duration: number, transitions?: EditTransitions): CodeEdit;
}

interface CodeReplace<TOwner> {
  (range: CodeRange, code: CodeTag): TOwner;
  (
    range: CodeRange,
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  (
    range: CodeRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
}

type TagGenerator = (
  strings: TemplateStringsArray,
  ...tags: CodeTag[]
) => CodeEdit;

export interface CodeSignalHelpers<TOwner> {
  edit(duration?: number, options?: CodeEditOptions): TagGenerator;
  append: CodeModifier<TOwner>;
  prepend: CodeModifier<TOwner>;
  insert: CodeInsert<TOwner>;
  remove: CodeRemove<TOwner>;
  replace: CodeReplace<TOwner>;
}

export type CodeSignal<TOwner> = Signal<
  PossibleCodeScope,
  CodeScope,
  TOwner,
  CodeSignalContext<TOwner>
> &
  CodeSignalHelpers<TOwner>;

type CodePlan = (
  units: readonly ContentUnit<CodePiece>[],
) => ContentChange<CodePiece>;

function textOf(units: readonly ContentUnit<CodePiece>[]): string {
  return units.map(({piece}) => pieceText(piece)).join('');
}

export class CodeSignalContext<TOwner>
  extends SignalContext<PossibleCodeScope, CodeScope, TOwner>
  implements CodeSignalHelpers<TOwner>
{
  /** The edits in flight. The value of the signal is always their target. */
  public readonly edits = new ContentEdits<CodePiece, CodeChange>(CodePieces);

  /** The units the last edit gave the value. */
  private readonly keys = createSignal<CodeKeys | null>(null);

  /** The units of the value, keyed from `keys` while they hold its text. */
  public readonly units = createComputed(() => {
    const value = this.get();
    const scope = isCodeSignal(this.current)
      ? codeValue([this.current])
      : value;
    return this.edits.settle(
      codeUnits(scope, this.keys(), this.edits.inFlight().length === 0),
    );
  });

  /** The units and the edits in flight, as a code that draws this signal reads them. */
  public readonly content = createComputed<CodeContent>(() => ({
    units: this.units(),
    edits: this.edits.inFlight(),
    facts: this.edits.facts(),
  }));

  public constructor(
    initial: SignalValue<PossibleCodeScope>,
    owner: TOwner,
    private readonly highlighter?: SignalValue<CodeHighlighter | null>,
    private readonly differ?: SignalValue<EditDiffer>,
  ) {
    super(initial, deepLerp, owner);
    this.extensions.motion = this.edits.held(
      () => this.units(),
      units => this.keys({units}),
      units => {
        const next = codePieces(this.get());
        return {
          next,
          ...this.plannedDiffer().diff(
            textOf(units),
            next.map(pieceText).join(''),
            this.tokenizer(),
          ),
        };
      },
      () => this.highlighterReady(),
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
    return this.edits.inFlight().length > 0;
  }

  public edit(
    duration: number = DefaultEditDuration,
    {differ, ...transitions}: CodeEditOptions = {},
  ): TagGenerator {
    return (strings, ...tags) =>
      this.animate(
        units =>
          templateChange(
            textOf(units),
            CODE(strings, ...tags),
            this.tokenizer(),
            differ ?? this.plannedDiffer(),
          ),
        duration,
        transitions,
      );
  }

  public append(code: CodeTag): TOwner;
  public append(
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  public append(duration?: number, transitions?: EditTransitions): TagGenerator;
  public append(
    first: CodeTag | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | CodeEdit | TagGenerator {
    return this.modify(
      (units, code) => {
        const end = textOf(units).length;
        return spliceUnits(units, end, end, codePieces(code));
      },
      first,
      second,
      third,
    );
  }

  public prepend(code: CodeTag): TOwner;
  public prepend(
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  public prepend(
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public prepend(
    first: CodeTag | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | CodeEdit | TagGenerator {
    return this.modify(
      (units, code) => spliceUnits(units, 0, 0, codePieces(code)),
      first,
      second,
      third,
    );
  }

  public insert(point: CodePoint, code: CodeTag): TOwner;
  public insert(
    point: CodePoint,
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  public insert(
    point: CodePoint,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public insert(
    point: CodePoint,
    first: CodeTag | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | CodeEdit | TagGenerator {
    return this.modify(
      (units, code) => replaceRange(units, [point, point], code),
      first,
      second,
      third,
    );
  }

  public remove(range: CodeRange): TOwner;
  public remove(
    range: CodeRange,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  public remove(
    range: CodeRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TOwner | CodeEdit {
    const plan: CodePlan = units => replaceRange(units, range, '');
    return duration === undefined
      ? this.change(plan)
      : this.animate(plan, duration, transitions);
  }

  public replace(range: CodeRange, code: CodeTag): TOwner;
  public replace(
    range: CodeRange,
    code: CodeTag,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit;
  public replace(
    range: CodeRange,
    duration?: number,
    transitions?: EditTransitions,
  ): TagGenerator;
  public replace(
    range: CodeRange,
    first: CodeTag | number = DefaultEditDuration,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | CodeEdit | TagGenerator {
    return this.modify(
      (units, code) => replaceRange(units, range, code),
      first,
      second,
      third,
    );
  }

  public override set(
    value: SignalValue<PossibleCodeScope> | typeof DEFAULT,
  ): TOwner {
    this.keys(null);
    return super.set(value);
  }

  public override parse(value: PossibleCodeScope): CodeScope {
    return parseCodeScope(value);
  }

  public override dispose() {
    this.content.context.dispose();
    this.units.context.dispose();
    this.keys.context.dispose();
    this.edits.dispose();
    super.dispose();
  }

  public override toSignal(): CodeSignal<TOwner> {
    return this.invokable;
  }

  private modify(
    plan: (
      units: readonly ContentUnit<CodePiece>[],
      code: CodeTag,
    ) => ContentChange<CodePiece>,
    first: CodeTag | number,
    second?: number | EditTransitions,
    third?: EditTransitions,
  ): TOwner | CodeEdit | TagGenerator {
    return editCall(
      {
        change: p => this.change(p),
        animate: (p, duration, transitions) =>
          this.animate(p, duration, transitions),
      },
      plan,
      (strings, tags) => CODE(strings, ...tags),
      first,
      second,
      third,
    );
  }

  private change(plan: CodePlan): TOwner {
    const units = this.units();
    const change = plan(units);
    const keyed = this.edits.apply(units, change);
    this.setter(codeValue(change.next));
    this.keys({units: keyed});
    return this.owner;
  }

  private animate(
    plan: CodePlan,
    duration: number,
    transitions?: EditTransitions,
  ): CodeEdit {
    return this.edits.animate(
      () => this.units(),
      next => this.setter(codeValue(next)),
      units => this.keys({units}),
      plan,
      codeRange,
      duration,
      transitions,
      {prepare: () => this.highlighterReady()},
    );
  }

  private *highlighterReady(): ThreadGenerator {
    const highlighter = unwrap(this.highlighter);
    if (!highlighter) return;
    yield (async () => {
      do {
        await DependencyContext.consumePromises();
        highlighter.initialize();
      } while (DependencyContext.hasPromises());
    })();
  }

  private plannedDiffer(): EditDiffer {
    return unwrap(this.differ) ?? DefaultEditDiffer;
  }

  private tokenizer(): CodeTokenizer {
    const highlighter = unwrap(this.highlighter);
    return highlighter
      ? (input: string) => highlighter.tokenize(input)
      : defaultTokenize;
  }
}

/** Whether `value` is the signal of a code; a code that draws it nests it with its edits. */
export function isCodeSignal(value: unknown): value is CodeSignal<unknown> {
  return (
    typeof value === 'function' &&
    'context' in value &&
    value.context instanceof CodeSignalContext
  );
}

export function codeSignal(): (
  target: {highlighter(): CodeHighlighter | null; differ?(): EditDiffer},
  key: string | symbol,
) => void {
  return (target, key) => {
    const meta = getPropertyMetaOrCreate<PossibleCodeScope>(target, key);
    addInitializer<typeof target>(target, instance => {
      Reflect.set(
        instance,
        key,
        new CodeSignalContext(
          meta.default ?? [],
          instance,
          () => instance.highlighter(),
          () => instance.differ?.() ?? DefaultEditDiffer,
        ).toSignal(),
      );
    });
  };
}
