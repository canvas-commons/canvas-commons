import {Vector2} from '@canvas-commons/core';
import {Phases, phaseProgress} from './phases';
import {EditRecord} from './record';
import {
  ContentTransitions,
  EditUnit,
  PoseEntry,
  UnitPose,
  entryPose,
} from './transitions';
import {UnitKey} from './units';
import {
  EditShape,
  KeptUnit,
  LinedUnit,
  TravelsOf,
  UnitTrip,
  unitLines,
  unitState,
} from './unitState';

export const Resting: UnitTrip = {
  role: 'staying',
  before: null,
  after: null,
  change: null,
  lines: null,
};

/** The `travels` of a look, asked about a lined unit whose spans `spans` finds. */
function travelsOf(
  travels: ((unit: KeptUnit) => boolean) | undefined,
  spans: (key: UnitKey) => Pick<UnitTrip, 'before' | 'after'> | undefined,
): TravelsOf | undefined {
  if (!travels) return undefined;
  return (unit, crosses) => {
    const trip = spans(unit.key);
    const {role} = unit;
    if (
      (role !== 'staying' && role !== 'moving') ||
      !trip?.before ||
      !trip.after ||
      !unit.before ||
      !unit.after
    ) {
      return false;
    }
    return travels({
      text: unit.text,
      role,
      before: trip.before,
      after: trip.after,
      lines: {before: unit.before.line, after: unit.after.line},
      crosses,
    });
  };
}

/** The lines of each of `lined`, the units of `edit` whose spans `spans` gives, and the exits and entries they give the edit. */
export function lineFacts<TPiece, TChange>(
  edit: EditRecord<TPiece, TChange>,
  look: ContentTransitions<TChange>,
  lined: readonly LinedUnit[],
  spans: readonly Pick<UnitTrip, 'before' | 'after'>[],
) {
  const travels = travelsOf(
    edit.call.travels ?? look.travels,
    key => spans[key],
  );
  const lines = unitLines(lined, travels);
  const jumps = [...lines.values()].some(
    line => line.exit !== null && line.after !== null,
  );
  const roles = lined.map(({role}) => role);
  return {
    travels,
    lines,
    shape: {
      exits: jumps || roles.includes('leaving'),
      entries: jumps || roles.includes('arriving'),
      appends: edit.appends,
    },
  };
}

/** `pose` carried by `delta` through the move of `edit`, whose phases `shape` measures. */
export function movedPose<TPiece, TChange>(
  pose: UnitPose,
  delta: Vector2,
  edit: EditRecord<TPiece, TChange>,
  phases: Phases,
  shape: EditShape,
  look: ContentTransitions<TChange>,
): UnitPose {
  const state = editState(Resting, edit.progress(), phases, shape);
  return stepPose(pose, state, delta, null, edit, look);
}

/** The state at `progress` of the unit an edit, whose phases `shape` measures, takes on `trip`. */
export function editState(
  trip: UnitTrip,
  progress: number,
  phases: Phases,
  shape: EditShape,
): EditUnit {
  return {
    ...unitState({...trip, progress, shape}),
    phases: phaseProgress(phases, progress, shape),
  };
}

/** `pose` with what `edit` does to a unit in `state` applied in order: its outgoing `change`, its move by `delta`, its incoming `change`. */
export function stepPose<TPiece, TChange>(
  pose: UnitPose,
  state: EditUnit,
  delta: Vector2,
  change: TChange | null,
  edit: EditRecord<TPiece, TChange>,
  look: ContentTransitions<TChange>,
): UnitPose {
  const base = {progress: edit.progress, transitions: edit.call};
  const entries: PoseEntry<TChange>[] = [{...base, kind: 'moved', delta}];
  if (change !== null && state.role === 'leaving') {
    entries.unshift({...base, kind: 'outgoing', change});
  }
  if (change !== null && state.role === 'arriving') {
    entries.push({...base, kind: 'incoming', change});
  }
  return entryPose(
    entries,
    pose,
    look,
    () => state,
    () => state.phases,
  );
}
