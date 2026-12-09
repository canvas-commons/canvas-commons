import {Rect, Txt, makeScene2D} from '@canvas-commons/2d';
import {all, linear, waitFor} from '@canvas-commons/core';

const TEXT =
  'Pack my box with five dozen liquor jugs, then wave quickly back again.';
const ROW_HEIGHT = 210;
const FONT = {fontFamily: 'monospace', fontSize: 30, fill: '#000000'};

function card(index: number, children: (Rect | Txt)[], width = 600) {
  return new Rect({
    layout: true,
    anchor: -1,
    x: -900,
    y: 10 + index * ROW_HEIGHT - 540,
    width,
    padding: 10,
    gap: 10,
    fill: '#e0e0e0',
    children,
  });
}

/** Text that wraps while its box changes size, one row each. */
export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
  const texts = Array.from(
    {length: 5},
    (_, i) =>
      new Txt({
        text: TEXT,
        textWrap: true,
        grow: i === 4 ? 1 : 0,
        ...FONT,
        ...(i === 1 ? {width: 580} : {}),
      }),
  );
  const side = new Rect({width: 60, fill: '#7f93c9'});
  const cards = [
    card(0, [texts[0]]),
    card(1, [texts[1]]),
    card(2, [texts[2]]),
    card(3, [texts[3]]),
    card(4, [side, texts[4]], 800),
  ];
  view.add(cards);
  Reflect.set(window, 'e2eProbe', () =>
    texts.map(txt => {
      const center = txt.absolutePosition();
      const size = txt.size();
      return {
        x0: center.x - size.x / 2,
        y0: center.y - size.y / 2,
        x1: center.x + size.x / 2,
        y1: center.y + size.y / 2,
      };
    }),
  );

  yield* all(
    cards[0].width(300, 1, linear),
    texts[1].width(280, 1, linear),
    texts[2].fontSize(44, 1, linear),
    cards[3].padding(80, 1, linear),
    side.width(400, 1, linear),
  );
  yield* waitFor(0.2);
});
