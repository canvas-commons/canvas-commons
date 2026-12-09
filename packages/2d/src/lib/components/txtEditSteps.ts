import {Vector2} from '@canvas-commons/core';
import {
  EditShape,
  EmbeddedContent,
  Phases,
  Resting,
  UnitKey,
  UnitLines,
  UnitPlace,
  UnitPose,
  UnitTrip,
  editPhases,
  editState,
  groupedUnit,
  movedPose,
  restPose,
  stepPose,
  unitLines,
} from '../content';
import {forward, placeAt} from '../content/editFacts';
import {TxtChange, TxtPiece, TxtTransitions} from './txtContent';
import {
  Endpoint,
  Part,
  Spans,
  TxtEdit,
  TxtUnits,
  editEndpoints,
  endpoint,
  hardLine,
  laidOut,
  measure,
  offsetIn,
  spanIn,
} from './txtEditParts';
import type {TxtLayout} from './TxtLayout';

/** What one edit does to one unit it holds. */
export interface StepUnit {
  readonly trip: UnitTrip;
  readonly change: TxtChange | null;
  readonly length: number;
  /** How far the edit carries the characters of the unit from `within` on. */
  readonly delta: (within: number) => Vector2;
  /** Where the edit takes `length` of the characters of the unit from `within` on. */
  readonly tripOf: (within: number, length: number) => UnitTrip;
}

/** What the edit `step` does to a unit of the text now or to a removed unit. */
export type HeldUnit = Pick<StepUnit, 'trip' | 'change' | 'delta'> & {
  readonly step: number;
};

/** One edit in flight, measured between its endpoints. */
export interface TxtStep {
  readonly edit: TxtEdit;
  readonly shape: EditShape;
  readonly phases: Phases;
  /** What it does to each unit it holds, by key. */
  readonly units: ReadonlyMap<UnitKey, StepUnit>;
}

/** A unit an edit removed that the text still draws: `[from, to)` of the units of the source of that edit. */
export interface TxtRemoved {
  readonly key: UnitKey;
  readonly step: number;
  readonly trip: UnitTrip;
  readonly units: TxtUnits;
  readonly from: number;
  readonly to: number;
  /** Where it rests in the current layout; `null` from the records alone. */
  readonly rest: Vector2 | null;
}

/** The edits in flight of a text, each measured between its endpoints, and what each does to each unit. */
export interface TxtSteps {
  readonly look: TxtTransitions;
  /** The layout of each endpoint; empty from the records alone. */
  readonly layouts: readonly TxtLayout[];
  readonly steps: readonly TxtStep[];
  readonly removed: readonly TxtRemoved[];
  readonly held: ReadonlyMap<UnitKey, readonly HeldUnit[]>;
}

/** A removed unit as later edits carry the start of its replacement. */
interface Carried extends Omit<TxtRemoved, 'rest'> {
  anchor: UnitPlace;
  readonly relative: Vector2 | null;
}

/** `rest` carried through the move of each edit by the difference of its endpoint sizes. */
export function txtBox(
  edits: readonly TxtEdit[],
  look: TxtTransitions,
  rest: Vector2,
  layoutOf: (units: TxtUnits) => TxtLayout,
): Vector2 {
  const units = editEndpoints(edits);
  const layouts = units.map(layoutOf);
  return glide(
    edits,
    look,
    rest,
    units.map((one, i) => laidOut(one, layouts[i])),
    i => layouts[i].size.sub(layouts[i + 1].size),
  );
}

/** `scale` carried through the move of each edit by the difference of the fits of its endpoints, one line for each hard line. */
export function txtFit(
  edits: readonly TxtEdit[],
  look: TxtTransitions,
  scale: number,
  fits: readonly number[],
): number {
  return glide(
    edits,
    look,
    new Vector2(scale, 0),
    editEndpoints(edits).map(units => endpoint(units, hardLine)),
    i => new Vector2(fits[i] - fits[i + 1], 0),
  ).x;
}

function glide(
  edits: readonly TxtEdit[],
  look: TxtTransitions,
  rest: Vector2,
  endpoints: readonly Endpoint[],
  deltaOf: (edit: number) => Vector2,
): Vector2 {
  let pose = restPose(rest);
  edits.forEach((edit, i) => {
    const delta = deltaOf(i);
    if (delta.exactlyEquals(Vector2.zero)) return;
    const {shape} = measure(edit, endpoints[i], endpoints[i + 1], look);
    const phases = editPhases(edit.call, look, edit.timing);
    pose = movedPose(pose, delta, edit, phases, {...shape, glides: true}, look);
  });
  return pose.position;
}

/** The steps of the edits in flight of `content`, with each endpoint and its units as `endpointOf` places them. */
export function txtSteps(
  {edits, facts, units}: EmbeddedContent<TxtPiece, TxtChange>,
  look: TxtTransitions,
  endpointOf: (units: TxtUnits) => Endpoint,
): TxtSteps {
  const endpoints = editEndpoints(edits).map(endpointOf);
  const current = endpointOf(units);
  const carried: Carried[] = [];
  const steps = edits.map((edit, i): TxtStep => {
    const before = endpoints[i];
    const after = endpoints[i + 1];
    const {parts, spans, lined, lines, travels, shape} = measure(
      edit,
      before,
      after,
      look,
    );
    const [first, last] = facts.groups[i];
    const placeIn = (side: Endpoint, key: UnitKey) => {
      const offset = side.starts.get(key);
      return offset === undefined ? null : side.lined(offset);
    };
    const tripLines =
      first === i && last === i
        ? lines
        : unitLines(
            lined.map((unit, k) =>
              groupedUnit(
                unit,
                first === i
                  ? unit.before
                  : placeIn(endpoints[first], parts[k].key),
                last === i
                  ? unit.after
                  : placeIn(endpoints[last + 1], parts[k].key),
              ),
            ),
            travels,
          );

    const held = new Map<UnitKey, StepUnit>();
    const removed: Carried[] = [];
    let glides = false;
    parts.forEach((part, k) => {
      const line = tripLines.get(k) ?? null;
      const relative = relativeOf(edit, part, before);
      const unit = stepUnit(
        edit,
        part,
        spans[k],
        line,
        before,
        after,
        relative,
      );
      const moves = !unit.delta(0).exactlyEquals(Vector2.zero);
      if (part.role === 'staying' || part.role === 'moving') glides ||= moves;
      if (!part.owned && !moves && !line?.exit) return;
      held.set(part.key, unit);
      if (part.role === 'leaving' && part.replacement !== null) {
        removed.push({
          key: part.key,
          step: i,
          trip: unit.trip,
          units: before.units,
          from: part.from ?? 0,
          to: (part.from ?? 0) + part.text.length,
          anchor: edit.replacements[part.replacement].at,
          relative,
        });
      }
    });
    for (const ghost of carried) {
      const from = offsetIn(before, ghost.anchor);
      ghost.anchor = forward(edit, ghost.anchor);
      const to = offsetIn(after, ghost.anchor);
      if (from === null || to === null) continue;
      const delta = shiftOf(before, from, after, to);
      if (delta.exactlyEquals(Vector2.zero)) continue;
      glides = true;
      const unit: StepUnit = {
        trip: Resting,
        change: null,
        length: ghost.to - ghost.from,
        delta: () => delta,
        tripOf: () => Resting,
      };
      held.set(ghost.key, unit);
    }
    carried.push(...removed);
    const box =
      before.layout && after.layout
        ? before.layout.size.sub(after.layout.size)
        : Vector2.zero;
    return {
      edit,
      shape: {...shape, glides: glides || !box.exactlyEquals(Vector2.zero)},
      phases: editPhases(edit.call, look, edit.timing),
      units: held,
    };
  });

  const removed = carried.flatMap(({anchor, relative, ...ghost}) => {
    const at = offsetIn(current, anchor);
    if (at === null) return [];
    const rest =
      current.layout && relative && current.layout.caret(at).add(relative);
    return [{...ghost, rest}];
  });
  const held = new Map<UnitKey, HeldUnit[]>();
  const hold = (key: UnitKey, length: number | null) => {
    const list = steps.flatMap(({units}, step): HeldUnit[] => {
      const place = placeAt(facts, key, step + 1);
      const one = place && units.get(place.key);
      if (!place || !one) return [];
      const {within} = place;
      return length === null || (within === 0 && length === one.length)
        ? [{step, ...one}]
        : [
            {
              step,
              trip: one.tripOf(within, length),
              change: one.change,
              delta: offset => one.delta(within + offset),
            },
          ];
    });
    if (list.length > 0) held.set(key, list);
  };
  for (const {key, piece} of units) hold(key, piece.text.length);
  for (const {key} of removed) hold(key, null);
  return {
    look,
    layouts: endpoints.flatMap(({layout}) => (layout ? [layout] : [])),
    steps,
    removed,
    held,
  };
}

/** The pose of the characters from `within` on of the unit `key`, with what each edit does to it applied in order. */
export function unitPose(
  steps: TxtSteps,
  key: UnitKey,
  rest: UnitPose,
  within = 0,
): UnitPose {
  return heldPose(steps, key, rest, within, unit => unit.change);
}

/** The pose of an inline object in the unit `key`: the moves of each edit, without the change it makes to the text. */
export function objectPose(
  steps: TxtSteps,
  key: UnitKey,
  rest: UnitPose,
): UnitPose {
  return heldPose(steps, key, rest, 0, () => null);
}

function heldPose(
  steps: TxtSteps,
  key: UnitKey,
  rest: UnitPose,
  within: number,
  changeOf: (unit: HeldUnit) => TxtChange | null,
): UnitPose {
  let pose = rest;
  for (const unit of steps.held.get(key) ?? []) {
    const {edit, shape, phases} = steps.steps[unit.step];
    const state = editState(unit.trip, edit.progress(), phases, shape);
    pose = stepPose(
      pose,
      state,
      unit.delta(within),
      changeOf(unit),
      edit,
      steps.look,
    );
  }
  return pose;
}

/** A point `at` reads off each layout, carried by every edit that moves it. */
export function pointPose(
  steps: TxtSteps,
  rest: UnitPose,
  at: (layout: TxtLayout) => Vector2 | undefined,
): UnitPose {
  let pose = rest;
  steps.steps.forEach(({edit, phases, shape}, i) => {
    const before = steps.layouts.at(i);
    const after = steps.layouts.at(i + 1);
    const from = before && at(before);
    const to = after && at(after);
    if (!from || !to || from.exactlyEquals(to)) return;
    pose = movedPose(pose, from.sub(to), edit, phases, shape, steps.look);
  });
  return pose;
}

function shiftOf(
  before: Endpoint,
  from: number,
  after: Endpoint,
  to: number,
): Vector2 {
  return before.layout && after.layout
    ? before.layout.caret(from).sub(after.layout.caret(to))
    : Vector2.zero;
}

/** Where a leaving part is drawn from the start of its replacement, in the layout before the edit. */
function relativeOf(
  edit: TxtEdit,
  part: Part,
  before: Endpoint,
): Vector2 | null {
  if (part.role !== 'leaving' || part.replacement === null) return null;
  const start = offsetIn(before, edit.replacements[part.replacement].from);
  return before.layout && part.from !== null && start !== null
    ? before.layout.caret(part.from).sub(before.layout.caret(start))
    : null;
}

function stepUnit(
  edit: TxtEdit,
  part: Part,
  spans: Spans,
  lines: UnitLines | null,
  before: Endpoint,
  after: Endpoint,
  relative: Vector2 | null,
): StepUnit {
  const replacement =
    part.replacement === null ? null : edit.replacements[part.replacement];
  const change = replacement && {
    removed: replacement.removed,
    inserted: replacement.inserted,
  };
  const {from, to} = part;
  const at = replacement && offsetIn(after, replacement.at);
  const rest =
    relative && after.layout && at !== null
      ? after.layout.caret(at).add(relative)
      : null;
  const carry = (within: number) =>
    from === null
      ? Vector2.zero
      : to !== null
        ? shiftOf(before, from + within, after, to + within)
        : rest !== null && before.layout
          ? before.layout.caret(from).sub(rest)
          : Vector2.zero;
  const whole = carry(0);
  const delta = (within: number) =>
    within === 0 || to === null ? whole : carry(within);
  const tripOf = (within: number, length: number): UnitTrip => {
    const all = within === 0 && length === part.text.length;
    const old =
      part.role === 'arriving' || from === null ? null : from + within;
    const now = to === null ? null : to + within;
    return {
      role: part.role,
      before: all ? spans.before : spanIn(before, old, length),
      after: all ? spans.after : spanIn(after, now, length),
      change: part.change && {
        ...part.change,
        offset: part.change.offset + within,
      },
      lines,
    };
  };
  const {length} = part.text;
  return {trip: tripOf(0, length), change, length, delta, tripOf};
}
