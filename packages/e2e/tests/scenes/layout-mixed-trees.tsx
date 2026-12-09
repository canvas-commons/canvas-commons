import {Layout, Node, Rect, makeScene2D} from '@canvas-commons/2d';
import {createRef, linear, waitFor} from '@canvas-commons/core';

const LEFT = -480;
const RIGHT = 480;
const GRAY = '#888888';
const GREEN = '#00aa00';
const BLUE = '#0000ff';
const RED = '#ff0000';

function box(fill: string, x = 0, y = 0) {
  return <Rect size={100} x={x} y={y} fill={fill} />;
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const insertRow = createRef<Layout>();
  view.add(
    <Layout ref={insertRow} layout direction="row" gap={20} x={LEFT} y={-420}>
      {box(GRAY)}
      {box(GRAY)}
    </Layout>,
  );

  const removed = createRef<Rect>();
  view.add(
    <Layout layout direction="row" gap={20} x={LEFT} y={-260}>
      {box(GRAY)}
      <Node>
        <Rect ref={removed} size={100} fill={RED} />
        {box(BLUE)}
      </Node>
      {box(GRAY)}
    </Layout>,
  );

  const wrapper = createRef<Node>();
  const wrapperTarget = createRef<Layout>();
  view.add(
    <Layout layout direction="row" gap={20} x={LEFT} y={-100}>
      {box(GRAY)}
      <Node ref={wrapper}>
        {box(GREEN)}
        {box(BLUE)}
      </Node>
      {box(GRAY)}
    </Layout>,
  );
  view.add(
    <Layout ref={wrapperTarget} layout direction="row" gap={20} x={LEFT} y={60}>
      {box(GRAY)}
    </Layout>,
  );

  const freeRemoved = createRef<Rect>();
  view.add(
    <Node x={RIGHT} y={-260}>
      <Rect ref={freeRemoved} size={100} fill={RED} />
    </Node>,
  );

  const freeWrapper = createRef<Node>();
  const freeTarget = createRef<Layout>();
  view.add(<Node ref={freeWrapper}>{box(GREEN, RIGHT - 200, -100)}</Node>);
  view.add(
    <Layout ref={freeTarget} layout direction="row" gap={20} x={RIGHT} y={60}>
      {box(GRAY)}
    </Layout>,
  );

  const moved = createRef<Rect>();
  const moveTarget = createRef<Layout>();
  view.add(
    <Layout layout direction="row" gap={20} x={RIGHT} y={220}>
      {box(GRAY)}
      <Rect ref={moved} size={100} fill={GREEN} />
      {box(GRAY)}
    </Layout>,
  );
  view.add(
    <Layout ref={moveTarget} layout direction="row" gap={20} x={RIGHT} y={380}>
      {box(GRAY)}
      {box(GRAY)}
    </Layout>,
  );

  yield insertRow().insert(
    [<Node>{box(GREEN)}</Node>, box(GREEN)],
    1,
    1,
    linear,
  );
  yield view.add(<Node>{box(GREEN, RIGHT, -420)}</Node>, 1, linear);
  yield removed().remove(1, linear);
  yield freeRemoved().remove(1, linear);
  yield wrapper().transitionTo(wrapperTarget(), 1, linear);
  yield freeWrapper().transitionTo(freeTarget(), 1, linear);
  yield moveTarget().insert(moved(), 1, 1, linear);
  yield* waitFor(1.5);
});
