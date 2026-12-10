import {Layout, Rect, makeScene2D} from '@canvas-commons/2d';
import {
  ThreadGenerator,
  all,
  cancel,
  createRef,
  delay,
  linear,
  waitFor,
} from '@canvas-commons/core';

const GRAY = '#888888';

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const padded = createRef<Rect>();
  view.add(
    <Rect
      ref={padded}
      layout
      size={[200, 400]}
      padding={80}
      x={-700}
      y={-250}
      fill="#ff0000"
    />,
  );

  const grower = createRef<Rect>();
  view.add(
    <Layout layout direction="row" width={400} height={100} x={-100} y={-350}>
      <Rect ref={grower} grow={1} width={50} height={100} fill="#00aa00" />
    </Layout>,
  );

  const cancelled = createRef<Rect>();
  view.add(
    <Layout layout direction="row" width={400} height={100} x={-100} y={-200}>
      <Rect ref={cancelled} grow={1} width={50} height={100} fill="#00aaaa" />
    </Layout>,
  );

  const middle = createRef<Rect>();
  view.add(
    <Layout layout direction="row" gap={20} x={-100} y={100}>
      <Rect width={100} height={100} fill={GRAY} />
      <Rect ref={middle} width={100} height={100} fill="#0000ff" />
      <Rect width={100} height={100} fill={GRAY} />
    </Layout>,
  );

  const content = createRef<Rect>();
  view.add(
    <Rect layout padding={20} x={600} y={-250} fill="#ff8800">
      <Rect ref={content} width={100} height={100} fill="#0000ff" />
    </Rect>,
  );

  const bar = createRef<Rect>();
  view.add(
    <Rect
      ref={bar}
      bottomLeft={() => [-900, 400]}
      width={0}
      height={24}
      fill="#aa00aa"
    />,
  );

  const interrupted: ThreadGenerator = yield cancelled().size(
    [100, 100],
    1,
    linear,
  );
  yield* all(
    padded().size(0, 1, linear),
    padded().padding(0, 1, linear),
    grower().size([100, 100], 1, linear),
    middle().width(300, 1, linear),
    content().size(200, 1, linear),
    bar().width(800, 1, linear),
    delay(0.25, () => cancel(interrupted)),
  );
  yield* waitFor(0.5);
});
