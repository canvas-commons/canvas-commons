import {
  ContentChange,
  ContentPieces,
  ContentUnit,
  EditDiffer,
  Replacement,
  createUnitKey,
  spliceContent,
} from '../content';
import {PossibleCodeFragment} from './CodeFragment';
import {isCodeMetrics} from './CodeMetrics';
import {CodePoint, CodeRange} from './CodeRange';
import {
  CodeScope,
  CodeTag,
  PossibleCodeScope,
  isCodeScope,
  resolveCodeTag,
} from './CodeScope';
import {CodeTokenizer} from './CodeTokenizer';

/** A reactive tag; it stays one unit so it keeps reacting. */
export type ReactiveCodeTag = () =>
  PossibleCodeFragment | CodeScope | CodeTag[];

export type CodePiece = string | ReactiveCodeTag;

/** Lines keep their newline, so a unit never spans two lines. */
export function segmentCode(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (
    let end = text.indexOf('\n');
    end !== -1;
    end = text.indexOf('\n', start)
  ) {
    lines.push(text.slice(start, end + 1));
    start = end + 1;
  }
  if (start < text.length) {
    lines.push(text.slice(start));
  }
  return lines;
}

export function pieceText(piece: CodePiece): string {
  return typeof piece === 'string' ? piece : resolveCodeTag(piece, true);
}

export const CodePieces: ContentPieces<CodePiece> = {
  text: pieceText,
  slice(piece, from, to) {
    const text = pieceText(piece);
    return typeof piece !== 'string' && from === 0 && to === text.length
      ? [piece]
      : segmentCode(text.slice(from, to));
  },
  atomic: piece => typeof piece !== 'string',
  join: (first, second) =>
    typeof first === 'string' &&
    typeof second === 'string' &&
    !first.endsWith('\n')
      ? first + second
      : null,
};

function fragmentText(value: string | {content: string}): string {
  return typeof value === 'string' ? value : value.content;
}

interface TagVisitor {
  kept(text: string): void;
  replaced(before: string, after: string): void;
}

/** Walk tags as their target pieces, telling `visit` what each one was. */
function walkTags(
  tag: CodeTag | PossibleCodeScope,
  pieces: CodePiece[],
  visit?: TagVisitor,
) {
  if (typeof tag === 'string') {
    visit?.kept(tag);
    pieces.push(...segmentCode(tag));
  } else if (typeof tag === 'function') {
    visit?.kept(pieceText(tag));
    pieces.push(tag);
  } else if (Array.isArray(tag)) {
    for (const child of tag) walkTags(child, pieces, visit);
  } else if (isCodeScope(tag)) {
    for (const child of tag.fragments) walkTags(child, pieces, visit);
  } else if (isCodeMetrics(tag)) {
    visit?.kept(tag.content);
    pieces.push(...segmentCode(tag.content));
  } else {
    const before = fragmentText(tag.before);
    const after = fragmentText(tag.after);
    if (before === after) {
      visit?.kept(before);
    } else {
      visit?.replaced(before, after);
    }
    pieces.push(...segmentCode(after));
  }
}

export function codePieces(value: CodeTag | PossibleCodeScope): CodePiece[] {
  const pieces: CodePiece[] = [];
  walkTags(value, pieces);
  return pieces;
}

/** The units an edit gave the value of a code signal. */
export interface CodeKeys {
  readonly units: readonly ContentUnit<CodePiece>[];
}

/**
 * The units of `value`: the recorded keys while its text matches theirs, with
 * each tag taken from `value`. A tag that an edit cut keeps its keyed slices
 * until the code is `settled`.
 */
export function codeUnits(
  value: CodeScope,
  recorded: CodeKeys | null,
  settled: boolean,
): readonly ContentUnit<CodePiece>[] {
  const pieces = codePieces(value);
  const keyed = recorded && keyedFrom(recorded.units, pieces, settled);
  return keyed ?? pieces.map(piece => ({key: createUnitKey(), piece}));
}

/** `pieces` keyed from `units` that show the same text with each tag whole or in slices, or `null`. */
function keyedFrom(
  units: readonly ContentUnit<CodePiece>[],
  pieces: readonly CodePiece[],
  settled: boolean,
): readonly ContentUnit<CodePiece>[] | null {
  const keyed: ContentUnit<CodePiece>[] = [];
  let next = 0;
  /** The plain units from `next` that show `text`, with the empty ones after it when `trailing`. */
  const plainUnits = (text: string, trailing: boolean) => {
    const start = next;
    let shown = '';
    for (
      let unit = units[next];
      unit &&
      typeof unit.piece === 'string' &&
      (shown.length < text.length || (trailing && unit.piece === ''));
      unit = units[++next]
    ) {
      shown += unit.piece;
    }
    return shown === text ? units.slice(start, next) : null;
  };
  let plain = '';
  for (const piece of pieces) {
    if (typeof piece === 'string') {
      plain += piece;
      continue;
    }
    const before = plainUnits(plain, true);
    if (!before) return null;
    keyed.push(...before);
    plain = '';
    const unit = units[next];
    if (unit && typeof unit.piece !== 'string') {
      if (pieceText(unit.piece) !== pieceText(piece)) return null;
      keyed.push(unit.piece === piece ? unit : {key: unit.key, piece});
      next++;
      continue;
    }
    const slices = plainUnits(pieceText(piece), false);
    if (!slices) return null;
    keyed.push(
      ...(settled || slices.length === 0
        ? [{key: slices[0]?.key ?? createUnitKey(), piece}]
        : slices),
    );
  }
  const rest = plainUnits(plain, true);
  if (!rest || next < units.length) return null;
  keyed.push(...rest);
  return keyed.length === units.length &&
    keyed.every((unit, i) => unit === units[i])
    ? units
    : keyed;
}

/** The value that shows `pieces`. */
export function codeValue(pieces: readonly CodePiece[]): CodeScope {
  return {progress: 0, fragments: [...pieces]};
}

function pointOffset(
  lines: readonly string[],
  [row, column]: CodePoint,
  end: boolean,
): {offset: number; padding: string} {
  let offset = 0;
  for (let i = 0; i < Math.min(row, lines.length); i++) {
    offset += lines[i].length + 1;
  }
  if (row >= lines.length) {
    return {
      offset: offset - 1,
      padding: end
        ? ''
        : '\n'.repeat(row - lines.length + 1) + ' '.repeat(column),
    };
  }
  const line = lines[row];
  if (column <= line.length) {
    return {offset: offset + column, padding: ''};
  }
  return end
    ? {
        offset: offset + line.length + (row < lines.length - 1 ? 1 : 0),
        padding: '',
      }
    : {offset: offset + line.length, padding: ' '.repeat(column - line.length)};
}

function offsetPoint(text: string, offset: number): CodePoint {
  const before = text.slice(0, offset);
  const row = before.split('\n').length - 1;
  return [row, offset - (before.lastIndexOf('\n') + 1)];
}

/** The range that `text.slice(from, to)` covers. */
export function codeRange(text: string, from: number, to: number): CodeRange {
  return [offsetPoint(text, from), offsetPoint(text, to)];
}

/** Replace `[from, to)` of the units with `inserted`. */
export function spliceUnits(
  units: readonly ContentUnit<CodePiece>[],
  from: number,
  to: number,
  inserted: readonly CodePiece[],
): ContentChange<CodePiece> {
  return spliceContent(CodePieces, units, [{from, to, inserted}]);
}

/** Replace `range` of the units with `tag`, padding a point past the end. */
export function replaceRange(
  units: readonly ContentUnit<CodePiece>[],
  range: CodeRange,
  tag: CodeTag,
): ContentChange<CodePiece> {
  const lines = units
    .map(({piece}) => pieceText(piece))
    .join('')
    .split('\n');
  let [from, to] = range;
  if (from[0] > to[0] || (from[0] === to[0] && from[1] > to[1])) {
    [from, to] = [to, from];
  }
  const start = pointOffset(lines, from, false);
  const end = Math.max(start.offset, pointOffset(lines, to, true).offset);
  return spliceUnits(
    units,
    start.offset,
    end,
    codePieces([start.padding, tag]),
  );
}

/** The edit of a template whose tags mark changes. */
export function templateChange(
  current: string,
  tags: CodeTag[],
  tokenize: CodeTokenizer,
  differ: EditDiffer,
): ContentChange<CodePiece> {
  const next: CodePiece[] = [];
  const replacements: Replacement[] = [];
  let before = '';
  walkTags(tags, next, {
    kept(text) {
      before += text;
    },
    replaced(removed, added) {
      replacements.push({
        from: before.length,
        to: before.length + removed.length,
        length: added.length,
      });
      before += removed;
    },
  });
  return before === current
    ? {next, replacements}
    : {next, ...differ.diff(current, next.map(pieceText).join(''), tokenize)};
}
