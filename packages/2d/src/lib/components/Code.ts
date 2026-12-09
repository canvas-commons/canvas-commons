import {
  BBox,
  clamp,
  Color,
  createMotionStack,
  experimentalLog,
  HeldMotion,
  map,
  SerializedVector2,
  Signal,
  SignalValue,
  SimpleSignal,
  useLogger,
  useScene,
  Vector2,
} from '@canvas-commons/core';
import {
  CodeHighlighter,
  CodePoint,
  CodeRange,
  CodeSelection,
  CodeSignal,
  codeSignal,
  CodeSignalContext,
  CodeTransitions,
  findAllCodeRanges,
  isPointInCodeSelection,
  lines,
  parseCodeSelection,
  PossibleCodeScope,
  PossibleCodeSelection,
  resolveScope,
} from '../code';
import {
  CodeCells,
  CodeFragmentDrawingInfo,
  CodeLayout,
  CodeSnapshot,
  colorAt,
  colorRuns,
  highlightOf,
} from '../code/CodeLayout';
import {CodeMotion, CodeSteps} from '../code/CodeMotion';
import {runState} from '../code/CodeUnitState';
import {
  DefaultEditDiffer,
  DrawnUnit,
  EditDiffer,
  FadeTransitions,
  graphemeEnd,
  graphemeStart,
  restPose,
  SourceSpan,
  UnitPose,
} from '../content';
import {computed, initial, nodeName, parser, signal} from '../decorators';
import {DesiredLength} from '../partials';
import {sharedMeasurementContext} from '../utils/measurement';
import type {NodeState} from './Node';
import {Shape, ShapeProps} from './Shape';

/**
 * Draws one run of code: `selection` goes from 0 to 1 as the run is selected.
 *
 * @experimental
 */
export interface DrawTokenHook {
  (
    ctx: CanvasRenderingContext2D,
    text: string,
    position: Vector2,
    color: string,
    selection: number,
    unit: DrawnUnit,
  ): void;
}

/**
 * Draws what belongs to a line of code, at the place the line starts.
 *
 * @experimental
 */
export interface DrawLineHook {
  (ctx: CanvasRenderingContext2D, position: Vector2, unit: DrawnUnit): void;
}

/** Draws a run in its color, dimming it as it leaves the selection. */
export const DrawToken: DrawTokenHook = (
  ctx,
  text,
  position,
  color,
  selection,
) => {
  ctx.fillStyle = color;
  ctx.globalAlpha *= map(0.2, 1, selection);
  ctx.fillText(text, position.x, position.y);
};

/**
 * Describes custom drawing logic used by the Code node.
 *
 * @experimental
 */
export interface DrawHooks {
  /**
   * Custom drawing logic for individual code tokens.
   *
   * @example
   * Hide the lines in `secret` with a bar that follows its token through an
   * edit:
   * ```ts
   * token(ctx, text, position, color, selection, unit) {
   *   if (secret().has(unit.line)) {
   *     ctx.fillStyle = color;
   *     ctx.fillRect(position.x, position.y, ctx.measureText(text).width, 20);
   *   } else {
   *     DrawToken(ctx, text, position, color, selection, unit);
   *   }
   * }
   * ```
   */
  token?: DrawTokenHook;
  /**
   * Custom drawing for each line, empty ones included, before its tokens.
   * `position` is where the line starts; `unit` is the unit it starts with.
   *
   * @example
   * Number each line, counting from its old number to its new one:
   * ```ts
   * line(ctx, position, unit) {
   *   const line = unit.progress < 0.5 && unit.before ? unit.before.start[0] : unit.line;
   *   ctx.fillText(`${line + 1}`, position.x - 60, position.y);
   * }
   * ```
   */
  line?: DrawLineHook;
}

export interface CodeProps extends ShapeProps {
  /**
   * {@inheritDoc Code.highlighter}
   */
  highlighter?: SignalValue<CodeHighlighter | null>;
  /**
   * {@inheritDoc Code.code}
   */
  code?: SignalValue<PossibleCodeScope>;
  /**
   * {@inheritDoc Code.selection}
   */
  selection?: SignalValue<PossibleCodeSelection>;
  /**
   * {@inheritDoc Code.drawHooks}
   */
  drawHooks?: SignalValue<DrawHooks>;
  /**
   * {@inheritDoc Code.transitions}
   */
  transitions?: SignalValue<Partial<CodeTransitions>>;
  /**
   * {@inheritDoc Code.differ}
   */
  differ?: SignalValue<EditDiffer>;
}

interface CodeFont {
  readonly monoWidth: number;
  readonly lineHeight: number;
  readonly fontHeight: number;
  readonly verticalOffset: number;
  measure(text: string): number;
  readonly cells: CodeCells;
}

interface CodeRun {
  readonly text: string;
  /** The offset of the run in its unit. */
  readonly from: number;
  /** Where the run starts from the start of its row in its unit, in cells. */
  readonly offset: Vector2;
  readonly cursor: Vector2;
  readonly color: string | null;
  /** Whether each selection in `Code.selectionSteps` contains the run. */
  readonly selected: readonly boolean[];
}

/** A selection tween: the selection it leaves, and its progress. */
interface SelectionStep {
  readonly progress: SimpleSignal<number>;
  readonly from: CodeSelection;
}

const SelectionKey = 'selection';

function sameSelected(a: readonly boolean[], b: readonly boolean[]) {
  return a.every((value, i) => value === b[i]);
}

interface CodeLineDrawingInfo {
  readonly position: Vector2;
  readonly alpha: number;
  readonly scale: number;
  readonly unit: DrawnUnit;
}

interface CodeDrawingInfo {
  /** The unit each drawn line starts with. */
  lines: CodeLineDrawingInfo[];
  fragments: CodeFragmentDrawingInfo[];
  /** Code that edits removed and still draw. */
  ghosts: CodeFragmentDrawingInfo[];
  verticalOffset: number;
  fontHeight: number;
  measure: (text: string) => number;
}

const CharacterCells: CodeCells = text => text.length;

/** The part of a run of `length` characters at `from` that the reveal of a unit of `total` characters shows. */
function runReveal(
  [start, end]: readonly [number, number],
  from: number,
  length: number,
  total: number,
): [number, number] {
  const share = (at: number) => clamp(0, 1, (at * total - from) / length);
  return [share(start), share(end)];
}

/** Where the boundary at a fractional character `at` of `text` stands. */
function edgeAt(
  text: string,
  at: number,
  measure: (text: string) => number,
): number {
  const whole = Math.floor(at);
  const before = measure(text.slice(0, whole));
  return at === whole
    ? before
    : before + (at - whole) * measure(text.slice(whole, whole + 1));
}

interface SnapshotRun {
  readonly text: string;
  readonly offset: Vector2;
  readonly color: string | null;
  /** The offset of the run in the snapshot text. */
  readonly from: number;
  /** The row and the column of the run, from the start of the snapshot. */
  readonly point: CodePoint;
}

function snapshotRuns(snapshot: CodeSnapshot, cells: CodeCells): SnapshotRun[] {
  const runs: SnapshotRun[] = [];
  let at = Vector2.zero;
  let row = 0;
  let lineStart = 0;
  for (const {from, to, color} of snapshot.colors) {
    let offset = from;
    snapshot.text
      .slice(from, to)
      .split('\n')
      .forEach((text, index) => {
        if (index > 0) {
          at = new Vector2(-snapshot.column, at.y + 1);
          row++;
          lineStart = offset;
        }
        if (text.length > 0) {
          runs.push({
            text,
            offset: at,
            color,
            from: offset,
            point: [row, offset - lineStart],
          });
          at = at.addX(cells(text));
        }
        offset += text.length + 1;
      });
  }
  return runs;
}

/**
 * A node for displaying and animating code.
 *
 * @preview
 * ```tsx editor
 * import {Code, makeScene2D} from '@canvas-commons/2d';
 * import {createRef} from '@canvas-commons/core';
 *
 * export default makeScene2D(function* (view) {
 *   const code = createRef<Code>();
 *
 *   view.add(
 *     <Code
 *       ref={code}
 *       anchor={-1}
 *       position={view.size().scale(-0.5).add(60)}
 *       fontFamily={'JetBrains Mono, monospace'}
 *       fontSize={36}
 *       code={`\
 * function hello() {
 *   console.log('Hello');
 * }`}
 *     />,
 *   );
 *
 *   yield* code()
 *     .code(
 *       `\
 * function hello() {
 *   console.warn('Hello World');
 * }`,
 *       1,
 *     )
 *     .wait(0.5)
 *     .back(1)
 *     .wait(0.5);
 * });
 * ```
 */
@nodeName('Code')
export class Code extends Shape {
  /**
   * Create a standalone code signal.
   *
   * @param initial - The initial code.
   * @param highlighter - Custom highlighter to use.
   */
  public static createSignal(
    initial: SignalValue<PossibleCodeScope>,
    highlighter?: SignalValue<CodeHighlighter>,
  ): CodeSignal<void> {
    return new CodeSignalContext<void>(
      initial,
      undefined,
      highlighter ?? (() => Code.defaultHighlighter),
    ).toSignal();
  }

  public static defaultHighlighter: CodeHighlighter | null = null;

  /**
   * How every code node shows its edits, unless a node or an edit says
   * otherwise.
   */
  public static defaultTransitions: CodeTransitions = FadeTransitions;

  /** How every code node plans a tween to new code, unless a node says otherwise. */
  public static defaultDiffer: EditDiffer = DefaultEditDiffer;

  /**
   * The code highlighter to use for this code node.
   *
   * @remarks
   * Defaults to a shared {@link code.LezerHighlighter}.
   */
  @initial(() => Code.defaultHighlighter)
  @signal()
  declare public readonly highlighter: SimpleSignal<
    CodeHighlighter | null,
    this
  >;

  /**
   * The code to display.
   */
  @codeSignal()
  declare public readonly code: CodeSignal<this>;

  /**
   * Custom drawing logic for the code.
   *
   * @remarks
   * Check out {@link DrawHooks} for available render hooks.
   *
   * @experimental
   *
   * @example
   * Make the unselected code blurry and transparent:
   * ```tsx
   * <Code
   *   drawHooks={{
   *     token(ctx, text, position, color, selection) {
   *       const blur = map(3, 0, selection);
   *       const alpha = map(0.5, 1, selection);
   *       ctx.globalAlpha *= alpha;
   *       ctx.filter = `blur(${blur}px)`;
   *       ctx.fillStyle = color;
   *       ctx.fillText(text, position.x, position.y);
   *     },
   *   }}
   *   // ...
   * />
   * ```
   */
  @initial<DrawHooks>({})
  @signal()
  declare public readonly drawHooks: SimpleSignal<DrawHooks, this>;

  protected setDrawHooks(value: DrawHooks) {
    if (
      !useScene().experimentalFeatures &&
      value !== this.drawHooks.context.getInitial()
    ) {
      useLogger().log({
        ...experimentalLog(`Code uses experimental draw hooks.`),
        inspect: this.key,
      });
    } else {
      this.drawHooks.context.setter(value);
    }
  }

  /**
   * How this node shows its edits, over {@link Code.defaultTransitions}.
   *
   * @example
   * Slide inserted code up from the row below as it fades in:
   * ```tsx
   * <Code
   *   transitions={{
   *     incoming: (pose, progress) => ({
   *       ...pose,
   *       position: pose.position.addY(1 - progress),
   *       opacity: pose.opacity * progress,
   *     }),
   *   }}
   *   code={'const number = 7;'}
   * />
   * ```
   */
  @initial({})
  @signal()
  declare public readonly transitions: SimpleSignal<
    Partial<CodeTransitions>,
    this
  >;

  /**
   * How this node plans a tween to new code: which text it replaces and which moves.
   *
   * @example
   * Fade every change instead of moving text, for this node or for one edit:
   * ```tsx
   * <Code ref={code} differ={ReplacingDiffer} code={'f(a, b);'} />;
   * yield* code().code.edit(1, {differ: ReplacingDiffer})`f(b, a);`;
   * ```
   */
  @initial(() => Code.defaultDiffer)
  @signal()
  declare public readonly differ: SimpleSignal<EditDiffer, this>;

  /**
   * The currently selected code range.
   *
   * @remarks
   * Either a single {@link code.CodeRange} or an array of them
   * describing which parts of the code should be visually emphasized.
   *
   * You can use {@link code.word} and
   * {@link code.lines} to quickly create ranges.
   *
   * @example
   * The following will select the word "console" in the code.
   * Both lines and columns are 0-based. So it will select a 7-character-long
   * (`7`) word in the second line (`1`) starting at the third character (`2`).
   * ```tsx
   * <Code
   *   selection={word(1, 2, 7)}
   *   code={`\
   * function hello() => {
   *   console.log('Hello');
   * }`}
   *   // ...
   * />
   * ```
   */
  @initial(lines(0, Infinity))
  @parser(parseCodeSelection)
  @signal()
  declare public readonly selection: Signal<
    PossibleCodeSelection,
    CodeSelection,
    this
  >;
  private readonly selectionMotion = createMotionStack<string, SelectionStep>();

  protected motionSelection(): HeldMotion<CodeSelection> {
    return {
      capture: () => this.selection(),
      plan: (from, progress) =>
        this.selectionMotion.push(SelectionKey, {progress, from}),
      release: progress => {
        const steps = this.selectionSteps();
        const index = steps.findIndex(step => step.progress === progress);
        // A finished step hides every older one.
        const released = steps.slice(progress() === 1 ? 0 : index, index + 1);
        for (const step of released) {
          this.selectionMotion.release(step.progress);
        }
      },
      releaseAll: () => this.selectionMotion.releaseAll(),
    };
  }

  /** The selections the drawn one blends through, oldest first. */
  private selectionSteps(): readonly SelectionStep[] {
    return this.selectionMotion.entries(SelectionKey);
  }

  public override reactiveClone(customProps: NodeState = {}): this {
    return super.reactiveClone({code: this.code, ...customProps});
  }

  public override dispose() {
    this.selectionMotion.dispose();
    super.dispose();
  }

  /**
   * The code as a string; during an edit, the code the edit ends with.
   */
  @computed()
  public parsed(): string {
    return resolveScope(this.code(), true);
  }

  @computed()
  public highlighterCache() {
    const highlighter = this.highlighter();
    if (!highlighter || !highlighter.initialize()) return null;
    return highlighter.prepare(this.parsed());
  }

  /** The transitions this node uses, over the class defaults. */
  @computed()
  public resolvedTransitions(): CodeTransitions {
    return {...Code.defaultTransitions, ...this.transitions()};
  }

  public constructor(props: CodeProps) {
    super({
      fontFamily: 'monospace',
      highlighter: Code.defaultHighlighter,
      ...props,
    });
  }

  /**
   * Create a child code signal.
   *
   * @param initial - The initial code.
   */
  public createSignal(
    initial: SignalValue<PossibleCodeScope>,
  ): CodeSignal<this> {
    return new CodeSignalContext<this>(
      initial,
      this,
      this.highlighter,
      this.differ,
    ).toSignal();
  }

  /**
   * Find all code ranges that match the given pattern.
   *
   * @param pattern - Either a string or a regular expression to search for.
   *                  When a string is passed, it looks for **exact matches**.
   *                  When a RegExp object is passed, it will match against it.
   */
  public findAllRanges(pattern: string | RegExp): CodeRange[] {
    return findAllCodeRanges(this.parsed(), pattern);
  }

  /**
   * Find the first code range that matches the given pattern.
   *
   * @param pattern - Either a string or a regular expression to search for.
   *                  When a string is passed, it looks for **exact matches**.
   *                  When a RegExp object is passed, it will match against it.
   */
  public findFirstRange(pattern: string | RegExp): CodeRange {
    return (
      findAllCodeRanges(this.parsed(), pattern, 1)[0] ?? [
        [0, 0],
        [0, 0],
      ]
    );
  }

  /**
   * Find the last code range that matches the given pattern.
   *
   * @param pattern - Either a string or a regular expression to search for.
   *                  When a string is passed, it looks for **exact matches**.
   *                  When a RegExp object is passed, it will match against it.
   */
  public findLastRange(pattern: string | RegExp): CodeRange {
    return (
      findAllCodeRanges(this.parsed(), pattern).at(-1) ?? [
        [0, 0],
        [0, 0],
      ]
    );
  }

  /**
   * Return the bounding box of the given point (character) in the code.
   *
   * @remarks
   * The returned bound box is in local space of the `Code` node.
   *
   * @param point - The point to get the bounding box for.
   */
  public getPointBBox(point: CodePoint): BBox {
    const [line, column] = point;
    const drawingInfo = this.drawingInfo();
    let match: CodeFragmentDrawingInfo | undefined;
    for (const info of drawingInfo.fragments) {
      if (info.cursor.y < line) {
        match = info;
        continue;
      }

      if (info.cursor.y === line && info.cursor.x <= column) {
        match = info;
        continue;
      }

      break;
    }

    const font = this.codeFont();
    const rows = Math.max(this.contentLayout().size.y, 1);
    if (!font || line < 0 || line >= rows) return new BBox();

    const size = this.computedSize();
    if (match?.cursor.y === line) {
      return new BBox(
        match.position
          .sub(size.scale(0.5))
          .addX(match.characterSize.x * (column - match.cursor.x)),
        match.characterSize,
      );
    }

    return new BBox(
      new Vector2(-size.x / 2, -size.y / 2 + line * font.lineHeight),
      new Vector2(0, font.fontHeight),
    );
  }

  /**
   * Return bounding boxes of all characters in the selection.
   *
   * @remarks
   * The returned bounding boxes are in local space of the `Code` node.
   * Each line of code has a separate bounding box.
   *
   * @param selection - The selection to get the bounding boxes for.
   */
  public getSelectionBBox(selection: PossibleCodeSelection): BBox[] {
    const size = this.computedSize();
    const range = parseCodeSelection(selection);
    const drawingInfo = this.drawingInfo();
    const bboxes: BBox[] = [];

    let current: BBox | null = null;
    let line = 0;
    let column: number;
    for (const info of drawingInfo.fragments) {
      if (info.cursor.y !== line) {
        line = info.cursor.y;
        if (current) {
          bboxes.push(current);
          current = null;
        }
      }

      column = info.cursor.x;
      for (let i = 0; i < info.text.length; i++) {
        if (isPointInCodeSelection([line, column], range)) {
          const bbox = new BBox(
            info.position
              .sub(size.scale(0.5))
              .addX(info.characterSize.x * (column - info.cursor.x)),
            info.characterSize,
          );
          if (!current) {
            current = bbox;
          } else {
            current = current.union(bbox);
          }
        } else if (current) {
          bboxes.push(current);
          current = null;
        }

        column++;
      }
    }

    if (current) {
      bboxes.push(current);
    }

    return bboxes;
  }

  /** The font measurements the code grid is built on. */
  @computed()
  protected codeFont(): CodeFont | null {
    this.requestFontUpdate();
    const context = sharedMeasurementContext();
    if (!context) {
      return null;
    }
    context.save();
    this.applyStyle(context);
    this.applyText(context);
    const {font, direction} = context;
    const letterSpacing =
      'letterSpacing' in context ? context.letterSpacing : '0px';
    const metrics = context.measureText('X');
    context.restore();

    // A fragment callback measuring a sibling node leaves its own font on the
    // shared context, so every measurement restores this node's state.
    const measure = (text: string) => {
      context.font = font;
      context.direction = direction;
      if ('letterSpacing' in context) {
        context.letterSpacing = letterSpacing;
      }
      return context.measureText(text).width;
    };
    const monoWidth = metrics.width;
    return {
      monoWidth,
      lineHeight: this.resolvedLineHeight(),
      fontHeight:
        metrics.fontBoundingBoxDescent + metrics.fontBoundingBoxAscent,
      verticalOffset: metrics.fontBoundingBoxAscent,
      measure,
      cells: text =>
        monoWidth > 0 ? Math.round(measure(text) / monoWidth) : text.length,
    };
  }

  @computed()
  protected contentLayout(): CodeLayout {
    return new CodeLayout(
      this.code.context.content(),
      this.codeFont()?.cells ?? CharacterCells,
    );
  }

  /** Every edit in flight of this code and of the code signals nested in it, in order. */
  @computed()
  protected contentSteps(): CodeSteps {
    return new CodeSteps(this.contentLayout(), this.resolvedTransitions());
  }

  /** The motion of every unit the edits in flight move or remove. */
  @computed()
  protected contentMotion(): CodeMotion {
    return new CodeMotion(this.contentSteps(), this.highlighter());
  }

  /** The runs each unit is drawn in, split by color and by selection. */
  @computed()
  protected codeRuns(): CodeRun[][] {
    const layout = this.contentLayout();
    const highlight = highlightOf(this.highlighter(), layout.text);
    const selections = [
      ...this.selectionSteps().map(step => step.from),
      this.selection(),
    ];
    const cells = this.codeFont()?.cells ?? CharacterCells;
    const selectedAt = (row: number, column: number) =>
      selections.map(selection =>
        isPointInCodeSelection([row, column], selection),
      );

    return layout.units.map(unit => {
      const runs: CodeRun[] = [];
      let at = Vector2.zero;
      for (const color of colorRuns(
        highlight,
        unit.from,
        unit.from + unit.text.length,
      )) {
        let from = color.from;
        while (from < color.to) {
          if (unit.text[from] === '\n') {
            at = Vector2.zero;
            from++;
            continue;
          }
          const [row, column] = layout.point(unit.from + from);
          const selected = selectedAt(row, column);
          let to = from + 1;
          while (
            to < color.to &&
            unit.text[to] !== '\n' &&
            sameSelected(selectedAt(row, column + to - from), selected)
          ) {
            to++;
          }
          const text = unit.text.slice(from, to);
          runs.push({
            text,
            from,
            offset: at,
            cursor: new Vector2(column, row),
            color: color.color,
            selected,
          });
          at = at.addX(cells(text));
          from = to;
        }
      }
      return runs;
    });
  }

  @computed()
  protected drawingInfo(): CodeDrawingInfo {
    const font = this.codeFont();
    if (!font) {
      return {
        lines: [],
        fragments: [],
        ghosts: [],
        verticalOffset: 0,
        fontHeight: 0,
        measure: () => 0,
      };
    }
    const layout = this.contentLayout();
    const runs = this.codeRuns();
    const steps = this.selectionSteps();
    const selectionTime = (selected: readonly boolean[]) =>
      steps.reduce(
        (time, step, i) => map(time, selected[i + 1] ? 1 : 0, step.progress()),
        selected[0] ? 1 : 0,
      );
    const fallback = this.fallbackFill();
    const grid = new Vector2(font.monoWidth, font.lineHeight);

    const info = (
      run: {text: string; offset: Vector2; from: number},
      total: number,
      pose: UnitPose,
      fill: string,
      time: number,
      cursor: Vector2,
      unit: DrawnUnit,
    ): CodeFragmentDrawingInfo => ({
      text: run.text,
      position: pose.position.add(run.offset).mul(grid),
      characterSize: new Vector2(
        font.measure(run.text) / run.text.length,
        font.fontHeight,
      ),
      cursor,
      fill,
      time,
      alpha: pose.opacity,
      scale: pose.scale,
      reveal: runReveal(pose.reveal, run.from, run.text.length, total),
      unit,
    });

    const line = (pose: UnitPose, unit: DrawnUnit): CodeLineDrawingInfo => ({
      position: pose.position.mul(grid),
      alpha: pose.opacity,
      scale: pose.scale,
      unit,
    });

    const lines: CodeLineDrawingInfo[] = [];
    const fragments: CodeFragmentDrawingInfo[] = [];
    const motion = this.contentMotion();
    const spanOf = (from: number, to: number): SourceSpan => ({
      from,
      to,
      start: layout.point(from),
      end: layout.point(to),
    });
    layout.units.forEach((unit, index) => {
      const pose = motion.pose(unit.region, unit.key, restPose(unit.start));
      const morphs = motion.morphs(unit.region, unit.key);
      const start = layout.point(unit.from);
      const span = spanOf(unit.from, unit.from + unit.text.length);
      const state = motion.unit(unit.region, unit.key, span);
      if (start[1] === 0) lines.push(line(pose, state));
      const last = index === layout.units.length - 1;
      const rowPoses = [pose];
      for (
        let i = unit.text.indexOf('\n');
        i !== -1;
        i = unit.text.indexOf('\n', i + 1)
      ) {
        const row = rowPoses.length;
        const rest = restPose(new Vector2(0, unit.start.y + row));
        const rowPose = motion.pose(unit.region, unit.key, rest, i + 1);
        rowPoses.push(rowPose);
        if (i + 1 < unit.text.length || last) {
          lines.push(line(rowPose, runState(state, i + 1, 0, [row, 0])));
        }
      }
      for (const run of runs[index]) {
        let fill = run.color ?? fallback;
        if (morphs.length > 0) {
          let color = new Color(fill);
          for (const {from, weight} of morphs) {
            color = Color.lerp(
              colorAt(from.colors, run.from) ?? fallback,
              color,
              1 - weight,
            );
          }
          fill = color.serialize();
        }
        const row = run.cursor.y - start[0];
        const column = row === 0 ? run.cursor.x - start[1] : run.cursor.x;
        fragments.push(
          info(
            run,
            unit.text.length,
            rowPoses[row],
            fill,
            selectionTime(run.selected),
            run.cursor,
            runState(state, run.from, run.text.length, [row, column]),
          ),
        );
      }
    });

    const ghosts: CodeFragmentDrawingInfo[] = [];
    const selections = [...steps.map(step => step.from), this.selection()];
    for (const ghost of motion.ghosts) {
      const {region, key, anchor} = ghost;
      const pose = motion.pose(region, key, restPose(ghost.rest));
      const [row, column] = layout.point(anchor);
      const cursor = new Vector2(column, row);
      const time = selectionTime(
        selections.map(one => isPointInCodeSelection([row, column], one)),
      );
      const state = motion.left(ghost, spanOf(anchor, anchor));
      if (state.before?.start[1] === 0) lines.push(line(pose, state));
      for (const run of snapshotRuns(ghost.snapshot, font.cells)) {
        ghosts.push(
          info(
            run,
            ghost.snapshot.text.length,
            pose,
            run.color ?? fallback,
            time,
            cursor,
            runState(state, run.from, run.text.length, run.point),
          ),
        );
      }
    }

    return {
      lines,
      fragments,
      ghosts,
      verticalOffset: font.verticalOffset,
      fontHeight: font.fontHeight,
      measure: font.measure,
    };
  }

  protected override desiredSize(): SerializedVector2<DesiredLength> {
    const font = this.codeFont();
    if (!font) {
      return {x: 0, y: 0};
    }
    const size = this.contentSteps().box(
      restPose(this.contentLayout().size),
    ).position;
    return {
      x: size.x * font.monoWidth,
      y: size.y * font.lineHeight + font.verticalOffset,
    };
  }

  protected override draw(context: CanvasRenderingContext2D): void {
    this.requestFontUpdate();
    this.applyStyle(context);
    this.applyText(context);
    const size = this.computedSize();
    const drawingInfo = this.drawingInfo();

    context.save();
    context.translate(
      -size.width / 2,
      -size.height / 2 + drawingInfo.verticalOffset,
    );

    const drawHooks = this.drawHooks();
    const drawLine = drawHooks.line;
    const drawToken = drawHooks.token ?? DrawToken;
    if (drawLine) {
      for (const info of drawingInfo.lines) {
        if (info.alpha <= 0) continue;
        context.save();
        context.globalAlpha *= info.alpha;
        let position = info.position;
        if (info.scale !== 1) {
          context.translate(position.x, position.y);
          context.scale(info.scale, info.scale);
          position = Vector2.zero;
        }
        drawLine(context, position, info.unit);
        context.restore();
      }
    }
    for (const info of [...drawingInfo.ghosts, ...drawingInfo.fragments]) {
      const length = info.text.length;
      const start = info.reveal[0] * length;
      const end = info.reveal[1] * length;
      if (info.alpha <= 0 || end <= start) continue;
      const first = graphemeStart(info.text, Math.floor(start));
      const text = info.text.slice(
        first,
        graphemeEnd(info.text, Math.ceil(end)),
      );
      context.save();
      context.globalAlpha *= info.alpha;
      let position = info.position;
      if (info.scale !== 1) {
        context.translate(position.x, position.y);
        context.scale(info.scale, info.scale);
        position = Vector2.zero;
      }
      const left = edgeAt(info.text, start, drawingInfo.measure);
      if (start % 1 !== 0 || end % 1 !== 0) {
        context.beginPath();
        context.rect(
          position.x + left,
          position.y,
          edgeAt(info.text, end, drawingInfo.measure) - left,
          info.characterSize.y,
        );
        context.clip();
      }
      drawToken(
        context,
        text,
        position.addX(edgeAt(info.text, first, drawingInfo.measure)),
        info.fill,
        info.time,
        info.unit,
      );
      context.restore();
    }

    context.restore();

    this.drawChildren(context);
  }

  private fallbackFill(): string {
    const fill = this.fill();
    return (fill instanceof Color ? fill : new Color('white')).serialize();
  }

  protected override applyText(context: CanvasRenderingContext2D) {
    super.applyText(context);
    context.font = this.canvasFont();
    context.textBaseline = 'top';
    if ('letterSpacing' in context) {
      context.letterSpacing = `${this.letterSpacing()}px`;
    }
  }

  protected override collectAsyncResources(): void {
    super.collectAsyncResources();
    this.highlighter()?.initialize();
  }
}
