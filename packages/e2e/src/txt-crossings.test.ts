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

const SCENE = 'txt-crossings';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const AFTER_BUILD = 40;

const Area = {
  leaving: {x: 50, y: 190, width: 400, height: 70},
  built: {x: 50, y: 390, width: 600, height: 70},
};

describe(SCENE, () => {
  let page: Page;
  const frames = new Map<number, PNG>();
  const frame = (index: number) => {
    const image = frames.get(index);
    if (!image) throw new Error(`Frame ${index} was not rendered.`);
    return image;
  };
  const matchesControl = (index: number, region: Region) =>
    diffRatio(
      crop(frame(index), region),
      crop(frame(index), {...region, x: region.x + CONTROL_SHIFT}),
    );

  beforeAll(async () => {
    page = await openScene(SCENE);
    for (const index of [AFTER_BUILD, -1]) {
      frames.set(index, readPng(await renderFrame(page, SCENE, index, 1)));
    }
  });

  afterAll(async () => {
    await page?.close();
  });

  test('reports a queued span edit in the span after a prefix edit', () => {
    const control = {...Area.leaving, x: Area.leaving.x + CONTROL_SHIFT};
    expect(countForeground(crop(frame(-1), control), WHITE)).toBeGreaterThan(0);
    expect(matchesControl(-1, Area.leaving)).toBeLessThan(MAX_DIFF);
  });

  test('leaves a whole-text tween running when an edit is only built', () => {
    expect(matchesControl(AFTER_BUILD, Area.built)).toBeLessThan(MAX_DIFF);
  });
});
