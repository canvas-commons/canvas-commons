import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Pixel,
  Region,
  countForeground,
  crop,
  diffRatio,
  readPng,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';
import {
  DrawnWord,
  WordFrame,
  lineCount,
  playWords,
  wordsIn,
} from './helpers/words';

const SCENE = 'txt-text-tween';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const PREVIEW_FPS = 30;
const RENDER_FPS = 60;
const TEST_RIGHT = 960;
const CARD = {x: 60, y: 20, width: 360, height: 230};
/** How far a word may sit from where it is drawn at rest, in pixels. */
const SLOT_TOLERANCE = 1;
/** The farthest a drawn word moves between two frames, in pixels. */
const MAX_STEP = 4;

const Band: Record<string, readonly [number, number]> = {
  card: [20, 250],
  pre: [250, 410],
  retarget: [760, 880],
  appended: [890, 950],
  lerped: [960, 1030],
};

const Area = {
  card: {x: 50, y: 10, width: 400, height: 240},
  pre: {x: 50, y: 250, width: 500, height: 160},
  cancelled: {x: 50, y: 410, width: 600, height: 60},
  clone: {x: 50, y: 545, width: 600, height: 60},
  reactive: {x: 50, y: 615, width: 600, height: 60},
  custom: {x: 50, y: 685, width: 600, height: 60},
  retarget: {x: 50, y: 755, width: 700, height: 130},
};

/** The words of `frame` in `band` on the test side. */
function testWords(
  frame: WordFrame,
  band: readonly [number, number],
  minAlpha?: number,
): DrawnWord[] {
  return wordsIn(frame, band, minAlpha).filter(word => word.x0 < TEST_RIGHT);
}

/** Each word's box in the frame it first shows, and in the last frame. */
function firstAndLast(
  frames: readonly WordFrame[],
  band: readonly [number, number],
) {
  const last = testWords(frames[frames.length - 1], band, 0.99);
  const first = new Map<string, DrawnWord>();
  for (const frame of frames) {
    for (const word of testWords(frame, band, 0.99)) {
      if (!first.has(word.text) && last.some(end => end.text === word.text)) {
        first.set(word.text, word);
      }
    }
  }
  return {first, last};
}

describe(SCENE, () => {
  let page: Page;
  let frames: WordFrame[];
  const images = new Map<number, PNG>();
  const image = (index: number) => {
    const found = images.get(index);
    if (!found) throw new Error(`Frame ${index} was not rendered.`);
    return found;
  };
  const rendered = (time: number) => Math.round(time * RENDER_FPS);
  const played = (time: number) => frames[Math.round(time * PREVIEW_FPS)];
  const matchesControl = (index: number, region: Region) =>
    diffRatio(
      crop(image(index), region),
      crop(image(index), {...region, x: region.x + CONTROL_SHIFT}),
    );

  beforeAll(async () => {
    page = await openScene(SCENE);
    for (const index of [rendered(0.5), -1]) {
      images.set(index, readPng(await renderFrame(page, SCENE, index, 1)));
    }
    frames = await playWords(page);
  });

  afterAll(async () => {
    await page?.close();
  });

  test.each([
    ['a Txt that wraps in a card', 'card'],
    ['a pre Txt', 'pre'],
    ['a cancelled tween', 'cancelled'],
    ['a clone made mid-tween', 'clone'],
    ['a tween to a reactive text that changes after it', 'reactive'],
    ['a tween retargeted mid-way', 'retarget'],
  ] as const)('%s ends at its target', (_, area) => {
    const control = {...Area[area], x: Area[area].x + CONTROL_SHIFT};
    expect(countForeground(crop(image(-1), control), WHITE)).toBeGreaterThan(0);
    expect(matchesControl(-1, Area[area])).toBeLessThan(MAX_DIFF);
  });

  test('types each word of a whole-text tween where it ends', () => {
    const {first, last} = firstAndLast(frames, Band.card);
    expect(first.size).toBe(last.length);
    for (const end of last) {
      const start = first.get(end.text);
      expect(Math.abs((start?.x0 ?? Infinity) - end.x0)).toBeLessThanOrEqual(
        SLOT_TOLERANCE,
      );
      expect(Math.abs((start?.y1 ?? Infinity) - end.y1)).toBeLessThanOrEqual(
        SLOT_TOLERANCE,
      );
    }
  });

  test('wraps a whole-text tween at its final lines and box', () => {
    const end = testWords(frames[frames.length - 1], Band.card);
    for (const frame of frames.slice(
      Math.round(0.05 * PREVIEW_FPS),
      PREVIEW_FPS,
    )) {
      const words = testWords(frame, Band.card, 0.01);
      expect(lineCount(words)).toBeLessThanOrEqual(lineCount(end));
      for (const word of words) {
        expect(word.x1).toBeLessThanOrEqual(CARD.x + CARD.width);
        expect(word.y1).toBeLessThanOrEqual(CARD.y + CARD.height);
      }
    }
    expect(
      matchesControl(rendered(0.5), {
        ...CARD,
        x: CARD.x + CARD.width - 2,
        width: 4,
      }),
    ).toBeLessThan(MAX_DIFF);
  });

  test('keeps the line breaks of a pre Txt mid-tween', () => {
    expect(
      lineCount(testWords(played(0.5), Band.pre, 0.01)),
    ).toBeGreaterThanOrEqual(2);
  });

  test.each([
    ['a card', Band.card],
    ['a pre Txt', Band.pre],
  ] as const)(
    'does not move the words of %s when the tween ends',
    (_, band) => {
      const before = testWords(played(1 - 1 / PREVIEW_FPS), band);
      const after = testWords(played(1 + 1 / PREVIEW_FPS), band);
      for (const word of before) {
        const same = after.find(other => other.text.startsWith(word.text));
        expect(
          same && Math.hypot(same.x0 - word.x0, same.y0 - word.y0),
        ).toBeLessThanOrEqual(1);
      }
    },
  );

  test('keeps a custom interpolation as a string tween', () => {
    expect(matchesControl(rendered(0.5), Area.custom)).toBeLessThan(MAX_DIFF);
  });

  test('continues a retargeted tween from what it draws', () => {
    const start = Math.round(0.4 * PREVIEW_FPS);
    for (let i = start; i < Math.round(0.7 * PREVIEW_FPS); i++) {
      const before = testWords(frames[i], Band.retarget, 0.01);
      for (const word of testWords(frames[i + 1], Band.retarget, 0.01)) {
        const same = before.filter(other => other.text === word.text);
        if (same.length !== 1) continue;
        expect(
          Math.hypot(same[0].x0 - word.x0, same[0].y0 - word.y0),
        ).toBeLessThanOrEqual(MAX_STEP);
      }
    }
  });

  test.each([
    ['an append', Band.appended],
    ['a textLerp tween on a node that fades', Band.lerped],
  ] as const)('types %s into the places the words end in', (_, band) => {
    const {first, last} = firstAndLast(frames, band);
    const typed = frames.some(frame =>
      testWords(frame, band).some(word =>
        last.some(
          end => end.text !== word.text && end.text.startsWith(word.text),
        ),
      ),
    );
    expect(typed).toBe(true);
    for (const end of last) {
      const start = first.get(end.text);
      expect(Math.abs((start?.x0 ?? Infinity) - end.x0)).toBeLessThanOrEqual(
        SLOT_TOLERANCE,
      );
    }
  });

  test('draws nothing of the test side past its half', () => {
    for (const frame of frames) {
      for (const word of frame.words) {
        if (word.x0 < TEST_RIGHT) {
          expect(word.x1).toBeLessThanOrEqual(TEST_RIGHT);
        }
      }
    }
  });
});
