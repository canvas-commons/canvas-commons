import {Img, Latex, Rect, makeScene2D} from '@canvas-commons/2d';
import {all, waitFor} from '@canvas-commons/core';

const NUMBERED = [
  {tex: 'E=mc^2 \\tag{1}', y: -400},
  {tex: 'y=x^2 \\tag*{$\\star$}', y: -250},
  {
    tex: '\\begin{align} a&=b \\label{first} \\tag{1} \\\\ c+d&=\\eqref{first} \\tag{2} \\end{align}',
    y: -60,
  },
];

const EDITS = [
  {from: 'E=mc^2', to: 'E=mc^2 \\tag{1}', y: 250},
  {from: 'E=mc^2 \\tag{1}', to: 'E=mc^2 \\tag{2}', y: 400},
];

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  for (const {tex, y} of NUMBERED) {
    const latex = new Latex({tex, fill: '#000000', x: -480, y});
    view.add(latex);
    view.add(
      <Img
        src={`data:image/svg+xml,${encodeURIComponent(latex.svg())}`}
        size={latex.size()}
        x={480}
        y={y}
      />,
    );
  }
  view.add(<Latex tex="E=mc^2" fill="#000000" x={-480} y={100} />);

  const edited = EDITS.map(({from, to, y}) => {
    const latex = new Latex({tex: from, fill: '#000000', y});
    view.add(latex);
    view.add(<Latex tex={to} fill="#000000" x={480} y={y} />);
    return latex;
  });
  yield* all(...edited.map((latex, i) => latex.tex(EDITS[i].to, 1)));
  yield* waitFor(0.5);
});
