import {
  Code,
  Img,
  Latex,
  Layout,
  Node,
  Rect,
  makeScene2D,
} from '@canvas-commons/2d';
import {
  ThreadGenerator,
  all,
  createRef,
  linear,
  waitFor,
} from '@canvas-commons/core';

const GRAY = '#888888';
const BOX = {width: 100, height: 60};
const SQUARE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="black"/></svg>',
)}`;

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const retargeted = createRef<Rect>();
  view.add(
    <Rect ref={retargeted} layout {...BOX} x={-600} y={-420} fill="#ff0000" />,
  );

  const edited = createRef<Layout>();
  const widened = createRef<Rect>();
  view.add(
    <Layout ref={edited} layout direction="row" x={-600} y={-300}>
      <Rect ref={widened} {...BOX} fill={GRAY} />
      <Rect {...BOX} fill="#0000ff" />
    </Layout>,
  );

  const destination = createRef<Layout>();
  const mover = createRef<Rect>();
  view.add(
    <Layout layout direction="row" gap={10} x={-700} y={-180}>
      <Rect width={60} height={60} fill={GRAY} />
      <Rect ref={mover} width={60} height={60} fill="#00aa00" />
    </Layout>,
  );
  view.add(
    <Layout ref={destination} layout direction="row" gap={10} x={-300} y={-180}>
      <Rect width={60} height={60} fill={GRAY} />
    </Layout>,
  );

  const insertRow = createRef<Layout>();
  const insertWidened = createRef<Rect>();
  view.add(
    <Layout ref={insertRow} layout direction="row" x={-500} y={-60}>
      <Rect ref={insertWidened} {...BOX} fill="#00aaaa" />
      <Rect {...BOX} fill={GRAY} />
    </Layout>,
  );

  const removed = createRef<Rect>();
  const removeWidened = createRef<Rect>();
  view.add(
    <Layout layout direction="row" x={-500} y={60}>
      <Rect ref={removeWidened} {...BOX} fill="#00aaaa" />
      <Rect ref={removed} {...BOX} fill={GRAY} />
    </Layout>,
  );

  const cloned = createRef<Rect>();
  view.add(
    <Layout layout direction="row" x={-600} y={180}>
      <Rect ref={cloned} {...BOX} fill="#aa00aa" />
    </Layout>,
  );

  const card = createRef<Rect>();
  view.add(
    <Rect
      ref={card}
      layout
      padding={10}
      gap={10}
      alignItems="center"
      x={-600}
      y={300}
      fill="#ff8800"
    >
      <Latex tex="x" fontSize={40} fill="#000000" />
      <Img src={SQUARE} width={40} />
      <Code code="a" fontSize={30} fill="#000000" highlighter={null} />
    </Rect>,
  );

  const free = createRef<Rect>();
  view.add(
    <Layout layout direction="row" x={-600} y={420}>
      <Rect {...BOX} fill={GRAY} />
      <Rect
        ref={free}
        layout={false}
        width={60}
        height={60}
        x={200}
        fill="#ffcc00"
      />
      <Rect {...BOX} fill={GRAY} />
    </Layout>,
  );

  const locked = createRef<Rect>();
  view.add(
    <Layout layout width={300} x={400} y={-300}>
      <Rect ref={locked} grow={1} width={100} height={60} fill={GRAY} />
    </Layout>,
  );
  locked().lockLayout();
  view.add(
    <Layout layout width={500} x={400} y={-180}>
      {locked().snapshotClone({size: [100, 60], fill: '#0000ff'})}
    </Layout>,
  );

  const transferred = createRef<Rect>();
  const arrival = createRef<Layout>();
  view.add(
    <Layout layout direction="row" gap={10} x={600} y={60}>
      <Rect width={60} height={60} fill={GRAY} />
      <Rect ref={transferred} width={60} height={60} fill="#aa00aa" />
    </Layout>,
  );
  view.add(
    <Layout ref={arrival} layout direction="row" gap={10} x={600} y={180}>
      <Rect width={60} height={60} fill={GRAY} />
    </Layout>,
  );

  const skewed = createRef<Rect>();
  view.add(
    <Node skew={[30, 0]}>
      <Rect
        ref={skewed}
        width={60}
        height={60}
        position={[700, -420]}
        fill="#00aaaa"
      />
    </Node>,
  );

  const compound = createRef<Rect>();
  view.add(
    <Rect ref={compound} layout size={100} x={500} y={380} fill="#00aa00" />,
  );

  yield compound().size([300, 300], 2, linear);
  yield (function* (): ThreadGenerator {
    yield* waitFor(0.5);
    yield* compound().width(80, 0.25, linear);
  })();
  yield (function* (): ThreadGenerator {
    yield* waitFor(0.5);
    yield* transferred().transitionTo(arrival(), 0.25, linear);
  })();
  yield (function* (): ThreadGenerator {
    yield retargeted().width(300, 2);
    yield* waitFor(1);
    yield* retargeted().width(100, 1);
  })();
  yield (function* (): ThreadGenerator {
    yield* waitFor(0.5);
    view.add(cloned().snapshotClone({position: [200, 180]}));
  })();

  yield* all(
    edited().editLayout(1, node => node.gap(100), linear),
    widened().width(200, 1, linear),
    mover().transitionTo(destination(), 1, linear),
    mover().width(160, 1, linear),
    insertRow().insert(<Rect {...BOX} fill={GRAY} />, 1, 1, linear),
    insertWidened().width(200, 1, linear),
    removed().remove(1, linear),
    removeWidened().width(200, 1, linear),
    cloned().width(300, 1, linear),
    card().padding(40, 1, linear),
    free().size(120, 1, linear),
    transferred().remove(1, linear),
    skewed().transitionTo(view, 1, linear),
  );
  yield* waitFor(1.5);
});
