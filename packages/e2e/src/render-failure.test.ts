import {Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {openScene} from './helpers/render';

const RenderFailureMessage = 'scene failed while rendering';

describe('renderFrame with a failing scene', () => {
  let page: Page;

  beforeAll(async () => {
    page = await openScene('render-failure');
  });

  afterAll(async () => {
    await page?.close();
  });

  function renderFailingFrame() {
    return page.evaluate(async () => {
      const {renderer, meta, project} = window.commons;
      await renderer.renderFrame(
        {...meta.getFullRenderingSettings(), name: project.name},
        0.5,
      );
    });
  }

  test('rejects with the error the scene threw', async () => {
    await expect(renderFailingFrame()).rejects.toThrow(RenderFailureMessage);
  });

  test('rejects again, so a failed frame does not hold the lock', async () => {
    await expect(renderFailingFrame()).rejects.toThrow(RenderFailureMessage);
  });
});
