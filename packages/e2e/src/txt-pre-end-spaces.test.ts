import {toMatchImageSnapshot} from 'jest-image-snapshot';
import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {openScene, renderFrame} from './helpers/render';

expect.extend({toMatchImageSnapshot});

const SCENE = 'txt-pre-end-spaces';

describe(SCENE, () => {
  let page: Page;

  beforeAll(async () => {
    page = await openScene(SCENE);
  });

  afterAll(async () => {
    await page?.close();
  });

  test('aligns a pre line with its end spaces', async () => {
    const buffer = await renderFrame(page, SCENE, 0);
    expect(buffer).toMatchImageSnapshot({
      customSnapshotIdentifier: SCENE,
    });
  });
});
