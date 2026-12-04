import {Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {waitFor} from '@canvas-commons/core';

const LINE_HEIGHT = 120;

function preLine(y: number, width: number, letterSpacing = 0) {
  return (
    <Rect
      y={y}
      width={width}
      height={LINE_HEIGHT}
      stroke="#999999"
      lineWidth={2}
    >
      <Txt
        width={width}
        textWrap="pre"
        textAlign="right"
        fontSize={88}
        lineHeight={LINE_HEIGHT}
        letterSpacing={letterSpacing}
        fill="#222222"
        text="ab  "
      />
    </Rect>
  );
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  view.add(preLine(-300, 600));
  view.add(preLine(0, 600, 24));
  view.add(preLine(300, 120));
  yield* waitFor(0.1);
});
