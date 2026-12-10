import {
  SimpleSignal,
  Vector2,
  createSignal,
  waitFor,
} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {generatorTest} from '../components/__tests__/generatorTest';
import {mockScene2D} from '../components/__tests__/mockScene2D';
import {Code} from '../components/Code';
import {
  ContentUnit,
  EditRecord,
  UnitPose,
  createUnitKey,
  recordEdit,
  restPose,
  spliceContent,
} from '../content';
import {EditFacts, editFacts} from '../content/editFacts';
import {CodePiece, CodePieces} from './CodeContent';
import {CodeChange, CodeContent, CodeLayout} from './CodeLayout';
import {CodeMotion, CodeSteps} from './CodeMotion';
import {CODE} from './CodeScope';
import {CodeTransitions} from './CodeSignal';

interface Content extends CodeContent {
  units: readonly ContentUnit<CodePiece>[];
  edits: EditRecord<CodePiece, CodeChange>[];
  facts: EditFacts;
}

function content(...pieces: CodePiece[]): Content {
  return {
    units: pieces.map(piece => ({key: createUnitKey(), piece})),
    edits: [],
    facts: editFacts([]),
  };
}

/** Replace `[from, to)` of `target` with `inserted`, as an edit that starts now. */
function edit(
  target: Content,
  from: number,
  to: number,
  inserted: CodePiece[],
): SimpleSignal<number> {
  const progress = createSignal(0);
  const record = recordEdit(
    CodePieces,
    target.units,
    spliceContent(CodePieces, target.units, [{from, to, inserted}]),
    {progress, transitions: {}, timing: null},
  );
  target.units = record.target;
  target.edits.push(record);
  target.facts = editFacts(target.edits);
  return progress;
}

const Look: CodeTransitions = {
  incoming: (pose, done) => ({...pose, opacity: pose.opacity * done}),
  outgoing: (pose, done) => ({...pose, opacity: pose.opacity * (1 - done)}),
  move: (pose, done, delta, unit) => ({
    ...pose,
    position: pose.position.add(
      delta.scale(unit.role === 'leaving' ? 1 : 1 - done),
    ),
  }),
  morph: done => 1 - done,
};

/** One line of code, one cell per character. */
function motionOf(root: Content) {
  const layout = new CodeLayout(root, text => text.length);
  return {layout, motion: new CodeMotion(new CodeSteps(layout, Look), null)};
}

/** Where each drawn unit and each ghost stands, by its text. */
function drawn(root: Content): Record<string, number> {
  const {layout, motion} = motionOf(root);
  const at = (pose: UnitPose) => pose.position.x;
  const places: Record<string, number> = {};
  for (const unit of layout.units) {
    places[unit.text] = at(
      motion.pose(unit.region, unit.key, restPose(layout.caret(unit.from))),
    );
  }
  for (const ghost of motion.ghosts) {
    places[`-${ghost.snapshot.text}`] = at(
      motion.pose(ghost.region, ghost.key, restPose(ghost.rest)),
    );
  }
  return places;
}

describe('CodeMotion', () => {
  mockScene2D();

  it(
    'starts an embedded edit during a root edit where each unit is drawn',
    generatorTest(function* () {
      const inner = Code.createSignal('ab');
      const root = content('x', inner, 'y');
      const first = edit(root, 0, 1, ['xxx']);
      first(0.5);
      const before = drawn(root);
      yield inner.append('cd', 1);
      expect(drawn(root)).toMatchObject(before);
      first(1);
      yield* waitFor(1);
      expect(drawn(root)).toMatchObject({xxx: 0, ab: 3, cd: 5, y: 7});
    }),
  );

  it(
    'carries a ghost of the root with an embedded edit before it',
    generatorTest(function* () {
      const inner = Code.createSignal('ab');
      const root = content(inner, ' ', 'gone', ' end');
      const removal = edit(root, 3, 7, []);
      removal(0.5);
      const before = drawn(root);
      expect(before['-gone']).toBe(3);
      yield inner.append('cdef', 1);
      expect(drawn(root)).toMatchObject(before);
      yield* waitFor(1);
      expect(drawn(root)['-gone']).toBe(7);
    }),
  );

  it('keeps a ghost after the text that replaces the text before it', () => {
    const root = content('abc', 'gone');
    edit(root, 3, 7, [])(0.5);
    edit(root, 0, 3, ['xyz'])(1);
    const places = drawn(root);
    expect([places.xyz, places['-gone']]).toEqual([0, 3]);
  });

  it(
    'shows a content that an embedded edit nests as arriving',
    generatorTest(function* () {
      const deeper = Code.createSignal('z');
      const inner = Code.createSignal('a');
      const root = content('f(', inner, ')');
      yield inner.append(CODE` + ${deeper}`, 1);
      const {layout, motion} = motionOf(root);
      const unit = layout.units.find(one => one.text === 'z');
      if (!unit) throw new Error('The nested content is not drawn.');
      const span = {
        from: unit.from,
        to: unit.from + 1,
        start: layout.point(unit.from),
        end: layout.point(unit.from + 1),
      };
      expect(motion.unit(unit.region, unit.key, span).role).toBe('arriving');
      expect(
        motion.pose(unit.region, unit.key, restPose(Vector2.zero)).opacity,
      ).toBe(0);
    }),
  );
});
