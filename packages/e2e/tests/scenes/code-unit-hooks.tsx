import {
  CODE,
  Code,
  CodeHighlighter,
  CodeTransitions,
  DrawHooks,
  DrawTokenHook,
  Layout,
  Rect,
  Txt,
  lines,
  makeScene2D,
} from '@canvas-commons/2d';
import {
  Vector2,
  all,
  clamp,
  createRef,
  createSignal,
  waitFor,
} from '@canvas-commons/core';

const FONT = {fontFamily: 'monospace', fontSize: 28, lineHeight: 40};
const TEST_X = -900;
const CONTROL_X = 60;
const RED = '#ff0000';

function bar(ctx: CanvasRenderingContext2D, text: string, position: Vector2) {
  ctx.fillStyle = RED;
  ctx.fillRect(position.x, position.y, ctx.measureText(text).width, 28);
}

/** Bars over the lines in `redacted`, in the code the edit ends with. */
function redactLines(redacted: () => ReadonlySet<number>): DrawTokenHook {
  return (ctx, text, position, color, selection, unit) => {
    if (redacted().has(unit.line) && text.startsWith('"')) {
      bar(ctx, text, position);
      return;
    }
    ctx.globalAlpha *= 0.3 + 0.7 * selection;
    ctx.fillStyle = color;
    ctx.fillText(text, position.x, position.y);
  };
}

/** Bars over every string that holds a key, found by its text. */
const RedactKeys: DrawTokenHook = (ctx, text, position, color, selection) => {
  if (text.includes('sk-')) {
    bar(ctx, text, position);
    return;
  }
  ctx.globalAlpha *= 0.3 + 0.7 * selection;
  ctx.fillStyle = color;
  ctx.fillText(text, position.x, position.y);
};

/** Strings in red-brown, so a string is a run of its own. */
const Strings: CodeHighlighter<string> = {
  initialize: () => true,
  prepare: code => code,
  highlight(index, code) {
    const quotes = code.slice(0, index).split('"').length - 1;
    const inside = quotes % 2 === 1 || code[index] === '"';
    return {color: inside ? '#884400' : '#000000', skipAhead: 1};
  },
  tokenize: code => code.split(/(?=["\s])|(?<=["\s])/),
};

function numbered(marked: () => ReadonlySet<number>): DrawHooks {
  return {
    token(ctx, text, position, color) {
      ctx.fillStyle = color;
      ctx.fillText(text, position.x, position.y);
    },
    line(ctx, position, unit) {
      const old = unit.progress < 0.5 ? unit.before : null;
      const line = old ? old.start[0] : unit.line;
      ctx.fillStyle = '#000000';
      ctx.fillText(`${line + 1}`, position.x - 60, position.y);
      if (marked().has(unit.line)) {
        ctx.fillStyle = RED;
        ctx.fillRect(position.x - 24, position.y, 10, 30);
      }
    },
  };
}

const Staggered: Partial<CodeTransitions> = {
  move: (pose, progress, delta, unit) => {
    const delay = 0.15 * (unit.line ?? 0);
    const local = clamp(0, 1, (progress - delay) / 0.4);
    return {
      ...pose,
      position: pose.position.add(Vector2.lerp(delta, Vector2.zero, local)),
    };
  },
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
        highlighter={Strings}
        fill="#000000"
        code={text}
        {...FONT}
      />
    ),
  };
}

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const secret = 'const user = load();\nconst key = "sk-live";';
  const redacted = createSignal<ReadonlySet<number>>(new Set([1]));
  const lineRedacted = code(TEST_X, -520, secret);
  const textRedacted = code(CONTROL_X, -520, secret);
  lineRedacted.ref().drawHooks({token: redactLines(redacted)});
  textRedacted.ref().drawHooks({token: RedactKeys});

  const before = 'alpha();\n\nbeta();\ngamma();';
  const after = 'beta();\n\nextra();\nmore();\ngamma();';
  const marked = createSignal<ReadonlySet<number>>(new Set([3]));
  const lined = code(TEST_X + 60, -300, before);
  const linedControl = code(CONTROL_X + 60, -300, after);
  lined.ref().drawHooks(numbered(marked));
  linedControl.ref().drawHooks(numbered(() => new Set([4])));

  const stagger = 'one\ntwo\nthree';
  const twice = code(TEST_X, 40, stagger);
  const once = code(CONTROL_X, 40, stagger);
  twice.ref().transitions(Staggered);
  once.ref().transitions(Staggered);

  const words = createRef<Txt>();
  const wordsNode = (
    <Txt
      ref={words}
      anchor={-1}
      x={TEST_X + 100}
      y={310}
      fill="#000000"
      text="one two"
      {...FONT}
      transitions={{
        incoming: (pose, progress, _change, unit) => ({
          ...pose,
          opacity:
            pose.opacity *
            clamp(0, 1, progress * 3 - (unit.after?.from ?? 0) / 8 + 0.8),
        }),
      }}
    />
  );

  const inner = (key: string) => Code.createSignal(`"${key}"`);
  const innerTest = inner('sk-1');
  const innerControl = inner('sk-1');
  const nested = (x: number, value: typeof innerTest, hook: DrawTokenHook) => {
    const ref = createRef<Code>();
    const box = createRef<Layout>();
    return {
      ref,
      box,
      node: (
        <Layout ref={box} layout x={x + 400} y={460} width={800} height={160}>
          <Code
            ref={ref}
            highlighter={Strings}
            fill="#000000"
            selection={lines(1)}
            code={CODE`const key = ${value};\nlog(key);`}
            drawHooks={{token: hook}}
            {...FONT}
          />
        </Layout>
      ),
    };
  };
  const nestedEdit = ({ref, box}: typeof nestedTest, value: typeof innerTest) =>
    all(
      ref().code.prepend('// one\n', 1),
      value.replace(lines(0), '"sk-22"', 1),
      box().width(500, 1),
    );
  const nestedRedacted = createSignal<ReadonlySet<number>>(new Set([0]));
  const nestedTest = nested(TEST_X, innerTest, redactLines(nestedRedacted));
  const nestedControl = nested(CONTROL_X, innerControl, RedactKeys);

  for (const node of [
    lineRedacted.node,
    textRedacted.node,
    lined.node,
    linedControl.node,
    twice.node,
    once.node,
    wordsNode,
    nestedTest.node,
    nestedControl.node,
  ]) {
    view.add(node);
  }

  yield* waitFor(0.2);
  const header = '// header\n// more\n';
  yield lineRedacted.ref().code.prepend(header, 1);
  yield textRedacted.ref().code.prepend(header, 1);
  redacted(new Set([3]));
  yield lined.ref().code(after, 1);
  marked(new Set([4]));
  yield once.ref().code.prepend('zero\n', 1);
  yield twice.ref().code.prepend('zero\n', 1);
  yield words().text.append(' three four five', 1);
  yield nestedEdit(nestedTest, innerTest);
  yield nestedEdit(nestedControl, innerControl);
  nestedRedacted(new Set([1]));
  yield* waitFor(0.3);
  yield twice.ref().code.prepend('minus\n', 1);
  yield* waitFor(1.2);
});
