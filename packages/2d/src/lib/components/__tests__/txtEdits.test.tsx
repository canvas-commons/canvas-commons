import {
  all,
  cancel,
  createSignal,
  linear,
  textLerp,
  waitFor,
} from '@canvas-commons/core';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {insert, remove, replace} from '../../code/CodeFragment';
import {
  FadeTransitions,
  TypedTransitions,
  WholeEditPhases,
  WipeTransitions,
  typedTransitions,
} from '../../content';
import {Rect} from '../Rect';
import {Txt} from '../Txt';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {recordingTextContext} from './recordingTextContext';
import {add, lineTexts} from './sceneFixtures';
import {
  Source,
  Whole,
  atRest,
  expectContinuous,
  glyphWidth,
  glyphs,
  paragraph,
} from './txtEditFixtures';

function fillCalls(node: Txt): number {
  const {calls, context} = recordingTextContext();
  node.render(context);
  return calls.filter(call => call.kind === 'fill').length;
}

describe('Txt edits', () => {
  mockScene2D();
  mockTextContext((text, state) => glyphWidth(text, state.font));

  it(
    'starts a second edit on a separate range where the text is drawn',
    expectContinuous(
      txt => txt.text.replace([4, 9], 'slow', 1),
      txt => txt.text.insert(40, ' and the cat', 1),
    ),
  );

  it(
    'keeps text moving forward when a shorter prepend ends during a longer one',
    generatorTest(function* () {
      const xOfQ = (node: Txt) =>
        Number(
          glyphs(node)
            .find(glyph => glyph.startsWith('q@'))
            ?.split(/[@,]/)[1],
        );
      const txt = new Txt({fill: 'white', text: 'q'});
      add(txt);
      yield txt.text.prepend('XX', 4);
      yield* waitFor(0.5);
      yield txt.text.prepend('YYY', 0.2);
      let x = xOfQ(txt);
      for (let time = 0; time < 4; time += 1 / 60) {
        yield;
        const next = xOfQ(txt);
        expect(next).toBeGreaterThanOrEqual(x - 0.001);
        x = next;
      }
    }),
  );

  it(
    'slides a word that wraps to the next line from where it was drawn',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const lines = lineTexts(txt);
      yield txt.text.insert(0, 'Big ', 1);
      expect(lineTexts(txt)).not.toEqual(lines);
      yield* waitFor(1.5);
      expect(glyphs(txt)).toEqual(glyphs(atRest(`Big ${Source}`)));
    }),
  );

  it(
    'edits a span inside the text of its root',
    generatorTest(function* () {
      const span = new Txt({fill: 'red', text: 'brown'});
      const txt = new Txt({
        width: 160,
        textWrap: true,
        fill: 'white',
        children: ['The quick ', span, ' fox jumps over the lazy dog.'],
      });
      add(txt);
      yield span.text.replace([0, 5], 'grey', 1);
      yield* waitFor(0.3);
      const before = glyphs(txt);
      yield txt.text.insert(0, 'Look! ', 1);
      expect(glyphs(txt)).toEqual(before);
      yield* waitFor(2);
      expect(span.text()).toBe('grey');
      expect(txt.text()).toBe(
        'Look! The quick grey fox jumps over the lazy dog.',
      );
      expect(
        glyphs(txt).filter(glyph => glyph.endsWith('rgb(255 0 0)')),
      ).toEqual(expect.arrayContaining([expect.stringMatching(/^g@/)]));
    }),
  );

  it(
    'glides a kept word whose first move is zero when the box widens',
    generatorTest(function* () {
      const txt = new Txt({width: 40, textWrap: true, fill: 'white'});
      txt.text('aa bb');
      add(txt);
      yield all(
        txt.text.insert(2, 'x', 1, FadeTransitions),
        txt.width(200, 0.2),
      );
      yield* waitFor(0.5);
      const xOfB = (node: Txt) =>
        Number(
          glyphs(node)
            .find(g => g.startsWith('b@'))
            ?.split(/[@,]/)[1],
        );
      const at = (text: string) => {
        const rest = atRest(text);
        rest.width(txt.width());
        return xOfB(rest);
      };
      const drawn = xOfB(txt);
      expect(drawn).toBeGreaterThan(at('aa bb') + 0.5);
      expect(drawn).toBeLessThan(at('aax bb') - 0.5);
    }),
  );

  it(
    'places inline objects and turned spans where the typed text is drawn',
    generatorTest(function* () {
      const build = (before: string) => {
        const icon = new Rect({width: 12, height: 12});
        const span = new Txt({fill: 'red', rotation: 30, text: 'cd'});
        const txt = new Txt({fill: 'white', children: [before, icon, span]});
        add(txt);
        return {txt, icon};
      };
      const {txt, icon} = build('ab');
      yield txt.text.insert(2, 'XXXX', 1, TypedTransitions);
      yield* waitFor(0.5);
      const typed = glyphs(txt).filter(glyph => glyph.startsWith('X@')).length;
      expect(typed).toBeGreaterThan(0);
      expect(typed).toBeLessThan(4);
      const rest = build(`ab${'X'.repeat(typed)}`);
      expect(icon.position()).toEqual(rest.icon.position());
      expect(glyphs(txt)).toEqual(glyphs(rest.txt));
      expect(txt.text()).toBe('abXXXXcd');
    }),
  );

  it(
    'drops an inline object a typed text tween removes once the front passes it',
    generatorTest(function* () {
      const icon = new Rect({width: 12, height: 12});
      const txt = new Txt({fill: 'white', children: ['ab ', icon, ' cd']});
      add(txt);
      yield txt.text('ab wxyz', 1);
      yield* waitFor(0.25);
      const before = new Txt({
        fill: 'white',
        children: ['ab ', new Rect({width: 12, height: 12}), ' cd'],
      });
      add(before);
      expect(glyphs(txt)).toEqual(glyphs(before));
      yield* waitFor(0.5);
      const typed = glyphs(txt)
        .map(glyph => ({char: glyph[0], x: Number(glyph.split(/[@,]/)[1])}))
        .sort((a, b) => a.x - b.x)
        .map(glyph => glyph.char)
        .join('')
        .slice(2);
      expect(typed.length).toBeGreaterThan(0);
      const rest = new Txt({fill: 'white', text: `ab ${typed}`});
      add(rest);
      expect(glyphs(txt)).toEqual(glyphs(rest));
      const drawn = vi.spyOn(icon, 'render');
      txt.render(recordingTextContext().context);
      expect(drawn).not.toHaveBeenCalled();
    }),
  );

  it(
    'drops an inline object once a typed look erases the text after it',
    generatorTest(function* () {
      const icon = new Rect({width: 12, height: 12});
      const txt = new Txt({
        fill: 'white',
        children: ['ab ', icon, ' cd'],
        transitions: typedTransitions({from: 'change'}),
      });
      add(txt);
      yield txt.text('ab wxyz', 1);
      const drawn = vi.spyOn(icon, 'render');
      yield* waitFor(0.1);
      txt.render(recordingTextContext().context);
      expect(drawn).toHaveBeenCalled();
      drawn.mockClear();
      yield* waitFor(0.4);
      txt.render(recordingTextContext().context);
      expect(drawn).not.toHaveBeenCalled();
    }),
  );

  it(
    'types new text before the old text it has not erased yet',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'ab cdef'});
      add(txt);
      yield txt.text.replace([3, 7], 'wxyz', 1, {
        ...typedTransitions({from: 'change'}),
        phases: WholeEditPhases,
      });
      yield* waitFor(0.5);
      const order = glyphs(txt)
        .map(glyph => ({char: glyph[0], x: Number(glyph.split(/[@,]/)[1])}))
        .sort((a, b) => a.x - b.x)
        .map(glyph => glyph.char)
        .join('');
      expect(order).toMatch(/^ab ?w+x*c+d*$/);
    }),
  );

  it(
    'keeps an inline object in unchanged text while a typed text tween runs',
    generatorTest(function* () {
      const icon = new Rect({width: 12, height: 12});
      const txt = new Txt({fill: 'white', children: ['ab', icon, ' cd ef']});
      add(txt);
      yield txt.text('ab cd xyz', 1);
      yield* waitFor(0.5);
      const drawn = vi.spyOn(icon, 'render');
      txt.render(recordingTextContext().context);
      expect(drawn).toHaveBeenCalled();
    }),
  );

  it(
    'moves an inline object with the text after it while a fade insert glides it',
    generatorTest(function* () {
      const build = (before: string) => {
        const icon = new Rect({width: 12, height: 12});
        const txt = new Txt({
          width: 600,
          fill: 'white',
          children: [before, icon, ' cd'],
        });
        add(txt);
        return {txt, icon};
      };
      const drawn = ({txt, icon}: ReturnType<typeof build>) => {
        vi.spyOn(icon, 'render').mockImplementation(context =>
          context.fillText('#', icon.position().x, icon.position().y),
        );
        const {calls, context} = recordingTextContext();
        txt.render(context);
        const c = glyphs(txt).find(glyph => glyph.startsWith('c@'));
        return {
          icon: calls.find(call => call.text === '#'),
          c: Number(c?.split(/[@,]/)[1]),
        };
      };
      const edited = build('ab ');
      yield edited.txt.text.insert(0, 'XXXXXX ', 1, FadeTransitions);
      yield* waitFor(0.5);
      const now = drawn(edited);
      const target = drawn(build('XXXXXX ab '));
      expect(Math.abs(now.c - target.c)).toBeGreaterThan(1);
      const atTarget =
        Math.abs((now.icon?.penX ?? 0) - (target.icon?.penX ?? 0)) < 0.5;
      expect(atTarget && now.icon?.globalAlpha === 1).toBe(false);
    }),
  );

  it(
    'clips a wiped word that one paint call draws whole',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'I am'});
      add(txt);
      yield txt.text.remove([0, 2], 1, WipeTransitions);
      yield* waitFor(0.08);
      const {calls, context} = recordingTextContext();
      txt.render(context);
      const wiped = calls.find(call => call.text.startsWith('I'));
      expect(wiped?.clip?.[0]).toBeGreaterThan(wiped?.penX ?? Infinity);
    }),
  );

  it(
    'clips a wiped word that wraps inside itself to its own line',
    generatorTest(function* () {
      const txt = new Txt({
        width: 60,
        textWrap: true,
        overflowWrap: 'anywhere',
        fill: 'white',
        text: 'abcdefghijklmnop qr',
      });
      add(txt);
      yield txt.text.remove([0, 17], 1, WipeTransitions);
      yield* waitFor(0.1);
      const {calls, context} = recordingTextContext();
      txt.render(context);
      const cut = calls.find(call => call.clip);
      expect(cut?.clip?.[0]).toBeGreaterThan(cut?.penX ?? Infinity);
    }),
  );

  it(
    'types an emoji whole',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'a b'});
      add(txt);
      yield txt.text.insert(
        2,
        '\u{1F600}\u{1F680}\u{1F600} ',
        1,
        TypedTransitions,
      );
      yield;
      expect(txt.text.context.edits.inFlight().length).toBeGreaterThan(0);
      const lone =
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
      while (txt.text.context.edits.inFlight().length > 0) {
        const {calls, context} = recordingTextContext();
        txt.render(context);
        expect(
          calls.map(call => call.text).filter(text => lone.test(text)),
        ).toEqual([]);
        yield;
      }
    }),
  );

  it(
    'draws a text on every frame of a whole-text tween to an emoji',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'A'});
      add(txt);
      yield txt.text('\u{1F680}', 1, linear);
      yield;
      while (txt.text.context.edits.inFlight().length > 0) {
        expect(fillCalls(txt)).toBeGreaterThan(0);
        yield;
      }
    }),
  );

  it.each([
    ['a tween', (span: Txt) => span.text('WXYZ', 1, linear)],
    [
      'a typed replace',
      (span: Txt) => span.text.replace([0, 4], 'WXYZ', 1, TypedTransitions),
    ],
  ])('types a span after a sibling from the start of %s', (_, edit) =>
    generatorTest(function* () {
      const span = new Txt({text: 'ABCD'});
      const txt = new Txt({fill: 'white', children: ['Status: ', span]});
      add(txt);
      yield edit(span);
      yield* waitFor(0.5);
      expect(glyphs(txt)).toContainEqual(expect.stringMatching(/^W@/));
    })(),
  );

  it(
    'keeps an untouched inline object opaque while the text beside it fades',
    generatorTest(function* () {
      const icon = new Rect({width: 12, height: 12});
      const txt = new Txt({fill: 'white', children: [icon, 'old']});
      add(txt);
      const alphas: number[] = [];
      vi.spyOn(icon, 'render').mockImplementation(context =>
        alphas.push(context.globalAlpha),
      );
      yield txt.text.replace([0, 3], 'new', 1, FadeTransitions);
      yield;
      txt.render(recordingTextContext().context);
      expect(alphas).toEqual([1]);
    }),
  );

  it(
    'wipes an emoji in over as many frames as two letters',
    generatorTest(function* () {
      const emoji = '\u{1F600}';
      const nodes = [
        {inserted: emoji, first: emoji},
        {inserted: 'xy', first: 'x'},
      ].map(({inserted, first}) => {
        const txt = new Txt({fill: 'white', text: 'a b'});
        add(txt);
        return {txt, inserted, first, shown: 0};
      });
      for (const {txt, inserted} of nodes) {
        yield txt.text.insert(2, inserted, 1, WipeTransitions);
      }
      yield;
      while (nodes[0].txt.text.context.edits.inFlight().length > 0) {
        for (const node of nodes) {
          const {calls, context} = recordingTextContext();
          node.txt.render(context);
          if (calls.some(call => call.text.includes(node.first))) {
            node.shown++;
          }
        }
        yield;
      }
      expect(nodes[0].shown).toBe(nodes[1].shown);
    }),
  );

  it(
    'keeps no edit after the node is disposed during one',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'a b'});
      add(txt);
      yield txt.text.append(' c', 1);
      yield* waitFor(0.25);
      const {edits} = txt.text.context;

      txt.dispose();

      expect(edits.inFlight()).toEqual([]);
    }),
  );

  it(
    'keeps the height a user sets through a width transition',
    generatorTest(function* () {
      const height = atRest(Source, () => paragraph().width(300)).size().y;
      const txt = paragraph().width(120).height(height);
      add(txt);
      yield txt.width(300, 1);
      const heights: number[] = [];
      for (let i = 0; i < 4; i++) {
        yield* waitFor(0.2);
        heights.push(txt.size().y);
      }
      expect(heights).toEqual(heights.map(() => height));
    }),
  );

  it(
    'wraps a padded text at the width inside its padding',
    generatorTest(function* () {
      const padded = atRest(Source, () => paragraph().width(200).padding(20));
      const plain = atRest(Source, () => paragraph().width(160));
      expect(lineTexts(padded)).toEqual(lineTexts(plain));
      yield;
    }),
  );

  for (const props of [
    {textDirection: 'rtl'},
    {textAlign: 'center'},
  ] as const) {
    it(
      `starts an edit where shrink-wrapped ${Object.values(props)[0]} text is drawn`,
      generatorTest(function* () {
        const txt = new Txt({
          textWrap: true,
          fill: 'white',
          text: Source,
          ...props,
        });
        add(new Rect({layout: true, width: 200, padding: 20, children: [txt]}));
        const before = glyphs(txt);
        yield txt.text.remove([0, 4], 1);
        expect(glyphs(txt)).toEqual(before);
      }),
    );
  }

  it(
    'keeps the lines and an inline node in place while the box grows',
    generatorTest(function* () {
      const icon = new Rect({width: 12, height: 12});
      const txt = new Txt({
        textWrap: true,
        fill: 'white',
        children: ['The quick brown', icon, ' fox jumps over the lazy dog.'],
      });
      const card = new Rect({layout: true, width: 170, children: [txt]});
      add(card);
      const fromBrown = () => {
        const n = glyphs(txt).find(glyph => glyph.startsWith('n@')) ?? '';
        const [x, y] = n.slice(2).split(':')[0].split(',').map(Number);
        return icon.absolutePosition().sub([x, y]);
      };
      const before = glyphs(txt);
      const slot = fromBrown();
      yield card.width(400, 1);
      expect(glyphs(txt)).toEqual(before);
      for (let i = 0; i < 10; i++) {
        yield* waitFor(0.1);
        expect(fromBrown().sub(slot).magnitude).toBeLessThan(0.01);
      }
    }),
  );

  it(
    'grows the box of an unwrapped text from its drawn size',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: Source});
      add(txt);
      const from = txt.size();
      yield txt.text.replace([4, 9], 'very slow', 1);
      const sizes = [txt.size()];
      for (let i = 0; i < 70; i++) {
        yield;
        sizes.push(txt.size());
      }
      const to = txt.size();
      expect(sizes[0]).toEqual(from);
      expect(to.x).toBeGreaterThan(from.x);
      for (const size of sizes) {
        expect(size.y).toBe(from.y);
        expect(size.x).toBeGreaterThanOrEqual(from.x);
        expect(size.x).toBeLessThanOrEqual(to.x);
      }
    }),
  );

  it(
    'paints the text at rest in one call for each line',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      yield* txt.text.replace([4, 9], 'slow', 0.5);
      expect(fillCalls(txt)).toBe(txt.lineCount());
    }),
  );

  it(
    'prefers the transitions of an edit over those of the node',
    generatorTest(function* () {
      const txt = paragraph();
      txt.transitions({
        incoming: (pose, progress) => ({...pose, opacity: progress}),
      });
      add(txt);
      yield txt.text.append(' Zzz', 1, {
        incoming: pose => ({...pose, opacity: 0.5}),
      });
      yield* waitFor(0.3);
      expect(
        glyphs(txt)
          .filter(glyph => glyph.startsWith('Z@'))
          .map(glyph => glyph.split(':')[1]),
      ).toEqual(['0.5000']);
    }),
  );

  it(
    'keeps the reactive target of the newest whole-text tween',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const older = createSignal('Alpha');
      const newer = createSignal('Alpha');
      yield txt.text(() => older(), 2);
      yield* waitFor(0.5);
      yield txt.text(() => newer(), 0.5);
      yield* waitFor(2);
      newer('Beta');
      expect(txt.text()).toBe('Beta');
    }),
  );

  it(
    'follows the reactive target of a whole-text tween cancelled or cloned',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const source = createSignal('A slow red fox.');
      const task = yield txt.text(() => source(), 1);
      yield* waitFor(0.3);
      const copy = txt.clone();
      add(copy);
      cancel(task);
      yield;
      source('A grey cat.');
      expect([txt.text(), copy.text()]).toEqual(['A grey cat.', 'A grey cat.']);
    }),
  );

  it(
    'fades a whole-text tween under a class-wide fade',
    generatorTest(function* () {
      const defaults = Txt.defaultTweenTransitions;
      Txt.defaultTweenTransitions = FadeTransitions;
      onTestFinished(() => {
        Txt.defaultTweenTransitions = defaults;
      });
      const txt = paragraph();
      add(txt);
      yield txt.text(Whole, 1);
      yield* waitFor(0.1);
      const alphas = glyphs(txt).map(glyph => Number(glyph.split(':')[1]));
      expect(alphas.some(alpha => alpha > 0 && alpha < 1)).toBe(true);
    }),
  );

  it(
    'keeps the pose hooks of an edit started during a typed edit',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      yield txt.text(Whole, 2);
      yield* waitFor(0.5);
      yield txt.text.insert(0, 'Up ', 1, {
        incoming: pose => ({
          ...pose,
          position: pose.position.addY(-20),
        }),
      });
      yield* waitFor(0.5);
      const rest = glyphs(atRest(`Up ${txt.text().slice(3)}`)).find(glyph =>
        glyph.startsWith('U@'),
      );
      const drawn = glyphs(txt).find(glyph => glyph.startsWith('U@'));
      expect(drawn?.split(/[@,:]/)[2]).toBe(
        (Number(rest?.split(/[@,:]/)[2]) - 20).toFixed(3),
      );
    }),
  );

  it(
    'starts a whole-text tween during an edit where the text is drawn',
    expectContinuous(
      txt => txt.text.replace([4, 9], 'slow', 1),
      txt => txt.text(Whole, 1),
    ),
  );

  it(
    'reports the ranges an edit template removes and inserts',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const edit = txt.text.edit(1)`${insert('Look! ')}The ${replace(
        'quick',
        'slow',
      )} brown ${remove('fox ')}jumps over the lazy dog.`;
      yield edit;
      const target = txt.text();
      expect(
        edit.leaving.map(([from, to]) => Source.substring(from, to)),
      ).toEqual(['quick', 'fox ']);
      expect(
        edit.arriving.map(([from, to]) => target.substring(from, to)),
      ).toEqual(['Look! ', 'slow']);
    }),
  );

  /** The x of each visible `q` in `txt`, with its opacity, frame by frame through a one-second edit to `target`. */
  function* trackQ(txt: Txt, target: string) {
    const edit = txt.text.edit(1)(Object.assign([target], {raw: [target]}));
    yield edit;
    const frames: {x: number; alpha: number}[][] = [];
    while (txt.text.context.edits.inFlight().length > 0) {
      frames.push(
        glyphs(txt)
          .filter(glyph => glyph.startsWith('q@'))
          .map(glyph => {
            const [, x, , alpha] = glyph.split(/[@,:]/);
            return {x: Number(x), alpha: Number(alpha)};
          }),
      );
      yield;
    }
    return {moving: edit.moving.length, frames};
  }

  it(
    'glides a moved word over text that leaves or arrives on its line',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'a quiet old man'});
      add(txt);
      const {moving, frames} = yield* trackQ(txt, 'a new quiet man');
      expect(moving).toBeGreaterThan(0);
      expect(frames.every(frame => frame.length === 1)).toBe(true);
      const xs = frames.map(([q]) => q.x);
      expect(new Set(xs).size).toBeGreaterThan(2);
      expect(frames.every(([q]) => q.alpha === 1)).toBe(true);
    }),
  );

  it(
    'keeps a word visible that edits started together leave on its line',
    generatorTest(function* () {
      const txt = new Txt({
        width: 160,
        textWrap: true,
        fill: 'white',
        transitions: FadeTransitions,
        text: 'bbbb aaaa cccc dddd eeee',
      });
      add(txt);
      yield all(txt.text.insert(10, 'xx ', 1), txt.text.remove([0, 5], 1));
      yield;
      expect(lineTexts(txt)[0]).toBe('aaaa xx cccc');
      const alphas: number[] = [];
      while (txt.text.context.edits.inFlight().length > 0) {
        for (const glyph of glyphs(txt)) {
          if (glyph.startsWith('c@')) alphas.push(Number(glyph.split(':')[1]));
        }
        yield;
      }
      expect(alphas.length).toBeGreaterThan(0);
      expect(alphas.every(alpha => alpha === 1)).toBe(true);
    }),
  );

  it(
    'moves the words an untagged edit reorders',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const edit = txt.text.edit(
        1,
      )`The quick brown dog jumps over the lazy fox.`;
      const target = 'The quick brown dog jumps over the lazy fox.';
      expect(
        edit.moving.map(({before: [from, to], after: [start, end]}) => [
          Source.substring(from, to),
          target.substring(start, end),
        ]),
      ).toEqual([
        ['fox', 'fox'],
        ['dog', 'dog'],
      ]);
      yield edit;
    }),
  );

  it(
    'reports one range for replace, insert and remove',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const replaced = txt.text.replace([4, 9], 'slow', 1);
      expect(replaced.leaving).toEqual([[4, 9]]);
      expect(replaced.arriving).toEqual([[4, 8]]);
      yield replaced;
      const inserted = txt.text.insert(0, 'Big ', 1);
      expect(inserted.leaving).toEqual([]);
      expect(inserted.arriving).toEqual([[0, 4]]);
      yield inserted;
      const removed = txt.text.remove([0, 4], 1);
      expect(removed.leaving).toEqual([[0, 4]]);
      expect(removed.arriving).toEqual([]);
    }),
  );

  it(
    'reports the offsets of an edit on a span in the text of the span',
    generatorTest(function* () {
      const span = new Txt({fill: 'red', text: 'brown'});
      const txt = new Txt({
        width: 160,
        textWrap: true,
        fill: 'white',
        children: ['The quick ', span, ' fox jumps over the lazy dog.'],
      });
      add(txt);
      const edit = span.text.replace([0, 5], 'grey', 1);
      expect(edit.leaving).toEqual([[0, 5]]);
      expect(edit.arriving).toEqual([[0, 4]]);
      yield edit;
    }),
  );

  it(
    'reports the progress of an edit from the call to its end',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const edit = txt.text.replace([4, 9], 'slow', 1);
      expect(edit.progress()).toBe(0);
      yield edit;
      yield* waitFor(0.3);
      expect(edit.progress()).toBeGreaterThan(0);
      expect(edit.progress()).toBeLessThan(1);
      yield* waitFor(1);
      expect(edit.progress()).toBe(1);
    }),
  );

  it(
    'applies two edits created before either runs in order',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const first = txt.text.insert(0, 'Big ', 1);
      const second = txt.text.replace([8, 13], 'slow', 1);
      yield* all(first, second);
      const target = txt.text();
      expect(target).toBe(`Big ${Source.replace('quick', 'slow')}`);
      const [[from, to]] = second.arriving;
      expect(target.substring(from, to)).toBe('slow');
    }),
  );

  it(
    'draws every character of incoming text with the default transitions',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: Source});
      add(txt);
      yield txt.text.replace([10, 15], 'crimson', 1);
      yield* waitFor(0.9);
      const {calls, context} = recordingTextContext();
      txt.render(context);
      expect(
        calls.filter(call => call.text.startsWith('cr')).map(call => call.text),
      ).toEqual(['crimson']);
    }),
  );

  it(
    'draws a replayed typed edit on a span rebuilt with the same text',
    generatorTest(function* () {
      const span = () => new Txt({fill: 'red', text: 'Hello there'});
      const first = span();
      const txt = new Txt({fill: 'white', children: [first]});
      add(txt);
      const drawn: number[] = [];
      for (const edited of [first, span()]) {
        txt.children([edited]);
        yield edited.text('Hello world', 1);
        for (let frame = 0; frame < 60; frame++) {
          yield;
          drawn.push(glyphs(txt).length);
        }
      }
      expect(Math.min(...drawn)).toBeGreaterThan(0);
    }),
  );

  it(
    'shows a whole-text tween of a span with the transitions of its root',
    generatorTest(function* () {
      const span = new Txt({text: 'one two'});
      const txt = new Txt({
        fill: 'white',
        transitions: FadeTransitions,
        children: [span],
      });
      add(txt);
      yield span.text('three four', 1);
      yield* waitFor(0.1);
      const alphas = glyphs(txt).map(glyph => Number(glyph.split(':')[1]));
      expect(alphas.some(alpha => alpha > 0 && alpha < 1)).toBe(true);
    }),
  );

  it(
    'draws each character once while a long word types under Knuth-Plass',
    generatorTest(function* () {
      const txt = new Txt({
        width: 60,
        textWrap: true,
        wrapMode: 'knuth-plass',
        overflowWrap: 'anywhere',
        fill: 'white',
        text: 'x',
      });
      add(txt);
      yield txt.text('abcdefghijklmnop qr', 2);
      for (let frame = 0; frame < 120; frame++) {
        yield;
        const chars = glyphs(txt).map(glyph => glyph[0]);
        expect(chars.length).toBe(new Set(chars).size);
      }
    }),
  );

  it(
    'ends on the target of a tween that starts during an interpolated tween',
    generatorTest(function* () {
      const build = () => new Txt({fill: 'white'});
      const txt = atRest('start', build);
      yield txt.text('old', 1, linear, textLerp);
      yield* waitFor(0.25);
      yield* txt.text('new', 2);
      expect(txt.text()).toBe('new');
      expect(glyphs(txt)).toEqual(glyphs(atRest('new', build)));
    }),
  );
});
