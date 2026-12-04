import {DrawnUnit, SourceSpan, UnitKey, drawnUnit} from '../content';
import {CodeLayout, CodeLayoutUnit, CodeRegion} from './CodeLayout';
import {CodePoint} from './CodeRange';

const AtRest = {
  role: 'staying',
  progress: 1,
  change: null,
  lines: null,
  shape: null,
} as const;

/** `point`, counted from the start of a text, in the text that holds it at `origin`. */
function offsetPoint(
  [row, column]: readonly [number, number],
  [originRow, originColumn]: readonly [number, number],
): CodePoint {
  return row === 0
    ? [originRow, originColumn + column]
    : [originRow + row, column];
}

/** `point`, counted from `origin`. */
function relativePoint(
  [row, column]: readonly [number, number],
  [originRow, originColumn]: readonly [number, number],
): CodePoint {
  return row === originRow
    ? [0, column - originColumn]
    : [row - originRow, column];
}

/** `span` of a text that starts at `from` and `origin` of another text, in that text. */
function shiftSpan(
  span: SourceSpan | null,
  from: number,
  origin: CodePoint,
): SourceSpan | null {
  return (
    span && {
      from: from + span.from,
      to: from + span.to,
      start: offsetPoint(span.start, origin),
      end: offsetPoint(span.end, origin),
    }
  );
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

/** Where the text of `region` starts in the drawn code. */
function regionOf(
  layout: CodeLayout,
  {from}: CodeRegion,
): {from: number; origin: CodePoint} {
  return {from, origin: layout.point(from)};
}

/** A unit as the newest edit that holds it or a unit it is nested in sees it, in the drawn code. */
export function layoutUnitState(
  layout: CodeLayout,
  unit: CodeLayoutUnit,
): DrawnUnit {
  const end = unit.from + unit.text.length;
  const start = layout.point(unit.from);
  const span: SourceSpan = {
    from: unit.from,
    to: end,
    start,
    end: layout.point(end),
  };
  const {region} = unit;
  const own = region.motion.unit(unit.key, span);
  if (own) {
    const {from, origin} = regionOf(layout, region);
    return drawnUnit(
      {...own, before: shiftSpan(own.before, from, origin)},
      span,
    );
  }
  const {embeds} = region;
  for (let i = embeds.length - 1; i >= 0; i--) {
    const embed = embeds[i].region.motion.unit(embeds[i].key, null);
    if (!embed) continue;
    const outer = regionOf(layout, embeds[i].region);
    const inner = regionOf(layout, embeds[i + 1]?.region ?? region);
    return drawnUnit(
      {
        ...embed,
        before: subSpan(
          shiftSpan(embed.before, outer.from, outer.origin),
          unit.from - inner.from,
          unit.text.length,
          relativePoint(start, inner.origin),
          relativePoint(span.end, inner.origin),
        ),
        after: embed.role === 'leaving' ? null : span,
      },
      span,
    );
  }
  return drawnUnit({...AtRest, before: span, after: span}, span);
}

/** A unit an edit removed, in the drawn code. */
export function ghostUnitState(
  layout: CodeLayout,
  region: CodeRegion,
  key: UnitKey,
  anchor: number,
): DrawnUnit {
  const ghost = region.motion.unit(key, null);
  const origin = layout.point(region.from);
  const point = layout.point(anchor);
  return drawnUnit(
    ghost
      ? {...ghost, before: shiftSpan(ghost.before, region.from, origin)}
      : {...AtRest, role: 'leaving', before: null, after: null},
    {from: anchor, to: anchor, start: point, end: point},
  );
}
