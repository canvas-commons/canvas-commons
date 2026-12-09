import {Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {waitFor} from '@canvas-commons/core';

const FONT = {fontFamily: 'monospace', fontSize: 48, fill: '#000000'};
const TEST_X = -900;
const CONTROL_X = 60;
const SPAN = 'xyz';

function text(x: number, y: number, value: string) {
  return new Txt({anchor: -1, x, y: y - 540, text: value, ...FONT});
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const before = new Txt({text: 'ab'});
  const span = new Txt({text: SPAN});
  const queuedRoot = new Txt({
    anchor: -1,
    x: TEST_X,
    y: 100 - 540,
    children: [before, span],
    ...FONT,
  });
  const leaving = text(TEST_X, 200, '');
  const leavingControl = text(CONTROL_X, 200, SPAN.slice(0, 1));

  const built = text(TEST_X, 400, 'short');
  const builtControl = text(CONTROL_X, 400, 'short');

  view.add([queuedRoot, leaving, leavingControl, built, builtControl]);

  const queued = span.text.remove([0, 1], 1);
  before.text('abcd');
  yield queued;
  const [from, to] = queued.leaving[0] ?? [0, 0];
  leaving.text(SPAN.slice(from, to));

  yield built.text('long target', 2);
  yield builtControl.text('long target', 2);
  yield* waitFor(1);
  built.text.append('!', 1);
  yield* waitFor(1.5);
});
