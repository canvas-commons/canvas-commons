import {
  DefaultEditDiffer,
  Rect,
  ReplacingDiffer,
  Txt,
  TxtProps,
  insert,
  makeScene2D,
  remove,
} from '@canvas-commons/2d';
import {all, clamp, waitFor} from '@canvas-commons/core';

const FONT = {fontFamily: 'monospace', fontSize: 48, fill: '#000000'};
const SMALL = {
  fontFamily: 'monospace',
  fontSize: 28,
  lineHeight: 40,
  fill: '#000000',
};
const TEST_X = -900;
const CONTROL_X = 60;
const SPAN = 'xyz';

function text(x: number, y: number, value: string) {
  return new Txt({anchor: -1, x, y: y - 540, text: value, ...FONT});
}

function small(x: number, y: number, value: string, props: TxtProps = {}) {
  return new Txt({anchor: -1, x, y: y - 540, text: value, ...SMALL, ...props});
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

  const reordered = small(TEST_X, 550, 'hello brave world', {
    differ: ReplacingDiffer,
  });
  const reorderedControl = small(CONTROL_X, 550, 'hello brave world');

  const crossing = small(TEST_X, 650, 'hello brave world', {
    differ: DefaultEditDiffer,
  });
  const crossingControl = small(CONTROL_X, 650, 'brave world hello');

  const appended = small(TEST_X + 100, 750, 'one two', {
    transitions: {
      incoming: (pose, progress, _change, unit) => ({
        ...pose,
        opacity:
          pose.opacity *
          clamp(0, 1, progress * 3 - (unit.after?.from ?? 0) / 8 + 0.8),
      }),
    },
  });

  view.add([
    queuedRoot,
    leaving,
    leavingControl,
    built,
    builtControl,
    reordered,
    reorderedControl,
    crossing,
    crossingControl,
    appended,
  ]);

  const queued = span.text.remove([0, 1], 1);
  before.text('abcd');
  yield queued;
  const [from, to] = queued.leaving[0] ?? [0, 0];
  leaving.text(SPAN.slice(from, to));

  yield (function* () {
    yield* waitFor(0.2);
    yield* all(
      reordered.text.edit(1)`brave world hello`,
      reorderedControl.text.edit(
        1,
      )`${remove('hello ')}brave world${insert(' hello')}`,
      crossing.text.edit(1)`brave world hello`,
      appended.text.append(' three four five', 1),
    );
  })();

  yield built.text('long target', 2);
  yield builtControl.text('long target', 2);
  yield* waitFor(1);
  built.text.append('!', 1);
  yield* waitFor(1.5);
});
