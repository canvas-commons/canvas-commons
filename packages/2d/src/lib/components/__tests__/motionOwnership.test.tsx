import {createSignal, threads, waitFor} from '@canvas-commons/core';
import {describe, expect, test} from 'vitest';
import {CODE} from '../../code/CodeScope';
import {useScene2D} from '../../scenes';
import {Code} from '../Code';
import {Txt} from '../Txt';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {add} from './sceneFixtures';
import {glyphWidth, glyphs} from './txtEditFixtures';

describe('Motion ownership', () => {
  mockScene2D();
  mockTextContext((text, state) => glyphWidth(text, state.font));

  test(
    'a code node rebound to a signal with equal text follows the new signal',
    generatorTest(function* () {
      const first = Code.createSignal('one');
      const second = Code.createSignal('one');
      const code = new Code({code: CODE`${first}`, highlighter: null});
      add(code);
      yield* code.code.append('!', 0.2);
      code.code(CODE`${second}!`);
      yield* code.code.append('?', 0.2);
      second('two');
      expect(code.parsed()).toBe('two!?');
    }),
  );

  test(
    'a plain set on one span leaves the edit on its sibling running',
    generatorTest(function* () {
      const first = new Txt({fill: 'red', text: 'A'});
      const second = new Txt({fill: 'blue', text: 'B'});
      const txt = new Txt({fill: 'white', children: [first, second]});
      add(txt);
      yield first.text.append('123456789', 3);
      yield* waitFor(2.4);
      second.text('C');
      yield;
      const digitOpacities = glyphs(txt)
        .filter(glyph => /^\d/.test(glyph))
        .map(glyph => Number(glyph.split(':')[1]));
      expect(digitOpacities).toHaveLength(9);
      for (const opacity of digitOpacities) {
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThan(1);
      }
    }),
  );

  test('a scene reset ends the edits of the run it replaces', async () => {
    const signal = Code.createSignal('hello');
    const tasks = threads(() => signal.append('!', 1));
    tasks.next();
    tasks.next();
    expect(signal.context.isTweening()).toBe(true);
    await useScene2D().reset();
    expect(signal.context.isTweening()).toBe(false);
  });

  test(
    'a text tween on an empty Txt follows a target that is empty at first',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: ''});
      add(txt);
      const target = createSignal('');
      yield* txt.text(target, 0.2);
      target('ready');
      expect(txt.text()).toBe('ready');
    }),
  );
});
