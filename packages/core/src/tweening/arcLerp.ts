import {Vector2} from '../types/Vector';
import {clamp, map} from './interpolationFunctions';

export function arcLerp(
  value: number,
  reverse: boolean,
  ratio: number,
): Vector2 {
  let flip = reverse;
  if (ratio > 1) {
    ratio = 1 / ratio;
  } else {
    flip = !flip;
  }

  const normalized = flip
    ? Math.acos(clamp(-1, 1, 1 - value))
    : Math.asin(value);
  const radians = map(normalized, map(0, Math.PI / 2, value), ratio);

  let xValue = Math.sin(radians);
  let yValue = 1 - Math.cos(radians);
  if (reverse) {
    [xValue, yValue] = [yValue, xValue];
  }

  return new Vector2(xValue, yValue);
}
