import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Region,
  crop,
  diffRatio,
  inkBox,
  readPng,
  strayInk,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'latex-stretchy';
const HALFWAY = 30;
const MAX_STRAY = 10;
const MAX_DIFF = 0.001;
const EDIT_WIDTH = 300;

function region(x: number, y: number, width: number, height: number): Region {
  return {x: 960 + x - width / 2, y: 540 + y - height / 2, width, height};
}

function contains(outer: Region, inner: Region) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function union(a: Region, b: Region): Region {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

describe('latex-stretchy', () => {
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

  describe.each([
    ['tall braces', -840, -600, -200, 200, 640],
    ['a long arrow', -480, 480, 380, 900, 200],
  ])('%s', (_, x, referenceX, y, width, height) => {
    test('draw what the browser draws for the same SVG', () => {
      const latex = crop(last, region(x, y, width, height));
      const browser = crop(last, region(referenceX, y, width, height));
      expect(strayInk(latex, browser)).toBeLessThan(MAX_STRAY);
      expect(strayInk(browser, latex)).toBeLessThan(MAX_STRAY);
    });
  });

  describe.each([
    ['a delimiter that grows', -200, 160],
    ['a delimiter that becomes an assembly', 60, 396],
  ])('a tex tween with %s', (_, y, height) => {
    const animated = () => region(0, y, EDIT_WIDTH, height);

    test('stays within its start and end mid-tween', () => {
      const start = inkBox(crop(first, animated()));
      const middle = inkBox(crop(halfway, animated()));
      const end = inkBox(crop(last, animated()));
      expect(start && middle && end).toBeTruthy();
      if (start && middle && end) {
        expect(contains(union(start, end), middle)).toBe(true);
      }
    });

    test('ends on the target formula', () => {
      expect(
        diffRatio(
          crop(last, animated()),
          crop(last, region(480, y, EDIT_WIDTH, height)),
        ),
      ).toBeLessThan(MAX_DIFF);
    });
  });
});
