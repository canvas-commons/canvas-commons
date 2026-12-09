import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {Region, crop, diffRatio, inkBox, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'svg-morph-edits';
const MORPH_END = 60;
const AFTER_CANCEL = 31;
const MAX_DIFF = 0.001;
const MAX_STEP = 3;

function region(x: number, y: number): Region {
  return {x: 960 + x - 150, y: 540 + y - 135, width: 300, height: 270};
}

describe('svg-morph-edits', () => {
  let page: Page;
  let afterCancel: PNG;
  let earlier: PNG;
  let beforeEnd: PNG;
  let afterEnd: PNG;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    afterCancel = readPng(await renderFrame(page, SCENE, AFTER_CANCEL, 1));
    earlier = readPng(await renderFrame(page, SCENE, MORPH_END - 5, 1));
    beforeEnd = readPng(await renderFrame(page, SCENE, MORPH_END - 1, 1));
    afterEnd = readPng(await renderFrame(page, SCENE, MORPH_END + 1, 1));
    last = readPng(await renderFrame(page, SCENE, -1, 1));
  });

  afterAll(async () => {
    await page?.close();
  });

  test.each([
    ['a morph retargeted mid-way', -480, -405],
    ['a clone made mid-morph', 0, -135],
    ['a morph beside a width tween', -480, 405],
  ])('%s ends on the target document', (_, x, y) => {
    expect(inkBox(crop(last, region(x, y)))).toBeTruthy();
    expect(
      diffRatio(crop(last, region(x, y)), crop(last, region(480, y))),
    ).toBeLessThan(MAX_DIFF);
  });

  test('a cancelled morph shows its target at once', () => {
    const target = (y: number) => crop(afterCancel, region(480, y));
    expect(
      diffRatio(crop(afterCancel, region(-480, 135)), target(135)),
    ).toBeLessThan(MAX_DIFF);
    expect(
      diffRatio(crop(afterCancel, region(-480, -135)), target(-135)),
    ).toBeGreaterThan(MAX_DIFF);
  });

  test('a morph beside a width tween follows the width as it ends', () => {
    const box = (png: PNG) => inkBox(crop(png, region(-480, 405)));
    const [first, before, after] = [
      box(earlier),
      box(beforeEnd),
      box(afterEnd),
    ];
    expect(first && before && after).toBeTruthy();
    if (first && before && after) {
      // `earlier` is twice as far from `beforeEnd` as `afterEnd` is.
      const jump = (key: 'height' | 'y') =>
        after[key] - before[key] - (before[key] - first[key]) / 2;
      expect(Math.abs(jump('height'))).toBeLessThan(MAX_STEP);
      expect(Math.abs(jump('y'))).toBeLessThan(MAX_STEP);
    }
  });
});
