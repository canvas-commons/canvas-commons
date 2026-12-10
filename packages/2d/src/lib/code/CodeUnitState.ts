import {DrawnUnit, SourceSpan, drawnUnit} from '../content';
import {CodePoint} from './CodeRange';

/** `point`, counted from the start of a text, in the text that holds it at `origin`. */
function offsetPoint(
  [row, column]: readonly [number, number],
  [originRow, originColumn]: readonly [number, number],
): CodePoint {
  return row === 0
    ? [originRow, originColumn + column]
    : [originRow + row, column];
}

/** The part of `span` that starts `offset` characters in and runs from `start` to `end`, counted from its start. */
function partOf(
  span: SourceSpan,
  offset: number,
  length: number,
  start: CodePoint,
  end: CodePoint,
): SourceSpan {
  return {
    from: span.from + offset,
    to: span.from + offset + length,
    start: offsetPoint(start, span.start),
    end: offsetPoint(end, span.start),
  };
}

function subSpan(
  span: SourceSpan | null,
  offset: number,
  length: number,
  start: CodePoint,
  end: CodePoint,
): SourceSpan | null {
  return span && partOf(span, offset, length, start, end);
}

/** The unit narrowed to `length` characters `offset` in, at `point` from its start, on one line. */
export function runState(
  unit: DrawnUnit,
  offset: number,
  length: number,
  point: CodePoint,
): DrawnUnit {
  const end: CodePoint = [point[0], point[1] + length];
  return drawnUnit(
    {
      ...unit,
      before: subSpan(unit.before, offset, length, point, end),
      after: subSpan(unit.after, offset, length, point, end),
      change: unit.change && {
        ...unit.change,
        offset: unit.change.offset + offset,
      },
    },
    partOf(unit.span, offset, length, point, end),
  );
}
