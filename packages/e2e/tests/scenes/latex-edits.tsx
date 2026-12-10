import {
  Latex,
  LatexProps,
  Rect,
  UnitPose,
  insert,
  makeScene2D,
  morph,
  remove,
  useScene2D,
} from '@canvas-commons/2d';
import {
  ThreadGenerator,
  Vector2,
  all,
  cancel,
  createRef,
  createSignal,
  waitFor,
} from '@canvas-commons/core';
import type {LatexEditsProbe, LatexMoveCalls} from './latex-edits.probe';

const PMATRIX =
  '\\begin{pmatrix} {{a}} & {{b}} \\\\ {{c}} & {{d}} \\end{pmatrix}';
const PMATRIX_MAP: number[][] = [[1], [2], [0], [3], [4]];
const SUM = '{{x}}{{+y}}{{=3}}';

const Published: {resolve: (probe: LatexEditsProbe) => void} = {
  resolve: () => {},
};
window.latexEditsProbe = new Promise<LatexEditsProbe>(resolve => {
  Published.resolve = resolve;
});

const MoveCalls: LatexMoveCalls = {calls: 0, repeats: 0};
window.latexMoveCalls = MoveCalls;
const MoveProgress = new WeakMap<Vector2, Set<number>>();

function cell(index: number, target = false) {
  const column = (index % 2) * 2 + (target ? 1 : 0);
  return {x: -720 + column * 480, y: -432 + Math.floor(index / 2) * 216};
}

function formula(index: number, tex: string, props: LatexProps = {}) {
  return (
    <Latex tex={tex} fill="#000000" fontSize={64} {...cell(index)} {...props} />
  );
}

function expected(index: number, tex: string, props: LatexProps = {}) {
  return formula(index, tex, {...cell(index, true), ...props});
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const add = (index: number, tex: string, target: string, props = {}) => {
    const ref = createRef<Latex>();
    view.add(formula(index, tex, {ref}));
    view.add(expected(index, target, props));
    return ref();
  };

  const insertRemove = add(0, SUM, 'a=3+q');
  insertRemove.fragmentTransition({
    move: (pose, progress, delta, unit) => {
      const seen = MoveProgress.get(delta) ?? new Set<number>();
      MoveCalls.calls++;
      if (seen.has(progress)) MoveCalls.repeats++;
      MoveProgress.set(delta, seen.add(progress));
      return Latex.defaultTransitions.move(pose, progress, delta, unit);
    },
  });
  const replaced = add(1, SUM, 'a=3\\cdot 7');
  const cancelledEdit = add(2, SUM, 'a=3+q');
  const cancelledMap = add(3, '{{x}}^{{2}} + {{y}}^{{2}}', PMATRIX);
  const transformed = add(4, SUM, 'a=3+q', {
    scale: 0.7,
    x: cell(4, true).x + 100,
  });
  const template = add(5, 'x+y=3', 'x+y=3+z\\cdot 2');
  const plainMap = add(6, '{{x}}^{{2}} + {{y}}^{{2}}', PMATRIX);

  view.add(formula(7, 'x+y=3+z'));

  const growing = add(8, 'x=3', 'x=3+y');
  growing.fragmentTransition({
    incoming: (pose: UnitPose, progress: number) => ({
      ...pose,
      scale: 0.2 + 0.8 * progress,
      opacity: 1,
    }),
  });

  const restored = add(9, 'x+y', 'x+y=3');

  const returning = createRef<Latex>();
  view.add(formula(7, 'x+y=3', {ref: returning, ...cell(7, true)}));
  const disposedInFlight = createRef<Latex>();
  view.add(formula(0, SUM, {ref: disposedInFlight, y: 720}));

  const sumEdit = (node: Latex) =>
    node.edit(1)`${morph('x', 'a')}${remove('+y')}=3${insert('+q')}`;

  yield sumEdit(insertRemove);

  yield (function* (): ThreadGenerator {
    const first = yield sumEdit(replaced);
    yield* waitFor(0.3);
    yield* replaced.replace(1, morph('+q', '\\cdot 7'));
    yield* first;
  })();

  yield (function* (): ThreadGenerator {
    const edit = yield sumEdit(cancelledEdit);
    yield* waitFor(0.5);
    cancel(edit);
  })();

  yield (function* (): ThreadGenerator {
    const map = yield cancelledMap.map(PMATRIX, PMATRIX_MAP, 1);
    yield* waitFor(0.5);
    cancel(map);
  })();

  yield all(
    sumEdit(transformed),
    transformed.scale(0.7, 1),
    transformed.position.x(cell(4).x + 100, 1),
  );

  yield (function* (): ThreadGenerator {
    yield template.tex('x+y=3+z', 1);
    yield* waitFor(0.3);
    yield* template.tex('x+y=3+z\\cdot 2', 1);
  })();

  yield growing.replace(1, insert('+y'));

  yield (function* (): ThreadGenerator {
    const size = restored.size();
    yield* restored.tex('x+y=3', 0);
    restored.save();
    restored.size(size);
    yield* restored.restore(1);
  })();

  yield (function* (): ThreadGenerator {
    const source = createSignal('x+y=3+z');
    yield returning().tex(() => source(), 1);
    yield* waitFor(0.5);
    source('x=1');
    yield* waitFor(0.7);
    source('x+y=3+z');
  })();

  yield (function* (): ThreadGenerator {
    yield disposedInFlight().tex('{{x}}{{+y}}', 1);
    yield* waitFor(0.5);
    disposedInFlight().remove();
    disposedInFlight().dispose();
    yield* waitFor(0.7);
  })();

  yield* plainMap.map(PMATRIX, PMATRIX_MAP, 1);
  yield* waitFor(1);

  const scene = useScene2D();
  const detached = () => [...scene.getDetachedNodes()].length;
  const before = detached();
  const tweened = createRef<Latex>();
  view.add(formula(0, SUM, {ref: tweened, y: 720}));
  const counts: number[] = [];
  for (let i = 1; i <= 10; i++) {
    yield* tweened().tex(i % 2 ? '{{x}}{{+y}}' : SUM, 0.2);
    counts.push(detached());
  }
  tweened().remove();
  tweened().dispose();
  Published.resolve({detached: counts, before, disposed: detached()});
});
