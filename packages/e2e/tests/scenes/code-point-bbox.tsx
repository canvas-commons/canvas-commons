import {
  Code,
  CodePoint,
  CodeRange,
  Rect,
  makeScene2D,
  word,
} from '@canvas-commons/2d';
import {createRef, waitFor} from '@canvas-commons/core';

const COLUMN_WIDTH = 640;
const ROW_HEIGHT = 360;
const FONT_SIZE = 48;
const CARET_MIN_WIDTH = 4;

const Cases: {code: string; point: CodePoint; selection?: CodeRange[]}[] = [
  {code: 'ab\ncde', point: [0, 2]},
  {
    code: 's = "你好"; // ok\n\nx',
    point: [1, 0],
    selection: [word(0, 10, 5)],
  },
  {code: '\nab', point: [0, 0]},
  {code: 'ab\n', point: [1, 0]},
  {code: '', point: [0, 0]},
  {code: '\n', point: [1, 0]},
];

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  Cases.forEach(({code, point, selection}, index) => {
    const ref = createRef<Code>();
    const x = ((index % 3) - 1) * COLUMN_WIDTH;
    const y = (Math.floor(index / 3) - 0.5) * ROW_HEIGHT;
    view.add(
      <Code
        ref={ref}
        x={x}
        y={y}
        fontFamily="monospace"
        fontSize={FONT_SIZE}
        fill="#000000"
        code={code}
        {...(selection ? {selection} : {})}
      />,
    );
    view.add(
      <Rect
        stroke="#bbbbbb"
        lineWidth={1}
        position={() => ref().position()}
        size={() => ref().size()}
      />,
    );
    view.add(
      <Rect
        fill="#ff0000"
        opacity={0.6}
        position={() => ref().position().add(ref().getPointBBox(point).center)}
        size={() => {
          const box = ref().getPointBBox(point);
          return [Math.max(box.width, CARET_MIN_WIDTH), box.height];
        }}
      />,
    );
  });

  yield* waitFor(0.1);
});
