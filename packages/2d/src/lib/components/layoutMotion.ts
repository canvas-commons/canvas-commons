import {
  BBox,
  InterpolationFunction,
  SimpleSignal,
  Vector2,
  map,
} from '@canvas-commons/core';
import type {Layout} from './Layout';
import type {Node} from './Node';

/** A difference from where a node is placed, in its box and its matrix. */
export interface BoxDelta {
  readonly position: Vector2;
  readonly size: Vector2;
  readonly move: Vector2;
  readonly rotation: number;
  readonly scale: Vector2;
  /** The tangent of a skew along x, applied after `scale`. */
  readonly shear: number;
}

/** A difference that decays as `progress` reaches 1. */
export interface BoxOffset extends BoxDelta {
  readonly progress: SimpleSignal<number>;
  readonly interpolation: InterpolationFunction<Vector2>;
}

/**
 * How far a layout draws its children at their own positions. While `size` is
 * set, flex measures the layout at that size and its children at `children`.
 */
export interface LayoutPin {
  readonly weight: () => number;
  readonly interpolation: InterpolationFunction<Vector2>;
  readonly size: Vector2 | null;
  readonly children: ReadonlyMap<Layout, Vector2> | null;
}

/** The scale of a child that enters or leaves `parent`: 0 is out, 1 is in. */
export interface LayoutPresence {
  readonly parent: Node;
  readonly weight: SimpleSignal<number>;
}

/** The box a child leaving `parent` keeps, from the center of `parent`. */
export interface LayoutExit {
  readonly parent: Node;
  readonly box: BBox;
}

/** A node the view draws above the scene, outside the clip and opacity of its parents. */
export interface LayoutFlight {
  /** The opacity of the parents the node left. */
  readonly opacity: number;
  readonly progress: SimpleSignal<number>;
}

/** The children a node places with flex, and the axis it places them along. */
export interface FlexPlacement {
  readonly children: readonly Node[];
  readonly axis: 'x' | 'y';
}

export const NoDelta: BoxDelta = {
  position: Vector2.zero,
  size: Vector2.zero,
  move: Vector2.zero,
  rotation: 0,
  scale: Vector2.one,
  shear: 0,
};

/** The part of `offset` along `axis`. */
export function alongAxis<T extends BoxDelta>(offset: T, axis: 'x' | 'y'): T {
  const flat = (value: Vector2) =>
    axis === 'x' ? new Vector2(value.x, 0) : new Vector2(0, value.y);
  return {
    ...offset,
    position: flat(offset.position),
    size: flat(offset.size),
    move: flat(offset.move),
  };
}

/** Add what is left of each offset. An offset of zero is not read. */
export function offsetBy(
  value: Vector2,
  offsets: readonly BoxOffset[],
  part: 'position' | 'size' | 'move',
): Vector2 {
  for (const offset of offsets) {
    const delta = offset[part];
    if (delta.x !== 0 || delta.y !== 0) {
      value = value.add(
        offset.interpolation(delta, Vector2.zero, offset.progress()),
      );
    }
  }
  return value;
}

/** A rotation, a scale factor and a shear that decay as `progress` reaches 1. */
export type TurnOffset = Pick<
  BoxOffset,
  'rotation' | 'scale' | 'shear' | 'progress'
>;

/** What is left of the rotation, the scale factor and the shear of each offset. */
export function offsetTurn(
  offsets: readonly TurnOffset[],
): Pick<BoxDelta, 'rotation' | 'scale' | 'shear'> {
  let rotation = 0;
  let scale = Vector2.one;
  let shear = 0;
  for (const offset of offsets) {
    if (offset.shear !== 0) {
      shear += map(offset.shear, 0, offset.progress());
    }
    if (offset.rotation !== 0) {
      rotation += map(offset.rotation, 0, offset.progress());
    }
    if (!offset.scale.exactlyEquals(Vector2.one)) {
      scale = scale.mul(
        Vector2.lerp(offset.scale, Vector2.one, offset.progress()),
      );
    }
  }
  return {rotation, scale, shear};
}

export function boxDelta(
  from: BBox,
  to: BBox,
): Pick<BoxDelta, 'position' | 'size'> | null {
  const position = new Vector2(from.x - to.x, from.y - to.y);
  const size = new Vector2(from.width - to.width, from.height - to.height);
  return position.exactlyEquals(Vector2.zero) &&
    size.exactlyEquals(Vector2.zero)
    ? null
    : {position, size};
}

/** The matrix as a rotation, then a scale, then a shear along x. */
function turnOf(
  matrix: DOMMatrix,
): Pick<BoxDelta, 'rotation' | 'scale' | 'shear'> {
  const {a, b, c, d} = matrix;
  const x = Math.hypot(a, b);
  return {
    rotation: Vector2.degrees(a, b),
    scale: new Vector2(x, x === 0 ? 0 : (a * d - b * c) / x),
    shear: x === 0 ? 0 : (a * c + b * d) / (x * x),
  };
}

/** The rotation, the scale factor and the shear that turn the matrix `to` into `from`. */
export function turnDelta(
  from: DOMMatrix,
  to: DOMMatrix,
): Pick<BoxDelta, 'rotation' | 'scale' | 'shear'> {
  const start = turnOf(from);
  const end = turnOf(to);
  const rotation = start.rotation - end.rotation;
  return {
    rotation: rotation - 360 * Math.round(rotation / 360),
    scale: new Vector2(
      end.scale.x === 0 ? 1 : start.scale.x / end.scale.x,
      end.scale.y === 0 ? 1 : start.scale.y / end.scale.y,
    ),
    shear: start.shear - end.shear,
  };
}
