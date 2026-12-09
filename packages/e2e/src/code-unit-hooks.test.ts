import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Region,
  crop,
  diffRatio,
  inkBox,
  pixelAt,
  readPng,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'code-unit-hooks';
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const SECOND_EDIT = 30;
const DURING_EDIT = [18, 30, 42];
const MIDDLE = 42;
/** Halfway through the `in` phase of the append, after kept text has moved. */
const ARRIVING = 62;

const Panel = {
  redaction: {x: 50, y: 10, width: 600, height: 180},
  numbers: {x: 40, y: 230, width: 620, height: 220},
  gutter: {x: 90, y: 230, width: 20, height: 220},
  stagger: {x: 50, y: 570, width: 300, height: 220},
  words: {x: 160, y: 845, width: 760, height: 50},
  nested: {x: 60, y: 920, width: 800, height: 160},
};

function control(region: Region): Region {
  return {...region, x: region.x + CONTROL_SHIFT};
}

/** The top of the red ink in `region`, or -1 when there is none. */
function redTop(image: PNG, region: Region): number {
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const {r, g, b} = pixelAt(image, x, y);
      if (r > 200 && g < 80 && b < 80) return y;
    }
  }
  return -1;
}

describe(SCENE, () => {
  let page: Page;
  const frames = new Map<number, PNG>();

  const matchesControl = (frame: number, region: Region) => {
    const image = frames.get(frame);
    if (!image) throw new Error(`Frame ${frame} was not rendered.`);
    return diffRatio(crop(image, region), crop(image, control(region)));
  };
  const frame = (index: number) => {
    const image = frames.get(index);
    if (!image) throw new Error(`Frame ${index} was not rendered.`);
    return image;
  };

  beforeAll(async () => {
    page = await openScene(SCENE);
    for (const index of [0, ...DURING_EDIT, ARRIVING, -1]) {
      frames.set(index, readPng(await renderFrame(page, SCENE, index, 1)));
    }
  });

  afterAll(async () => {
    await page?.close();
  });

  test('keeps a moving line redacted at every frame', () => {
    for (const index of DURING_EDIT) {
      expect(matchesControl(index, Panel.redaction)).toBeLessThan(MAX_DIFF);
    }
    expect(matchesControl(-1, Panel.redaction)).toBeLessThan(MAX_DIFF);
  });

  test('numbers every line, the empty one too, and marks the same line', () => {
    expect(matchesControl(-1, Panel.numbers)).toBeLessThan(MAX_DIFF);
  });

  test('moves the gutter mark with its line', () => {
    const first = redTop(frame(0), Panel.gutter);
    const middle = redTop(frame(MIDDLE), Panel.gutter);
    const last = redTop(frame(-1), Panel.gutter);
    expect(first).toBeGreaterThan(0);
    expect(middle).toBeGreaterThan(first);
    expect(last).toBeGreaterThan(middle);
  });

  test('starts a second staggered edit where the code is drawn', () => {
    expect(matchesControl(SECOND_EDIT, Panel.stagger)).toBeLessThan(MAX_DIFF);
  });

  test('fades each new word in by where it lands', () => {
    const start = inkBox(crop(frame(0), Panel.words));
    const end = inkBox(crop(frame(-1), Panel.words));
    if (!start || !end) throw new Error('The words draw no ink.');
    const from = Panel.words.x + start.x + start.width;
    const to = Panel.words.x + end.x + end.width;
    const quarter = Math.floor((to - from) / 4);
    const inkIn = (x: number) =>
      inkBox(
        crop(frame(ARRIVING), {
          x,
          y: Panel.words.y,
          width: quarter,
          height: 50,
        }),
      );
    expect(inkIn(from)).not.toBeNull();
    expect(inkIn(to - quarter)).toBeNull();
  });

  test('redacts nested code in a resizing layout by its line', () => {
    for (const index of [...DURING_EDIT, -1]) {
      expect(matchesControl(index, Panel.nested)).toBeLessThan(MAX_DIFF);
    }
  });
});
