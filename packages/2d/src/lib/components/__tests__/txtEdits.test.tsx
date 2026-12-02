import {all, cancel, createSignal, waitFor} from '@canvas-commons/core';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {insert, remove, replace} from '../../code/CodeFragment';
import {
  FadeTransitions,
  TypedTransitions,
  WipeTransitions,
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
    'starts a second edit on an overlapping range where the text is drawn',
    expectContinuous(
      txt => txt.text.replace([10, 19], 'red cat', 1),
      txt => txt.text.replace([4, 14], 'big', 1),
    ),
  );

  it(
    'starts a second edit that changes the line count where it is drawn',
    expectContinuous(
      txt => txt.text.remove([20, 35], 1),
      txt => txt.text.prepend('Once upon a time, ', 1),
    ),
  );

  it(
    'starts a template edit during another where the text is drawn',
    expectContinuous(
      txt => txt.text.append(' Again.', 1),
      txt =>
        txt.text.edit(1)`${insert('Look! ')}The quick ${replace(
          'brown',
          'grey',
        )} fox jumps over the lazy dog. Again.`,
    ),
  );

  it(
    'starts a second edit where an unwrapped text and its box are drawn',
    expectContinuous(
      txt => txt.text.replace([4, 9], 'very slow', 1),
      txt => txt.text.remove([0, 4], 1),
      () => new Txt({fill: 'white', text: Source}),
    ),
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
      expect(txt.text.context.motion.entries.size()).toBe(0);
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
      const lone =
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
      while (txt.text.context.motion.entries.size() > 0) {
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
    'leaves the target and no motion when an edit is cancelled',
    generatorTest(function* () {
      const txt = paragraph();
      add(txt);
      const task = yield txt.text.replace([4, 9], 'slow', 1);
      yield* waitFor(0.3);
      cancel(task);
      yield;
      expect(txt.text()).toBe(Source.replace('quick', 'slow'));
      expect(txt.text.context.isTweening()).toBe(false);
      expect(glyphs(txt)).toEqual(glyphs(atRest(txt.text())));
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
      const defaults = Txt.defaultTransitions;
      Txt.defaultTransitions = FadeTransitions;
      onTestFinished(() => {
        Txt.defaultTransitions = defaults;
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
    while (txt.text.context.motion.entries.size() > 0) {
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
    'fades a moved word that would pass staying text on its line',
    generatorTest(function* () {
      const txt = new Txt({fill: 'white', text: 'The keeper, a quiet man'});
      add(txt);
      const [from] = glyphs(txt).filter(glyph => glyph.startsWith('q@'));
      const {moving, frames} = yield* trackQ(txt, 'The quiet keeper, a man');
      const [to] = glyphs(txt).filter(glyph => glyph.startsWith('q@'));
      expect(moving).toBeGreaterThan(0);
      const ends = [from, to].map(glyph => Number(glyph.split(/[@,]/)[1]));
      for (const frame of frames) {
        for (const {x} of frame) expect(ends).toContain(x);
      }
    }),
  );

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
      while (txt.text.context.motion.entries.size() > 0) {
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
});
