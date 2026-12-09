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
export interface MotionStart {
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
  const starts = captureNodes(nodes);
  mutator();
  const progress = createSignal(0);
  offsetFrom(view, owner, starts, progress, interpolation);
  return {
    progress,
    release: () => {
      view.boxOffsets.release(progress);
      progress.context.dispose();
    },
  };
}

/** How each of `nodes` is drawn now. */
export function captureNodes(nodes: Iterable<Node>): Map<Node, MotionStart> {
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
  return starts;
}

/** Offset each node of `starts` that moved back to where it was drawn. */
export function offsetFrom(
  view: View2D,
  owner: Node,
  starts: ReadonlyMap<Node, MotionStart>,
  progress: SimpleSignal<number>,
  interpolation: InterpolationFunction<Vector2>,
) {
  const deltas = new Map<Node, BoxDelta>();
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

  const offset = (node: Node, delta: BoxDelta) =>
    view.boxOffsets.push(node, {...delta, progress, interpolation});
  for (const [node, delta] of deltas) {
    offset(node, delta);
  }
  const offsetFree = (node: Node, start: MotionStart) => {
    const size = start.box.size.sub(node.motionBox().size);
    if (!size.exactlyEquals(Vector2.zero)) {
      offset(node, {...NoDelta, size});
    }
    const move = start.box.position.sub(node.motionBox().position);
    if (!move.exactlyEquals(Vector2.zero)) {
      offset(node, {...NoDelta, move});
    }
  };
  // A node with a new parent starts at its world pose.
  const offsetMoved = (node: Node, start: MotionStart) => {
    if (!node.parent()) {
      return;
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
  };
  const offsetFlex = (node: Node, start: MotionStart) => {
    const delta = boxDelta(start.box, node.motionBox());
    if (delta) {
      offset(node, {...NoDelta, ...delta});
    }
  };
  // A box is measured in the drawn space of its ancestors, so each parent is
  // offset before its children.
  const byDepth = [...starts].sort(([a], [b]) => depth(a) - depth(b));
  for (const [node, start] of byDepth) {
    const flex = !node.isLayoutRoot();
    if (
      node.parent() !== start.parent ||
      node.motionParent() !== start.motionParent ||
      flex !== start.flex
    ) {
      offsetMoved(node, start);
    } else {
      (flex ? offsetFlex : offsetFree)(node, start);
    }
  }
}
