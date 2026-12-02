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
const DARK = 191;

function region(x: number, y: number, size = SIZE): Region {
  return {
    x: 960 + x - size / 2,
    y: 540 + y - size / 2,
    width: size,
    height: size,
  };
}

function matchesBrowser(image: PNG, y: number, x = 480) {
  const svg = crop(image, region(-x, y));
  const browser = crop(image, region(x, y));
  expect(strayInk(svg, browser)).toBeLessThan(MAX_STRAY);
  expect(strayInk(browser, svg)).toBeLessThan(MAX_STRAY);
}

describe('svg-nested', () => {
  let page: Page;
  let first: PNG;
  let halfway: PNG;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    first = readPng(await renderFrame(page, SCENE, 0, 1));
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

  test('percentages resolve against the parent viewport', () => {
    matchesBrowser(last, -360, 160);
  });

  test('a zero-width viewport draws nothing', () => {
    expect(countForeground(crop(last, region(-800, -360)), WHITE)).toBe(0);
    matchesBrowser(last, -360, 800);
  });

  test('a viewBox keeps its aspect ratio as preserveAspectRatio says', () => {
    matchesBrowser(last, 0, 160);
  });

  describe.each([
    ['out of', 160, 360],
    ['into', 800, 0],
  ])('a tween that moves a shape %s a nested viewport', (_, x, y) => {
    test('keeps the shape whole mid-tween', () => {
      const ink = (image: PNG) =>
        countForeground(crop(image, region(-x, y)), WHITE, DARK);
      const start = ink(first);
      const end = ink(last);
      expect(Math.min(start, end)).toBeGreaterThan(0);
      expect(ink(halfway)).toBeGreaterThanOrEqual(Math.min(start, end));
      expect(ink(halfway)).toBeLessThanOrEqual(Math.max(start, end));
    });

    test('ends on what the browser draws', () => {
      matchesBrowser(last, y, x);
    });
  });
});
