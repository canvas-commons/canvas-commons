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

const SCENE = 'latex-rebind';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CELL = {width: 560, height: 200};

function region(x: number, y: number): Region {
  return {
    x: 960 + x - CELL.width / 2,
    y: 540 + y - CELL.height / 2,
    ...CELL,
  };
}

describe('latex-rebind', () => {
  let page: Page;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    last = readPng(await renderFrame(page, SCENE, -1, 1));
  });

  afterAll(async () => {
    await page?.close();
  });

  describe.each([
    ['tex tween', -270],
    ['edit', 0],
    ['map', 270],
  ])('function bound to tex after a %s', (_, y) => {
    test('control: the target formula is drawn', () => {
      expect(
        countForeground(crop(last, region(480, y)), WHITE),
      ).toBeGreaterThan(1000);
    });

    test('follows its signal', () => {
      expect(
        diffRatio(crop(last, region(-480, y)), crop(last, region(480, y))),
      ).toBeLessThan(MAX_DIFF);
    });
  });
});
