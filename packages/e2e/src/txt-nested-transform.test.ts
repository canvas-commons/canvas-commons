import {toMatchImageSnapshot} from 'jest-image-snapshot';
import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {diffRatio, readPng} from './helpers/pixels';
import {openScene, renderFrame} from './helpers/render';

expect.extend({toMatchImageSnapshot});

const SCENE = 'txt-nested-transform';
const EDIT_START = 0.5;
const EDIT_DURATION = 1;
const MAX_DIFF = 0.001;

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

  test.each([
    ['rest', () => 0],
    ['edit-start', () => Math.round(EDIT_START * fps) + 2],
    ['removing', () => Math.round((EDIT_START + EDIT_DURATION / 6) * fps)],
    ['midway', () => Math.round((EDIT_START + EDIT_DURATION / 2) * fps)],
    ['typing', () => Math.round((EDIT_START + EDIT_DURATION * 0.8) * fps)],
    ['edited', () => -1],
  ])('frame %s', async (label, frame) => {
    const buffer = await renderFrame(page, SCENE, frame());
    expect(buffer).toMatchImageSnapshot({
      customSnapshotIdentifier: `${SCENE}-${label}`,
    });
  });

  test('every span starts its edit where it was drawn', async () => {
    const start = Math.round(EDIT_START * fps);
    const before = readPng(await renderFrame(page, SCENE, start - 1));
    for (const frame of [start, start + 2]) {
      const after = readPng(await renderFrame(page, SCENE, frame));
      expect(diffRatio(before, after)).toBeLessThan(MAX_DIFF);
    }
  });
});
