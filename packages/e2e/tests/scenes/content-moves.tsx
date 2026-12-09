import {
  CODE,
  Code,
  CodeHighlighter,
  CodeTransitions,
  DefaultEditDiffer,
  DrawTokenHook,
  EditDiffer,
  Move,
  Rect,
  ReplacingDiffer,
  Txt,
  TypedTransitions,
  makeScene2D,
  word,
} from '@canvas-commons/2d';
import {
  ThreadGenerator,
  all,
  cancel,
  createRef,
  waitFor,
} from '@canvas-commons/core';

/** Moved text glides to its place even where it crosses text or changes line. */
const Travel = {travels: () => true};

const FONT = {fontFamily: 'monospace', fontSize: 28, lineHeight: 40};
const TEST_X = -900;
const CONTROL_X = 60;

/**
 * Identifiers keep their identity by name, as a syntax tree match would: the
 * changed middle is one replacement and each name in both sides moves.
 */
const ByName: EditDiffer = {
  diff(before, after) {
    let start = 0;
    while (start < Math.min(before.length, after.length)) {
      if (before[start] !== after[start]) break;
      start++;
    }
    let end = 0;
    while (
      end < Math.min(before.length, after.length) - start &&
      before[before.length - 1 - end] === after[after.length - 1 - end]
    ) {
      end++;
    }
    const names = (text: string) =>
      new Map(
        [...text.slice(start, text.length - end).matchAll(/\w+/g)].map(
          match => [match[0], start + match.index],
        ),
      );
    const old = names(before);
    const moves: Move[] = [];
    for (const [name, at] of names(after)) {
      const from = old.get(name);
      if (from !== undefined) moves.push({from, to: from + name.length, at});
    }
    return {
      replacements: [
        {
          from: start,
          to: before.length - end,
          length: after.length - end - start,
        },
      ],
      moves: moves.sort((a, b) => a.from - b.from),
    };
  },
};

/** Strings in red-brown, so a moving string changes color on its way. */
const Strings: CodeHighlighter<string> = {
  initialize: () => true,
  prepare: code => code,
  highlight(index, code) {
    const quotes = code.slice(0, index).split('"').length - 1;
    const inside = quotes % 2 === 1 || code[index] === '"';
    return {color: inside ? '#884400' : '#000000', skipAhead: 1};
  },
  tokenize: code => code.split(/(?=["\s,()])|(?<=["\s,()])/),
};

/** Lift a moving unit over the code it crosses. */
const Lifted: Partial<CodeTransitions> = {
  move: (pose, progress, delta, unit) => ({
    ...pose,
    position: pose.position
      .add(delta.scale(1 - progress))
      .addY(unit.role === 'moving' ? -Math.sin(Math.PI * progress) * 0.5 : 0),
  }),
};

/** A red bar over `deck`, wherever its token goes. */
const RedactDeck: DrawTokenHook = (ctx, text, position, color, selection) => {
  ctx.globalAlpha *= 0.3 + 0.7 * selection;
  ctx.fillStyle = color;
  ctx.fillText(text, position.x, position.y);
  const at = text.indexOf('deck');
  if (at >= 0) {
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(
      position.x + ctx.measureText(text.slice(0, at)).width,
      position.y,
      ctx.measureText('deck').width,
      28,
    );
  }
};

function code(x: number, y: number, text: string) {
  const ref = createRef<Code>();
  return {
    ref,
    node: (
      <Code
        ref={ref}
        anchor={-1}
        x={x}
        y={y}
        highlighter={null}
        fill="#000000"
        code={text}
        {...FONT}
      />
    ),
  };
}

const Swap = {
  before: 'function f(a: number, b: string) {}',
  after: 'function f(b: string, a: number) {}',
};
const Extract = {
  before:
    'function f(xs) {\n  log(xs);\n  const total = sum(xs);\n  return total;\n}',
  after:
    'const total = sum(xs);\nfunction f(xs) {\n  log(xs);\n  return total;\n}',
};
const Mix = {before: 'mix(left, right);', after: 'mix(right, left);'};

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const row = (index: number) => -520 + index * 60;
  const swap = code(TEST_X, row(0), Swap.before);
  swap.ref().transitions(Travel);
  const replaced = code(TEST_X, row(1), Swap.before);
  replaced.ref().differ(ReplacingDiffer);
  const extract = code(TEST_X, row(2), Extract.before);
  extract.ref().transitions(Travel);
  const words = createRef<Txt>();
  const structural = code(TEST_X, row(7) + 20, 'draw(card, deck);');
  structural.ref().differ(ByName);
  structural.ref().transitions(Lifted);
  structural.ref().drawHooks({token: RedactDeck});
  const twice = code(TEST_X, row(8) + 20, Mix.before);
  const cancelled = code(TEST_X, row(9) + 20, Mix.before);
  const inside = code(TEST_X, row(10) + 20, Mix.before);
  const restored = code(TEST_X, row(11) + 20, Mix.before);
  const highlighted = code(TEST_X, 250, 'log("left", right);');
  highlighted.ref().highlighter(Strings);
  highlighted.ref().transitions(Travel);
  const inner = Code.createSignal('left, right');
  const nested = code(TEST_X, 310, '');
  nested.ref().code(CODE`mix(${inner});`);
  const typed = code(TEST_X, 370, Mix.before);
  typed.ref().transitions(TypedTransitions);
  const highlightedControl = code(CONTROL_X, 250, 'log(right, "left");');
  highlightedControl.ref().highlighter(Strings);

  const structuralControl = code(
    CONTROL_X,
    row(7) + 20,
    'draw(deck, card, hand);',
  );
  structuralControl.ref().drawHooks({token: RedactDeck});
  structuralControl
    .ref()
    .selection(structuralControl.ref().findFirstRange('card'));

  view.add(
    <>
      {swap.node}
      {replaced.node}
      {extract.node}
      <Txt
        ref={words}
        differ={DefaultEditDiffer}
        anchor={-1}
        x={TEST_X}
        y={row(6) + 20}
        fill="#000000"
        text="hello brave world"
        {...FONT}
      />
      {structural.node}
      {twice.node}
      {cancelled.node}
      {inside.node}
      {restored.node}
      {code(CONTROL_X, row(0), Swap.after).node}
      {code(CONTROL_X, row(2), Extract.after).node}
      <Txt
        anchor={-1}
        x={CONTROL_X}
        y={row(6) + 20}
        fill="#000000"
        text="brave world hello"
        {...FONT}
      />
      {structuralControl.node}
      {code(CONTROL_X, row(8) + 20, Mix.before).node}
      {code(CONTROL_X, row(9) + 20, Mix.after).node}
      {code(CONTROL_X, row(10) + 20, 'mix(right, LEFT);').node}
      {code(CONTROL_X, row(11) + 20, Mix.before).node}
      {highlighted.node}
      {nested.node}
      {typed.node}
      {highlightedControl.node}
      {code(CONTROL_X, 310, Mix.after).node}
      {code(CONTROL_X, 370, Mix.after).node}
    </>,
  );

  restored.ref().save();
  yield* waitFor(0.2);
  yield* all(
    swap.ref().code(Swap.after, 1),
    replaced.ref().code(Swap.after, 1),
    extract.ref().code(Extract.after, 1),
    words().text.edit(1)`brave world hello`,
    (function* (): ThreadGenerator {
      const edit = structural.ref().code('draw(deck, card, hand);', 1);
      structural.ref().selection(word(0, 11, 4));
      yield* edit;
    })(),
    (function* (): ThreadGenerator {
      yield twice.ref().code(Mix.after, 1);
      yield* waitFor(0.3);
      yield* twice.ref().code(Mix.before, 1);
    })(),
    (function* (): ThreadGenerator {
      const task = yield cancelled.ref().code(Mix.after, 1);
      yield* waitFor(0.5);
      cancel(task);
    })(),
    (function* (): ThreadGenerator {
      yield inside.ref().code(Mix.after, 1);
      yield* waitFor(0.3);
      yield* inside
        .ref()
        .code.replace(inside.ref().findFirstRange('left'), 'LEFT', 1);
    })(),
    highlighted.ref().code('log(right, "left");', 1),
    inner.edit(1, Travel)`right, left`,
    typed.ref().code(Mix.after, 1),
    (function* (): ThreadGenerator {
      yield* restored.ref().code(Mix.after, 0.6);
      yield* restored.ref().restore(0.6);
    })(),
  );
  yield* waitFor(0.5);
});
