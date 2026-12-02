import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Pixel,
  Region,
  countForeground,
  crop,
  diffRatio,
  pixelAt,
  readPng,
} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const WHITE: Pixel = {r: 255, g: 255, b: 255, a: 255};
const MAX_DIFF = 0.001;
const CENTER_X = 960;
const CENTER_Y = 540;

function around(x: number, y: number, width: number, height: number): Region {
  return {x: x - width / 2, y: y - height / 2, width, height};
}

function foregroundSpan(image: PNG, row: number): number {
  let first = -1;
  let last = -1;
  for (let x = 0; x < image.width; x++) {
    const {r, g, b} = pixelAt(image, x, row);
    if (r < 240 || g < 240 || b < 240) {
      if (first < 0) first = x;
      last = x;
    }
  }
  return first < 0 ? 0 : last - first + 1;
}

function runLength(image: PNG, row: number, matches: (p: Pixel) => boolean) {
  let count = 0;
  for (let x = 0; x < image.width; x++) {
    if (matches(pixelAt(image, x, row))) count++;
  }
  return count;
}

describe('tree-edits', () => {
  const SCENE = 'tree-edits';
  const GROUP = {width: 260, height: 260};
  let page: Page;

  beforeAll(async () => {
    page = await openScene(SCENE);
  });

  afterAll(async () => {
    await page?.close();
  });

  describe('adding a child that is already in the parent', () => {
    let moved: PNG;
    let expected: PNG;

    beforeAll(async () => {
      const frame = readPng(await renderFrame(page, SCENE, 0, 1));
      moved = crop(
        frame,
        around(CENTER_X - 600 - 20, CENTER_Y, GROUP.width, GROUP.height),
      );
      expected = crop(
        frame,
        around(CENTER_X - 200 - 20, CENTER_Y, GROUP.width, GROUP.height),
      );
    });

    test('control: the expected group draws the red box over the blue box', () => {
      const overlap = pixelAt(expected, GROUP.width / 2 - 5, GROUP.height / 2);
      expect(overlap.r).toBeGreaterThan(170);
      expect(overlap.r).toBeLessThan(210);
      expect(overlap.b).toBeGreaterThan(100);
      expect(overlap.b).toBeLessThan(150);
      expect(countForeground(expected, WHITE)).toBeGreaterThan(20000);
    });

    test('moves the child to the top and draws it once', () => {
      expect(diffRatio(moved, expected)).toBeLessThan(MAX_DIFF);
    });
  });

  describe('adding an ancestor below its own descendant', () => {
    const CELL = {width: 260, height: 260};
    const SENTINEL = {width: 120, height: 120};
    let before: PNG;
    let after: PNG;
    let sentinelAfter: PNG;

    beforeAll(async () => {
      before = readPng(await renderFrame(page, SCENE, 0, 1));
      after = readPng(await renderFrame(page, SCENE, -1, 1));
      sentinelAfter = crop(
        after,
        around(CENTER_X + 750, CENTER_Y, SENTINEL.width, SENTINEL.height),
      );
    });

    test('control: the first frame shows the nodes and the last frame renders', () => {
      const cell = crop(
        before,
        around(CENTER_X + 400, CENTER_Y, CELL.width, CELL.height),
      );
      expect(countForeground(cell, WHITE)).toBeGreaterThan(30000);
      expect(countForeground(sentinelAfter, WHITE)).toBeGreaterThan(9000);
    });

    test('leaves the tree intact', () => {
      const region = around(CENTER_X + 400, CENTER_Y, CELL.width, CELL.height);
      expect(diffRatio(crop(before, region), crop(after, region))).toBeLessThan(
        MAX_DIFF,
      );
    });
  });
});

describe('layout-overlap', () => {
  const SCENE = 'layout-overlap';
  const HALFWAY = 30;
  const isTeal = (p: Pixel) => p.r < 40 && p.g > 130 && p.b > 130;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isGreen = (p: Pixel) => p.r < 40 && p.g > 130 && p.b < 40;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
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

  describe('overlapping insert animations', () => {
    const ROW = {width: 800, height: 120};
    const rowRegion = (y: number) =>
      around(CENTER_X, CENTER_Y + y, ROW.width, ROW.height);

    test('control: the sequential row reflows to the widened child', () => {
      const row = crop(last, rowRegion(-250));
      expect(foregroundSpan(row, ROW.height / 2)).toBeGreaterThan(520);
    });

    test('reflows after the animations end', () => {
      const overlapping = crop(last, rowRegion(-400));
      const sequential = crop(last, rowRegion(-250));
      expect(diffRatio(overlapping, sequential)).toBeLessThan(MAX_DIFF);
    });
  });

  describe('animated insert between two siblings', () => {
    test('control: the entering child ends in its slot', () => {
      expect(isGreen(at(last, -530, -100))).toBe(true);
    });

    test('enters from the boundary of its neighbors', () => {
      expect(isGreen(at(halfway, -575, -100))).toBe(true);
      expect(isGreen(at(halfway, -530, -100))).toBe(false);
    });
  });

  describe('overlapping edits of one axis of a free child', () => {
    test('the child follows the signal of its other axis afterwards', () => {
      expect(isTeal(at(last, -400, 350))).toBe(true);
    });
  });

  describe('freezeLayout during a layout animation', () => {
    test('control: the widened child is drawn', () => {
      expect(isGray(at(last, 400, 300))).toBe(true);
    });

    test('the freeze applies when the animation ends', () => {
      expect(isBlue(at(last, 600, 300))).toBe(true);
    });
  });

  describe('two morphs of different length next to one sibling', () => {
    test('control: the sibling ends in the last slot', () => {
      expect(isGreen(at(last, 0, 420))).toBe(true);
    });

    test('the sibling follows both morphs', () => {
      expect(isGreen(at(halfway, 70, 420))).toBe(true);
    });
  });

  describe('percent child of a parent that becomes sized', () => {
    const ROW = {width: 600, height: 100};
    const isPurple = (p: Pixel) => p.r > 150 && p.g < 40 && p.b > 150;
    const rowRegion = (y: number) =>
      around(CENTER_X, CENTER_Y + y, ROW.width, ROW.height);

    test('control: in a fresh sized parent the percent box is half the width', () => {
      const row = crop(last, rowRegion(150));
      const width = runLength(row, ROW.height / 2, isPurple);
      expect(width).toBeGreaterThanOrEqual(198);
      expect(width).toBeLessThanOrEqual(202);
    });

    test('percent box follows the new parent width', () => {
      const tweened = crop(last, rowRegion(0));
      const fresh = crop(last, rowRegion(150));
      expect(diffRatio(tweened, fresh)).toBeLessThan(MAX_DIFF);
    });
  });
});

describe('layout-tweens', () => {
  const SCENE = 'layout-tweens';
  const HALFWAY = 30;
  const isRed = (p: Pixel) => p.r > 200 && p.g < 40 && p.b < 40;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isGreen = (p: Pixel) => p.r < 40 && p.g > 130 && p.b < 40;
  const isOrange = (p: Pixel) =>
    p.r > 200 && p.g > 100 && p.g < 170 && p.b < 40;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const isTeal = (p: Pixel) => p.r < 40 && p.g > 130 && p.b > 130;
  const isYellow = (p: Pixel) => p.r > 200 && p.g > 180 && p.b < 40;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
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

  describe('editLayout that moves a child of a parent without flex', () => {
    test('control: the child ends where the mutator put it', () => {
      expect(isRed(at(last, -550, -300))).toBe(true);
    });

    test('the child is halfway there at half the duration', () => {
      expect(isRed(at(halfway, -700, -300))).toBe(true);
    });
  });

  describe('thawLayout with children that inherit their layout', () => {
    test('control: the moved child ends in its slot', () => {
      expect(isBlue(at(last, -200, -300))).toBe(true);
    });

    test('the moved child is halfway there at half the duration', () => {
      expect(isBlue(at(halfway, -200, -180))).toBe(true);
    });
  });

  describe('changing the direction of a frozen layout in a padded parent', () => {
    test('control: the children stay where they were frozen', () => {
      expect(isGray(at(last, 480, -300))).toBe(true);
    });

    test('the parent keeps its size', () => {
      expect(isOrange(at(last, 265, -300))).toBe(true);
    });
  });

  describe('percent child of a frozen layout', () => {
    test('control: the fixed child is drawn at its width', () => {
      const width = runLength(last, CENTER_Y + 430, isGray);
      expect(width).toBeGreaterThanOrEqual(298);
      expect(width).toBeLessThanOrEqual(302);
    });

    test('the percent child keeps its width', () => {
      const width = runLength(last, CENTER_Y + 470, isTeal);
      expect(width).toBeGreaterThanOrEqual(148);
      expect(width).toBeLessThanOrEqual(152);
    });
  });

  describe('morphTo next to a sibling with its own translate', () => {
    const greenRows = (region: Region) => {
      const image = crop(last, region);
      let rows = 0;
      for (let y = 0; y < image.height; y++) {
        if (runLength(image, y, isGreen) > 0) rows++;
      }
      return rows;
    };

    test('control: the sibling is drawn', () => {
      expect(
        greenRows(around(CENTER_X - 600, CENTER_Y + 225, 400, 300)),
      ).toBeGreaterThan(50);
    });

    test('the sibling keeps its translate after the tween', () => {
      expect(
        greenRows(around(CENTER_X - 600, CENTER_Y + 300, 400, 60)),
      ).toBeGreaterThan(50);
    });
  });

  describe('reparent out of a mirrored parent', () => {
    test('control: a node in a mirrored parent is drawn mirrored', () => {
      expect(isYellow(at(last, 300, -60))).toBe(true);
    });

    test('the node stays mirrored', () => {
      expect(isYellow(at(last, 150, -60))).toBe(true);
    });
  });

  describe('transitionTo into a parent with its own transform', () => {
    const LANDING = {width: 220, height: 220};
    const landing = (y: number) =>
      crop(
        last,
        around(CENTER_X + 512, CENTER_Y + y, LANDING.width, LANDING.height),
      );

    test('control: a plain insert draws the node in the parent', () => {
      expect(countForeground(landing(349), WHITE)).toBeGreaterThan(10000);
    });

    test('lands where a plain insert puts the node', () => {
      expect(diffRatio(landing(99), landing(349))).toBeLessThan(MAX_DIFF);
    });
  });
});

describe('layout-reparent', () => {
  const SCENE = 'layout-reparent';
  const HALFWAY = 30;
  const isRed = (p: Pixel) => p.r > 200 && p.g < 40 && p.b < 40;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const isTeal = (p: Pixel) => p.r < 40 && p.g > 130 && p.b > 130;
  const isPurple = (p: Pixel) => p.r > 150 && p.g < 40 && p.b > 150;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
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

  describe('editLayout that moves a child out to the view', () => {
    test('control: the child ends where the mutator put it', () => {
      expect(isRed(at(last, -400, -350))).toBe(true);
    });

    test('the child is halfway there at half the duration', () => {
      expect(isRed(at(halfway, -550, -350))).toBe(true);
    });
  });

  describe('editLayout that moves a child under a sibling that also moves', () => {
    test('control: the child ends in its new parent', () => {
      expect(isBlue(at(last, 330, -300))).toBe(true);
    });

    test('the new parent is halfway there at half the duration', () => {
      expect(isGray(at(halfway, 100, -350))).toBe(true);
    });

    test('the child is halfway there at half the duration', () => {
      expect(isBlue(at(halfway, 315, -350))).toBe(true);
    });
  });

  describe('editLayout that changes the parent and not the place of a child', () => {
    test('control: the new parent is halfway there at half the duration', () => {
      expect(isGray(at(halfway, -550, 0))).toBe(true);
    });

    test('the child stays in place', () => {
      expect(isTeal(at(halfway, -300, 0))).toBe(true);
      expect(isTeal(at(last, -300, 0))).toBe(true);
    });
  });

  describe('editLayout that moves a child into the flex layout of another node', () => {
    test('control: the child ends in its slot', () => {
      expect(isPurple(at(last, 350, 350))).toBe(true);
    });

    test('the child is halfway there at half the duration', () => {
      expect(isPurple(at(halfway, 25, 350))).toBe(true);
      expect(isPurple(at(halfway, 350, 350))).toBe(false);
    });
  });
});

describe('size-tweens', () => {
  const SCENE = 'size-tweens';
  const HALFWAY = 30;
  const isRed = (p: Pixel) => p.r > 200 && p.g < 40 && p.b < 40;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isGreen = (p: Pixel) => p.r < 40 && p.g > 130 && p.b < 40;
  const isTeal = (p: Pixel) => p.r < 40 && p.g > 130 && p.b > 130;
  const isOrange = (p: Pixel) =>
    p.r > 200 && p.g > 100 && p.g < 170 && p.b < 40;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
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

  describe('size and padding tweened together', () => {
    test('control: the box is drawn at half the duration', () => {
      expect(isRed(at(halfway, -700, -250))).toBe(true);
    });

    test('the box is half its size at half the duration', () => {
      expect(isRed(at(halfway, -700 + 40, -250 + 90))).toBe(true);
      expect(isRed(at(halfway, -700 + 70, -250))).toBe(false);
      expect(isRed(at(halfway, -700, -250 + 120))).toBe(false);
    });

    test('the box ends at size zero', () => {
      expect(isRed(at(last, -700, -250))).toBe(false);
    });
  });

  describe('size tween of a growing child', () => {
    test('control: the child is drawn at the start of its row', () => {
      expect(isGreen(at(halfway, -280, -350))).toBe(true);
    });

    test('the child keeps the width flex gives it', () => {
      expect(isGreen(at(halfway, 80, -350))).toBe(true);
    });
  });

  describe('cancelled size tween of a growing child', () => {
    test('control: the child is drawn at the start of its row', () => {
      expect(isTeal(at(last, -280, -200))).toBe(true);
    });

    test('the child grows again after the cancel', () => {
      expect(isTeal(at(last, 80, -200))).toBe(true);
    });
  });

  describe('width tween of the middle child of a row', () => {
    test('control: the last sibling ends after the wider child', () => {
      expect(isGray(at(last, 160, 100))).toBe(true);
    });

    test('the middle child is halfway there at half the duration', () => {
      expect(isBlue(at(halfway, -10, 100))).toBe(true);
      expect(isBlue(at(halfway, 10, 100))).toBe(false);
    });

    test('the last sibling is halfway there at half the duration', () => {
      expect(isGray(at(halfway, 70, 100))).toBe(true);
      expect(isGray(at(halfway, 160, 100))).toBe(false);
    });
  });

  describe('size tween of the child of a parent sized by its content', () => {
    test('control: the parent ends around the larger child', () => {
      expect(isOrange(at(last, 600 + 115, -250))).toBe(true);
      expect(isBlue(at(last, 600 + 95, -250))).toBe(true);
    });

    test('the parent follows the child at half the duration', () => {
      expect(isOrange(at(halfway, 600 + 85, -250))).toBe(true);
      expect(isOrange(at(halfway, 600 + 105, -250))).toBe(false);
    });
  });

  describe('width tween of a box placed by its own corner', () => {
    const isPurple = (p: Pixel) => p.r > 150 && p.g < 40 && p.b > 150;

    test('control: the box ends at its full width', () => {
      expect(isPurple(at(last, -110, 388))).toBe(true);
    });

    test('the box keeps its corner and is half as wide at half the duration', () => {
      expect(isPurple(at(halfway, -890, 388))).toBe(true);
      expect(isPurple(at(halfway, -510, 388))).toBe(true);
      expect(isPurple(at(halfway, -490, 388))).toBe(false);
    });
  });
});

describe('layout-crossings', () => {
  const SCENE = 'layout-crossings';
  const HALFWAY = 30;
  const isRed = (p: Pixel) => p.r > 200 && p.g < 40 && p.b < 40;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isGreen = (p: Pixel) => p.r < 40 && p.g > 130 && p.b < 40;
  const isTeal = (p: Pixel) => p.r < 40 && p.g > 130 && p.b > 130;
  const isPurple = (p: Pixel) => p.r > 150 && p.g < 40 && p.b > 150;
  const isOrange = (p: Pixel) =>
    p.r > 200 && p.g > 100 && p.g < 170 && p.b < 40;
  const isYellow = (p: Pixel) => p.r > 200 && p.g > 180 && p.b < 40;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const isInk = (p: Pixel) => p.r < 60 && p.g < 60 && p.b < 60;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
  const span = (image: PNG, y: number, matches: (p: Pixel) => boolean) =>
    runLength(image, CENTER_Y + y, matches);
  let page: Page;
  let first: PNG;
  let halfway: PNG;
  let retargeting: PNG;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    first = readPng(await renderFrame(page, SCENE, 0, 1));
    halfway = readPng(await renderFrame(page, SCENE, HALFWAY, 1));
    retargeting = readPng(await renderFrame(page, SCENE, 78, 1));
    last = readPng(await renderFrame(page, SCENE, -1, 1));
  });

  afterAll(async () => {
    await page?.close();
  });

  describe('a newer tween of the same property', () => {
    test('control: the box is drawn', () => {
      expect(isRed(at(retargeting, -600 + 85, -420))).toBe(true);
    });

    test('starts where the box is drawn, with no bump', () => {
      expect(isRed(at(retargeting, -600 + 110, -420))).toBe(false);
    });
  });

  describe('a width tween during an editLayout of its parent', () => {
    test('control: the sibling ends in its slot', () => {
      expect(isBlue(at(last, -600 + 170, -300))).toBe(true);
    });

    test('the sibling is halfway there at half the duration', () => {
      expect(isBlue(at(halfway, -600 + 60, -300))).toBe(true);
      expect(isBlue(at(halfway, -600 + 170, -300))).toBe(false);
    });
  });

  describe('a width tween during transitionTo', () => {
    test('control: the node ends in the new parent at its width', () => {
      expect(isGreen(at(last, -200, -180))).toBe(true);
      expect(span(last, -180, isGreen)).toBeGreaterThanOrEqual(157);
      expect(span(last, -180, isGreen)).toBeLessThanOrEqual(163);
    });

    test('the node is half as wide at half the duration', () => {
      expect(span(halfway, -180, isGreen)).toBeGreaterThanOrEqual(98);
      expect(span(halfway, -180, isGreen)).toBeLessThanOrEqual(122);
    });
  });

  describe('a width tween during an animated insert and remove', () => {
    // Above the scaled entering and leaving children.
    const rows = [-60 - 25, 60 - 25];

    test('control: the widened children end at their width', () => {
      for (const y of rows) {
        expect(span(last, y, isTeal)).toBeGreaterThanOrEqual(197);
        expect(span(last, y, isTeal)).toBeLessThanOrEqual(203);
      }
      const removeRow = crop(
        last,
        around(CENTER_X - 500, CENTER_Y + 60, 400, 2),
      );
      expect(runLength(removeRow, 0, isGray)).toBe(0);
    });

    test('the widened children are halfway there at half the duration', () => {
      for (const y of rows) {
        expect(span(halfway, y, isTeal)).toBeGreaterThanOrEqual(140);
        expect(span(halfway, y, isTeal)).toBeLessThanOrEqual(160);
      }
    });
  });

  describe('a snapshot clone taken during a width tween', () => {
    test('control: the original ends at its width', () => {
      expect(isPurple(at(last, -600 + 145, 180))).toBe(true);
    });

    test('the clone keeps the width it was drawn at', () => {
      expect(isPurple(at(last, 200 + 95, 180))).toBe(true);
      expect(isPurple(at(last, 200 + 105, 180))).toBe(false);
    });
  });

  describe('a padding tween of a parent of Latex, Img and Code', () => {
    test('control: the children are drawn', () => {
      const card = crop(last, around(CENTER_X - 600, CENTER_Y + 300, 400, 140));
      expect(countForeground(card, WHITE)).toBeGreaterThan(0);
      let ink = 0;
      for (let y = 0; y < card.height; y++) {
        ink += runLength(card, y, isInk);
      }
      expect(ink).toBeGreaterThan(1000);
    });

    test('the parent grows by its padding over the tween', () => {
      const start = span(first, 300, isOrange);
      expect(span(halfway, 300, isOrange) - start).toBeGreaterThanOrEqual(25);
      expect(span(halfway, 300, isOrange) - start).toBeLessThanOrEqual(35);
      expect(span(last, 300, isOrange) - start).toBeGreaterThanOrEqual(57);
      expect(span(last, 300, isOrange) - start).toBeLessThanOrEqual(63);
    });
  });

  describe('a size tween of a child with layout={false}', () => {
    test('control: the child ends at its size', () => {
      expect(span(last, 420, isYellow)).toBeGreaterThanOrEqual(117);
      expect(span(last, 420, isYellow)).toBeLessThanOrEqual(123);
    });

    test('the siblings do not move', () => {
      expect(isGray(at(halfway, -550, 420))).toBe(true);
      expect(isGray(at(last, -550, 420))).toBe(true);
    });
  });

  describe('a snapshot clone of a locked node', () => {
    test('control: the locked node keeps its own width', () => {
      expect(isGray(at(last, 400 - 110, -300))).toBe(true);
      expect(isGray(at(last, 400, -300))).toBe(false);
    });

    test('the clone grows in its own layout', () => {
      expect(isBlue(at(last, 400 + 240, -180))).toBe(true);
    });
  });

  describe('a width tween during a size tween', () => {
    const column = (image: PNG, x: number) => {
      let count = 0;
      for (let y = 0; y < image.height; y++) {
        if (isGreen(pixelAt(image, CENTER_X + x, y))) count++;
      }
      return count;
    };

    test('the width ends at the newer tween', () => {
      for (const image of [retargeting, last]) {
        expect(span(image, 380, isGreen)).toBeGreaterThanOrEqual(77);
        expect(span(image, 380, isGreen)).toBeLessThanOrEqual(83);
      }
    });

    test('the height keeps its own tween', () => {
      // 1.3 s into the 2 s tween from 100 to 300.
      expect(column(retargeting, 500)).toBeGreaterThanOrEqual(222);
      expect(column(retargeting, 500)).toBeLessThanOrEqual(238);
      expect(column(last, 500)).toBeGreaterThanOrEqual(297);
      expect(column(last, 500)).toBeLessThanOrEqual(303);
    });
  });

  describe('a transitionTo during an animated remove', () => {
    test('control: the old row centers its other child', () => {
      expect(isGray(at(last, 600, 60))).toBe(true);
    });

    test('the node ends in its new parent at full size', () => {
      for (const x of [600 + 35 - 27, 600 + 35, 600 + 35 + 27]) {
        expect(isPurple(at(last, x, 180))).toBe(true);
      }
    });
  });

  describe('a transitionTo out of a skewed parent', () => {
    const top = -420 - 25;
    const bottom = -420 + 25;
    // Scan right of center, away from the red box on the same rows.
    const leftEdge = (image: PNG, y: number) => {
      for (let x = CENTER_X; x < image.width; x++) {
        if (isTeal(pixelAt(image, x, CENTER_Y + y))) return x - CENTER_X;
      }
      return -1;
    };

    test('control: the node ends upright at its place', () => {
      expect(leftEdge(last, top + 3)).toBe(leftEdge(last, bottom - 3));
      expect(isTeal(at(last, 700, -420))).toBe(true);
    });

    test('the node keeps the shear of its parent on the first frame', () => {
      const lean = leftEdge(first, bottom - 3) - leftEdge(first, top + 3);
      expect(leftEdge(first, top + 3)).toBeGreaterThan(0);
      expect(lean).toBeGreaterThanOrEqual(22);
      expect(lean).toBeLessThanOrEqual(30);
    });
  });
});
