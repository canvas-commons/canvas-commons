import {Rect, SVG, makeScene2D} from '@canvas-commons/2d';
import {
  ThreadGenerator,
  all,
  cancel,
  delay,
  waitFor,
} from '@canvas-commons/core';

function document(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor"><svg x="50" y="50" width="100" height="100">${content}</svg></svg>`;
}

const BARS = document(
  '<rect id="a" x="10" y="0" width="20" height="160"/><rect id="b" x="40" y="0" width="20" height="160"/><rect id="c" x="70" y="0" width="20" height="160"/>',
);
const BAR = document(
  '<rect id="b" x="40" y="-60" width="20" height="160"/><circle id="dot" cx="20" cy="80" r="15"/>',
);

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const svg = (source: string, x: number, y: number, width = 140) =>
    new SVG({svg: source, fill: '#000000', width, x, y});

  const retargeted = svg(BARS, -480, -405);
  const cloned = svg(BARS, -480, -135);
  const cancelled = svg(BARS, -480, 135);
  const resized = svg(BARS, -480, 405);
  view.add([retargeted, cloned, cancelled, resized]);
  view.add([
    svg(BARS, 480, -405),
    svg(BAR, 480, -135),
    svg(BAR, 480, 135),
    svg(BAR, 480, 405, 200),
  ]);

  yield retargeted.svg(BAR, 1);
  yield delay(0.5, retargeted.svg(BARS, 1));

  yield cloned.svg(BAR, 1);
  yield delay(0.5, () => view.add(cloned.clone({x: 0})));

  const cancelledMorph = yield cancelled.svg(BAR, 1);
  yield (function* (): ThreadGenerator {
    yield* waitFor(0.5);
    cancel(cancelledMorph);
  })();

  yield* all(resized.svg(BAR, 1), delay(0.5, resized.width(200, 1)));
  yield* waitFor(0.5);
});
