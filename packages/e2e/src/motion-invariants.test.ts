import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {
  Cases,
  DURATION,
  MotionCase,
  PRE,
  Run,
} from '../tests/scenes/motion-invariants/cases';
import {
  Reach,
  lastFrame,
  motionDiff,
  previewFps,
  renderMotionFrames,
  textLeftEdge,
} from './helpers/motion';
import {openScene} from './helpers/render';

const SCENE = 'motion-invariants';
const MAX_DIFF = 0.001;
const SweptCases =
  import.meta.env.MODE === 'sweep'
    ? Cases
    : Cases.filter(motionCase => motionCase.routine);

interface Timeline {
  before: number;
  start: number;
  middle: number;
  end: number;
  afterCancel: number;
  last: number;
}

type Frame = (run: Run, frame: number, reach?: Reach) => Promise<PNG>;
/** Frames of one play-through, each drawn by the same nodes. */
type Played = (run: Run, frames: readonly number[]) => Promise<PNG[]>;

interface Invariant {
  id: number;
  title: string;
  applies?: (motionCase: MotionCase) => boolean;
  check: (
    frame: Frame,
    at: Timeline,
    motionCase: MotionCase,
    played: Played,
  ) => Promise<void>;
}

function expectSame(a: PNG, b: PNG) {
  expect(motionDiff(a, b)).toBeLessThan(MAX_DIFF);
}

const Invariants: Invariant[] = [
  {
    id: 0,
    title: 'control: the call changes the image, and a tween is not a set',
    check: async (frame, at, motionCase) => {
      expect(
        motionDiff(
          await frame('tween', at.before),
          await frame('tween', at.end),
        ),
      ).toBeGreaterThan(MAX_DIFF);
      if (motionCase.snaps) return;
      const differences: number[] = [];
      for (const index of [at.start + 5, at.middle, at.end - 5]) {
        differences.push(
          motionDiff(await frame('tween', index), await frame('set', index)),
        );
      }
      expect(Math.max(...differences)).toBeGreaterThan(MAX_DIFF);
    },
  },
  {
    id: 1,
    title: 'a seeked frame equals the played frame',
    check: async (frame, at) =>
      expectSame(
        await frame('tween', at.middle, 'play'),
        await frame('tween', at.middle, 'seek'),
      ),
  },
  {
    id: 2,
    title: 'the frame at progress 0 equals the frame before the call',
    check: async (frame, at) =>
      expectSame(
        await frame('tween', at.before),
        await frame('tween', at.start),
      ),
  },
  {
    id: 3,
    title: 'a zero-duration call and a plain set give the same final frame',
    check: async (frame, at) =>
      expectSame(await frame('zero', at.last), await frame('set', at.last)),
  },
  {
    id: 4,
    title: 'the last frame of the tween equals a plain set of the target',
    check: async (frame, at) =>
      expectSame(await frame('tween', at.end), await frame('set', at.end)),
  },
  {
    id: 5,
    title: 'a cancelled tween draws a plain set of the target after the cancel',
    check: async (frame, at) =>
      expectSame(
        await frame('cancel', at.afterCancel),
        await frame('set', at.afterCancel),
      ),
  },
  {
    id: 6,
    title: 'a reactive target stays reactive',
    applies: motionCase => motionCase.reactive,
    check: async (frame, at) =>
      expectSame(
        await frame('reactive', at.last),
        await frame('bound', at.last),
      ),
  },
  {
    id: 7,
    title: 'a second call during the first starts from the drawn frame',
    applies: motionCase => motionCase.second && !motionCase.snaps,
    check: async (frame, at) =>
      expectSame(
        await frame('retarget', at.middle),
        await frame('tween', at.middle),
      ),
  },
  {
    id: 8,
    title: 'a cached node draws every in-flight frame as an uncached one does',
    applies: motionCase => motionCase.cached,
    check: async (frame, at, _, played) => {
      const indices = [at.start + 5, at.middle, at.end - 5];
      const cached = await played('cached', indices);
      for (const [i, index] of indices.entries()) {
        expectSame(cached[i], await frame('tween', index));
      }
    },
  },
  {
    id: 9,
    title: 'a reactive target stays reactive after a cancel',
    applies: motionCase => motionCase.reactive,
    check: async (frame, at) =>
      expectSame(
        await frame('reactiveCancel', at.last),
        await frame('bound', at.last),
      ),
  },
  {
    id: 10,
    title: 'kept text glides: no frame moves it by half the whole shift',
    applies: motionCase => motionCase.keepsText,
    check: async (frame, at) => {
      const edges: number[] = [];
      for (let index = at.before; index <= at.end; index++) {
        const edge = textLeftEdge(await frame('tween', index));
        if (edge === null) throw new Error(`No text at frame ${index}.`);
        edges.push(edge);
      }
      const shift = Math.abs(edges[edges.length - 1] - edges[0]);
      expect(shift).toBeGreaterThan(20);
      const steps = edges.slice(1).map((edge, i) => Math.abs(edge - edges[i]));
      expect(Math.max(...steps)).toBeLessThan(shift / 2);
    },
  },
  {
    id: 11,
    title: 'a plain set during a tween ends its motion',
    applies: motionCase => motionCase.interrupts,
    check: async (frame, at) => {
      for (const index of [at.afterCancel, at.last]) {
        expectSame(
          await frame('interrupt', index),
          await frame('interruptSet', index),
        );
      }
    },
  },
  {
    id: 12,
    title: 'a paint that cannot blend switches halfway',
    applies: motionCase => motionCase.switchesPaint,
    check: async (frame, at) => {
      expectSame(
        await frame('tween', at.middle - 1),
        await frame('tween', at.before),
      );
      expectSame(
        await frame('tween', at.middle + 1),
        await frame('set', at.middle + 1),
      );
    },
  },
  {
    id: 13,
    title: 'leaving text is gone before kept text moves',
    applies: motionCase => motionCase.outEnds !== null,
    check: async (frame, at, motionCase) => {
      const share = motionCase.outEnds ?? 0;
      const index = at.start + Math.ceil(share * (at.end - at.start));
      expectSame(await frame('tween', index), await frame('outEnd', index));
    },
  },
];

describe(SCENE, () => {
  let page: Page;
  let at: Timeline;
  // Every render resets and steps the one playback of the page.
  let rendered: Promise<unknown> = Promise.resolve();
  const queue = <T>(render: () => Promise<T>): Promise<T> => {
    const next = rendered.then(render, render);
    rendered = next;
    return next;
  };

  beforeAll(async () => {
    page = await openScene(SCENE);
    const fps = await previewFps(page);
    const start = Math.round(PRE * fps);
    at = {
      before: start - 1,
      start,
      middle: start + Math.round((DURATION * fps) / 2),
      end: start + Math.round(DURATION * fps),
      afterCancel: start + Math.round((DURATION * fps) / 2) + 1,
      last: await lastFrame(page),
    };
  });

  afterAll(async () => {
    await page?.close();
  });

  describe.each(SweptCases)('$component: $name', motionCase => {
    const images = new Map<string, Promise<PNG>>();
    const frame: Frame = (run, index, reach = 'play') => {
      const key = `${run}:${index}:${reach}`;
      const cached = images.get(key);
      if (cached) return cached;
      const render = queue(() =>
        renderMotionFrames(page, {
          caseName: motionCase.name,
          run,
          frames: [index],
          reach,
        }).then(([image]) => image),
      );
      images.set(key, render);
      return render;
    };
    const played: Played = (run, indices) =>
      queue(() =>
        renderMotionFrames(page, {
          caseName: motionCase.name,
          run,
          frames: indices,
          reach: 'play',
        }),
      );

    for (const invariant of Invariants) {
      if (invariant.applies && !invariant.applies(motionCase)) continue;
      test(
        invariant.id === 0
          ? invariant.title
          : `${invariant.id}. ${invariant.title}`,
        () => invariant.check(frame, at, motionCase, played),
      );
    }
  });
});
