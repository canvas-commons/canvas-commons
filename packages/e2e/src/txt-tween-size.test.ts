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

const SCENE = 'txt-tween-size';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const HALFWAY = 30;
const CELL = {width: 880, height: 200};

function region(x: number, y: number): Region {
  return {
    x: 960 + x - CELL.width / 2,
    y: 540 + y - CELL.height / 2,
    ...CELL,
  };
}

describe(SCENE, () => {
  let page: Page;
  let halfway: PNG;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    halfway = readPng(await renderFrame(page, SCENE, HALFWAY, 1));
    last = readPng(await renderFrame(page, SCENE, -1, 1));
  });

  afterAll(async () => {
    await page?.close();
  });

  const atRest = (y: number) =>
    diffRatio(crop(last, region(-480, y)), crop(last, region(480, y)));

  describe('a bare Txt restored over a changed text', () => {
    const y = -300;

    test('control: the target is drawn', () => {
      expect(
        countForeground(crop(last, region(480, y)), WHITE),
      ).toBeGreaterThan(1000);
    });

    test('matches its control mid-tween', () => {
      expect(
        diffRatio(
          crop(halfway, region(-480, y)),
          crop(halfway, region(480, y)),
        ),
      ).toBeLessThan(MAX_DIFF);
    });

    test('matches its control at rest', () => {
      expect(atRest(y)).toBeLessThan(MAX_DIFF);
    });
  });

  test.each([
    ['a width tween started before a text tween', 0],
    ['a width tween started after a text tween', 300],
  ])('%s ends at the width it tweens to', (_, y) => {
    expect(atRest(y)).toBeLessThan(MAX_DIFF);
  });
});
