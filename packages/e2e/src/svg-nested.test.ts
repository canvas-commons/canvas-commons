import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Pixel,
  Region,
  countForeground,
  crop,
  readPng,
  strayInk,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'svg-nested';
const HALFWAY = 30;
const SIZE = 300;
const VIEWPORT = SIZE / 2;
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_STRAY = 10;

function region(x: number, y: number, size = SIZE): Region {
  return {
    x: 960 + x - size / 2,
    y: 540 + y - size / 2,
    width: size,
    height: size,
  };
}

function matchesBrowser(image: PNG, y: number) {
  const svg = crop(image, region(-480, y));
  const browser = crop(image, region(480, y));
  expect(strayInk(svg, browser)).toBeLessThan(MAX_STRAY);
  expect(strayInk(browser, svg)).toBeLessThan(MAX_STRAY);
}

describe('svg-nested', () => {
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

  describe('a tween that changes the shapes of a nested viewport', () => {
    test('keeps them inside the viewport mid-tween', () => {
      const all = countForeground(crop(halfway, region(-480, -360)), WHITE);
      const inside = countForeground(
        crop(halfway, region(-480, -360, VIEWPORT + 2)),
        WHITE,
      );
      expect(all).toBeGreaterThan(0);
      expect(inside).toBe(all);
    });

    test('ends on what the browser draws', () => {
      matchesBrowser(last, -360);
    });
  });

  test('getChildrenById finds a shape inside a nested viewport', () => {
    matchesBrowser(last, 0);
  });

  test('a nested viewport with visible overflow does not clip', () => {
    matchesBrowser(last, 360);
  });
});
