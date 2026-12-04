import pixelmatch from 'pixelmatch';
import {PNG} from 'pngjs';

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Pixel {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function readPng(buffer: Buffer): PNG {
  return PNG.sync.read(buffer);
}

export function crop(image: PNG, region: Region): PNG {
  const result = new PNG({width: region.width, height: region.height});
  PNG.bitblt(
    image,
    result,
    region.x,
    region.y,
    region.width,
    region.height,
    0,
    0,
  );
  return result;
}

export function pixelAt(image: PNG, x: number, y: number): Pixel {
  const index = (image.width * y + x) * 4;
  return {
    r: image.data[index],
    g: image.data[index + 1],
    b: image.data[index + 2],
    a: image.data[index + 3],
  };
}

/** Fraction of pixels that differ, from 0 to 1. Both images must be the same size. */
export function diffRatio(a: PNG, b: PNG, threshold = 0.1): number {
  const changed = pixelmatch(a.data, b.data, null, a.width, a.height, {
    threshold,
  });
  return changed / (a.width * a.height);
}

/** Pixels whose color differs from `background` by more than `tolerance` in any channel. */
export function countForeground(
  image: PNG,
  background: Pixel,
  tolerance = 8,
): number {
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const pixel = pixelAt(image, x, y);
      if (
        Math.abs(pixel.r - background.r) > tolerance ||
        Math.abs(pixel.g - background.g) > tolerance ||
        Math.abs(pixel.b - background.b) > tolerance ||
        Math.abs(pixel.a - background.a) > tolerance
      ) {
        count++;
      }
    }
  }
  return count;
}

const INK = 128;
const NEAR_INK = 224;
const NEAR = 2;

/** Pixels inked in `image` with no ink within `NEAR` pixels in `reference`. */
export function strayInk(image: PNG, reference: PNG): number {
  const isInk = (png: PNG, x: number, y: number, limit: number) =>
    x >= 0 &&
    y >= 0 &&
    x < png.width &&
    y < png.height &&
    pixelAt(png, x, y).r < limit;
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (!isInk(image, x, y, INK)) continue;
      let near = false;
      for (let dy = -NEAR; dy <= NEAR && !near; dy++) {
        for (let dx = -NEAR; dx <= NEAR && !near; dx++) {
          near = isInk(reference, x + dx, y + dy, NEAR_INK);
        }
      }
      if (!near) count++;
    }
  }
  return count;
}

/** The box around every dark pixel, or null when there is none. */
export function inkBox(image: PNG): Region | null {
  let left = image.width;
  let top = image.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (pixelAt(image, x, y).r < 247) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return right < 0
    ? null
    : {x: left, y: top, width: right - left + 1, height: bottom - top + 1};
}
