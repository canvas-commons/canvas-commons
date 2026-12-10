import {Latex, Rect, insert, makeScene2D} from '@canvas-commons/2d';
import {all, createSignal, waitFor} from '@canvas-commons/core';

const MOD = '\\text{ mod } 5';
const ROWS = [-270, 0, 270];

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  const n = createSignal(1);

  const rows = ROWS.map(y => {
    const latex = new Latex({
      tex: () => `{{n=}}{{${Math.round(n())}}}`,
      fill: '#000000',
      fontSize: 80,
      x: -480,
      y,
    });
    view.add(latex);
    view.add(
      <Latex tex={`n=3${MOD}`} fill="#000000" fontSize={80} x={480} y={y} />,
    );
    return latex;
  });
  const [tweened, edited, mapped] = rows;

  yield* n(10, 0.5);
  yield* all(
    tweened.tex(`{{n=}}{{10}}{{${MOD}}}`, 1),
    edited.edit(1)`n=10${insert(MOD)}`,
    mapped.map(`{{n=}}{{10}}{{${MOD}}}`, [[0], [1, 2]], 1),
  );
  for (const latex of rows) {
    latex.tex(() => `{{n=}}{{${Math.round(n())}}}{{${MOD}}}`);
  }
  yield* n(3, 1);
  yield* waitFor(0.5);
});
