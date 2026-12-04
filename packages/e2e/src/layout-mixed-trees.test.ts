import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {Pixel, pixelAt, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

const SCENE = 'layout-mixed-trees';
const CENTER_X = 960;
const CENTER_Y = 540;
const LEFT = -480;
const RIGHT = 480;
const HALFWAY = 30;

describe(SCENE, () => {
  const isGreen = (p: Pixel) => p.r < 40 && p.g > 130 && p.b < 40;
  const isBlue = (p: Pixel) => p.r < 40 && p.g < 40 && p.b > 200;
  const isRed = (p: Pixel) => p.r > 200 && p.g < 40 && p.b < 40;
  const isGray = (p: Pixel) => p.r === p.g && p.g === p.b && p.r < 200;
  const at = (image: PNG, x: number, y: number) =>
    pixelAt(image, CENTER_X + x, CENTER_Y + y);
  let page: Page;
  let start: PNG;
  let halfway: PNG;
  let last: PNG;

  beforeAll(async () => {
    page = await openScene(SCENE);
    start = readPng(await renderFrame(page, SCENE, 1, 1));
    halfway = readPng(await renderFrame(page, SCENE, HALFWAY, 1));
    last = readPng(await renderFrame(page, SCENE, -1, 1));
  });

  afterAll(async () => {
    await page?.close();
  });

  describe('animated insert of a plain node and a Layout into a row', () => {
    test('control: the wrapped child ends in its slot', () => {
      expect(isGreen(at(last, LEFT - 60, -420))).toBe(true);
    });

    test('the siblings move apart over time', () => {
      expect(isGray(at(halfway, LEFT - 120, -420))).toBe(true);
    });

    test('the wrapped child scales in', () => {
      expect(isGreen(at(halfway, LEFT - 30, -420))).toBe(true);
      expect(isGreen(at(halfway, LEFT - 75, -420))).toBe(false);
    });
  });

  describe('animated add of a plain node to the view', () => {
    test('control: the wrapped child ends at full size', () => {
      expect(isGreen(at(last, RIGHT + 40, -420))).toBe(true);
    });

    test('the wrapped child scales in', () => {
      expect(isGreen(at(halfway, RIGHT, -420))).toBe(true);
      expect(isGreen(at(halfway, RIGHT + 40, -420))).toBe(false);
    });
  });

  describe('animated remove from a plain node in a row', () => {
    test('control: the sibling in the plain node ends in the middle', () => {
      expect(isBlue(at(last, LEFT, -260))).toBe(true);
      expect(isRed(at(last, LEFT - 60, -260))).toBe(false);
    });

    test('the node scales out', () => {
      expect(isRed(at(halfway, LEFT - 60, -260))).toBe(true);
      expect(isRed(at(halfway, LEFT - 95, -260))).toBe(false);
    });

    test('the sibling in the plain node closes the slot over time', () => {
      expect(isBlue(at(halfway, LEFT + 75, -260))).toBe(true);
    });
  });

  describe('animated remove from a plain node outside a layout', () => {
    test('the node starts at full size and scales out', () => {
      expect(isRed(at(start, RIGHT + 40, -260))).toBe(true);
      expect(isRed(at(halfway, RIGHT, -260))).toBe(true);
      expect(isRed(at(halfway, RIGHT + 40, -260))).toBe(false);
    });
  });

  describe('transitionTo of a plain node between rows', () => {
    test('control: the wrapped child ends in the new row', () => {
      expect(isGreen(at(last, LEFT, 60))).toBe(true);
    });

    test('the wrapped child starts where it was drawn', () => {
      expect(isGreen(at(start, LEFT - 60, -100))).toBe(true);
    });
  });

  describe('transitionTo of a free plain node into a row', () => {
    test('control: the wrapped child ends in the row', () => {
      expect(isGreen(at(last, RIGHT + 60, 60))).toBe(true);
    });

    test('the wrapped child starts where it was drawn', () => {
      expect(isGreen(at(start, RIGHT - 200, -100))).toBe(true);
    });
  });

  describe('animated insert of a node from another row', () => {
    test('control: the node ends in the new row', () => {
      expect(isGreen(at(last, RIGHT, 380))).toBe(true);
    });

    test('the old siblings close the slot over time', () => {
      expect(isGray(at(halfway, RIGHT - 130, 220))).toBe(true);
    });

    test('the node moves from the old row to the new one', () => {
      expect(isGreen(at(halfway, RIGHT, 300))).toBe(true);
    });
  });
});
