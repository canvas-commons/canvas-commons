import {toMatchImageSnapshot} from 'jest-image-snapshot';
import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {openScene, renderFrame} from './helpers/render';

expect.extend({toMatchImageSnapshot});

const SCENE = 'code-point-bbox';

describe(SCENE, () => {
  let page: Page;

  beforeAll(async () => {
    page = await openScene(SCENE);
  });

  afterAll(async () => {
    await page?.close();
  });

  test('carets sit on the line end and on empty lines', async () => {
    const buffer = await renderFrame(page, SCENE, 0, 1);
    expect(buffer).toMatchImageSnapshot({customSnapshotIdentifier: SCENE});
  });
});
