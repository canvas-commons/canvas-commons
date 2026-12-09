import {waitFor} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {FadeTransitions, WipeTransitions} from '../../content';
import {PathSplit, Txt} from '../Txt';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {archProfile} from './pathFixtures';
import {recordingTextContext} from './recordingTextContext';
import {add, timeAt} from './sceneFixtures';
import {glyphWidth, glyphs} from './txtEditFixtures';

function onArch(text: string): Txt {
  const txt = new Txt({
    fill: 'white',
    fontSize: 20,
    textPath: archProfile(),
    textAlign: 'center',
    text,
  });
  add(txt);
  return txt;
}

/** The x and opacity of each visible `char` glyph of `txt`. */
function glyphsOf(txt: Txt, char: string) {
  return glyphs(txt)
    .filter(glyph => glyph.startsWith(`${char}@`))
    .map(glyph => {
      const [, x, y, alpha] = glyph.split(/[@,:]/);
      return {x: Number(x), y: Number(y), alpha: Number(alpha)};
    });
}

describe('Txt edits on a path', () => {
  mockScene2D();
  mockTextContext((text, state) => glyphWidth(text, state.font));

  it(
    'fades removed text where its own layout draws it on the arc',
    generatorTest(function* () {
      const txt = onArch('hello big world');
      const [rest] = glyphsOf(txt, 'h');
      yield txt.text.remove([0, 6], 1, FadeTransitions);
      yield* waitFor(timeAt(0.1));
      const [fading] = glyphsOf(txt, 'h');
      expect(fading.alpha).toBeGreaterThan(0);
      expect(fading.alpha).toBeLessThan(1);
      expect(fading.x).toBeCloseTo(rest.x, 3);
      expect(fading.y).toBeCloseTo(rest.y, 3);
    }),
  );

  it(
    'glides a kept word along the arc between the two layouts, then rests',
    generatorTest(function* () {
      const txt = onArch('big world');
      const [from] = glyphsOf(txt, 'w');
      yield txt.text.insert(0, 'hello ', 1, FadeTransitions);
      yield* waitFor(timeAt(0.5));
      const [during] = glyphsOf(txt, 'w');
      const to = glyphsOf(onArch('hello big world'), 'w')[0];
      expect(during.x).toBeGreaterThan(Math.min(from.x, to.x) + 0.5);
      expect(during.x).toBeLessThan(Math.max(from.x, to.x) - 0.5);
      yield* waitFor(2);
      expect(glyphs(txt)).toEqual(glyphs(onArch('hello big world')));
    }),
  );

  /** The `q` of `txt` frame by frame through a one-second edit to `target`. */
  function* trackQ(txt: Txt, target: string) {
    yield txt.text.edit(1)(Object.assign([target], {raw: [target]}));
    const frames: ReturnType<typeof glyphsOf>[] = [];
    while (txt.text.context.edits.inFlight().length > 0) {
      frames.push(glyphsOf(txt, 'q'));
      yield;
    }
    return frames;
  }

  it(
    'fades a moved word that would pass staying text on the arc',
    generatorTest(function* () {
      const txt = onArch('The keeper, a quiet man');
      const [from] = glyphsOf(txt, 'q');
      const frames = yield* trackQ(txt, 'The quiet keeper, a man');
      const [to] = glyphsOf(txt, 'q');
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) {
        for (const {x} of frame) expect([from.x, to.x]).toContain(x);
      }
    }),
  );

  it(
    'glides a moved word over text that leaves or arrives on the arc',
    generatorTest(function* () {
      const txt = onArch('a quiet old man');
      const frames = yield* trackQ(txt, 'a new quiet man');
      expect(frames.every(frame => frame.length === 1)).toBe(true);
      expect(new Set(frames.map(([q]) => q.x)).size).toBeGreaterThan(2);
      expect(frames.every(([q]) => q.alpha === 1)).toBe(true);
    }),
  );

  it(
    'types an appended text into the places the whole text has on the arc',
    generatorTest(function* () {
      const target = 'hello big world';
      const txt = onArch('hello');
      yield txt.text(target, 1);
      yield* waitFor(timeAt(0.6));
      const shown = glyphs(txt);
      expect(txt.text.context.edits.inFlight().length).toBeGreaterThan(0);
      expect(shown.length).toBeGreaterThan('hello'.length);
      expect(shown.length).toBeLessThan('hellobigworld'.length);
      expect(glyphs(onArch(target))).toEqual(expect.arrayContaining(shown));
    }),
  );

  it(
    'types a replacement along the arc',
    generatorTest(function* () {
      const txt = onArch('hello big world');
      yield txt.text('hello small world', 1);
      yield* waitFor(timeAt(0.6));
      const drawn = glyphs(txt);
      expect(txt.text.context.edits.inFlight().length).toBeGreaterThan(0);
      expect(drawn.length).toBeGreaterThan(0);
      for (const glyph of drawn) {
        expect(Number(glyph.split(/[@,:]/)[2])).toBeLessThan(-100);
      }
    }),
  );

  it.each<PathSplit>(['grapheme', 'word'])(
    'clips a wiped glyph or word split by %s to what the wipe leaves',
    split =>
      generatorTest(function* () {
        const txt = new Txt({
          fill: 'white',
          textPath: 'M -250 0 L 250 0',
          pathSplit: split,
          text: 'wide am',
        });
        add(txt);
        yield txt.text.remove([0, 4], 1, WipeTransitions);
        const cut = [];
        while (txt.text.context.edits.inFlight().length > 0) {
          const {calls, context} = recordingTextContext();
          txt.render(context);
          cut.push(...calls.filter(call => call.clip));
          yield;
        }
        expect(cut.length).toBeGreaterThan(0);
        for (const call of cut) {
          expect(call.clip?.[0]).toBeGreaterThan(call.penX);
        }
      })(),
  );
});
