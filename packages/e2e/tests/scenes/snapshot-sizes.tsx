import {Latex, Layout, Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {all, createRef} from '@canvas-commons/core';

const INK = '#000000';
const RED = '#ff0000';
const GRAY = '#bbbbbb';
const LONGER = 'a longer line of text';

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  function place<T extends Layout>(node: T, x: number, y: number): T {
    node.position([x, y]);
    view.add(node);
    return node;
  }

  function snapshot<T extends Layout>(template: T, x: number, y: number): T {
    view.add(template);
    const copy = template.snapshotClone();
    template.remove();
    return place(copy, x, y);
  }

  const latex = () => (<Latex tex="x" fill={INK} fontSize={80} />) as Latex;
  const latexCopy = snapshot(latex(), -480, -450);
  const latexControl = place(latex(), 480, -450);

  const txt = () => (<Txt text="short" fill={INK} fontSize={48} />) as Txt;
  const txtCopy = snapshot(txt(), -480, -330);
  const txtControl = place(txt(), 480, -330);

  const label = () =>
    (
      <Rect layout padding={10} fill={GRAY}>
        <Txt text="short" fill={INK} fontSize={48} />
      </Rect>
    ) as Rect;
  const labelCopy = snapshot(label(), -480, -210);
  const labelControl = place(label(), 480, -210);

  const grown = createRef<Rect>();
  view.add(
    <Layout layout gap={20} width={600}>
      <Rect width={100} height={60} fill={GRAY} />
      <Rect ref={grown} grow={1} height={60} fill={INK} />
    </Layout>,
  );
  const grownCopy = grown().snapshotClone();
  grown().parent()?.remove();
  place(grownCopy, -480, -90);
  place((<Rect width={480} height={60} fill={INK} />) as Rect, 480, -90);

  const word = createRef<Txt>();
  const wordControl = createRef<Txt>();
  const row = (x: number, ref: typeof word) => (
    <Layout layout gap={20} alignItems="center" x={x} y={30}>
      <Rect width={100} height={60} fill={GRAY} />
      <Txt ref={ref} text="short" fill={INK} fontSize={48} />
      <Rect width={100} height={60} fill={GRAY} />
    </Layout>
  );
  view.add(row(-480, word));
  view.add(row(480, wordControl));
  word().save();
  word().fill(RED);
  wordControl().fill(RED);

  const half = createRef<Rect>();
  const halfParent = createRef<Rect>();
  const halfControl = createRef<Rect>();
  const halfControlParent = createRef<Rect>();
  view.add(
    <>
      <Rect ref={halfParent} layout width={600} height={60} x={-480} y={150}>
        <Rect ref={half} width="50%" height={40} fill={INK} />
      </Rect>
      <Rect
        ref={halfControlParent}
        layout
        width={600}
        height={60}
        x={480}
        y={150}
      >
        <Rect ref={halfControl} width={100} height={40} fill={INK} />
      </Rect>
    </>,
  );
  half().save();
  half().width(100);

  const restored = createRef<Rect>();
  const restoredParent = createRef<Rect>();
  const control = createRef<Rect>();
  const controlParent = createRef<Rect>();
  view.add(
    <>
      <Rect ref={restoredParent} width={600} height={60} x={-480} y={390}>
        <Rect ref={restored} width="50%" height={40} fill={INK} />
      </Rect>
      <Rect ref={controlParent} width={600} height={60} x={480} y={390}>
        <Rect ref={control} width={100} height={40} fill={INK} />
      </Rect>
    </>,
  );
  restored().save();
  restored().width(100);

  yield* all(
    latexCopy.tex('x + y + z', 1),
    latexControl.tex('x + y + z', 1),
    txtCopy.text(LONGER, 1),
    txtControl.text(LONGER, 1),
    labelCopy.childrenAs<Txt>()[0].text(LONGER, 1),
    labelControl.childrenAs<Txt>()[0].text(LONGER, 1),
    word().restore(1),
    wordControl().fill(INK, 1),
    half().restore(1),
    halfControl().width('50%', 1),
    restored().restore(1),
    control().width('50%', 1),
  );
  yield* all(
    word().text(LONGER, 1),
    wordControl().text(LONGER, 1),
    halfParent().width(800, 1),
    halfControlParent().width(800, 1),
    restoredParent().width(800, 1),
    controlParent().width(800, 1),
  );
});
