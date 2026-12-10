import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {openScene} from './helpers/render';
import {
  DrawnWord,
  WordFrame,
  overlaps,
  playWords,
  wordsIn,
} from './helpers/words';

const SCENE = 'txt-edit-looks';
const ROW_HEIGHT = 130;
/** How far a word may sit from where it is drawn at rest, in pixels. */
const SLOT_TOLERANCE = 1;
const Inserted = ['new', 'words', 'here'];

const Row = {
  inserted: 0,
  snapped: 1,
  wiped: 2,
  typed: 3,
  removed: 4,
  replaced: 5,
  faded: 6,
  appended: 7,
} as const;

type RowName = keyof typeof Row;

/** Rows of whole-text tweens in the right half, by the row they start at. */
const Aligned = {centered: 0, justified: 2} as const;
const RIGHT = 960;
const RIGHT_WIDTH = 560;

function band(name: RowName): readonly [number, number] {
  return [Row[name] * ROW_HEIGHT, (Row[name] + 1) * ROW_HEIGHT];
}

function inHalf(words: DrawnWord[], right: boolean) {
  return words.filter(word => word.x0 >= RIGHT === right);
}

/** A word drawn as a strict start of a word of the text at rest: typed or wiped in. */
function isPart(word: DrawnWord, rest: readonly DrawnWord[]) {
  return rest.some(
    end => end.text !== word.text && end.text.startsWith(word.text),
  );
}

/** The words of one frame, with a word drawn in touching pieces joined into one. */
function joined(words: readonly DrawnWord[]): DrawnWord[] {
  const result: DrawnWord[] = [];
  for (const word of [...words].sort((a, b) => a.x0 - b.x0)) {
    const index = result.findIndex(
      last =>
        Math.abs(word.x0 - last.x1) < 1 &&
        Math.min(last.y1, word.y1) - Math.max(last.y0, word.y0) > 0,
    );
    if (index === -1) {
      result.push(word);
      continue;
    }
    const last = result[index];
    result[index] = {
      ...last,
      text: last.text + word.text,
      x1: word.x1,
      y0: Math.min(last.y0, word.y0),
      y1: Math.max(last.y1, word.y1),
    };
  }
  return result;
}

function isFading(word: DrawnWord) {
  return word.alpha > 0.05 && word.alpha < 0.95;
}

describe(SCENE, () => {
  let page: Page;
  let frames: WordFrame[];
  const rest = (name: RowName) =>
    inHalf(wordsIn(frames[frames.length - 1], band(name), 0.99), false);
  const during = (name: RowName, minAlpha = 0.01) =>
    frames
      .slice(1, -7)
      .map(frame => inHalf(wordsIn(frame, band(name), minAlpha), false));

  beforeAll(async () => {
    page = await openScene(SCENE);
    frames = await playWords(page);
  });

  afterAll(async () => {
    await page?.close();
  });

  test.each([
    'inserted',
    'wiped',
    'typed',
    'removed',
    'replaced',
    'faded',
    'appended',
  ] as const)('draws no two words of the %s row over each other', name => {
    for (const words of during(name, 0.25)) {
      for (let i = 0; i < words.length; i++) {
        for (let j = i + 1; j < words.length; j++) {
          expect(overlaps(words[i], words[j])).toBe(false);
        }
      }
    }
  });

  test.each(['centered', 'justified'] as const)(
    'keeps the lines of a %s text tween apart and in its box',
    name => {
      const top = Aligned[name] * ROW_HEIGHT;
      for (const frame of frames) {
        const words = inHalf(wordsIn(frame, [top, top + 2 * ROW_HEIGHT]), true);
        for (const word of words) {
          expect(word.x1).toBeLessThanOrEqual(RIGHT + 60 + RIGHT_WIDTH + 1);
        }
        for (let i = 0; i < words.length; i++) {
          for (let j = i + 1; j < words.length; j++) {
            expect(overlaps(words[i], words[j])).toBe(false);
          }
        }
      }
    },
  );

  test('snaps an insert to its end on its first frame', () => {
    const shown = (words: readonly DrawnWord[]) =>
      words
        .map(
          word => `${word.text}@${Math.round(word.x0)},${Math.round(word.y0)}`,
        )
        .sort();
    expect(shown(during('snapped', 0.99)[1])).toEqual(shown(rest('snapped')));
  });

  test.each(['inserted', 'removed', 'replaced', 'faded', 'appended'] as const)(
    'fades the %s row without typing it',
    name => {
      const words = during(name).flatMap(joined);
      expect(words.some(isFading)).toBe(true);
      expect(words.some(word => isPart(word, rest(name)))).toBe(false);
    },
  );

  test.each(['wiped', 'typed'] as const)(
    'draws part of a word in the %s row',
    name => {
      expect(
        during(name, 0.99)
          .flat()
          .some(word => isPart(word, rest(name))),
      ).toBe(true);
    },
  );

  test('types an insert into the places its words end in', () => {
    const end = rest('typed');
    for (const words of during('typed', 0.99)) {
      for (const word of words) {
        const same = end.find(
          other => other.text === word.text && Inserted.includes(word.text),
        );
        if (!same) continue;
        expect(Math.abs(same.x0 - word.x0)).toBeLessThanOrEqual(SLOT_TOLERANCE);
        expect(Math.abs(same.y1 - word.y1)).toBeLessThanOrEqual(SLOT_TOLERANCE);
      }
    }
  });
});
