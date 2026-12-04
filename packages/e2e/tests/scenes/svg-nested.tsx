import {Img, Rect, SVG, makeScene2D} from '@canvas-commons/2d';
import {all, waitFor} from '@canvas-commons/core';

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
const PERCENT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" fill="currentColor"><svg x="25%" y="10%" width="50%" height="80%" viewBox="0 0 10 10" preserveAspectRatio="none"><rect x="-5" y="2" width="20" height="2"/><rect x="2" y="2" width="2" height="20"/></svg></svg>`;
const ZERO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor"><svg x="50" y="50" width="0" height="20"><rect width="100" height="100"/></svg></svg>`;
const ASPECT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor"><svg width="200" height="80" viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="5"/><circle cx="5" cy="5" r="7"/></svg><svg y="100" width="200" height="80" viewBox="0 0 10 10" preserveAspectRatio="xMaxYMax slice"><circle cx="5" cy="5" r="4"/><rect x="0" y="0" width="5" height="5"/></svg></svg>`;
const INSIDE = document('<rect id="r" x="10" y="10" width="30" height="30"/>');
const OUTSIDE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor"><rect id="r" x="140" y="140" width="40" height="40"/></svg>`;

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const svg = (source: string, x: number, y: number) =>
    new SVG({svg: source, fill: '#000000', width: SIZE, x, y});
  const browser = (source: string, x: number, y: number) => (
    <Img
      src={`data:image/svg+xml,${encodeURIComponent(source)}`}
      width={SIZE}
      x={x}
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
  view.add(browser(BAR, 480, -360));
  view.add(needle);
  view.add(
    browser(
      document(`<g transform="translate(10 50) rotate(45)">${NEEDLE}</g>`),
      480,
      0,
    ),
  );
  view.add(svg(OVERFLOW, -480, 360));
  view.add(browser(OVERFLOW, 480, 360));

  view.add(svg(PERCENT, -160, -360));
  view.add(browser(PERCENT, 160, -360));
  view.add(svg(ZERO, -800, -360));
  view.add(browser(ZERO, 800, -360));
  view.add(svg(ASPECT, -160, 0));
  view.add(browser(ASPECT, 160, 0));
  const leaving = svg(INSIDE, -160, 360);
  view.add(leaving);
  view.add(browser(OUTSIDE, 160, 360));
  const entering = svg(OUTSIDE, -800, 0);
  view.add(entering);
  view.add(browser(INSIDE, 800, 0));

  for (const shape of needle.getChildrenById('needle')) {
    shape.rotation(45);
  }
  yield* all(
    tweened.svg(BAR, 1),
    leaving.svg(OUTSIDE, 1),
    entering.svg(INSIDE, 1),
  );
  yield* waitFor(0.5);
});
