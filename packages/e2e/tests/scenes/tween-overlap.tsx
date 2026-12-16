import {
  blur,
  Circle,
  Img,
  Latex,
  Line,
  makeScene2D,
  Node,
  Path,
  Rect,
  SVG,
  Txt,
} from '@canvas-commons/2d';
import {all, createRef, waitFor} from '@canvas-commons/core';

function square(size: number, fill: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="${fill}"/></svg>`;
}

function image(fill: string) {
  return `data:image/svg+xml,${encodeURIComponent(square(120, fill))}`;
}

/** Green marks the result of the newer tweens, red the one of the older ones. */
export default makeScene2D(function* (view) {
  const size = createRef<Rect>();
  const line = createRef<Line>();
  const path = createRef<Path>();
  const text = createRef<Txt>();
  const filtered = createRef<Rect>();
  const cell = createRef<Node>();
  const axis = createRef<Circle>();
  const picture = createRef<Img>();
  const vector = createRef<SVG>();
  const formula = createRef<Latex>();

  view.fill('#141414');
  const cells = [
    <>
      <Rect size={[140, 200]} stroke={'green'} lineWidth={2} />
      <Rect ref={size} layout size={60} fill={'white'} />
    </>,
    <>
      <Rect x={50} size={[4, 80]} fill={'green'} />
      <Line
        ref={line}
        points={[
          [-100, 0],
          [0, 0],
        ]}
        stroke={'white'}
        lineWidth={12}
      />
    </>,
    <>
      <Rect x={50} size={[4, 80]} fill={'green'} />
      <Path
        ref={path}
        data={'M -100 0 L 0 0'}
        stroke={'white'}
        lineWidth={12}
      />
    </>,
    <Txt ref={text} text={'start'} fill={'white'} fontSize={60} />,
    <Rect ref={filtered} size={120} fill={'white'} filters={[blur(0)]} />,
    <>
      <Circle position={[100, 100]} size={60} stroke={'green'} lineWidth={2} />
      <Node ref={cell}>
        <Node rotation={90}>
          <Circle ref={axis} size={40} fill={'white'} />
        </Node>
      </Node>
    </>,
    <Img ref={picture} src={image('white')} />,
    <SVG ref={vector} svg={square(60, 'white')} />,
    <Latex ref={formula} tex={'a'} fill={'white'} fontSize={80} />,
  ];
  view.add(
    cells.map((content, index) => (
      <Node x={((index % 3) - 1) * 550} y={(Math.floor(index / 3) - 1) * 330}>
        {content}
      </Node>
    )),
  );

  yield all(
    size().size(200, 2),
    line().points(
      [
        [-100, 0],
        [200, 0],
      ],
      2,
    ),
    path().data('M -100 0 L 200 0', 2),
    text().text('older', 2),
    filtered().filters([blur(40)], 2),
    axis().y(-100, 2),
    picture().src(image('red'), 2),
    vector().svg(square(200, 'red'), 2),
    formula().tex('older', 2),
  );
  yield* waitFor(0.3);
  yield* all(
    size().width(140, 0.5),
    line().points(
      [
        [-100, 0],
        [50, 0],
      ],
      0.5,
    ),
    path().data('M -100 0 L 50 0', 0.5),
    text().text('newer', 0.5),
    filtered().filters.blur(4, 0.5),
    axis().y.relativeTo(cell())(100, 0.5),
    picture().src(image('green'), 0.5),
    vector().svg(square(100, 'green'), 0.5),
    formula().tex('newer', 0.5),
  );
  yield* waitFor(1.7);
});
