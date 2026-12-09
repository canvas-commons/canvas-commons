import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {openScene} from './helpers/render';
import {WordFrame, lineCount, playWords, wordsIn} from './helpers/words';

const SCENE = 'txt-rewrap';
const ROW_HEIGHT = 210;
/** How far glyph ink may reach past the box of its node, in pixels. */
const INK_SLACK = 2;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const FontSizeRow = 2;
const Rows = [
  'a card width',
  'a Txt width',
  'a font size',
  'a card padding',
  'a flex sibling width',
]
  .map((name, row) => [name, row] as const)
  .filter(([, row]) => row !== FontSizeRow);

function isBox(value: unknown): value is Box {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['x0', 'y0', 'x1', 'y1'].every(
      key => typeof Reflect.get(value, key) === 'number',
    )
  );
}

function boxesOf(frame: WordFrame): Box[] {
  return Array.isArray(frame.probe) ? frame.probe.filter(isBox) : [];
}

describe(SCENE, () => {
  let page: Page;
  let frames: WordFrame[];

  beforeAll(async () => {
    page = await openScene(SCENE);
    frames = await playWords(page);
  });

  afterAll(async () => {
    await page?.close();
  });

  function expectWrapsInside(row: number) {
    const band = [row * ROW_HEIGHT, (row + 1) * ROW_HEIGHT] as const;
    for (const frame of frames) {
      const box = boxesOf(frame)[row];
      expect(box).toBeDefined();
      for (const word of wordsIn(frame, band, 0.01)) {
        expect(word.x0).toBeGreaterThanOrEqual(box.x0 - INK_SLACK);
        expect(word.x1).toBeLessThanOrEqual(box.x1 + INK_SLACK);
        expect(word.y1).toBeLessThanOrEqual(box.y1 + INK_SLACK);
      }
    }
    const lines = frames.map(frame => lineCount(wordsIn(frame, band)));
    expect(new Set(lines).size).toBeGreaterThan(1);
  }

  test.each(Rows)('wraps the text inside its box while %s tweens', (_, row) =>
    expectWrapsInside(row),
  );

  // Firefox measures fractional font sizes in 1/2 px steps and draws them in 1/16 px.
  test.fails('wraps the text inside its box while a font size tweens', () =>
    expectWrapsInside(FontSizeRow),
  );
});
