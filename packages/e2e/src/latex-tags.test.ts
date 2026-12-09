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

const SCENE = 'latex-tags';
const HALFWAY = 30;
const MAX_STRAY = 10;
const MAX_DIFF = 0.001;
const WIDTH = 500;
const HEIGHT = 140;
const EQUATION_WIDTH = 200;

function region(x: number, y: number, width = WIDTH, height = HEIGHT): Region {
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

describe('latex-tags', () => {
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

  test.each([
    ['a tag', -400],
    ['a starred tag', -250],
    ['two tagged lines with a reference', -60],
  ])('%s draws what the browser draws for the same SVG', (_, y) => {
    const latex = crop(last, region(-480, y));
    const browser = crop(last, region(480, y));
    expect(strayInk(latex, browser)).toBeLessThan(MAX_STRAY);
    expect(strayInk(browser, latex)).toBeLessThan(MAX_STRAY);
  });

  test('a tag leaves the equation centered where it draws without one', () => {
    const tagged = inkBox(crop(last, region(-480, -400, EQUATION_WIDTH)));
    const untagged = inkBox(crop(last, region(-480, 100, EQUATION_WIDTH)));
    expect(tagged && untagged).toBeTruthy();
    if (tagged && untagged) {
      expect(Math.abs(tagged.x - untagged.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(tagged.width - untagged.width)).toBeLessThanOrEqual(1);
    }
  });

  describe.each([
    ['adds a tag', 250],
    ['changes a tag', 400],
  ])('a tex tween that %s', (_, y) => {
    test('stays within its start and end mid-tween', () => {
      const start = inkBox(crop(first, region(0, y)));
      const middle = inkBox(crop(halfway, region(0, y)));
      const end = inkBox(crop(last, region(0, y)));
      expect(start && middle && end).toBeTruthy();
      if (start && middle && end) {
        expect(contains(union(start, end), middle)).toBe(true);
      }
    });

    test('ends on the target formula', () => {
      expect(
        diffRatio(crop(last, region(0, y)), crop(last, region(480, y))),
      ).toBeLessThan(MAX_DIFF);
    });
  });
});
