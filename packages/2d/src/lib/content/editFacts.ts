import type {EditRecord, UnitPlace} from './record';
import type {UnitKey} from './units';

/** What the edits in flight of one content did, from their records alone. */
export interface EditFacts {
  /** For each edit, the first and last index of the edits that started with it. */
  readonly groups: readonly (readonly [number, number])[];
  /** Where each recorded unit is at the source of each edit, and after the last; `null` before it arrives. */
  readonly history: ReadonlyMap<UnitKey, readonly UnitPlace[]>;
}

/** The facts of `edits`, oldest first. */
export function editFacts<TPiece, TChange>(
  edits: readonly EditRecord<TPiece, TChange>[],
): EditFacts {
  const groups = groupBounds(edits.map(({start}) => start));
  const history = new Map<UnitKey, UnitPlace[]>();
  for (const edit of edits) {
    for (const key of edit.units.keys()) {
      if (!history.has(key)) history.set(key, historyOf(edits, key));
    }
  }
  return {groups, history};
}

/** For each of `starts`, the first and last index of that start. */
export function groupBounds(
  starts: readonly number[],
): (readonly [number, number])[] {
  return starts.map(
    start => [starts.indexOf(start), starts.lastIndexOf(start)] as const,
  );
}

/** Where the unit `key` is at the source of the edit `boundary`, or after the last edit when it is their count. */
export function placeAt(
  facts: EditFacts,
  key: UnitKey,
  boundary: number,
): UnitPlace {
  const places = facts.history.get(key);
  return places ? places[boundary] : {key, within: 0};
}

/** Where `place` in the source of `edit` is in its target; a removed place goes to the start of its replacement, and the end of a removal to the end. */
export function forward<TPiece, TChange>(
  edit: EditRecord<TPiece, TChange>,
  place: UnitPlace,
): UnitPlace {
  if (place === null) return null;
  for (const [key, unit] of edit.units) {
    const from = unit.from;
    if (
      unit.role === 'arriving' ||
      from?.key !== place.key ||
      place.within < from.within ||
      place.within > from.within + unit.length
    ) {
      continue;
    }
    if (unit.role !== 'leaving' || unit.replacement === null) {
      return {key, within: place.within - from.within};
    }
    const {removed, at, end} = edit.replacements[unit.replacement];
    const offset = (unit.change?.offset ?? 0) + place.within - from.within;
    return offset === removed.length ? end : at;
  }
  return place;
}

function historyOf<TPiece, TChange>(
  edits: readonly EditRecord<TPiece, TChange>[],
  key: UnitKey,
): UnitPlace[] {
  const places: UnitPlace[] = [{key, within: 0}];
  let place: UnitPlace = places[0];
  for (let i = edits.length - 1; i >= 0; i--) {
    const record = place && edits[i].units.get(place.key);
    if (place && record) {
      place =
        record.role === 'arriving' || !record.from
          ? null
          : {key: record.from.key, within: place.within + record.from.within};
    }
    places.unshift(place);
  }
  return places;
}
