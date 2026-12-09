import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Pixel,
  Region,
  countForeground,
  crop,
  diffRatio,
  inkBox,
  readPng,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'txt-crossings';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const FPS = 60;
const AFTER_BUILD = 1.25 * FPS;
/** Frames into the word edits, which start at frame 12 and last 60 frames. */
const QUARTER = 27;
const MIDDLE = 42;
/** Halfway through the `in` phase of the append, after kept text has moved. */
const ARRIVING = 62;
const KEPT_INK = 0.75;
const HALF_INK = 0.5;

const Area = {
  leaving: {x: 50, y: 190, width: 400, height: 70},
  built: {x: 50, y: 390, width: 600, height: 70},
  reordered: {x: 50, y: 540, width: 860, height: 50},
  crossing: {x: 50, y: 645, width: 860, height: 50},
  appended: {x: 160, y: 745, width: 760, height: 50},
};

describe(SCENE, () => {
  let page: Page;
  const frames = new Map<number, PNG>();
  const frame = (index: number) => {
    const image = frames.get(index);
    if (!image) throw new Error(`Frame ${index} was not rendered.`);
    return image;
  };
  const ink = (index: number, region: Region) =>
    countForeground(crop(frame(index), region), WHITE);
  const matchesControl = (index: number, region: Region) =>
    diffRatio(
      crop(frame(index), region),
      crop(frame(index), {...region, x: region.x + CONTROL_SHIFT}),
    );

  beforeAll(async () => {
    page = await openScene(SCENE);
    for (const index of [0, QUARTER, MIDDLE, ARRIVING, AFTER_BUILD, -1]) {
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

  test('fades a word that its differ does not move', () => {
    for (const index of [QUARTER, MIDDLE]) {
      expect(matchesControl(index, Area.reordered)).toBeLessThan(MAX_DIFF);
    }
  });

  test('fades a moved word that would cross kept words', () => {
    expect(ink(MIDDLE, Area.crossing)).toBeGreaterThan(
      ink(0, Area.crossing) * HALF_INK,
    );
    expect(ink(MIDDLE, Area.crossing)).toBeLessThan(
      ink(0, Area.crossing) * KEPT_INK,
    );
    expect(matchesControl(-1, Area.crossing)).toBeLessThan(MAX_DIFF);
  });

  test('fades each new word in by where it lands', () => {
    const start = inkBox(crop(frame(0), Area.appended));
    const end = inkBox(crop(frame(-1), Area.appended));
    if (!start || !end) throw new Error('The words draw no ink.');
    const from = Area.appended.x + start.x + start.width;
    const to = Area.appended.x + end.x + end.width;
    const quarter = Math.floor((to - from) / 4);
    const inkIn = (x: number) =>
      inkBox(
        crop(frame(ARRIVING), {
          x,
          y: Area.appended.y,
          width: quarter,
          height: 50,
        }),
      );
    expect(inkIn(from)).not.toBeNull();
    expect(inkIn(to - quarter)).toBeNull();
  });
});
