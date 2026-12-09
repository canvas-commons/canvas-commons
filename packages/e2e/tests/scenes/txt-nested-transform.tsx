import {Rect, Txt, TypedTransitions, makeScene2D} from '@canvas-commons/2d';
import {all, createRef, waitFor} from '@canvas-commons/core';

const PARAGRAPH_WIDTH = 760;

function paragraph(x: number, transitions?: typeof TypedTransitions) {
  const turned = createRef<Txt>();
  const scaled = createRef<Txt>();
  const inner = createRef<Txt>();
  const node = (
    <Txt
      x={x}
      y={0}
      width={PARAGRAPH_WIDTH}
      fontSize={44}
      lineHeight={64}
      fill="#222222"
      transitions={transitions}
    >
      {'Pack my '}
      <Txt ref={turned} fill="#dd2222" rotation={-20} y={-12}>
        box with
      </Txt>
      {' five dozen '}
      <Txt ref={scaled} fill="#2266cc" scale={1.4} anchor={[-1, 1]}>
        liquor
      </Txt>
      {' jugs, then '}
      <Txt fill="#228822" rotation={12}>
        {'wave '}
        <Txt ref={inner} fill="#cc8800" scale={1.5} x={10}>
          quickly
        </Txt>
        {' back'}
      </Txt>
      {' again.'}
    </Txt>
  );
  return {node, turned, scaled, inner};
}

/** A turned and scaled span whose own leading text changes. */
function leading(x: number) {
  const span = createRef<Txt>();
  const node = (
    <Txt x={x} y={360} width={PARAGRAPH_WIDTH} fontSize={44} fill="#222222">
      {'Sphinx of '}
      <Txt ref={span} fill="#dd2222" scale={1.4} rotation={-15}>
        black quartz
      </Txt>
      {', judge.'}
    </Txt>
  );
  return {node, span};
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const plain = paragraph(-480);
  const typed = paragraph(480, TypedTransitions);
  const removed = leading(-480);
  const inserted = leading(480);
  view.add(plain.node);
  view.add(typed.node);
  view.add(removed.node);
  view.add(inserted.node);

  yield* waitFor(0.5);
  yield* all(
    ...[plain, typed].flatMap(({turned, scaled, inner}) => [
      turned().text.append(' more', 1),
      scaled().text.remove([0, 3], 1),
      inner().text.replace([0, 7], 'slowly', 1),
    ]),
    removed.span().text.remove([0, 6], 1),
    inserted.span().text.insert(0, 'big ', 1),
  );
  yield* waitFor(0.5);
});
