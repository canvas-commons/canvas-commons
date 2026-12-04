import {
  DefaultEditDiffer,
  FadeTransitions,
  Rect,
  SnapTransitions,
  Txt,
  TypedTransitions,
  WipeTransitions,
  makeScene2D,
} from '@canvas-commons/2d';
import {all, waitFor} from '@canvas-commons/core';

const SOURCE = 'one two three four five six seven eight nine';
const AT = SOURCE.indexOf('four');
const INSERTED = 'new words here ';
const LONGER = SOURCE.replace('four', 'many more new words four');
const ROW_HEIGHT = 130;

function row(
  index: number,
  props: Partial<ConstructorParameters<typeof Txt>[0]> = {},
  x = -900,
) {
  return new Txt({
    anchor: -1,
    x,
    y: 10 + index * ROW_HEIGHT - 540,
    width: 560,
    textWrap: true,
    fontFamily: 'monospace',
    fontSize: 30,
    fill: '#000000',
    text: SOURCE,
    ...props,
  });
}

/** Each edit look on the same paragraph, one row each, and aligned text tweens on the right. */
export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  const rows = [
    row(0),
    row(1),
    row(2),
    row(3),
    row(4),
    row(5),
    row(6, {transitions: FadeTransitions, differ: DefaultEditDiffer}),
    row(7),
  ];
  const aligned = [
    row(0, {textAlign: 'center'}, 60),
    row(2, {textAlign: 'justify'}, 60),
  ];
  view.add([...rows, ...aligned]);
  const [centered, justified] = aligned;
  const [inserted, snapped, wiped, typed, removed, replaced, faded, appended] =
    rows;

  yield* all(
    inserted.text.insert(AT, INSERTED, 1),
    snapped.text.insert(AT, INSERTED, 1, SnapTransitions),
    wiped.text.insert(AT, INSERTED, 1, WipeTransitions),
    typed.text.insert(AT, INSERTED, 1, TypedTransitions),
    removed.text.remove([SOURCE.indexOf('two'), SOURCE.indexOf('five')], 1),
    replaced.text.replace([AT, AT + 4], 'many', 1),
    faded.text(SOURCE.replace('three', 'thirty-three'), 1),
    appended.text.append(' ten eleven', 1, FadeTransitions),
    centered.text(LONGER, 1),
    justified.text(LONGER, 1),
  );
  yield* waitFor(0.2);
});
