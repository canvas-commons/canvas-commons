import {
  Color,
  DependencyContext,
  ThreadGenerator,
  all,
  chain,
  createSignal,
  isPromise,
  threads,
  waitFor,
} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {insert, remove, replace} from '../../code/CodeFragment';
import {CodeHighlighter} from '../../code/CodeHighlighter';
import {CodeRange, lines, word} from '../../code/CodeRange';
import {CODE} from '../../code/CodeScope';
import type {CodeSignal} from '../../code/CodeSignal';
import {defaultTokenize} from '../../code/CodeTokenizer';
import {
  DefaultEditPhases,
  DrawnUnit,
  TypedTransitions,
  WholeEditPhases,
  WipeTransitions,
  phaseWindows,
  typedTransitions,
} from '../../content';
import {Code} from '../Code';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {recordingTextContext} from './recordingTextContext';
import {CHAR_WIDTH, add, kernedWidth} from './sceneFixtures';

/** Every visible glyph as `char@x,y:alpha`, in drawing order. */
function glyphs(node: Code): string[] {
  const {calls, context} = recordingTextContext();
  node.render(context);
  const glyphs: string[] = [];
  for (const call of calls) {
    if (call.globalAlpha <= 0) continue;
    [...call.text].forEach((char, i) => {
      const x = (call.penX + i * CHAR_WIDTH).toFixed(3);
      const y = call.penY.toFixed(3);
      const alpha = call.globalAlpha.toFixed(4);
      const fill = new Color(call.fillStyle).serialize();
      glyphs.push(`${char}@${x},${y}:${alpha}:${fill}`);
    });
  }
  return glyphs.sort();
}

function alphaOf(node: Code, char: string): number[] {
  const {calls, context} = recordingTextContext();
  node.render(context);
  return calls
    .filter(call => call.text.includes(char))
    .map(call => call.globalAlpha);
}

const Source = `\
const alpha = 1;
const beta = 2;
const gamma = 3;`;

/**
 * Start `second` 30% into `first`, expect the picture not to change in the
 * frame the second edit starts, and expect it to end as `final` at rest.
 */
function expectContinuous(
  first: (code: Code) => ThreadGenerator,
  second: (code: Code) => ThreadGenerator,
  final: string,
  at = 0.3,
  highlighter: CodeHighlighter<string> | null = null,
) {
  return generatorTest(function* () {
    const code = new Code({code: Source, highlighter});
    add(code);
    yield first(code);
    yield* waitFor(at);
    const target = code.parsed();
    const before = glyphs(code);
    yield second(code);
    expect(code.parsed()).not.toBe(target);
    expect(glyphs(code)).toEqual(before);
    yield* waitFor(2);
    expect(glyphs(code)).toEqual(glyphs(atRest(final, highlighter)));
  });
}

/** The text of `range` in `lines`. */
function slice(lines: readonly string[], [from, to]: CodeRange): string {
  return lines
    .join('\n')
    .split('\n')
    .map((line, row) =>
      row < from[0] || row > to[0]
        ? ''
        : line.slice(
            row === from[0] ? from[1] : 0,
            row === to[0] ? to[1] : undefined,
          ) + (row < to[0] ? '\n' : ''),
    )
    .join('');
}

/** Colors code inside double quotes, so a quote recolors the code after it. */
const QuoteHighlighter: CodeHighlighter<string> = {
  initialize: () => true,
  prepare: code => code,
  highlight(index, code) {
    const quotes = code.slice(0, index).split('"').length - 1;
    return {color: quotes % 2 ? '#ff0000' : '#00ff00', skipAhead: 1};
  },
  tokenize: defaultTokenize,
};

/** A node that shows `source` without having been edited. */
function atRest(
  source: string,
  highlighter: CodeHighlighter<string> | null = null,
): Code {
  const code = new Code({code: source, highlighter});
  add(code);
  return code;
}

describe('Code edits', () => {
  mockScene2D();
  mockTextContext(kernedWidth, () => ({ascent: 8, descent: 2}));

  it(
    'starts a diffed tween during an edit where the code is drawn',
    expectContinuous(
      code => code.code.append('\nconst delta = 4;', 1),
      code => code.code('const alpha = 7;\nconst gamma = 3;', 1),
      'const alpha = 7;\nconst gamma = 3;',
    ),
  );

  it(
    'blends code that a second edit recolors from its drawn color',
    expectContinuous(
      code => code.code.replace(word(1, 6, 4), 'delta', 1),
      code => code.code.insert([0, 6], '"', 1),
      'const "alpha = 1;\nconst delta = 2;\nconst gamma = 3;',
      0.3,
      QuoteHighlighter,
    ),
  );

  it(
    'removes still incoming code from its current opacity',
    expectContinuous(
      code => code.code.append(' // note', 1),
      code => code.code.remove(word(2, 16), 1),
      Source,
      0.75,
    ),
  );

  it(
    'animates nested code signals and ends where their target is drawn',
    generatorTest(function* () {
      const message = Code.createSignal('Hello, world!');
      const body = Code.createSignal(CODE`console.log('${message}');`);
      const code = new Code({
        highlighter: null,
        code: CODE`function hello() {
  ${body}
}`,
      });
      add(code);
      yield* all(
        message('Goodbye, world!', 0.6),
        body.append(0.6)`
  return 7;`,
      );
      expect(code.parsed()).toBe(`function hello() {
  console.log('Goodbye, world!');
  return 7;
}`);
      expect(glyphs(code)).toEqual(glyphs(atRest(code.parsed())));
    }),
  );

  it(
    'draws a tween in a code bound to its signal and in a reactive clone',
    generatorTest(function* () {
      const code = new Code({code: 'old', highlighter: null});
      const bound = new Code({code: code.code, highlighter: null});
      const clone = code.reactiveClone();
      add(code);
      add(bound);
      add(clone);
      yield code.code('new', 1);
      yield* waitFor(0.3);
      expect(glyphs(bound)).toEqual(glyphs(code));
      expect(glyphs(clone)).toEqual(glyphs(code));
    }),
  );

  it(
    'tweens to a template that holds a signal like to its text',
    generatorTest(function* () {
      const code = new Code({code: 'return a', highlighter: null});
      const plain = new Code({code: 'return a', highlighter: null});
      add(code);
      add(plain);
      yield code.code([createSignal('return b')], 1);
      yield plain.code('return b', 1);
      yield* waitFor(0.3);
      expect(glyphs(code)).toEqual(glyphs(plain));
    }),
  );

  it(
    'keeps the later rows of a multiline signal in place when an edit moves its first row',
    generatorTest(function* () {
      const code = new Code({
        code: [createSignal('x()\ny()')],
        highlighter: null,
      });
      add(code);
      const xOfY = () =>
        Number(
          glyphs(code)
            .find(glyph => glyph.startsWith('y'))
            ?.split(/[@,]/)[1],
        );
      const before = xOfY();
      yield code.code.prepend('await ', 1);
      yield;
      expect(xOfY()).toBeCloseTo(before, 0);
    }),
  );

  it(
    'keys a value set from outside',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      yield code.code.append(' // note', 1);
      yield* waitFor(0.3);
      code.code('const delta = 4;');
      yield* waitFor(1);
      expect(glyphs(code)).toEqual(glyphs(atRest('const delta = 4;')));
    }),
  );

  it(
    'draws incoming code with the transitions of the node',
    generatorTest(function* () {
      const code = new Code({
        code: Source,
        highlighter: null,
        transitions: {
          incoming: pose => ({...pose, opacity: pose.opacity * 0.25}),
        },
      });
      add(code);
      yield code.code.append(' // note', 1);
      yield* waitFor(0.3);
      expect(alphaOf(code, 'note')).toEqual([0.25]);
    }),
  );

  it(
    'reports the ranges an edit template removes and inserts',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      const edit = code.code.edit(
        1,
      )`${insert('// top\n')}const alpha = ${replace('1', '10')};
const beta = 2;
${remove('const gamma = 3;')}`;
      yield edit;
      const before = Source.split('\n');
      const after = ['// top', 'const alpha = 10;', 'const beta = 2;', ''];
      expect(edit.leaving.map(range => slice(before, range))).toEqual([
        '1',
        'const gamma = 3;',
      ]);
      expect(edit.arriving.map(range => slice(after, range))).toEqual([
        '// top\n',
        '10',
      ]);
    }),
  );

  it(
    'reports one range for replace, insert and remove',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      const replaced = code.code.replace(word(0, 6, 5), 'longerName', 1);
      expect(replaced.leaving).toEqual([word(0, 6, 5)]);
      expect(replaced.arriving).toEqual([word(0, 6, 10)]);
      yield replaced;
      const inserted = code.code.insert([2, 0], '// third\n', 1);
      expect(inserted.leaving).toEqual([]);
      expect(inserted.arriving).toEqual([
        [
          [2, 0],
          [3, 0],
        ],
      ]);
      yield inserted;
      const removed = code.code.remove(lines(3), 1);
      expect(removed.leaving).toEqual([
        [
          [3, 0],
          [3, 16],
        ],
      ]);
      expect(removed.arriving).toEqual([]);
    }),
  );

  it(
    'applies two edits created before either runs in order',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      const first = code.code.insert([0, 0], 'x', 1);
      const second = code.code.replace(word(1, 0, 5), 'let', 1);
      yield* all(first, second);
      const target = Source.replace(/^/, 'x').replace('const beta', 'let beta');
      expect(code.parsed()).toBe(target);
      expect(second.arriving).toEqual([word(1, 0, 3)]);
      expect(second.leaving).toEqual([word(1, 0, 5)]);
    }),
  );

  it(
    'draws every character of incoming code with the default transitions',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      yield code.code.replace(word(1, 6, 4), 'epsilon', 1);
      yield* waitFor(7 / 8);
      const {calls, context} = recordingTextContext();
      code.render(context);
      expect(
        calls.filter(call => call.text.startsWith('e')).map(call => call.text),
      ).toEqual(['epsilon']);
    }),
  );

  it.each([
    ['in sequence', DefaultEditPhases],
    ['over the whole edit', WholeEditPhases],
    [
      'in overlapping windows',
      phaseWindows({
        out: {window: [0, 0.4]},
        move: {window: [0.2, 0.8]},
        in: {window: [0.6, 1]},
      }),
    ],
  ])('fades a token that changes row out and in, with phases %s', (_, phases) =>
    generatorTest(function* () {
      /** Where each drawn `p` stands from the `c` that starts the code, and its alpha. */
      const drawnP = (node: Code) => {
        const {calls, context} = recordingTextContext();
        node.render(context);
        const origin = calls.find(call => call.text.startsWith('c'));
        return calls
          .filter(call => call.globalAlpha > 0 && call.text.includes('p'))
          .map(call => ({
            place: [
              call.penX +
                call.text.indexOf('p') * CHAR_WIDTH -
                (origin?.penX ?? 0),
              call.penY - (origin?.penY ?? 0),
            ]
              .map(value => value.toFixed(3))
              .join(','),
            alpha: call.globalAlpha,
          }));
      };
      const [before] = drawnP(atRest('const alpha = 1;'));
      const [after] = drawnP(atRest('const \nalpha = 1;'));
      const code = new Code({
        code: 'const alpha = 1;',
        highlighter: null,
      });
      add(code);
      yield code.code.insert([0, 6], '\n', 1, {phases});
      let alpha = 1;
      for (let progress = 0.05; progress < 1.11; progress += 0.05) {
        yield* waitFor(0.05);
        const drawn = drawnP(code);
        for (const {place} of drawn) {
          expect([before.place, after.place]).toContain(place);
        }
        const next = drawn.reduce((sum, p) => sum + p.alpha, 0);
        expect(Math.abs(next - alpha)).toBeLessThan(0.3);
        alpha = next;
      }
    })(),
  );

  it(
    'erases, glides, then types forward a shorter word typed from the change',
    generatorTest(function* () {
      /** The `abc` text drawn after `const `, and where `=` is drawn from `c`. */
      const drawn = (node: Code) => {
        const {calls, context} = recordingTextContext();
        node.render(context);
        const keyword = calls.find(call => call.text.startsWith('const'));
        const origin = keyword?.penX ?? 0;
        const start = origin + 6 * CHAR_WIDTH;
        const typed = calls
          .filter(
            call =>
              call.globalAlpha > 0 &&
              call.penX >= start - 0.001 &&
              /^[abc]+$/.test(call.text),
          )
          .sort((a, b) => a.penX - b.penX)
          .map(call => call.text)
          .join('');
        const equals = calls.find(call => call.text.includes('='));
        const x = equals
          ? equals.penX + equals.text.indexOf('=') * CHAR_WIDTH - origin
          : NaN;
        return {typed, x};
      };
      const before = drawn(atRest('const longName = 1;')).x;
      const after = drawn(atRest('const abc = 1;')).x;
      const code = new Code({code: 'const longName = 1;', highlighter: null});
      add(code);
      yield code.code.replace(
        word(0, 6, 8),
        'abc',
        1,
        typedTransitions({from: 'change'}),
      );
      yield* waitFor(0.5);
      const gliding = drawn(code).x;
      expect(gliding).toBeLessThan(before - 1);
      expect(gliding).toBeGreaterThan(after + 1);
      let typed = '';
      for (let progress = 0.55; progress < 1.01; progress += 0.05) {
        yield* waitFor(0.05);
        const next = drawn(code).typed;
        expect('abc'.startsWith(next)).toBe(true);
        expect(next.length).toBeGreaterThanOrEqual(typed.length);
        typed = next;
        if (progress > 0.86 && progress < 0.99) {
          expect(typed.length).toBeGreaterThan(0);
        }
      }
    }),
  );

  it.each([
    ['grows', (message: CodeSignal<void>) => message.append('cd', 1)],
    ['is replaced', (message: CodeSignal<void>) => message('xyz', 1)],
  ])('removes a nested signal that %s from where it is drawn', (_, animate) =>
    generatorTest(function* () {
      const message = Code.createSignal('ab');
      const code = new Code({
        code: CODE`f(${message}) + g;`,
        highlighter: null,
      });
      add(code);
      yield animate(message);
      yield* waitFor(0.3);
      const before = glyphs(code);
      yield code.code('f() + g;', 1);
      expect(glyphs(code)).toEqual(before);
      yield* waitFor(2);
      expect(glyphs(code)).toEqual(glyphs(atRest('f() + g;')));
    })(),
  );

  it(
    'removes a nested signal after its growth started earlier in the frame',
    generatorTest(function* () {
      const message = Code.createSignal('ab');
      const code = new Code({
        code: CODE`f(${message}) + g;`,
        highlighter: null,
      });
      add(code);
      yield message.append('cd', 1);
      yield code.code('f() + g;', 4);
      yield* waitFor(0.9);
      const [alpha] = alphaOf(code, 'a');
      const [grown] = alphaOf(code, 'c');
      expect(grown).toBeGreaterThan(0);
      expect(grown).toBeLessThanOrEqual(alpha);
    }),
  );

  it.each([['Hello'], ['']])(
    'draws a shared signal set to %j where a host removes it',
    value =>
      generatorTest(function* () {
        const shared = Code.createSignal('Hi');
        const code = new Code({
          code: CODE`f(${shared}) + g;`,
          highlighter: null,
        });
        add(code);
        add(new Code({code: CODE`h(${shared});`, highlighter: null}));
        const reference = new Code({
          code: CODE`f(${Code.createSignal(value)}) + g;`,
          highlighter: null,
        });
        add(reference);
        yield code.code('f() + g;', 1);
        yield reference.code('f() + g;', 1);
        yield* waitFor(0.3);
        shared(value);
        expect(glyphs(code)).toEqual(glyphs(reference));
      })(),
  );

  it(
    'draws the whole new text of a reactive tag set while a host removes it',
    generatorTest(function* () {
      const tag = createSignal('ab');
      const code = new Code({code: CODE`f(${tag}) + g;`, highlighter: null});
      add(code);
      const reference = new Code({
        code: CODE`f(${createSignal('a longer tag')}) + g;`,
        highlighter: null,
      });
      add(reference);
      yield code.code('f() + g;', 4);
      yield reference.code('f() + g;', 4);
      yield* waitFor(0.3);
      tag('a longer tag');
      for (let frame = 0; frame < 5; frame++) {
        expect(glyphs(code)).toEqual(glyphs(reference));
        yield* waitFor(0.2);
      }
    }),
  );

  it(
    'closes the gap of a removed copy while its content still edits',
    generatorTest(function* () {
      const shared = Code.createSignal('alpha beta');
      const code = new Code({
        code: CODE`drop(${shared}) + tail;`,
        highlighter: null,
      });
      add(code);
      add(new Code({code: CODE`keep(${shared}) + tail;`, highlighter: null}));
      const xOf = (glyphs: string[], char: string) =>
        Number(
          glyphs
            .find(glyph => glyph.startsWith(`${char}@`))
            ?.slice(2)
            .split(',')[0],
        );
      const rest = xOf(glyphs(atRest('drop() + tail;')), ')');
      yield shared.prepend('a long prefix, ', 6);
      yield* waitFor(0.5);
      const before = glyphs(code);
      yield code.code('drop() + tail;', 2.5);
      expect(glyphs(code)).toEqual(before);
      let close = xOf(before, ')');
      let removing = true;
      let closing = false;
      while (removing) {
        yield;
        removing = code.code.context.edits.inFlight().length > 0;
        const drawn = glyphs(code);
        const next = xOf(drawn, ')');
        expect(next).toBeGreaterThan(xOf(drawn, '('));
        expect(next).toBeGreaterThanOrEqual(rest - 0.001);
        if (closing) expect(next).toBeLessThanOrEqual(close + 0.001);
        closing ||= next < close;
        if (!removing) expect(close - next).toBeLessThan(CHAR_WIDTH / 10);
        close = next;
      }
      expect(close).toBeCloseTo(rest);
    }),
  );

  it(
    'keeps a nested signal written over equal code bound through an edit',
    generatorTest(function* () {
      const message = Code.createSignal('Hello');
      const code = new Code({code: "print('Hello');", highlighter: null});
      add(code);
      code.code.append('');
      code.code(CODE`print('${message}');`);
      yield* code.code.append('!', 0.2);
      message('Bye');
      expect(code.parsed()).toBe("print('Bye');!");
    }),
  );

  it.each([
    ['a whole-value tween', (code: Code) => code.code('const alpha = 7;', 1)],
    ['a replace', (code: Code) => code.code.replace(word(0, 6, 5), '"a', 1)],
  ])('plans %s once its highlighter is ready', async (_, animate) => {
    let ready = false;
    const loading = Promise.resolve().then(() => {
      ready = true;
    });
    const calledEarly: string[] = [];
    const highlighter: CodeHighlighter<string> = {
      initialize() {
        if (!ready) {
          calledEarly.push('initialize');
          DependencyContext.collectPromise(loading);
        }
        return ready;
      },
      prepare: code => code,
      highlight: () => ({color: null, skipAhead: 1}),
      tokenize(input) {
        if (!ready) calledEarly.push(`tokenize ${input}`);
        return defaultTokenize(input);
      },
    };
    const code = new Code({code: Source, highlighter});
    add(code);
    const runner = threads(function* () {
      yield* animate(code);
    });
    for (let step = runner.next(); !step.done; step = runner.next()) {
      if (isPromise(step.value)) await step.value;
    }
    expect(ready).toBe(true);
    expect(calledEarly).toEqual([]);
  });

  it(
    'keeps code moving forward when a shorter prepend ends during a longer one',
    generatorTest(function* () {
      const xOfQ = (node: Code) =>
        Number(
          glyphs(node)
            .find(glyph => glyph.startsWith('q@'))
            ?.split(/[@,]/)[1],
        );
      const code = new Code({code: 'q', highlighter: null});
      add(code);
      yield code.code.prepend('XX', 4);
      yield* waitFor(0.5);
      yield code.code.prepend('YYY', 0.2);
      let x = xOfQ(code);
      for (let time = 0; time < 4; time += 1 / 60) {
        yield;
        const next = xOfQ(code);
        expect(next).toBeGreaterThanOrEqual(x - 0.001);
        x = next;
      }
    }),
  );

  it(
    'keeps typing a token that a second edit splits',
    generatorTest(function* () {
      const code = new Code({code: 'a', highlighter: null});
      add(code);
      yield code.code.append('wxyz', 1, typedTransitions({from: 'change'}));
      yield* waitFor(0.9);
      const before = glyphs(code);
      yield code.code.insert([0, 2], '!', 1);
      expect(glyphs(code)).toEqual(before);
    }),
  );

  it(
    'fades a nested signal leaving its text with a host that removes it',
    generatorTest(function* () {
      const shared = Code.createSignal('ab');
      const code = new Code({code: CODE`f(${shared});`, highlighter: null});
      add(code);
      yield shared.remove(word(0, 1, 1), 20);
      yield* waitFor(0.5);
      yield code.code('f();', 1);
      const alphaOfB = () => Math.max(0, ...alphaOf(code, 'b'));
      let alpha = alphaOfB();
      for (let time = 0; time < 2; time += 1 / 60) {
        yield;
        const next = alphaOfB();
        expect(alpha - next).toBeLessThan(0.2);
        alpha = next;
      }
    }),
  );

  it(
    'wipes a token from its measured glyph edges',
    generatorTest(function* () {
      const token = 'AVAVAV';
      const code = new Code({
        code: `const ${token} = 1;`,
        highlighter: null,
        transitions: WipeTransitions,
      });
      add(code);
      yield code.code.remove(word(0, 6, token.length), 1);
      let wiped = 0;
      for (let progress = 0.02; progress < 0.5; progress += 0.02) {
        yield* waitFor(0.02);
        const {calls, context} = recordingTextContext();
        code.render(context);
        const keyword = calls.find(call => call.text === 'const ');
        const rest = calls.find(
          call => call.text.length < token.length && token.endsWith(call.text),
        );
        if (!keyword || !rest) continue;
        const hidden = token.slice(0, token.length - rest.text.length);
        expect(rest.penX).toBeCloseTo(
          keyword.penX + 6 * CHAR_WIDTH + kernedWidth(hidden),
        );
        wiped++;
      }
      expect(wiped).toBeGreaterThan(0);
    }),
  );

  it(
    'wipes a token split by a selection in one sweep',
    generatorTest(function* () {
      const code = new Code({
        code: 'const alpha = 1;',
        highlighter: null,
        selection: word(0, 6, 2),
        transitions: WipeTransitions,
      });
      add(code);
      yield code.code.replace(word(0, 6, 5), 'omega', 1);
      yield* waitFor(0.5);
      let partial = 0;
      for (let progress = 0.55; progress < 1; progress += 0.05) {
        yield* waitFor(0.05);
        const {calls, context} = recordingTextContext();
        code.render(context);
        const keyword = calls.find(call => call.text === 'const ');
        expect(keyword).toBeDefined();
        const start = (keyword?.penX ?? 0) + 6 * CHAR_WIDTH;
        const shown = calls
          .filter(call => call.penX >= start && 'omega'.includes(call.text))
          .sort((a, b) => a.penX - b.penX)
          .map(call => call.text)
          .join('');
        expect('omega'.startsWith(shown)).toBe(true);
        if (shown.length > 0 && shown.length < 'omega'.length) partial++;
      }
      expect(partial).toBeGreaterThan(0);
    }),
  );
});

describe('Code draw hooks', () => {
  mockScene2D({experimentalFeatures: true});
  mockTextContext(kernedWidth, () => ({ascent: 8, descent: 2}));

  it(
    'draws no token whose reveal is empty',
    generatorTest(function* () {
      const drawn: string[] = [];
      const code = new Code({
        code: 'a',
        highlighter: null,
        transitions: {incoming: pose => ({...pose, reveal: [0.5, 0.5]})},
        drawHooks: {token: (_, text) => drawn.push(text)},
      });
      add(code);
      yield code.code.append(' bcdefg', 1);
      yield* waitFor(0.5);
      code.render(recordingTextContext().context);
      expect(drawn).toEqual(['a']);
    }),
  );

  /** Each token the hook draws in the next render, with its unit. */
  function tokens(code: Code, drawn: [string, DrawnUnit][]) {
    drawn.length = 0;
    code.render(recordingTextContext().context);
    return drawn;
  }

  it(
    'gives a token a nested edit slides that edit and its old place',
    generatorTest(function* () {
      const drawn: [string, DrawnUnit][] = [];
      const message = Code.createSignal('ab');
      const code = new Code({
        code: CODE`f(${message}) + g;`,
        highlighter: null,
        drawHooks: {token: (_, text, ...rest) => drawn.push([text, rest[3]])},
      });
      add(code);
      yield message('abcd', 1);
      yield* waitFor(0.5);
      const outer = tokens(code, drawn).find(([text]) => text.includes('g'));
      expect(outer?.[1]).toMatchObject({
        role: 'staying',
        before: {start: [0, 4]},
        span: {start: [0, 6]},
        shape: {glides: true},
      });
      expect(outer?.[1].progress).toBeCloseTo(0.5, 1);
    }),
  );

  it(
    'gives each copy of a signal embedded twice its own old place',
    generatorTest(function* () {
      const drawn: [string, DrawnUnit][] = [];
      const name = Code.createSignal('a');
      const code = new Code({
        code: CODE`${name} + ${name};`,
        highlighter: null,
        drawHooks: {token: (_, text, ...rest) => drawn.push([text, rest[3]])},
      });
      add(code);
      yield name('x a', 1);
      yield* waitFor(0.5);
      const kept = tokens(code, drawn)
        .filter(([text]) => text === 'a')
        .map(([, unit]) => [unit.before?.start, unit.span.start]);
      expect(kept).toEqual([
        [
          [0, 0],
          [0, 2],
        ],
        [
          [0, 4],
          [0, 8],
        ],
      ]);
    }),
  );

  it(
    'types two copies of one signal in step',
    generatorTest(function* () {
      const drawn: [string, number, number][] = [];
      const name = Code.createSignal('ab');
      const code = new Code({
        code: CODE`${name}
${name}`,
        highlighter: null,
        transitions: TypedTransitions,
        drawHooks: {token: (_, text, {x, y}) => drawn.push([text, x, y])},
      });
      add(code);
      yield name('abcdef', 1);
      const shown: string[] = [];
      for (let progress = 0.1; progress < 1; progress += 0.1) {
        yield* waitFor(0.1);
        drawn.length = 0;
        code.render(recordingTextContext().context);
        const top = Math.min(...drawn.map(([, , y]) => y));
        const copies = [true, false].map(first =>
          drawn
            .filter(([, , y]) => (y === top) === first)
            .sort((a, b) => a[1] - b[1])
            .map(([text]) => text)
            .join(''),
        );
        expect(copies[1]).toBe(copies[0]);
        shown.push(copies[0]);
      }
      expect(shown.every(text => 'abcdef'.startsWith(text))).toBe(true);
      expect(shown.map(text => text.length)).toEqual(
        [...shown.map(text => text.length)].sort((a, b) => a - b),
      );
      expect(shown[shown.length - 1].length).toBeGreaterThan(shown[0].length);
    }),
  );

  it(
    'fades in an edit chained after a nested signal changes',
    generatorTest(function* () {
      const name = Code.createSignal('a');
      const code = new Code({code: CODE`f(${name})`, highlighter: null});
      add(code);
      yield chain(name('abc', 1), code.code.append(' + 1', 1));
      yield* waitFor(1.75);
      const [alpha] = alphaOf(code, '1');
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(1);
      yield* waitFor(1);
      expect(code.parsed()).toBe('f(abc) + 1');
    }),
  );

  it(
    'drops an empty nested signal with the code around it',
    generatorTest(function* () {
      const inner = Code.createSignal('');
      const code = new Code({code: CODE`f(${inner});`, highlighter: null});
      add(code);
      code.code.remove(word(0, 1, 2));
      inner('X');
      expect(code.parsed()).toBe('f;');
    }),
  );

  it(
    'keeps the untyped part of a typed append hidden when a removal cuts it',
    generatorTest(function* () {
      const code = new Code({code: Source, highlighter: null});
      add(code);
      yield code.code.append(' // note', 1, TypedTransitions);
      yield* waitFor(0.93);
      const before = glyphs(code);
      yield code.code.remove(word(2, 20, 3), 1, TypedTransitions);
      expect(glyphs(code)).toEqual(before);
    }),
  );

  it(
    'types an appended emoji whole',
    generatorTest(function* () {
      const drawn: string[] = [];
      const code = new Code({
        code: 'a',
        highlighter: null,
        drawHooks: {token: (_, text) => drawn.push(text)},
      });
      add(code);
      yield code.code.append('🚀', 1, TypedTransitions);
      for (let frame = 0; frame < 60; frame++) {
        yield;
        code.render(recordingTextContext().context);
      }
      expect(drawn.join('')).not.toMatch(/\p{Surrogate}/u);
      expect(drawn).toContain('🚀');
    }),
  );
});
