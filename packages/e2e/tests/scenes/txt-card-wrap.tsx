import {Rect, Txt, TypedTransitions, makeScene2D} from '@canvas-commons/2d';
import {all, chain, createRef, delay, linear} from '@canvas-commons/core';

const CARD_TEXT =
  'Sphinx of black quartz, judge my vow. The five boxing wizards jump quickly.';
const PARAGRAPH =
  'Pack my box with five dozen liquor jugs, then wave quickly back again.';

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  function card(x: number) {
    const rect = createRef<Rect>();
    const txt = createRef<Txt>();
    view.add(
      <Rect
        ref={rect}
        x={x}
        y={-200}
        layout
        width={600}
        padding={20}
        fill="#dddddd"
      >
        <Txt ref={txt} textWrap fontSize={36} fill="#cc2222">
          {CARD_TEXT}
        </Txt>
      </Rect>,
    );
    return {rect, txt};
  }

  function paragraph(x: number, transitions?: typeof TypedTransitions) {
    const txt = createRef<Txt>();
    view.add(
      <Txt
        ref={txt}
        x={x}
        y={300}
        width={600}
        textWrap
        fontSize={36}
        fill="#222222"
        transitions={transitions}
      >
        {PARAGRAPH}
      </Txt>,
    );
    return txt;
  }

  const resized = card(-480);
  const edited = card(480);
  const plain = paragraph(-480);
  const typed = paragraph(480, TypedTransitions);

  yield* all(
    ...[resized, edited].map(({rect}) =>
      chain(rect().width(300, 1, linear), rect().width(600, 1, linear)),
    ),
    delay(0.5, edited.txt().text.append(' Then the onyx goblin jumps.', 1)),
    ...[plain, typed].map(txt =>
      delay(0.5, txt().text.replace([8, 27], 'a crate of forty', 1)),
    ),
  );
});
