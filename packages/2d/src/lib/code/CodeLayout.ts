import {Vector2} from '@canvas-commons/core';
import {
  ContentUnit,
  DrawnUnit,
  EmbeddedContent,
  UnitKey,
  lastAtMost,
  lineStarts,
} from '../content';
import {CodePiece, pieceText} from './CodeContent';
import {CodeHighlighter, HighlightResult} from './CodeHighlighter';
import {CodeSignalContext} from './CodeSignal';

/** A run of text in one color. */
export interface CodeColorRun {
  readonly from: number;
  readonly to: number;
  readonly color: string | null;
}

/** How a unit looked before an edit. */
export interface CodeSnapshot {
  readonly text: string;
  /** The cell the text started at. */
  readonly column: number;
  readonly colors: readonly CodeColorRun[];
}

export interface CodeFragmentDrawingInfo {
  text: string;
  position: Vector2;
  characterSize: Vector2;
  cursor: Vector2;
  fill: string;
  time: number;
  alpha: number;
  scale: number;
  reveal: readonly [number, number];
  unit: DrawnUnit;
}

/** The rows a change removes and inserts. */
export interface CodeChange {
  readonly removedRows: number;
  readonly insertedRows: number;
}

/** The width of a text in cells of the monospace grid. */
export type CodeCells = (text: string) => number;

/** A code signal as a code that draws it reads it. */
export type CodeContent = EmbeddedContent<CodePiece, CodeChange>;

/** The units and edits of a code signal used as a piece of other code. */
function nestedCode(piece: CodePiece): CodeContent | null {
  return typeof piece === 'function' &&
    'context' in piece &&
    piece.context instanceof CodeSignalContext
    ? piece.context.content()
    : null;
}

/** One place the text of a code signal is drawn; a signal embedded twice has two. */
export interface CodeRegion {
  readonly content: CodeContent;
  /** Where its text starts in the text of the layout. */
  readonly from: number;
  /** The keys of the units that hold it, outermost first; empty for the root. */
  readonly path: readonly UnitKey[];
}

/** A unit the layout draws: its key, the index of its region, its offset and its text. */
export interface CodeLayoutUnit {
  readonly key: UnitKey;
  readonly region: number;
  readonly from: number;
  readonly text: string;
  /** The cell and row the unit starts at. */
  readonly start: Vector2;
}

/** The units of the code drawn at `path` at some point in the order of the edits. */
export type CodeUnitsOf = (
  content: CodeContent,
  path: readonly UnitKey[],
) => readonly ContentUnit<CodePiece>[];

/** Advance a grid cursor over `text`. */
export function advance(cells: CodeCells, at: Vector2, text: string): Vector2 {
  const lines = text.split('\n');
  if (lines.length === 1) {
    return new Vector2(at.x + cells(text), at.y);
  }
  return new Vector2(cells(lines[lines.length - 1]), at.y + lines.length - 1);
}

/** Units on a monospace grid, in cells and rows. */
export class CodeLayout {
  public readonly units: CodeLayoutUnit[] = [];
  /** The root region first, then each nested one in drawing order. */
  public readonly regions: CodeRegion[] = [];
  public readonly text: string;
  public readonly size: Vector2;
  private readonly lineStarts: number[];

  public constructor(
    private readonly root: CodeContent,
    private readonly cells: CodeCells,
    unitsOf: CodeUnitsOf = content => content.units,
  ) {
    let text = '';
    let at = Vector2.zero;
    let width = 0;
    const walk = (content: CodeContent, path: readonly UnitKey[]) => {
      const region = this.regions.length;
      this.regions.push({content, from: text.length, path});
      for (const {key, piece} of unitsOf(content, path)) {
        const inner = nestedCode(piece);
        if (inner) {
          walk(inner, [...path, key]);
          continue;
        }
        const unitText = pieceText(piece);
        this.units.push({
          key,
          region,
          from: text.length,
          text: unitText,
          start: at,
        });
        text += unitText;
        const end = advance(cells, at, unitText);
        const lines = unitText.split('\n');
        width = Math.max(width, at.x + cells(lines[0]), end.x);
        for (let i = 1; i < lines.length - 1; i++) {
          width = Math.max(width, cells(lines[i]));
        }
        at = end;
      }
    };
    walk(root, []);
    this.text = text;
    this.lineStarts = lineStarts(text);
    this.size = new Vector2(width, this.units.length > 0 ? at.y + 1 : 0);
  }

  /** The same code with each content as `unitsOf` gives it. */
  public withUnits(unitsOf: CodeUnitsOf): CodeLayout {
    return new CodeLayout(this.root, this.cells, unitsOf);
  }

  public caret(offset: number): Vector2 {
    const units = this.units;
    const unit = units[lastAtMost(units.length, i => units[i].from, offset)];
    if (!unit) {
      return Vector2.zero;
    }
    return advance(
      this.cells,
      unit.start,
      unit.text.slice(0, offset - unit.from),
    );
  }

  /** The row and the column, in characters, of an offset. */
  public point(offset: number): [number, number] {
    const {lineStarts} = this;
    const row = lastAtMost(lineStarts.length, i => lineStarts[i], offset);
    return [row, offset - lineStarts[row]];
  }
}

export type CodeHighlight = (index: number) => HighlightResult;

/** A highlight of `code`, or `null` when the highlighter is not ready. */
export function highlightOf(
  highlighter: CodeHighlighter | null | undefined,
  code: string,
): CodeHighlight | null {
  if (!highlighter?.initialize()) {
    return null;
  }
  const cache = highlighter.prepare(code);
  return index => highlighter.highlight(index, cache);
}

/** The colors of `[from, to)` of a highlighted text, offset from `from`. */
export function colorRuns(
  highlight: CodeHighlight | null,
  from: number,
  to: number,
): CodeColorRun[] {
  const runs: CodeColorRun[] = [];
  for (let i = from; i < to;) {
    const {color, skipAhead} = highlight?.(i) ?? {
      color: null,
      skipAhead: to - i,
    };
    const end = Math.min(to, i + Math.max(1, skipAhead));
    const last = runs[runs.length - 1];
    if (last && last.color === color) {
      runs[runs.length - 1] = {...last, to: end - from};
    } else {
      runs.push({from: i - from, to: end - from, color});
    }
    i = end;
  }
  return runs;
}

/** How a kept unit looked, when its colors change between two highlights of the code before and after. */
export function recoloured(
  from: CodeHighlight | null,
  to: CodeHighlight | null,
  before: string,
  unit: {
    readonly before: number;
    readonly after: number;
    readonly length: number;
  },
): CodeSnapshot | null {
  if (!from || !to) return null;
  const end = unit.before + unit.length;
  for (let i = 0; i < unit.length;) {
    const was = from(unit.before + i);
    const is = to(unit.after + i);
    if (was.color !== is.color) {
      return {
        text: before.slice(unit.before, end),
        column: 0,
        colors: colorRuns(from, unit.before, end),
      };
    }
    i += Math.max(1, Math.min(was.skipAhead, is.skipAhead));
  }
  return null;
}

export function colorAt(
  runs: readonly CodeColorRun[],
  offset: number,
): string | null {
  for (const run of runs) {
    if (offset < run.to) return run.color;
  }
  return null;
}
