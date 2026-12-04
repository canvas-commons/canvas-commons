import {Latex, Path, Rect, SVG, makeScene2D, morph} from '@canvas-commons/2d';
import {all, waitFor} from '@canvas-commons/core';

function ring(outer: number, inner: number) {
  return (
    `M${-outer},0A${outer},${outer},0,1,1,${outer},0A${outer},${outer},0,1,1,${-outer},0Z` +
    `M${-inner},0A${inner},${inner},0,1,0,${inner},0A${inner},${inner},0,1,0,${-inner},0Z`
  );
}

function document(path: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" fill="currentColor"><path id="ring" d="${path}"/></svg>`;
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const glyph = new Latex({tex: '{{a}}+{{b}}', fill: '#000000', y: -390});
  const digit = new Latex({tex: '{{9}}', fill: '#000000', y: -130});
  const path = new Path({data: ring(60, 30), fill: '#000000', y: 130});
  const svg = new SVG({
    svg: document(ring(60, 30)),
    fill: '#000000',
    width: 200,
    y: 390,
  });
  view.add([glyph, digit, path, svg]);

  yield* all(
    glyph.replace(1, morph('b', 'd')),
    digit.replace(1, morph('9', '6')),
    path.data(ring(70, 45), 1),
    svg.svg(document(ring(80, 50)), 1),
  );
  yield* waitFor(0.5);
});
