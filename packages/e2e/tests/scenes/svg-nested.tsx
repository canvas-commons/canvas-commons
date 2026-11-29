import {Img, Rect, SVG, makeScene2D} from '@canvas-commons/2d';
import {waitFor} from '@canvas-commons/core';

const SIZE = 300;

function document(content: string, viewport = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor"><svg x="50" y="50" width="100" height="100" ${viewport}>${content}</svg></svg>`;
}

const BARS = document(
  '<rect id="a" x="10" y="0" width="20" height="160"/><rect id="b" x="40" y="0" width="20" height="160"/><rect id="c" x="70" y="0" width="20" height="160"/>',
);
const BAR = document(
  '<rect id="b" x="40" y="-60" width="20" height="160"/><circle id="dot" cx="20" cy="80" r="15"/>',
);
const NEEDLE = '<path id="needle" d="M0 -8 L80 0 L0 8 Z"/>';
const OVERFLOW = document(
  '<rect x="40" y="-40" width="20" height="180"/>',
  'overflow="visible"',
);

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const svg = (source: string, x: number, y: number) =>
    new SVG({svg: source, fill: '#000000', width: SIZE, x, y});
  const browser = (source: string, y: number) => (
    <Img
      src={`data:image/svg+xml,${encodeURIComponent(source)}`}
      size={SIZE}
      x={480}
      y={y}
    />
  );

  const tweened = svg(BARS, -480, -360);
  const needle = svg(
    document(`<g transform="translate(10 50)">${NEEDLE}</g>`),
    -480,
    0,
  );
  view.add(tweened);
  view.add(browser(BAR, -360));
  view.add(needle);
  view.add(
    browser(
      document(`<g transform="translate(10 50) rotate(45)">${NEEDLE}</g>`),
      0,
    ),
  );
  view.add(svg(OVERFLOW, -480, 360));
  view.add(browser(OVERFLOW, 360));

  for (const shape of needle.getChildrenById('needle')) {
    shape.rotation(45);
  }
  yield* tweened.svg(BAR, 1);
  yield* waitFor(0.5);
});
