import {Page} from 'playwright';

/** The part of a run of non-space characters one `fillText` drew that its clip lets through, in image pixels. */
export interface DrawnWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alpha: number;
}

/** The words drawn in one frame and what the scene's probe reported. */
export interface WordFrame {
  words: DrawnWord[];
  probe: unknown;
}

declare global {
  interface Window {
    e2eProbe?: () => unknown;
  }
}

/**
 * Play the loaded scene from its start, frame by frame at the preview rate,
 * and record the words each frame draws and what `window.e2eProbe`
 * returns after it.
 */
export async function playWords(page: Page): Promise<WordFrame[]> {
  return page.evaluate(async () => {
    const {player} = window.commons;
    const playback = window.commons.playback;
    player.deactivate();
    await document.fonts.ready;
    const size = window.commons.meta.getFullRenderingSettings().size;
    const canvas = document.createElement('canvas');
    canvas.width = size.x;
    canvas.height = size.y;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context.');

    type Box = {x0: number; y0: number; x1: number; y1: number};
    const fillText = context.fillText;
    const {save, restore, beginPath, rect, clip} = context;
    let words: DrawnWord[] = [];
    let path: Box | null = null;
    let clipped: Box | null = null;
    const saved: (Box | null)[] = [];
    const deviceBox = (
      matrix: DOMMatrix,
      [ax, ay]: readonly [number, number],
      [bx, by]: readonly [number, number],
    ): Box => {
      const xs = [ax, bx].flatMap(px =>
        [ay, by].map(py => matrix.a * px + matrix.c * py + matrix.e),
      );
      const ys = [ax, bx].flatMap(px =>
        [ay, by].map(py => matrix.b * px + matrix.d * py + matrix.f),
      );
      return {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      };
    };
    const within = (box: Box, bounds: Box | null): Box | null => {
      if (!bounds) return box;
      const cut = {
        x0: Math.max(box.x0, bounds.x0),
        y0: Math.max(box.y0, bounds.y0),
        x1: Math.min(box.x1, bounds.x1),
        y1: Math.min(box.y1, bounds.y1),
      };
      return cut.x1 > cut.x0 && cut.y1 > cut.y0 ? cut : null;
    };
    context.save = function (this: CanvasRenderingContext2D) {
      saved.push(clipped);
      save.call(this);
    };
    context.restore = function (this: CanvasRenderingContext2D) {
      clipped = saved.pop() ?? null;
      restore.call(this);
    };
    context.rect = function (
      this: CanvasRenderingContext2D,
      x: number,
      y: number,
      width: number,
      height: number,
    ) {
      path = deviceBox(this.getTransform(), [x, y], [x + width, y + height]);
      rect.call(this, x, y, width, height);
    };
    context.beginPath = function (this: CanvasRenderingContext2D) {
      path = null;
      beginPath.call(this);
    };
    context.clip = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (path) {
        clipped = within(path, clipped) ?? {x0: 0, y0: 0, x1: 0, y1: 0};
      }
      Reflect.apply(clip, this, args);
    };
    context.fillText = function (
      this: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
      maxWidth?: number,
    ) {
      const matrix = this.getTransform();
      for (const match of text.matchAll(/\S+/g)) {
        const left = x + this.measureText(text.slice(0, match.index)).width;
        const metrics = this.measureText(match[0]);
        const shown = within(
          deviceBox(
            matrix,
            [left, y - metrics.actualBoundingBoxAscent],
            [left + metrics.width, y + metrics.actualBoundingBoxDescent],
          ),
          clipped,
        );
        if (shown) {
          words.push({text: match[0], ...shown, alpha: this.globalAlpha});
        }
      }
      return maxWidth === undefined
        ? fillText.call(this, text, x, y)
        : fillText.call(this, text, x, y, maxWidth);
    };

    const frames: WordFrame[] = [];
    const grab = async () => {
      words = [];
      await playback.currentScene.render(context);
      frames.push({words, probe: window.e2eProbe?.() ?? null});
    };
    await playback.reset();
    await grab();
    while (!playback.finished) {
      await playback.progress();
      await grab();
    }
    return frames;
  });
}

/** Whether two word boxes share more than `share` of the smaller one's area. */
export function overlaps(a: DrawnWord, b: DrawnWord, share = 0.1): boolean {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (width <= 0 || height <= 0) return false;
  const area = (word: DrawnWord) => (word.x1 - word.x0) * (word.y1 - word.y0);
  return (width * height) / Math.min(area(a), area(b)) > share;
}

/** The words of `frame` whose top lies in the band `[top, bottom)`. */
export function wordsIn(
  frame: WordFrame,
  [top, bottom]: readonly [number, number],
  minAlpha = 0.25,
): DrawnWord[] {
  return frame.words.filter(
    word => word.alpha >= minAlpha && word.y0 >= top && word.y0 < bottom,
  );
}

/** The distinct baselines, rounded to whole pixels, that `words` sit on. */
export function lineCount(words: readonly DrawnWord[]): number {
  return new Set(words.map(word => Math.round(word.y1 / 4))).size;
}
