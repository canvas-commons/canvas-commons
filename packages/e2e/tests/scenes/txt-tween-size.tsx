import {Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {all} from '@canvas-commons/core';

const INK = '#000000';
const BOX = '#ffd27f';
const SHORT = 'short';
const LONGER = 'a longer line';
const WIDE = 600;

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  function boxed(text: string, x: number, y: number): Txt {
    const txt = (
      <Txt text={text} fill={INK} fontSize={48} x={x} y={y} />
    ) as Txt;
    view.add(<Rect fill={BOX} x={x} y={y} size={() => txt.size()} />);
    view.add(txt);
    return txt;
  }

  const restored = boxed(SHORT, -480, -300);
  const restoredControl = boxed(LONGER, 480, -300);
  restored.save();
  restored.text(LONGER);

  const widthFirst = boxed(SHORT, -480, 0);
  const textFirst = boxed(SHORT, -480, 300);
  boxed(LONGER, 480, 0).width(WIDE);
  boxed(LONGER, 480, 300).width(WIDE);

  yield* all(
    restored.restore(1),
    restoredControl.text(SHORT, 1),
    widthFirst.width(WIDE, 1),
    widthFirst.text(LONGER, 1),
    textFirst.text(LONGER, 1),
    textFirst.width(WIDE, 1),
  );
});
