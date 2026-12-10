import {Page} from 'playwright';
import {PNG} from 'pngjs';
import {Region, crop, diffRatio, pixelAt, readPng} from './pixels';

export type Reach = 'play' | 'seek';

export interface FrameRequest {
  caseName: string;
  run: string;
  frame: number;
  reach: Reach;
}

export const MOTION_VIEW: Region = {x: 560, y: 340, width: 800, height: 400};

/**
 * Render one frame of a motion case as the project draws it.
 *
 * `play` steps the playback from the start, one frame at a time. `seek`
 * jumps to the last frame and then calls `playback.seek` back to `frame`,
 * which is the call the editor makes for a backward seek.
 */
export async function renderMotionFrame(
  page: Page,
  request: FrameRequest,
): Promise<PNG> {
  const dataUrl = await page.evaluate(async ({caseName, run, frame, reach}) => {
    window.motionInvariant = {caseName, run};
    const {player} = window.commons;
    const {playback} = window.commons;
    player.deactivate();
    await document.fonts.ready;
    const size = window.commons.meta.getFullRenderingSettings().size;
    const canvas = document.createElement('canvas');
    canvas.width = size.x;
    canvas.height = size.y;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context.');

    await playback.reset();
    if (reach === 'play') {
      while (playback.frame < frame) await playback.progress();
    } else {
      await playback.seek(playback.duration);
      await playback.seek(frame);
    }
    await playback.currentScene.render(context);
    return canvas.toDataURL('image/png');
  }, request);
  return readPng(Buffer.from(dataUrl.split(',')[1], 'base64'));
}

export async function previewFps(page: Page): Promise<number> {
  return page.evaluate(() => window.commons.playback.fps);
}

export async function lastFrame(page: Page): Promise<number> {
  return page.evaluate(() => window.commons.playback.duration - 1);
}

export function motionDiff(a: PNG, b: PNG): number {
  return diffRatio(crop(a, MOTION_VIEW), crop(b, MOTION_VIEW));
}

/** The leftmost column of the crop that holds dark text, or null when it holds none. */
export function textLeftEdge(image: PNG): number | null {
  const view = crop(image, MOTION_VIEW);
  for (let x = 0; x < view.width; x++) {
    for (let y = 0; y < view.height; y++) {
      const {r, g, b} = pixelAt(view, x, y);
      if (r < 128 && g < 128 && b < 128) return x;
    }
  }
  return null;
}
