import {toMatchImageSnapshot} from 'jest-image-snapshot';
import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {Pixel, countForeground, crop, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

expect.extend({toMatchImageSnapshot});

const SCENE = 'txt-card-wrap';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const RESIZED = -480;
const EDITED = 480;
const CARD_Y = -200;
const BAND = 220;

/** The width both cards are drawn with at `time`. */
function cardWidth(time: number): number {
  return time <= 1 ? 600 - 300 * time : 300 + 300 * (time - 1);
}

describe(SCENE, () => {
  let page: Page;
  let fps: number;

  beforeAll(async () => {
    page = await openScene(SCENE);
    fps = await page.evaluate(
      () => window.commons.meta.getFullRenderingSettings().fps,
    );
  });

  afterAll(async () => {
    await page?.close();
  });

  // The edited card is checked where no arriving word is sliding in.
  test.each([
    ['narrowing', 0.5, [RESIZED, EDITED]],
    ['editing', 0.75, [RESIZED]],
    ['narrow', 1, [RESIZED]],
    ['widening', 1.1, [RESIZED, EDITED]],
    ['edited', 1.5, [RESIZED, EDITED]],
  ])(
    'frame %s keeps the card text inside the card',
    async (label, time, cards) => {
      const buffer = await renderFrame(page, SCENE, Math.round(time * fps), 1);
      expect(buffer).toMatchImageSnapshot({
        customSnapshotIdentifier: `${SCENE}-${label}`,
      });
      const image = readPng(buffer);
      for (const x of cards) {
        const right = 960 + x + cardWidth(time) / 2 + 2;
        const outside = crop(image, {
          x: right,
          y: 540 + CARD_Y - BAND,
          width: 960 + x + 320 - right,
          height: BAND * 2,
        });
        expect(countForeground(outside, WHITE)).toBe(0);
      }
    },
  );
});
