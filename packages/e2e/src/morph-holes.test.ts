import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {Pixel, Region, countForeground, crop, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'morph-holes';
const HALFWAY = 30;
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
// A filled hole adds 20 % or more ink; the morph itself stays within 5 %.
const MAX_GROWTH = 1.05;

function row(y: number): Region {
  return {x: 960 - 200, y: 540 + y - 125, width: 400, height: 250};
}

describe('morph-holes', () => {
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
    ['a Latex glyph morph', -390],
    ['a Latex digit morph', -130],
    ['a Path data tween', 130],
    ['an SVG morph', 390],
  ])('%s keeps its holes open mid-tween', (_, y) => {
    const ink = (image: PNG) => countForeground(crop(image, row(y)), WHITE);
    const most = Math.max(ink(first), ink(last));
    expect(most).toBeGreaterThan(0);
    expect(ink(halfway)).toBeLessThan(most * MAX_GROWTH);
  });
});
