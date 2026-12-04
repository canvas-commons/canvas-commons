import {
  BBox,
  InterpolationFunction,
  SimpleSignal,
  Vector2,
  createSignal,
} from '@canvas-commons/core';
import {BoxDelta, NoDelta, boxDelta, turnDelta} from './layoutMotion';
import type {Node} from './Node';
import type {View2D} from './View2D';

/** How a node is drawn before the mutation of a layout transition. */
interface MotionStart {
  readonly parent: Node | null;
  readonly motionParent: Node | null;
  readonly flex: boolean;
  readonly box: BBox;
  readonly parentToWorld: DOMMatrix | undefined;
  readonly localToParent: DOMMatrix;
}

function depth(node: Node): number {
  let count = 0;
  for (let parent = node.parent(); parent; parent = parent.parent()) {
    count++;
  }
  return count;
}

/** Where a child entering between `before` and `after` starts on the main axis. */
function openingEdge(
  before: BBox | undefined,
  after: BBox | undefined,
  center: number,
  axis: 'x' | 'y',
): number | null {
  const span = (box: BBox): [number, number] =>
    axis === 'x' ? [box.left, box.right] : [box.top, box.bottom];
  if (before && after) {
    const [beforeLow, beforeHigh] = span(before);
    const [afterLow, afterHigh] = span(after);
    return beforeLow <= afterLow
      ? (beforeHigh + afterLow) / 2
      : (afterHigh + beforeLow) / 2;
  }
  const neighbor = before ?? after;
  if (!neighbor) {
    return null;
  }
  const [low, high] = span(neighbor);
  return center >= neighbor.center[axis] ? high : low;
}

/** Offset each of `nodes` that `mutator` moves back to where it was drawn. */
export function offsetNodes(
  view: View2D,
  owner: Node,
  nodes: Iterable<Node>,
  mutator: () => void,
  interpolation: InterpolationFunction<Vector2>,
): {progress: SimpleSignal<number>; release: () => void} {
  const starts = new Map<Node, MotionStart>();
  for (const node of nodes) {
    const parent = node.parent();
    starts.set(node, {
      parent,
      motionParent: node.motionParent(),
      flex: !node.isLayoutRoot(),
      box: node.motionBox(),
      parentToWorld: parent?.localToWorld(),
      localToParent: node.localToParent(),
    });
  }
  mutator();

  const deltas = new Map<Node, BoxDelta>();
  const moved: Node[] = [];
  const free: Node[] = [];
  for (const [node, start] of starts) {
    const flex = !node.isLayoutRoot();
    if (
      node.parent() !== start.parent ||
      node.motionParent() !== start.motionParent ||
      flex !== start.flex
    ) {
      moved.push(node);
      continue;
    }
    const delta = boxDelta(start.box, node.motionBox());
    if (!flex) {
      free.push(node);
    }
    if (delta) {
      deltas.set(
        node,
        flex ? {...NoDelta, ...delta} : {...NoDelta, size: delta.size},
      );
    }
  }
  for (const node of new Set([owner, ...starts.keys()])) {
    const placement = node.flexPlacement();
    if (!placement) {
      continue;
    }
    const {children, axis} = placement;
    const drawn = (siblings: readonly Node[]) => {
      const sibling = siblings.find(sibling => starts.has(sibling));
      return sibling ? starts.get(sibling)?.box : undefined;
    };
    children.forEach((child, index) => {
      if (starts.has(child)) {
        return;
      }
      const box = child.motionBox();
      const edge = openingEdge(
        drawn(children.slice(0, index).reverse()),
        drawn(children.slice(index + 1)),
        box.center[axis],
        axis,
      );
      if (edge !== null) {
        const position = new Vector2();
        position[axis] = edge - box.center[axis];
        deltas.set(child, {...NoDelta, position});
      }
    });
  }

  const progress = createSignal(0);
  const offset = (node: Node, delta: BoxDelta) =>
    view.boxOffsets.push(node, {...delta, progress, interpolation});
  for (const [node, delta] of deltas) {
    offset(node, delta);
  }
  // A free position can read drawn sizes, so it is measured with them offset.
  for (const node of free) {
    const start = starts.get(node);
    const move = start?.box.position.sub(node.motionBox().position);
    if (move && !move.exactlyEquals(Vector2.zero)) {
      offset(node, {...NoDelta, move});
    }
  }

  // A node with a new parent starts at its world pose. Its parent is offset
  // first, because the node is measured in the drawn space of its parent.
  for (const node of moved.sort((a, b) => depth(a) - depth(b))) {
    const start = starts.get(node);
    if (!start || !node.parent()) {
      continue;
    }
    const from = node
      .worldToParent()
      .multiply(
        start.parentToWorld?.multiply(start.localToParent) ??
          start.localToParent,
      );
    offset(node, {
      ...NoDelta,
      ...turnDelta(from, node.localToParent()),
      size: start.box.size.sub(node.motionBox().size),
    });
    const to = node.localToParent();
    offset(node, {
      ...NoDelta,
      move: new Vector2(from.e - to.e, from.f - to.f),
    });
  }

  return {progress, release: () => view.boxOffsets.release(progress)};
}
