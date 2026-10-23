import {Latex, SVG, makeScene2D} from '@canvas-commons/2d';
import {all, createRef, waitFor} from '@canvas-commons/core';

const SQUARE =
  '<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#e13238"/></svg>';
const CIRCLE =
  '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#e13238"/></svg>';

export default makeScene2D(function* (view) {
  const tex = createRef<Latex>();
  const svg = createRef<SVG>();
  view.add(
    <>
      <Latex
        ref={tex}
        tex="{{x}}+{{y}}"
        fill="#e13238"
        fontSize={96}
        y={-200}
      />
      <SVG ref={svg} svg={SQUARE} size={200} x={500} y={-200} />
    </>,
  );
  view.add(
    <>
      {tex().clone({y: 200})}
      {svg().clone({y: 200})}
    </>,
  );

  yield* waitFor(0.5);
  yield* all(tex().tex('{{x}}+{{y}}+z', 1), svg().svg(CIRCLE, 1));
  yield* waitFor(0.5);
});
