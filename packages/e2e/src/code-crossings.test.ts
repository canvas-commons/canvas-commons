import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Pixel,
  Region,
  countForeground,
  crop,
  diffRatio,
  inkBox,
  pixelAt,
  readPng,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'code-crossings';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const EARLY = 15;
const QUARTER = 27;
const MIDDLE = 42;
const KEPT_INK = 0.6;
/** Frames 44 to 52: an append that starts 12 frames after its host removes the copy ends at frame 48. */
const APPEND_END = [44, 45, 46, 47, 48, 49, 50, 51, 52];
const GLYPH = 17;

const Area = {
  removedLine: {x: 50, y: 60, width: 300, height: 40},
  takenOver: {x: 550, y: 15, width: 300, height: 50},
  boxed: {x: 50, y: 170, width: 600, height: 130},
  numbered: {x: 40, y: 350, width: 620, height: 220},
  trailingNumber: {x: 55, y: 515, width: 50, height: 45},
  rewrite: {x: 50, y: 590, width: 860, height: 250},
  perEdit: {x: 50, y: 860, width: 860, height: 50},
  words: {x: 50, y: 940, width: 860, height: 50},
  twice: {x: 50, y: 1010, width: 400, height: 50},
  leaving: {x: 665, y: 370, width: 250, height: 50},
};

/** The top of the red ink in `region`, or -1 when there is none. */
function redTop(image: PNG, region: Region): number {
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const {r, g, b} = pixelAt(image, x, y);
      if (r > 200 && g < 80 && b < 80) return y;
    }
  }
  return -1;
}

describe(SCENE, () => {
  let page: Page;
  const frames = new Map<number, PNG>();
  const frame = (index: number) => {
    const image = frames.get(index);
    if (!image) throw new Error(`Frame ${index} was not rendered.`);
    return image;
  };
  const ink = (index: number, region: Region) =>
    countForeground(crop(frame(index), region), WHITE);
  const matchesControl = (index: number, region: Region) =>
    diffRatio(
      crop(frame(index), region),
      crop(frame(index), {...region, x: region.x + CONTROL_SHIFT}),
    );

  beforeAll(async () => {
    page = await openScene(SCENE);
    const indices = new Set([0, EARLY, QUARTER, MIDDLE, -1, ...APPEND_END]);
    for (const index of indices) {
      frames.set(index, readPng(await renderFrame(page, SCENE, index, 1)));
    }
  });

  afterAll(async () => {
    await page?.close();
  });

  test('fades removed code with a selection tween beside the edit', () => {
    expect(ink(EARLY, Area.removedLine)).toBeGreaterThan(
      ink(0, Area.removedLine) * KEPT_INK,
    );
  });

  test('ends a reactive tween at the newer whole-code tween', () => {
    expect(ink(-1, Area.takenOver)).toBeGreaterThan(0);
    expect(matchesControl(-1, Area.takenOver)).toBeLessThan(MAX_DIFF);
  });

  test('reads a selection box where the code is drawn during an edit', () => {
    const first = redTop(frame(EARLY), Area.boxed);
    const middle = redTop(frame(MIDDLE), Area.boxed);
    const last = redTop(frame(-1), Area.boxed);
    expect(first).toBeGreaterThan(0);
    expect(middle).toBeGreaterThan(first);
    expect(last).toBeGreaterThan(middle);
    expect(matchesControl(-1, Area.boxed)).toBeLessThan(MAX_DIFF);
  });

  test('numbers the lines of a reactive tag and the trailing line', () => {
    expect(matchesControl(-1, Area.numbered)).toBeLessThan(MAX_DIFF);
    expect(ink(-1, Area.trailingNumber)).toBeGreaterThan(0);
  });

  test('moves no name that a rewritten body reuses', () => {
    for (const index of [QUARTER, MIDDLE]) {
      expect(matchesControl(index, Area.rewrite)).toBeLessThan(MAX_DIFF);
    }
  });

  test('takes a differ for one edit', () => {
    for (const index of [QUARTER, MIDDLE, -1]) {
      expect(matchesControl(index, Area.perEdit)).toBeLessThan(MAX_DIFF);
    }
  });

  test('draws removed text at each place a shared signal is embedded', () => {
    for (const index of [QUARTER, MIDDLE]) {
      expect(matchesControl(index, Area.twice)).toBeLessThan(MAX_DIFF);
    }
  });

  test('runs an append of a shared signal on a copy its host removes', () => {
    const right = (index: number) => {
      const box = inkBox(crop(frame(index), Area.leaving));
      return box ? box.x + box.width : -1;
    };
    expect(right(APPEND_END[0])).toBeGreaterThan(right(0) + GLYPH);
    APPEND_END.slice(1).forEach((index, i) => {
      expect(Math.abs(right(index) - right(APPEND_END[i]))).toBeLessThan(GLYPH);
    });
  });

  test('fades a Txt word that its differ does not move', () => {
    for (const index of [QUARTER, MIDDLE]) {
      expect(matchesControl(index, Area.words)).toBeLessThan(MAX_DIFF);
    }
  });
});
