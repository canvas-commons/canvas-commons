import {
  Random,
  ThreadGenerator,
  all,
  cancel,
  clamp,
  easeInOutCubic,
  textLerp,
  usePlayback,
  useThread,
  waitFor,
} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {TypedTransitions} from '../../content';
import {TextAlign, TextExclusion, VerticalAlign} from '../../partials';
import {Txt, TxtProps} from '../Txt';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {recordingTextContext} from './recordingTextContext';
import {add} from './sceneFixtures';
import {
  Source,
  Whole,
  expectContinuous,
  glyphWidth,
  glyphs,
  restOf,
} from './txtEditFixtures';

type Features = {
  textAlign: TextAlign;
  verticalAlign: VerticalAlign;
  textDirection: 'ltr' | 'rtl';
  wrap: 'greedy' | 'knuth-plass' | 'anywhere';
  padding: number;
  autoSize: boolean;
  letterSpacing: number;
  span: boolean;
  exclusion: boolean;
};

const Axes: {[K in keyof Features]: readonly Features[K][]} = {
  textAlign: ['left', 'center', 'right', 'justify'],
  verticalAlign: ['top', 'middle', 'bottom'],
  textDirection: ['ltr', 'rtl'],
  wrap: ['greedy', 'knuth-plass', 'anywhere'],
  padding: [0, 12],
  autoSize: [false, true],
  letterSpacing: [0, 2],
  span: [false, true],
  exclusion: [false, true],
};

const Badge: TextExclusion = {
  kind: 'rect',
  x: 60,
  y: -40,
  width: 50,
  height: 30,
};

/** Feature combinations drawn from a fixed seed, so a failure names a row that reruns. */
function combinations(count: number): Features[] {
  const random = new Random(7);
  const pick = <T,>(values: readonly T[]) =>
    values[random.nextInt(0, values.length)];
  return Array.from({length: count}, () => ({
    textAlign: pick(Axes.textAlign),
    verticalAlign: pick(Axes.verticalAlign),
    textDirection: pick(Axes.textDirection),
    wrap: pick(Axes.wrap),
    padding: pick(Axes.padding),
    autoSize: pick(Axes.autoSize),
    letterSpacing: pick(Axes.letterSpacing),
    span: pick(Axes.span),
    exclusion: pick(Axes.exclusion),
  }));
}

function builder(features: Features): () => Txt {
  const props: TxtProps = {
    width: 220,
    height: 180,
    textWrap: true,
    fill: 'white',
    textAlign: features.textAlign,
    verticalAlign: features.verticalAlign,
    textDirection: features.textDirection,
    wrapMode: features.wrap === 'knuth-plass' ? 'knuth-plass' : 'greedy',
    overflowWrap: features.wrap === 'anywhere' ? 'anywhere' : 'normal',
    padding: features.padding,
    letterSpacing: features.letterSpacing,
    exclusions: features.exclusion ? [Badge] : [],
    ...(features.autoSize
      ? {autoSize: true, fontFamily: 'Fit', fontSize: 40}
      : {}),
  };
  const [head, tail] = [Source.slice(0, 10), Source.slice(15)];
  return () =>
    new Txt({
      ...props,
      children: features.span
        ? [head, new Txt({fill: 'red', text: 'brown'}), tail]
        : Source,
    });
}

type Edit = {
  name: string;
  run: (txt: Txt) => ThreadGenerator;
  /**
   * How the look draws the edit: line by line, typed into the text typed so
   * far, as the target with each unit revealed, or rewrapped at the drawn box.
   */
  look: 'lines' | 'typed' | 'reveal' | 'reflow';
  /** The texts a look that types may draw `t` seconds into the edit. */
  typed?: (t: number) => string[];
  /** The width the edit tweens the node to beside its text. */
  width?: number;
};

const Appended = ' And the owl.';
const Longer = Source.replace('over', 'over the old stone wall and');

const Edits: Edit[] = [
  {name: 'insert', run: txt => txt.text.insert(20, ' big', 1), look: 'lines'},
  {
    name: 'insert in a width tween',
    run: txt => all(txt.text.insert(20, ' big', 1), txt.width(160, 1)),
    look: 'lines',
    width: 160,
  },
  {
    name: 'remove in a width tween',
    run: txt => all(txt.text.remove([4, 10], 1), txt.width(300, 1)),
    look: 'lines',
    width: 300,
  },
  {
    name: 'width tween',
    run: txt => txt.width(150, 1),
    look: 'reflow',
    width: 150,
  },
  {
    name: 'replace',
    run: txt => txt.text.replace([4, 9], 'slow', 1),
    look: 'lines',
  },
  {
    name: 'whole',
    run: txt => txt.text(Whole, 1),
    look: 'typed',
    typed: t =>
      around(t).map(time => textLerp(Source, Whole, easeInOutCubic(time))),
  },
  {
    name: 'whole into a longer text',
    run: txt => txt.text(Longer, 1),
    look: 'typed',
  },
  typedInsert('typed insert', 'extraordinarily '),
  typedInsert(
    'typed word that breaks inside itself',
    'Pneumono­ultra­microscopic­silico­volcanoconiosis ',
  ),
  {
    name: 'append',
    run: txt => txt.text.append(Appended, 1),
    look: 'reveal',
    typed: () => [...Appended].map((_, i) => Source + Appended.slice(0, i)),
  },
];

/** Type `text` into the source before its third word, a character at a time. */
function typedInsert(name: string, text: string): Edit {
  const characters = [...text];
  return {
    name,
    run: txt => txt.text.insert(10, text, 1, TypedTransitions),
    look: 'typed',
    typed: t =>
      around(t).map(
        time =>
          Source.slice(0, 10) +
          characters.slice(0, Math.floor(characters.length * time)).join('') +
          Source.slice(10),
      ),
  };
}

/**
 * Times from two frames before `t` to `t`: a thread runs before the threads
 * it spawns in a frame, so it can see the edit a frame behind.
 */
function around(t: number): number[] {
  const frame = usePlayback().framesToSeconds(1);
  return Array.from({length: 21}, (_, i) =>
    clamp(0, 1, t - (2 * frame * i) / 20),
  );
}

/** A painted run, from its pen to the end of its ink, and its font size. */
type Run = {
  text: string;
  left: number;
  right: number;
  y: number;
  size: number;
};

/** The runs a node paints with any opacity, in paint order. */
function runs(node: Txt): Run[] {
  const {calls, context} = recordingTextContext();
  node.render(context);
  return calls
    .filter(call => call.kind === 'fill' && call.globalAlpha > 0)
    .map(call => {
      const inked = call.text.trimEnd();
      const width =
        (glyphWidth(inked, call.font) + call.letterSpacing * inked.length) *
        call.scale;
      return {
        text: call.text,
        left: call.penX,
        right: call.penX + width,
        y: call.penY,
        size: Number(/([\d.]+)px/.exec(call.font)?.[1] ?? 0) * call.scale,
      };
    });
}

/** The text of each painted line, top to bottom, in paint order. */
function lines(node: Txt): string[] {
  const rows = new Map<string, string>();
  for (const run of runs(node)) {
    const y = run.y.toFixed(1);
    rows.set(y, (rows.get(y) ?? '') + run.text);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, text]) => text);
}

function commonPrefix(a: string, b: string): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length++;
  return length;
}

/** How far the painted runs of a node reach from its center. */
function reach(txt: Txt): {x: number; y: number} {
  const inked = runs(txt).filter(run => run.text.trim() !== '');
  return {
    x: Math.max(0, ...inked.map(run => Math.max(-run.left, run.right))),
    y: Math.max(0, ...inked.map(run => Math.abs(run.y))),
  };
}

/** No painted run leaves the box of the node, or overflows further than the source or target at rest does. */
function expectInsideBox(txt: Txt, rests: readonly Txt[]) {
  const half = txt.size().scale(0.5);
  const shown = reach(txt);
  const bounds = rests.map(reach);
  expect(shown.x).toBeLessThanOrEqual(
    Math.max(half.x, ...bounds.map(bound => bound.x)) + 0.5,
  );
  expect(shown.y).toBeLessThanOrEqual(
    Math.max(half.y, ...bounds.map(bound => bound.y)) + 0.5,
  );
}

/** Each run is a piece of a line of the source or the target, and no two runs overlap. */
function expectLineStable(txt: Txt, rest: readonly string[]) {
  for (const run of runs(txt).filter(one => one.text.trim() !== '')) {
    expect(rest.some(line => line.includes(run.text.trimEnd()))).toBe(true);
  }
  expectApart(txt);
}

/** No two painted runs overlap. */
function expectApart(txt: Txt) {
  const painted = runs(txt).filter(run => run.text.trim() !== '');
  for (const [i, a] of painted.entries()) {
    for (const b of painted.slice(i + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const apart = Math.abs(a.y - b.y) >= Math.min(a.size, b.size) / 2;
      expect({a: a.text, b: b.text, overlaps: across > 0.5 && !apart}).toEqual({
        a: a.text,
        b: b.text,
        overlaps: false,
      });
    }
  }
}

/** `text` without white space and hyphens, which a line end may or may not paint. */
function ink(text: string): string {
  return text.replace(/[\s­-]/g, '');
}

/** Where each painted line of `text` ends in it, with the space it breaks at. */
function lineEnds(text: string, painted: readonly string[]): number[] {
  let end = 0;
  return painted.map(line => {
    for (let left = ink(line).length; left > 0 && end < text.length; end++) {
      if (ink(text[end]) !== '') left--;
    }
    while (end < text.length && ink(text[end]) === '') end++;
    return end;
  });
}

/**
 * The frame paints one of `texts`, the text typed so far; once typing starts,
 * each target line typed to its end breaks where the target does at the size
 * the frame draws.
 */
function expectTyped(
  txt: Txt,
  texts: readonly string[],
  source: string,
  target: string,
  linesAt: (size: number) => readonly string[],
) {
  const shown = lines(txt);
  const drawn = ink(shown.join(''));
  const [text] = texts
    .filter(one => ink(one) === drawn)
    .sort((a, b) => commonPrefix(a, target) - commonPrefix(b, target));
  expect(text === undefined ? drawn : null).toBeNull();
  if (text === undefined || text === source) return;
  const targetLines = linesAt(runs(txt)[0]?.size ?? 0);
  const prefix = commonPrefix(text, target);
  const ends = lineEnds(target, targetLines);
  for (let i = 0; i < targetLines.length - 1 && ends[i] <= prefix; i++) {
    expect(ink(shown[i])).toBe(ink(targetLines[i]));
  }
}

const Rows = combinations(14);

function rowName(features: Features): string {
  return Object.entries(features)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');
}

describe('Txt edit invariants', () => {
  mockScene2D();
  mockTextContext((text, state) => glyphWidth(text, state.font));

  describe.each(Rows.map(features => [rowName(features), features] as const))(
    '%s',
    (_name, features) => {
      const build = builder(features);

      const drawsToRest = ({run, look, typed, width}: Edit) =>
        generatorTest(function* () {
          const txt = build();
          add(txt);
          const before = glyphs(txt);
          const sourceLines = lines(txt);
          const source = restOf(txt, build);
          const sourceText = txt.text();
          yield run(txt);
          expect(glyphs(txt)).toEqual(before);
          const target = txt.text();
          const rest = restOf(txt, build, width);
          const targetLines = lines(rest);
          const linesAt = (size: number) => {
            if (!features.autoSize) return targetLines;
            const fixed = restOf(txt, () => build().autoSize(false), width);
            fixed.fontSize(size);
            fixed.letterSpacing((features.letterSpacing * size) / 40);
            const at = lines(fixed);
            fixed.remove();
            return at;
          };
          const start = useThread().time();
          const elapsed = () => useThread().time() - start;
          while (
            txt.text.context.edits.inFlight().length > 0 ||
            elapsed() < 1
          ) {
            // A box that fits its text holds every frame. Elsewhere the text
            // typed so far can take more lines than either end.
            if (features.autoSize) expectInsideBox(txt, []);
            else if (look !== 'typed') expectInsideBox(txt, [source, rest]);
            if (typed) {
              expectTyped(txt, typed(elapsed()), sourceText, target, linesAt);
            } else if (look === 'reflow') {
              expectApart(txt);
            } else if (look === 'lines') {
              expectLineStable(txt, [...sourceLines, ...targetLines]);
            }
            yield* waitFor(0.05);
          }
          expect(glyphs(txt)).toEqual(glyphs(rest));
        })();

      it.each(Edits)(
        'draws $name from the frame before it to the target at rest',
        drawsToRest,
      );

      it.each([0.2, 0.6])(
        'draws the target at rest when an edit is cancelled or cloned at %s',
        progress =>
          generatorTest(function* () {
            for (const {run} of Edits.filter(edit => !edit.width)) {
              const txt = build();
              add(txt);
              const task = yield run(txt);
              yield* waitFor(progress);
              const rest = glyphs(restOf(txt, build));
              const copy = txt.clone();
              add(copy);
              expect(glyphs(copy)).toEqual(rest);
              cancel(task);
              yield;
              expect(glyphs(txt)).toEqual(rest);
              txt.remove();
              copy.remove();
            }
          })(),
      );

      it.each(Edits)('continues a second edit started during $name', ({run}) =>
        expectContinuous(run, txt => txt.text.insert(0, 'Look! ', 1), build)(),
      );
    },
  );
});
