import {
  ThreadGenerator,
  cancel,
  createSignal,
  waitFor,
} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {CodeSignal} from '../../code';
import {Code} from '../Code';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {recordingTextContext} from './recordingTextContext';
import {add} from './sceneFixtures';

const Tweens: [string, (code: CodeSignal<Code>) => ThreadGenerator][] = [
  [
    'replace',
    code =>
      code.replace(
        [
          [0, 0],
          [0, 5],
        ],
        'HELLO',
        1,
      ),
  ],
  ['append', code => code.append('!', 1)],
  ['prepend', code => code.prepend('!', 1)],
];

describe('Code signal cancellation', () => {
  mockScene2D();
  mockTextContext();

  it.each(Tweens)(
    'keeps measuring and drawing after %s is cancelled mid-tween',
    (_name, startTween) =>
      generatorTest(function* () {
        const node = new Code({code: 'hello world'});
        add(node);

        const task = yield startTween(node.code);
        yield* waitFor(0.25);
        cancel(task);
        yield;
        // A later style change re-measures the cancelled edit.
        node.fontSize(30);

        const size = node.size();
        const {calls, context} = recordingTextContext();
        node.render(context);

        expect(Number.isFinite(size.x)).toBe(true);
        expect(Number.isFinite(size.y)).toBe(true);
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
          expect(Number.isFinite(call.x)).toBe(true);
          expect(Number.isFinite(call.y)).toBe(true);
          expect(Number.isFinite(call.globalAlpha)).toBe(true);
        }
      })(),
  );

  it(
    'keeps no edit after the node is disposed during one',
    generatorTest(function* () {
      const node = new Code({code: 'hello world'});
      add(node);
      yield node.code.append('!', 1);
      yield* waitFor(0.25);
      const {edits} = node.code.context;

      node.dispose();

      expect(edits.inFlight()).toEqual([]);
    }),
  );

  it(
    'draws code set after a tag whose node is disposed',
    generatorTest(function* () {
      const node = new Code({code: 'A'});
      const other = new Code({code: 'x'});
      add(node);
      node.code.append(other.code);
      node.code(['A', createSignal('y')]);
      other.dispose();
      yield;
      const {calls, context} = recordingTextContext();
      node.render(context);
      expect(calls.map(call => call.text).join('')).toBe('Ay');
    }),
  );
});
