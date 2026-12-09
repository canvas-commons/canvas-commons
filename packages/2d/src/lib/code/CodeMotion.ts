import {Vector2} from '@canvas-commons/core';
import {
  DrawnUnit,
  EditRecord,
  EditShape,
  EditUnit,
  LinedPlace,
  LinedUnit,
  Phases,
  ReplacementRecord,
  Resting,
  SourceSpan,
  TravelsOf,
  UnitChange,
  UnitKey,
  UnitLines,
  UnitPlace,
  UnitPose,
  UnitRecord,
  UnitRole,
  UnitTrail,
  UnitTrip,
  drawnUnit,
  editPhases,
  editState,
  groupedUnit,
  lineFacts,
  movedPose,
  stepPose,
  unitLines,
} from '../content';
import {forward, groupBounds, placeAt} from '../content/editFacts';
import {CodePiece} from './CodeContent';
import {CodeHighlighter} from './CodeHighlighter';
import {
  CodeChange,
  CodeContent,
  CodeHighlight,
  CodeLayout,
  CodeRegion,
  CodeSnapshot,
  CodeUnitsOf,
  colorRuns,
  highlightOf,
  recoloured,
} from './CodeLayout';
import {CodeTransitions} from './CodeSignal';

type CodeRecord = EditRecord<CodePiece, CodeChange>;

/** A unit an edit removed and the code still draws. */
export interface CodeGhost {
  readonly region: number;
  readonly key: UnitKey;
  /** Where the replacement that removed it starts in the drawn text. */
  readonly anchor: number;
  readonly rest: Vector2;
  readonly snapshot: CodeSnapshot;
  /** What the edit that removed it does to it. */
  readonly trip: UnitTrip;
  /** The index of that edit among the edits in flight, in the order they started. */
  readonly step: number;
}

interface StepUnit {
  readonly trip: UnitTrip;
  /** How far the edit carries the characters of the unit from `within` on. */
  readonly delta: (within: number) => Vector2;
  readonly change: CodeChange | null;
  readonly morph: CodeSnapshot | null;
  readonly length: number;
  /** Whether the edit that removes the copy which moves it takes over its move. */
  readonly folds: boolean;
  /** The unit as it holds `length` of its characters from `within` on. */
  readonly slice: (within: number, length: number) => StepUnit;
}

/** One edit measured from the layout before it to the layout after it. */
export interface Step {
  readonly edit: CodeRecord;
  readonly shape: EditShape;
  readonly phases: Phases;
  readonly box: Vector2;
  /** The index of the step that removes the copies this step edits, or `null`. */
  readonly closer: number | null;
  readonly around: Together;
  readonly together: Together;
  readonly parts: readonly Part[];
  readonly lined: readonly LinedUnit[];
  readonly travels: TravelsOf | undefined;
  readonly lines: ReadonlyMap<UnitKey, UnitLines>;
  readonly carried: readonly Carried[];
}

/** A unit an earlier step removed, as this step carries it from `from`. */
export interface Carried {
  readonly ghost: Ghost;
  readonly from: number;
  readonly delta: Vector2;
  readonly removal: {
    readonly unit: UnitRecord;
    readonly replacement: ReplacementRecord;
    readonly from: number;
  } | null;
  readonly folds: boolean;
}

/** An edit as a step of the order: on the copies of its content that an edit of an outer code removes, or on every other copy. */
interface Planned {
  readonly edit: CodeRecord;
  /** The paths of those copies and the edit that removes them; `null` for every other copy. */
  readonly removal: {
    readonly paths: readonly string[];
    readonly by: CodeRecord;
  } | null;
}

interface Held {
  readonly step: number;
  readonly unit: StepUnit;
}

/** A unit of one edit as one step measures it, in offsets of the drawn text before and after the edit. */
export interface Part {
  readonly link: string;
  readonly owned: boolean;
  readonly role: UnitRole;
  readonly from: number | null;
  readonly to: number | null;
  readonly text: string;
  readonly rest: Vector2 | null;
  readonly change: UnitChange | null;
  readonly replacement: number | null;
}

/** A place in the content drawn at `path`. */
interface Anchor {
  readonly path: readonly UnitKey[];
  readonly place: UnitPlace;
}

export interface Ghost {
  readonly path: readonly UnitKey[];
  readonly content: CodeContent;
  readonly key: UnitKey;
  anchor: Anchor;
  readonly relative: Vector2;
  /** Where it starts in the layout before the step that removes it. */
  readonly from: number;
  readonly length: number;
  readonly step: number;
}

/** Where each region starts by its path, and each unit and each unit that holds a region by its link. */
type Places = ReadonlyMap<string, number>;

export interface Measured {
  readonly layout: CodeLayout;
  readonly places: Places;
}

/** The layouts before and after some edits; for the edits that started with one edit, which find their lines together. */
export interface Together {
  readonly start: Measured;
  readonly end: Measured;
}

function pathOf(path: readonly UnitKey[]): string {
  return path.join(',');
}

function linkOf(path: readonly UnitKey[], key: UnitKey): string {
  return `${pathOf(path)}:${key}`;
}

function placesOf(layout: CodeLayout): Places {
  const places = new Map<string, number>();
  for (const {path, from} of layout.regions) {
    places.set(pathOf(path), from);
    if (path.length > 0) {
      places.set(linkOf(path.slice(0, -1), path[path.length - 1]), from);
    }
  }
  for (const {key, region, from} of layout.units) {
    places.set(linkOf(layout.regions[region].path, key), from);
  }
  return places;
}

/** The offset in the drawn text of `place` in the content drawn at `path`, or `null` when the layout does not draw it. */
function offsetOf(
  places: Places,
  path: readonly UnitKey[],
  place: UnitPlace,
): number | null {
  const at = places.get(place ? linkOf(path, place.key) : pathOf(path));
  return at === undefined ? null : at + (place?.within ?? 0);
}

/** The length of the longest prefix of `path` in `owned`, or -1 when there is none. */
function ownerDepth(path: readonly UnitKey[], owned: ReadonlySet<string>) {
  let depth = path.length;
  while (depth >= 0 && !owned.has(pathOf(path.slice(0, depth)))) depth--;
  return depth;
}

/** The unit that `edit` removes and that holds the content drawn at `path`, with the replacement that removes it. */
function removedHolder(
  edit: CodeRecord,
  owned: ReadonlySet<string>,
  path: readonly UnitKey[],
): {depth: number; unit: UnitRecord; replacement: ReplacementRecord} | null {
  const depth = ownerDepth(path, owned);
  if (depth < 0 || depth === path.length) return null;
  const unit = edit.units.get(path[depth]);
  return unit?.role === 'leaving' && unit.replacement !== null
    ? {depth, unit, replacement: edit.replacements[unit.replacement]}
    : null;
}

/** Where `anchor` is after `edit`; an anchor in a content the edit removes goes to the start of that replacement. */
function carry(
  edit: CodeRecord,
  owned: ReadonlySet<string>,
  anchor: Anchor,
): Anchor {
  const {path, place} = anchor;
  if (ownerDepth(path, owned) === path.length) {
    return {path, place: forward(edit, place)};
  }
  const holder = removedHolder(edit, owned, path);
  return holder
    ? {path: path.slice(0, holder.depth), place: holder.replacement.at}
    : anchor;
}

/** Every edit in flight of the contents that `layouts` draw, in the order they started. */
function editsIn(layouts: readonly CodeLayout[]): CodeRecord[] {
  const edits = new Map<number, CodeRecord>();
  for (const {regions} of layouts) {
    for (const {content} of regions) {
      for (const edit of content.edits) edits.set(edit.order, edit);
    }
  }
  return [...edits.values()].sort((a, b) => a.order - b.order);
}

/** The steps of `found` in start order, plus one for each copy that a later edit removes. */
function plan(
  found: readonly CodeRecord[],
  planned: readonly Planned[],
  layouts: readonly CodeLayout[],
): Planned[] {
  const removes = new Map<number, Map<number, string[]>>();
  planned.forEach(({edit, removal}, index) => {
    if (removal) return;
    const kept = new Set(
      layouts[index + 1].regions.map(({path}) => pathOf(path)),
    );
    const paths = new Map<number, string[]>();
    for (const {path, content} of layouts[index].regions) {
      if (kept.has(pathOf(path))) continue;
      for (const {order} of content.edits) {
        paths.set(order, [...(paths.get(order) ?? []), pathOf(path)]);
      }
    }
    removes.set(edit.order, paths);
  });
  const ordered: Planned[] = found.map(edit => ({
    edit,
    removal: null,
  }));
  for (const edit of found) {
    const at = ordered.findIndex(
      ({edit: by, removal}) =>
        !removal && removes.get(by.order)?.has(edit.order),
    );
    const by = ordered[at]?.edit;
    const paths = by && removes.get(by.order)?.get(edit.order);
    if (by && paths) ordered.splice(at, 0, {edit, removal: {paths, by}});
  }
  return ordered;
}

function samePlan(a: readonly Planned[], b: readonly Planned[]) {
  return (
    a.length === b.length &&
    a.every(
      ({edit, removal}, i) =>
        edit === b[i].edit &&
        removal?.by === b[i].removal?.by &&
        removal?.paths.join(';') === b[i].removal?.paths.join(';'),
    )
  );
}

/** The index of the step of `plans` that edits the copy of a content drawn at `path`. */
function stepsOf(plans: readonly Planned[]) {
  const steps = new Map<string, number>();
  plans.forEach(({edit, removal}, index) => {
    for (const path of removal?.paths ?? [null]) {
      steps.set(
        path === null ? `${edit.order}` : `${edit.order}@${path}`,
        index,
      );
    }
  });
  return (edit: CodeRecord, path: readonly UnitKey[]) =>
    steps.get(`${edit.order}@${pathOf(path)}`) ?? steps.get(`${edit.order}`);
}

/** The moves of steps that edit a copy which a later step removes. */
class Folded {
  private readonly moves = new Map<number, Vector2>();

  /** `delta` of the step `index`, with the moves handed to it. */
  public into(index: number, delta: Vector2): Vector2 {
    const handed = this.moves.get(index);
    return handed ? delta.add(handed) : delta;
  }

  /** `next`, or `pose` when the step `closer` takes over the move from `pose` to `next`. */
  public out(closer: number | null, pose: UnitPose, next: UnitPose): UnitPose {
    if (closer === null) return next;
    this.moves.set(closer, this.into(closer, next.position.sub(pose.position)));
    return pose;
  }
}

function spanIn(layout: CodeLayout, from: number, length: number): SourceSpan {
  const to = from + length;
  return {from, to, start: layout.point(from), end: layout.point(to)};
}

function linedIn(layout: CodeLayout, offset: number): LinedPlace {
  const [line] = layout.point(offset);
  return {offset, line, row: line};
}

/** How far one step carries the characters of `part` from `within` on. */
function partDelta(
  {start, end}: Together,
  {from, to, rest}: Part,
  within: number,
): Vector2 {
  if (from === null) return Vector2.zero;
  if (to !== null) {
    return start.layout.caret(from + within).sub(end.layout.caret(to + within));
  }
  return rest === null ? Vector2.zero : start.layout.caret(from).sub(rest);
}

/** Every edit in flight that a code draws, with the code embedded in it, as measured steps in start order. */
export class CodeSteps {
  public readonly steps: Step[] = [];
  /** The units the steps remove, each carried through the steps after it. */
  public readonly ghosts: Ghost[] = [];
  public readonly stepOf: ReturnType<typeof stepsOf>;

  public constructor(
    public readonly layout: CodeLayout,
    public readonly look: CodeTransitions,
  ) {
    const layoutsFor = (plans: readonly Planned[]) => {
      const stepOf = stepsOf(plans);
      const unitsAt =
        (index: number): CodeUnitsOf =>
        (content, path) => {
          let last = content.units;
          for (const edit of content.edits) {
            const at = stepOf(edit, path);
            if (at === undefined) continue;
            if (at >= index) return edit.source;
            last = edit.target;
          }
          return last;
        };
      const layouts = plans.map((_, index) => layout.withUnits(unitsAt(index)));
      const end = unitsAt(plans.length);
      layouts.push(
        layout.regions.every(
          ({content, path}) => end(content, path) === content.units,
        )
          ? layout
          : layout.withUnits(end),
      );
      return layouts;
    };
    let plans = plan(editsIn([layout]), [], []);
    let layouts = layoutsFor(plans);
    for (
      let more = plan(editsIn(layouts), plans, layouts);
      !samePlan(more, plans);
      more = plan(editsIn(layouts), plans, layouts)
    ) {
      plans = more;
      layouts = layoutsFor(plans);
    }
    this.stepOf = stepsOf(plans);
    const measured = layouts.map(layout => ({
      layout,
      places: placesOf(layout),
    }));
    const groups = groupBounds(plans.map(({edit}) => edit.start));
    plans.forEach(({edit, removal}, index) => {
      const [from, last] = groups[index];
      this.steps.push(
        this.measure(
          edit,
          path => this.stepOf(edit, path) === index,
          removal &&
            plans.findIndex(one => one.edit === removal.by && !one.removal),
          {start: measured[index], end: measured[index + 1]},
          {start: measured[from], end: measured[last + 1]},
          index,
        ),
      );
    });
  }

  /** Measure one edit across `around`: its units, lines and shape, and the ghosts it carries. */
  private measure(
    edit: CodeRecord,
    editsCopy: (path: readonly UnitKey[]) => boolean,
    closer: number | null,
    around: Together,
    together: Together,
    index: number,
  ): Step {
    const {
      start: {layout: before, places: was},
      end: {layout: after, places: is},
    } = around;
    const owned = new Set<string>();
    for (const layout of [before, after]) {
      for (const {path, content} of layout.regions) {
        if (
          content.edits.some(one => one.order === edit.order) &&
          editsCopy(path)
        ) {
          owned.add(pathOf(path));
        }
      }
    }
    const parts: Part[] = [];
    for (const unit of after.units) {
      const {path} = after.regions[unit.region];
      const link = linkOf(path, unit.key);
      const depth = ownerDepth(path, owned);
      const owner = depth === path.length ? unit.key : path[depth];
      const record = depth >= 0 ? edit.units.get(owner) : undefined;
      const ownerFrom =
        depth === path.length
          ? unit.from
          : is.get(pathOf(path.slice(0, depth + 1)));
      const base = {link, to: unit.from, text: unit.text, rest: null};
      if (!record || ownerFrom === undefined) {
        parts.push({
          ...base,
          owned: false,
          role: 'staying',
          from: was.get(link) ?? null,
          change: null,
          replacement: null,
        });
        continue;
      }
      const ownerPath = path.slice(0, depth);
      const inner = unit.from - ownerFrom;
      const origin = offsetOf(was, ownerPath, record.from);
      const arrives = record.role === 'arriving';
      parts.push({
        ...base,
        owned: true,
        role: record.role,
        from: origin === null ? null : origin + (arrives ? 0 : inner),
        change:
          record.change && arrives
            ? {...record.change, offset: record.change.offset + inner}
            : record.change,
        replacement: record.replacement,
      });
    }
    const removed: Ghost[] = [];
    for (const region of before.regions) {
      const {path} = region;
      if (!owned.has(pathOf(path))) continue;
      for (const [key, record] of edit.units) {
        if (record.role !== 'leaving' || record.replacement === null) continue;
        const replacement = edit.replacements[record.replacement];
        const from = offsetOf(was, path, record.from);
        const start = offsetOf(was, path, replacement.from);
        const at = offsetOf(is, path, replacement.at);
        if (from === null || start === null || at === null) continue;
        const holder = [...path, key];
        const leaving =
          was.has(pathOf(holder)) || was.has(linkOf(path, key))
            ? before.units.flatMap(unit => {
                const inner = before.regions[unit.region];
                const chain = [...inner.path, unit.key];
                return holder.every((one, i) => chain[i] === one)
                  ? [{...unit, region: inner}]
                  : [];
              })
            : [
                {
                  key,
                  region,
                  from,
                  text: before.text.slice(from, from + record.length),
                },
              ];
        for (const unit of leaving) {
          const relative = before.caret(unit.from).sub(before.caret(start));
          parts.push({
            link: linkOf(unit.region.path, unit.key),
            owned: true,
            role: 'leaving',
            from: unit.from,
            to: null,
            text: unit.text,
            rest: after.caret(at).add(relative),
            change: record.change && {
              ...record.change,
              offset: record.change.offset + unit.from - from,
            },
            replacement: record.replacement,
          });
          removed.push({
            path: unit.region.path,
            content: unit.region.content,
            key: unit.key,
            anchor: {path, place: replacement.at},
            relative,
            from: unit.from,
            length: unit.text.length,
            step: index,
          });
        }
      }
    }

    const kept = (part: Part) => (part.role === 'arriving' ? null : part.from);
    const spans = parts.map(part => {
      const from = kept(part);
      return {
        before: from === null ? null : spanIn(before, from, part.text.length),
        after:
          part.to === null ? null : spanIn(after, part.to, part.text.length),
      };
    });
    const lined: LinedUnit[] = parts.map((part, key) => {
      const from = kept(part);
      return {
        key,
        role: part.role,
        text: part.text,
        before: from === null ? null : linedIn(before, from),
        after: part.to === null ? null : linedIn(after, part.to),
      };
    });
    const {travels, lines, shape} = lineFacts(edit, this.look, lined, spans);
    let glides = parts.some(
      part =>
        (part.role === 'staying' || part.role === 'moving') &&
        !partDelta(around, part, 0).exactlyEquals(Vector2.zero),
    );
    const carried: Carried[] = [];
    for (const ghost of this.ghosts) {
      const {path} = ghost.anchor;
      const from = offsetOf(was, path, ghost.anchor.place);
      const holder = removedHolder(edit, owned, path);
      ghost.anchor = carry(edit, owned, ghost.anchor);
      const to = offsetOf(is, ghost.anchor.path, ghost.anchor.place);
      if (from === null || to === null) continue;
      const delta = before.caret(from).sub(after.caret(to));
      const moves = !delta.exactlyEquals(Vector2.zero);
      if (!moves && !holder) continue;
      glides ||= moves;
      carried.push({
        ghost,
        from,
        delta,
        removal: holder && {
          ...holder,
          from: was.get(pathOf(path.slice(0, holder.depth + 1))) ?? from,
        },
        folds: closer !== null && ownerDepth(path, owned) < 0,
      });
    }
    this.ghosts.push(...removed);

    const box = before.size.sub(after.size);
    return {
      edit,
      phases: editPhases(edit.call, this.look, edit.timing),
      shape: {...shape, glides: glides || !box.exactlyEquals(Vector2.zero)},
      box,
      closer,
      around,
      together,
      parts,
      lined,
      travels,
      lines,
      carried,
    };
  }

  /** The box of the code with every edit that changes its size applied in order. */
  public box(rest: UnitPose): UnitPose {
    let pose = rest;
    const folded = new Folded();
    for (const [index, step] of this.steps.entries()) {
      const delta = folded.into(index, step.box);
      if (delta.exactlyEquals(Vector2.zero)) continue;
      const next = movedPose(
        pose,
        delta,
        step.edit,
        step.phases,
        step.shape,
        this.look,
      );
      pose = folded.out(step.closer, pose, next);
    }
    return pose;
  }
}

/** What one step does to each unit it moves, by its link. */
function stepUnits(
  highlight: (code: string) => CodeHighlight | null,
  step: Step,
): Map<string, StepUnit> {
  const {edit, closer, around, parts, lined, travels} = step;
  const {
    start: {layout: before, places: was},
    end: {layout: after, places: is},
  } = around;
  const {start, end} = step.together;
  const placeIn = ({layout, places}: Measured, link: string) => {
    const offset = places.get(link);
    return offset === undefined ? null : linedIn(layout, offset);
  };
  const tripLines =
    start.places === was && end.places === is
      ? step.lines
      : unitLines(
          lined.map((unit, key) => {
            const {link} = parts[key];
            return groupedUnit(
              unit,
              start.places === was ? unit.before : placeIn(start, link),
              end.places === is ? unit.after : placeIn(end, link),
            );
          }),
          travels,
        );

  const units = new Map<string, StepUnit>();
  parts.forEach((part, key) => {
    const {from, to} = part;
    const whole = partDelta(around, part, 0);
    const delta = (within: number) =>
      within === 0 ? whole : partDelta(around, part, within);
    const moves = !whole.exactlyEquals(Vector2.zero);
    const kept = part.role === 'staying' || part.role === 'moving';
    const line = tripLines.get(key) ?? null;
    const replacement =
      part.replacement === null ? null : edit.replacements[part.replacement];
    const change =
      replacement === null
        ? null
        : codeChange(replacement.removed, replacement.inserted);
    const sliceAt = (within: number, length: number): StepUnit => {
      const old =
        part.role === 'arriving' || from === null ? null : from + within;
      const now = to === null ? null : to + within;
      return {
        trip: {
          role: part.role,
          before: old === null ? null : spanIn(before, old, length),
          after: now === null ? null : spanIn(after, now, length),
          change: part.change && {
            ...part.change,
            offset: part.change.offset + within,
          },
          lines: line,
        },
        delta: offset => delta(within + offset),
        change,
        morph:
          kept && old !== null && now !== null
            ? recoloured(
                highlight(before.text),
                highlight(after.text),
                before.text,
                {before: old, after: now, length},
              )
            : null,
        length,
        folds: closer !== null && !part.owned,
        slice: (offset, size) => sliceAt(within + offset, size),
      };
    };
    const unit = sliceAt(0, part.text.length);
    if (!part.owned && !moves && unit.morph === null && !line?.exit) return;
    units.set(part.link, unit);
  });
  for (const {ghost, from, delta, removal, folds} of step.carried) {
    const carried: StepUnit = {
      trip: removal
        ? {
            ...Resting,
            role: 'leaving',
            before: spanIn(before, from, ghost.length),
            change: removal.unit.change && {
              ...removal.unit.change,
              offset: removal.unit.change.offset + from - removal.from,
            },
          }
        : Resting,
      delta: () => delta,
      change: removal
        ? codeChange(removal.replacement.removed, removal.replacement.inserted)
        : null,
      morph: null,
      length: ghost.length,
      folds,
      slice: () => carried,
    };
    units.set(linkOf(ghost.path, ghost.key), carried);
  }
  return units;
}

/** The motion of every unit that the steps of a code move, and of every unit they remove. */
export class CodeMotion {
  public readonly ghosts: CodeGhost[] = [];
  private readonly held = new Map<string, Held[]>();
  private readonly paths: string[];

  public constructor(
    private readonly ordered: CodeSteps,
    highlighter: CodeHighlighter | null,
  ) {
    const {layout, stepOf, steps} = ordered;
    this.paths = layout.regions.map(({path}) => pathOf(path));
    const highlights = new Map<string, CodeHighlight | null>();
    const highlight = (code: string) => {
      let found = highlights.get(code);
      if (found === undefined) {
        found = highlightOf(highlighter, code);
        highlights.set(code, found);
      }
      return found;
    };
    const held = steps.map(step => stepUnits(highlight, step));

    /** What each edit does to the unit `key` of the content drawn at `path`, following the units it came from. */
    const heldAt = (
      {path, content}: Omit<CodeRegion, 'from'>,
      key: UnitKey,
      length: number,
    ) => {
      const list: Held[] = [];
      const {edits, facts} = content;
      held.forEach((units, index) => {
        let boundary = edits.length;
        while (
          boundary > 0 &&
          (stepOf(edits[boundary - 1], path) ?? -1) > index
        ) {
          boundary--;
        }
        const place = placeAt(facts, key, boundary);
        const one = place && units.get(linkOf(path, place.key));
        if (!place || !one) return;
        const {within} = place;
        list.push({
          step: index,
          unit:
            within === 0 && length === one.length
              ? one
              : one.slice(within, length),
        });
      });
      if (list.length > 0) this.held.set(linkOf(path, key), list);
    };
    for (const unit of layout.units) {
      heldAt(layout.regions[unit.region], unit.key, unit.text.length);
    }
    const last = steps.length > 0 ? steps[steps.length - 1].around.end : null;
    const current = last?.layout === layout ? last.places : placesOf(layout);
    for (const ghost of ordered.ghosts) {
      const anchor = offsetOf(current, ghost.anchor.path, ghost.anchor.place);
      const own = held[ghost.step].get(linkOf(ghost.path, ghost.key));
      if (anchor === null || !own) continue;
      const path = pathOf(ghost.path);
      if (!this.paths.includes(path)) this.paths.push(path);
      const region = this.paths.indexOf(path);
      heldAt(ghost, ghost.key, ghost.length);
      this.ghosts.push({
        region,
        key: ghost.key,
        anchor,
        rest: layout.caret(anchor).add(ghost.relative),
        snapshot: snapshot(
          highlight,
          steps[ghost.step].around.start.layout,
          ghost.from,
          ghost.from + ghost.length,
        ),
        trip: own.trip,
        step: ghost.step,
      });
    }
  }

  /** The pose of the characters from `within` on of the unit `key` of the region `region`, with every edit that moves it applied in order. */
  public pose(
    region: number,
    key: UnitKey,
    rest: UnitPose,
    within = 0,
  ): UnitPose {
    let pose = rest;
    const folded = new Folded();
    for (const held of this.heldBy(region, key)) {
      const {unit} = held;
      const step = this.ordered.steps[held.step];
      const next = stepPose(
        pose,
        this.editUnit(step, unit.trip),
        folded.into(held.step, unit.delta(within)),
        unit.change,
        step.edit,
        this.ordered.look,
      );
      pose = unit.folds ? folded.out(step.closer, pose, next) : next;
    }
    return pose;
  }

  /** The snapshots the unit blends from, newest first, with their weights. */
  public morphs(
    region: number,
    key: UnitKey,
  ): {from: CodeSnapshot; weight: number}[] {
    const morphs: {from: CodeSnapshot; weight: number}[] = [];
    for (const held of [...this.heldBy(region, key)].reverse()) {
      const {unit} = held;
      const step = this.ordered.steps[held.step];
      if (unit.morph === null) continue;
      const state = this.editUnit(step, unit.trip);
      morphs.push({
        from: unit.morph,
        weight: (step.edit.call.morph ?? this.ordered.look.morph)(
          state.phases.move,
          state,
        ),
      });
    }
    return morphs;
  }

  /** The unit as the newest edit that moves it sees it, now at `span`; at rest when no edit moves it. */
  public unit(region: number, key: UnitKey, span: SourceSpan): DrawnUnit {
    const held = this.heldBy(region, key);
    const newest = held[held.length - 1];
    if (!newest) {
      return drawnUnit(
        {...Resting, before: span, after: span, progress: 1, shape: null},
        span,
      );
    }
    const {trip} = newest.unit;
    return drawnUnit(
      this.trail(this.ordered.steps[newest.step], {
        ...trip,
        after: trip.role === 'leaving' ? null : span,
      }),
      span,
    );
  }

  /** The unit `ghost` as the edit that removed it sees it, placed at `span` where it has no span. */
  public left(ghost: CodeGhost, span: SourceSpan): DrawnUnit {
    return drawnUnit(
      this.trail(this.ordered.steps[ghost.step], ghost.trip),
      span,
    );
  }

  private heldBy(region: number, key: UnitKey): readonly Held[] {
    return this.held.get(`${this.paths[region]}:${key}`) ?? [];
  }

  private trail(step: Step, trip: UnitTrip): UnitTrail {
    return {...trip, progress: step.edit.progress(), shape: step.shape};
  }

  private editUnit(step: Step, trip: UnitTrip): EditUnit {
    return editState(trip, step.edit.progress(), step.phases, step.shape);
  }
}

function codeChange(removed: string, inserted: string): CodeChange {
  return {removedRows: rows(removed), insertedRows: rows(inserted)};
}

function rows(text: string): number {
  return text.split('\n').length - 1;
}

/** How `[from, to)` of `layout` looks, for text that leaves it. */
function snapshot(
  highlight: (code: string) => CodeHighlight | null,
  layout: CodeLayout,
  from: number,
  to: number,
): CodeSnapshot {
  return {
    text: layout.text.slice(from, to),
    column: layout.caret(from).x,
    colors: colorRuns(highlight(layout.text), from, to),
  };
}
