import {Circle, makeScene2D} from '@canvas-commons/2d';
import {all, createRef, waitFor} from '@canvas-commons/core';

export default makeScene2D(function* (view) {
  const circle = createRef<Circle>();
  view.add(<Circle ref={circle} size={100} fill="red" />);
  yield* all(circle().scale(2, 1), waitFor(1));
});
