import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {Region, crop, diffRatio, inkBox, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'latex-crossings';
const HALFWAY = 30;
const MAX_DIFF = 0.001;
const WIDTH = 400;
const HEIGHT = 200;

function region(x: number, y: number): Region {
  return {
    x: 960 + x - WIDTH / 2,
    y: 540 + y - HEIGHT / 2,
    width: WIDTH,
    height: HEIGHT,
  };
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

describe('latex-crossings', () => {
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
    ['a fontSize tween during a tex tween', -200],
    ['restore with a duration after a tex change', 200],
  ])('%s', (_, y) => {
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

  describe('a fragment edit during a whole-formula tween', () => {
    test('ends on the edited fragment', () => {
      expect(inkBox(crop(last, region(0, 400)))).toBeTruthy();
      expect(
        diffRatio(crop(last, region(0, 400)), crop(last, region(480, 400))),
      ).toBeLessThan(MAX_DIFF);
    });
  });
});
