import {FadeTransitions, Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {
  cancel,
  createSignal,
  easeInOutCubic,
  linear,
  textLerp,
  waitFor,
} from '@canvas-commons/core';

const FONT = {fontFamily: 'monospace', fontSize: 40, fill: '#000000'};
const TEST_X = -900;
const CONTROL_X = 60;
const CARD_WIDTH = 360;
const CARD_FROM = 'one two three';
const CARD_TO = 'one two three four five six seven';
const PRE_FROM = 'a  b\ncd';
const PRE_TO = 'a  b\ncd ef\ng';
const CANCEL_TO = 'Hello brave new world';
const CUSTOM_FROM = 'ab';
const CUSTOM_TO = 'abcdefgh';
const RETARGET_FIRST = 'one two six seven';
const RETARGET_SECOND = 'one two three four five';

function text(x: number, y: number, value: string) {
  return new Txt({anchor: -1, x, y: y - 540, text: value, ...FONT});
}

function card(x: number, txt: Txt) {
  return new Rect({
    layout: true,
    anchor: -1,
    x,
    y: 20 - 540,
    width: CARD_WIDTH,
    padding: 10,
    fill: '#e0e0e0',
    children: [txt],
  });
}

/** Whole-text tweens: wrapping, line breaks, and how they end. */
export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const wrapped = new Txt({text: CARD_FROM, textWrap: true, ...FONT});
  const pre = new Txt({
    anchor: -1,
    x: TEST_X,
    y: 260 - 540,
    text: PRE_FROM,
    textWrap: 'pre',
    ...FONT,
  });
  const cancelled = text(TEST_X, 420, 'Hello world');
  const cloned = text(TEST_X, 480, 'Hello world');
  const count = createSignal(1);
  const reactive = text(TEST_X, 620, 'count');
  const custom = text(TEST_X, 690, CUSTOM_FROM);
  const retarget = new Txt({
    anchor: -1,
    x: TEST_X,
    y: 760 - 540,
    width: 600,
    textWrap: true,
    text: 'one two',
    ...FONT,
  });
  const appended = text(TEST_X, 890, 'one two');
  const lerped = text(TEST_X, 960, 'one two');
  lerped.transitions(FadeTransitions);

  view.add([
    card(TEST_X, wrapped),
    card(CONTROL_X, new Txt({text: CARD_TO, textWrap: true, ...FONT})),
    pre,
    new Txt({
      anchor: -1,
      x: CONTROL_X,
      y: 260 - 540,
      text: PRE_TO,
      textWrap: 'pre',
      ...FONT,
    }),
    cancelled,
    text(CONTROL_X, 420, CANCEL_TO),
    cloned,
    text(CONTROL_X, 550, CANCEL_TO),
    reactive,
    new Txt({
      anchor: -1,
      x: CONTROL_X,
      y: 620 - 540,
      text: () => `count ${count()}`,
      ...FONT,
    }),
    custom,
    text(CONTROL_X, 690, CUSTOM_FROM),
    retarget,
    new Txt({
      anchor: -1,
      x: CONTROL_X,
      y: 760 - 540,
      width: 600,
      textWrap: true,
      text: RETARGET_SECOND,
      ...FONT,
    }),
    appended,
    lerped,
  ]);

  yield wrapped.text(CARD_TO, 1);
  yield pre.text(PRE_TO, 1);
  const cancelTask = yield cancelled.text(CANCEL_TO, 1);
  yield cloned.text(CANCEL_TO, 1);
  yield reactive.text(() => `count ${count()}`, 1);
  yield custom.text(CUSTOM_TO, 1, linear, (from, to, value) =>
    value < 0.75 ? from : to,
  );
  yield retarget.text(RETARGET_FIRST, 1);
  yield appended.text.append(' three four five', 1);
  yield lerped.text('one two three four', 1, easeInOutCubic, textLerp);
  yield* waitFor(0.5);
  cancel(cancelTask);
  view.add(cloned.clone({y: 550 - 540}));
  yield retarget.text(RETARGET_SECOND, 1);
  yield* waitFor(0.7);
  count(2);
  yield* waitFor(0.8);
});
