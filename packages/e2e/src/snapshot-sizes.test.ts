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

const SCENE = 'snapshot-sizes';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const HALFWAY = 30;
const CELL = {width: 880, height: 110};

function region(x: number, y: number): Region {
  return {
    x: 960 + x - CELL.width / 2,
    y: 540 + y - CELL.height / 2,
    ...CELL,
  };
}

describe('snapshot-sizes', () => {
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

  describe.each([
    ['a Latex snapshot whose tex grows', -450],
    ['a Txt snapshot whose text grows', -330],
    ['a snapshot of a padded layout whose text grows', -210],
    ['a grown child snapshot out of its row', -90],
    ['a content-sized child in a row restored over a second', 30],
    ['a percent child in a row restored over a second', 150],
    ['a percent width restored over a second', 390],
  ])('%s', (_, y) => {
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
      expect(
        diffRatio(crop(last, region(-480, y)), crop(last, region(480, y))),
      ).toBeLessThan(MAX_DIFF);
    });
  });
});
