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

const SCENE = 'content-moves';
const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CONTROL_SHIFT = 960;
const STARTED = 13;
const MIDDLE = 42;
const AFTER_CANCEL = 48;
const KEPT_INK = 0.75;
const FADED_INK = 0.6;
const HALF_INK = 0.5;

function row(y: number, height = 50): Region {
  return {x: 50, y, width: 860, height};
}

const Row = {
  swap: row(15),
  replaced: row(75),
  extract: row(135, 210),
  words: row(395),
  structural: row(438, 67),
  twice: row(515),
  cancelled: row(575),
  inside: row(635),
  restored: row(695),
  highlighted: row(785),
  nested: row(845),
  typed: row(905),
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
    for (const index of [0, STARTED, MIDDLE, AFTER_CANCEL, -1]) {
      frames.set(index, readPng(await renderFrame(page, SCENE, index, 1)));
    }
  });

  afterAll(async () => {
    await page?.close();
  });

  describe('two parameters that swap', () => {
    test('keep their ink while they move', () => {
      expect(ink(MIDDLE, Row.swap)).toBeGreaterThan(
        ink(0, Row.swap) * KEPT_INK,
      );
    });

    test('control: replaced instead of moved, they fade', () => {
      expect(ink(MIDDLE, Row.replaced)).toBeLessThan(
        ink(0, Row.replaced) * FADED_INK,
      );
    });

    test('end as the code written out', () => {
      expect(matchesControl(-1, Row.swap)).toBeLessThan(MAX_DIFF);
    });
  });

  test('moves an extracted line to its new place', () => {
    expect(ink(MIDDLE, Row.extract)).toBeGreaterThan(
      ink(0, Row.extract) * KEPT_INK,
    );
    expect(matchesControl(-1, Row.extract)).toBeLessThan(MAX_DIFF);
  });

  test('fades a moved word of a Txt that would cross kept words', () => {
    expect(ink(MIDDLE, Row.words)).toBeGreaterThan(
      ink(0, Row.words) * HALF_INK,
    );
    expect(ink(MIDDLE, Row.words)).toBeLessThan(ink(0, Row.words) * KEPT_INK);
    expect(matchesControl(-1, Row.words)).toBeLessThan(MAX_DIFF);
  });

  test('keeps selection and redaction through a move a differ plans', () => {
    expect(ink(MIDDLE, Row.structural)).toBeGreaterThan(
      ink(STARTED, Row.structural) * KEPT_INK,
    );
    expect(matchesControl(-1, Row.structural)).toBeLessThan(MAX_DIFF);
  });

  test('moves a token back while it is moving', () => {
    expect(matchesControl(-1, Row.twice)).toBeLessThan(MAX_DIFF);
  });

  test('keeps the target when a move is cancelled', () => {
    const region = Row.cancelled;
    expect(
      diffRatio(crop(frame(AFTER_CANCEL), region), crop(frame(-1), region)),
    ).toBeLessThan(MAX_DIFF);
    expect(matchesControl(-1, region)).toBeLessThan(MAX_DIFF);
  });

  test('edits inside a token while it moves', () => {
    expect(matchesControl(-1, Row.inside)).toBeLessThan(MAX_DIFF);
  });

  describe('moves beside other features', () => {
    for (const name of ['highlighted', 'nested', 'typed'] as const) {
      test(`keep their ink and end as written out: ${name}`, () => {
        expect(ink(MIDDLE, Row[name])).toBeGreaterThan(
          ink(0, Row[name]) * KEPT_INK,
        );
        expect(matchesControl(-1, Row[name])).toBeLessThan(MAX_DIFF);
      });
    }
  });

  test('moves back on restore', () => {
    expect(matchesControl(-1, Row.restored)).toBeLessThan(MAX_DIFF);
  });
});
