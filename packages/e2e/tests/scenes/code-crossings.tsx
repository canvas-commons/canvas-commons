import {
  CODE,
  Code,
  DrawHooks,
  DrawToken,
  DrawnUnit,
  Rect,
  ReplacingDiffer,
  Txt,
  insert,
  lines,
  makeScene2D,
  remove,
  word,
} from '@canvas-commons/2d';
import {Vector2, all, createRef, waitFor} from '@canvas-commons/core';

const FONT = {fontFamily: 'monospace', fontSize: 28, lineHeight: 40};
const TEST_X = -900;
const CONTROL_X = 60;
const RED = '#ff0000';

/** Image y to scene y. */
function sceneY(y: number) {
  return y - 540;
}

function code(x: number, y: number, text: string) {
  const ref = createRef<Code>();
  return {
    ref,
    node: (
      <Code
        ref={ref}
        anchor={-1}
        x={x}
        y={sceneY(y)}
        highlighter={null}
        fill="#000000"
        code={text}
        {...FONT}
      />
    ),
  };
}

function number(
  ctx: CanvasRenderingContext2D,
  position: Vector2,
  unit: DrawnUnit,
) {
  ctx.fillStyle = '#000000';
  ctx.fillText(`${unit.line + 1}`, position.x - 60, position.y);
}

const Rewrite = {
  before: `function find(list, id) {
  for (const x of list) {
    if (x.id === id) return x;
  }
  return null;
}`,
  after: `function find(list, id) {
  const i = list.findIndex(x => x.id === id);
  return i < 0 ? null : list[i];
}`,
};
const Swap = {before: 'mix(left, right);', after: 'mix(right, left);'};

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const selected = code(TEST_X, 20, 'aaa\nbbb\nccc');
  const takenOver = code(TEST_X + 500, 20, 'zero');
  const takenOverControl = code(CONTROL_X + 500, 20, 'second');

  const boxed = code(TEST_X, 180, 'alpha beta');
  const boxedControl = code(CONTROL_X, 180, '// one\nalpha beta');
  const box = (target: Code) => (
    <Rect
      stroke={RED}
      lineWidth={3}
      position={() => {
        const [bbox] = target.getSelectionBBox(word(1, 6, 4));
        return bbox
          ? target.position().add(bbox.center).add(target.size().scale(0.5))
          : Vector2.zero;
      }}
      size={() => target.getSelectionBBox(word(1, 6, 4))[0]?.size ?? 0}
    />
  );

  const reactive = () => 'mid1\nmid2';
  const numbered = code(TEST_X + 60, 360, '');
  numbered.ref().code(CODE`top\n${reactive}\nend\n`);
  const lineOnly: DrawHooks = {line: number};
  numbered.ref().drawHooks(lineOnly);
  const numberedControl = code(CONTROL_X + 60, 360, 'top\nmid1\nmid2\nend\n');
  numberedControl.ref().drawHooks({token: DrawToken, line: number});

  const rewritten = code(TEST_X, 600, Rewrite.before);
  const replaced = code(CONTROL_X, 600, Rewrite.before);
  replaced.ref().differ(ReplacingDiffer);

  const perEdit = code(TEST_X, 870, Swap.before);
  const perNode = code(CONTROL_X, 870, Swap.before);
  perNode.ref().differ(ReplacingDiffer);

  const shared = Code.createSignal('xyz');
  const twice = code(TEST_X, 1020, '');
  twice.ref().code(CODE`f(${shared}, ${shared});`);
  const first = Code.createSignal('xyz');
  const second = Code.createSignal('xyz');
  const twiceControl = code(CONTROL_X, 1020, '');
  twiceControl.ref().code(CODE`f(${first}, ${second});`);

  const held = Code.createSignal('ab');
  const leaving = code(TEST_X + 610, 380, '');
  leaving.ref().code(CODE`f(${held});`);
  const keeping = code(TEST_X + 610, 450, '');
  keeping.ref().code(CODE`g(${held});`);

  const words = createRef<Txt>();
  const wordsControl = createRef<Txt>();
  view.add(
    <>
      {selected.node}
      {takenOver.node}
      {takenOverControl.node}
      {boxed.node}
      {boxedControl.node}
      {numbered.node}
      {numberedControl.node}
      {rewritten.node}
      {replaced.node}
      {perEdit.node}
      {perNode.node}
      {twice.node}
      {twiceControl.node}
      {leaving.node}
      {keeping.node}
      <Txt
        ref={words}
        anchor={-1}
        x={TEST_X}
        y={sceneY(950)}
        fill="#000000"
        differ={ReplacingDiffer}
        text="hello brave world"
        {...FONT}
      />
      <Txt
        ref={wordsControl}
        anchor={-1}
        x={CONTROL_X}
        y={sceneY(950)}
        fill="#000000"
        text="hello brave world"
        {...FONT}
      />
    </>,
  );
  view.add(box(boxed.ref()));
  view.add(box(boxedControl.ref()));

  yield leaving.ref().code('f();', 4);
  yield (function* () {
    yield* waitFor(0.2);
    yield* held.append('cdef', 0.6);
  })();
  yield* waitFor(0.2);
  yield takenOver.ref().code(() => 'first', 1);
  yield (function* () {
    yield* waitFor(0.25);
    yield* takenOver.ref().code('second', 0.25);
  })();
  yield all(
    selected.ref().selection(lines(2), 1),
    selected.ref().code.remove(lines(1), 1),
  );
  yield boxed.ref().code.prepend('// one\n', 1);
  yield rewritten.ref().code(Rewrite.after, 1);
  yield replaced.ref().code(Rewrite.after, 1);
  yield perEdit
    .ref()
    .code.edit(1, {differ: ReplacingDiffer})`mix(right, left);`;
  yield perNode.ref().code(Swap.after, 1);
  yield shared('', 1);
  yield first('', 1);
  yield second('', 1);
  yield words().text.edit(1)`brave world hello`;
  yield wordsControl().text.edit(
    1,
  )`${remove('hello ')}brave world${insert(' hello')}`;
  yield* waitFor(4);
});
