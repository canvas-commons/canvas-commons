import {Img, Latex, Rect, makeScene2D} from '@canvas-commons/2d';
import {all, waitFor} from '@canvas-commons/core';

const FORMULAS = [
  {
    tex: '\\left\\{\\rule{0pt}{3cm}\\right\\}',
    fontSize: 48,
    x: -840,
    referenceX: -600,
    y: -200,
  },
  {
    tex: 'x\\xrightarrow{\\text{label}}y',
    fontSize: 96,
    x: -480,
    referenceX: 480,
    y: 380,
  },
];

const EDITS = [
  {from: '\\left( a \\right)', to: '\\left( \\frac{a}{b} \\right)', y: -200},
  {
    from: '\\left\\{ a \\right\\}',
    to: '\\left\\{ \\rule{0pt}{2cm} a \\right\\}',
    y: 60,
  },
];

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  for (const {tex, fontSize, x, referenceX, y} of FORMULAS) {
    const latex = new Latex({tex, fill: '#000000', fontSize, x, y});
    view.add(latex);
    view.add(
      <Img
        src={`data:image/svg+xml,${encodeURIComponent(latex.svg())}`}
        size={latex.size()}
        x={referenceX}
        y={y}
      />,
    );
  }

  const edited = EDITS.map(({from, to, y}) => {
    const latex = new Latex({tex: from, fill: '#000000', fontSize: 48, y});
    view.add(latex);
    view.add(<Latex tex={to} fill="#000000" fontSize={48} x={480} y={y} />);
    return latex;
  });
  yield* all(...edited.map((latex, i) => latex.tex(EDITS[i].to, 1)));
  yield* waitFor(0.5);
});
