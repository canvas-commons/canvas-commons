import {
  CODE,
  Code,
  CodeHighlighter,
  ComponentChildren,
  FadeTransitions,
  Gradient,
  Latex,
  Node,
  Rect,
  SVG,
  SnapTransitions,
  Txt,
  TxtProps,
  TypedTransitions,
  View2D,
  WipeTransitions,
  lines,
  typedTransitions,
  word,
} from '@canvas-commons/2d';
import {
  DEFAULT,
  ThreadGenerator,
  Vector2,
  all,
  cancel,
  createRef,
  createSignal,
  easeInOutCubic,
  waitFor,
} from '@canvas-commons/core';

export const RUNS = [
  'tween',
  'set',
  'zero',
  'cancel',
  'reactive',
  'bound',
  'cached',
  'retarget',
  'reactiveCancel',
  'interrupt',
  'interruptSet',
  'outEnd',
] as const;
export type Run = (typeof RUNS)[number];

export const PRE = 0.5;
export const DURATION = 1;
export const POST = 0.5;

export type Component = 'Layout' | 'Code' | 'Latex' | 'SVG' | 'Txt';

interface Reactive<TSubject, TValue> {
  first: TValue;
  second: TValue;
  animate(
    subject: TSubject,
    source: () => TValue,
    duration: number,
  ): ThreadGenerator;
  bind(subject: TSubject, source: () => TValue): void;
}

interface CaseSpec<TSubject, TValue> {
  name: string;
  component: Component;
  /** The case of its component that the default e2e run checks. */
  routine?: boolean;
  setup(view: View2D): TSubject;
  animate(subject: TSubject, duration: number): ThreadGenerator;
  set(subject: TSubject): void;
  snaps?: boolean;
  keepsText?: boolean;
  /** A paint that cannot blend changes in the tween. */
  switchesPaint?: boolean;
  second?(subject: TSubject, duration: number): ThreadGenerator;
  /** A plain set made halfway through the tween. */
  interrupt?(subject: TSubject): void;
  cacheTarget?(subject: TSubject): Node;
  reactive?: Reactive<TSubject, TValue>;
  /** The share of the tween where its `out` phase ends, and a plain set of what that frame draws. */
  outEnds?: {share: number; set(subject: TSubject): void};
}

export interface MotionCase {
  name: string;
  component: Component;
  routine: boolean;
  reactive: boolean;
  second: boolean;
  interrupts: boolean;
  cached: boolean;
  snaps: boolean;
  keepsText: boolean;
  switchesPaint: boolean;
  /** The share of the tween where its `out` phase ends, when the case names one. */
  outEnds: number | null;
  play(view: View2D, run: Run): ThreadGenerator;
}

function defineCase<TSubject, TValue = never>(
  spec: CaseSpec<TSubject, TValue>,
): MotionCase {
  return {
    name: spec.name,
    component: spec.component,
    routine: spec.routine ?? false,
    reactive: spec.reactive !== undefined,
    second: spec.second !== undefined,
    interrupts: spec.interrupt !== undefined,
    cached: spec.cacheTarget !== undefined,
    snaps: spec.snaps ?? false,
    keepsText: spec.keepsText ?? false,
    switchesPaint: spec.switchesPaint ?? false,
    outEnds: spec.outEnds?.share ?? null,
    *play(view, run) {
      const subject = spec.setup(view);
      if (run === 'cached') spec.cacheTarget?.(subject).cache(true);
      yield* waitFor(PRE);
      switch (run) {
        case 'tween':
        case 'cached':
          yield* spec.animate(subject, DURATION);
          yield* waitFor(POST);
          break;
        case 'set':
          spec.set(subject);
          yield* waitFor(DURATION + POST);
          break;
        case 'zero':
          yield* spec.animate(subject, 0);
          yield* waitFor(DURATION + POST);
          break;
        case 'cancel': {
          const task = yield spec.animate(subject, DURATION);
          yield* waitFor(DURATION / 2);
          cancel(task);
          yield* waitFor(DURATION / 2 + POST);
          break;
        }
        case 'reactive': {
          const reactive = spec.reactive;
          if (!reactive) throw new Error(`${spec.name} has no reactive call.`);
          const source = createSignal(reactive.first);
          yield* reactive.animate(subject, () => source(), DURATION);
          source(reactive.second);
          yield* waitFor(POST);
          break;
        }
        case 'reactiveCancel': {
          const reactive = spec.reactive;
          if (!reactive) throw new Error(`${spec.name} has no reactive call.`);
          const source = createSignal(reactive.first);
          const task = yield reactive.animate(
            subject,
            () => source(),
            DURATION,
          );
          yield* waitFor(DURATION / 2);
          cancel(task);
          source(reactive.second);
          yield* waitFor(DURATION / 2 + POST);
          break;
        }
        case 'retarget': {
          if (!spec.second) throw new Error(`${spec.name} has no second call.`);
          yield spec.animate(subject, DURATION);
          yield* waitFor(DURATION / 2);
          yield* spec.second(subject, DURATION);
          yield* waitFor(POST);
          break;
        }
        case 'interrupt': {
          if (!spec.interrupt) {
            throw new Error(`${spec.name} has no interrupt.`);
          }
          yield spec.animate(subject, DURATION);
          yield* waitFor(DURATION / 2);
          spec.interrupt(subject);
          yield* waitFor(DURATION / 2 + POST);
          break;
        }
        case 'interruptSet': {
          if (!spec.interrupt) {
            throw new Error(`${spec.name} has no interrupt.`);
          }
          spec.interrupt(subject);
          yield* waitFor(DURATION + POST);
          break;
        }
        case 'outEnd': {
          if (!spec.outEnds) throw new Error(`${spec.name} has no out phase.`);
          spec.outEnds.set(subject);
          yield* waitFor(DURATION + POST);
          break;
        }
        case 'bound': {
          const reactive = spec.reactive;
          if (!reactive) throw new Error(`${spec.name} has no reactive call.`);
          const source = createSignal(reactive.first);
          reactive.bind(subject, () => source());
          yield* waitFor(DURATION);
          source(reactive.second);
          yield* waitFor(POST);
          break;
        }
      }
    },
  };
}

function stage(view: View2D) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);
}

interface BoxProps {
  width?: number;
  justifyContent?: 'start' | 'center';
  padding?: number;
  gap?: number;
}

function box(view: View2D, props: BoxProps, children: ComponentChildren) {
  const ref = createRef<Rect>();
  stage(view);
  view.add(
    <Rect
      ref={ref}
      layout
      stroke="#000000"
      lineWidth={4}
      height={200}
      justifyContent="center"
      alignItems="center"
      gap={20}
      {...props}
    >
      {children}
    </Rect>,
  );
  return ref();
}

const Squares = () => (
  <>
    <Rect size={80} fill="#e13238" />
    <Rect size={80} fill="#4b9bff" />
  </>
);

function container(view: View2D, props: BoxProps) {
  return box(view, props, Squares());
}

function row(view: View2D, width?: `${number}%`) {
  const parent = createRef<Rect>();
  const second = createRef<Rect>();
  stage(view);
  view.add(
    <Rect
      ref={parent}
      layout
      gap={20}
      alignItems="center"
      width={width ? 600 : undefined}
    >
      <Rect width={width ?? 100} height={100} fill="#e13238" />
      <Rect ref={second} width={width ?? 100} height={100} fill="#e6a700" />
      <Rect width={width ?? 100} height={100} fill="#4b9bff" />
    </Rect>,
  );
  return {parent: parent(), second: second()};
}

function freeChild(view: View2D, reactive: boolean) {
  const parent = new Rect({
    width: 300,
    height: 200,
    stroke: '#000000',
    lineWidth: 4,
  });
  const child = new Rect({height: 80, fill: '#e13238'});
  child.width(reactive ? () => parent.width() : '100%');
  parent.add(child);
  stage(view);
  view.add(parent);
  return parent;
}

function transferStage(view: View2D) {
  const left = createRef<Rect>();
  const right = createRef<Rect>();
  const moving = createRef<Rect>();
  stage(view);
  view.add(
    <>
      <Rect
        ref={left}
        layout
        x={-300}
        width={260}
        height={200}
        stroke="#000000"
        lineWidth={4}
        alignItems="center"
        justifyContent="center"
        gap={20}
      >
        <Rect ref={moving} size={80} fill="#e13238" />
        <Rect size={80} fill="#e6a700" />
      </Rect>
      <Rect
        ref={right}
        layout
        x={300}
        width={260}
        height={200}
        stroke="#000000"
        lineWidth={4}
        alignItems="center"
        justifyContent="center"
        gap={20}
      >
        <Rect size={80} fill="#4b9bff" />
      </Rect>
    </>,
  );
  return {right: right(), moving: moving()};
}

function codeNode(view: View2D, code: string) {
  const ref = createRef<Code>();
  stage(view);
  view.add(
    <Code
      ref={ref}
      fontFamily="monospace"
      fontSize={48}
      fill="#000000"
      code={code}
    />,
  );
  return ref();
}

function latexNode(view: View2D, tex: string, width?: number) {
  const ref = createRef<Latex>();
  stage(view);
  view.add(
    <Latex ref={ref} tex={tex} fill="#000000" fontSize={96} width={width} />,
  );
  return ref();
}

function document(content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="currentColor">${content}</svg>`;
}

const BARS = document(
  '<rect id="a" x="10" y="0" width="40" height="160"/><rect id="b" x="80" y="0" width="40" height="160"/><rect id="c" x="150" y="0" width="40" height="160"/>',
);
const BAR_AND_DOT = document(
  '<rect id="b" x="80" y="40" width="40" height="160"/><circle id="dot" cx="40" cy="100" r="30"/>',
);
const CIRCLE = document('<circle id="a" cx="100" cy="100" r="80"/>');
const SQUARE = document(
  '<rect id="a" x="30" y="30" width="140" height="140"/>',
);
const EMPTY = document('');
const SQUARE_IN_RED = document(
  '<rect id="a" x="30" y="30" width="140" height="140" fill="#cc2222"/>',
);

function svgNode(view: View2D, source: string) {
  const ref = createRef<SVG>();
  stage(view);
  view.add(<SVG ref={ref} svg={source} fill="#000000" width={300} />);
  return ref();
}

function gradientSvgNode(view: View2D, source: string) {
  const ref = createRef<SVG>();
  stage(view);
  view.add(
    <SVG
      ref={ref}
      svg={source}
      fill={
        new Gradient({
          from: [-100, 0],
          to: [100, 0],
          stops: [
            {offset: 0, color: '#2244cc'},
            {offset: 1, color: '#22aa44'},
          ],
        })
      }
      width={300}
    />,
  );
  return ref();
}

function txtNode(view: View2D, text: string, props: TxtProps = {}) {
  const ref = createRef<Txt>();
  stage(view);
  view.add(
    <Txt ref={ref} text={text} fill="#000000" fontSize={64} {...props} />,
  );
  return ref();
}

function inlineTxt(view: View2D, transitions?: TxtProps['transitions']) {
  const ref = createRef<Txt>();
  stage(view);
  view.add(
    <Txt ref={ref} fill="#000000" fontSize={64} transitions={transitions}>
      Hello <Txt fill="#e13238">world</Txt>
    </Txt>,
  );
  return ref();
}

function inlineObjectTxt(view: View2D) {
  const ref = createRef<Txt>();
  stage(view);
  view.add(
    <Txt ref={ref} fill="#000000" fontSize={64}>
      ab <Rect size={48} fill="#e13238" /> cd
    </Txt>,
  );
  return ref();
}

function wrappedInBox(view: View2D) {
  return box(
    view,
    {width: 300, padding: 20, justifyContent: 'start'},
    <Txt textWrap fontSize={40} fill="#000000">
      The quick brown fox jumps over the lazy dog
    </Txt>,
  );
}

const GROWN_CODE = 'let a = 10;\nconst b = 2;\nlet c = 3;';
const CODE_SAMPLE = 'let a = 1;\nlet b = 2;';
const SUM = '{{a}}+{{b}}';
const SUM_AND_TERM = '{{a}}+{{b}}+{{c}}';
const PARABOLA = '{{y=}}{{a}}{{x^2}}';
const PARABOLA_AND_TERM = '{{y=}}{{a}}{{x^2}} + {{bx}}';
const GREETING = 'Hello world';
const LONGER = 'Hello brave new world';

const SHARED_MESSAGE = Code.createSignal('Hello');

/** Colors code inside double quotes, so a quote recolors the code after it. */
const Quotes: CodeHighlighter<string> = {
  initialize: () => true,
  prepare: code => code,
  highlight(index, code) {
    const quotes = code.slice(0, index).split('"').length - 1;
    const inside = quotes % 2 === 1 || code[index] === '"';
    return {color: inside ? '#4b9bff' : '#000000', skipAhead: 1};
  },
  tokenize: code => code.split(/(?=")|(?<=")/),
};

const Looks = [
  ['fade', FadeTransitions],
  ['wipe', WipeTransitions],
  ['snap', SnapTransitions],
  ['typed', TypedTransitions],
  ['typed words', typedTransitions({unit: 'word'})],
] as const;

const LookCases = Looks.flatMap(([look, transitions]) => [
  defineCase({
    name: `txt whole (${look})`,
    component: 'Txt',
    snaps: look === 'snap',
    setup: view => txtNode(view, GREETING, {transitions}),
    animate: (node, duration) => node.text(LONGER, duration),
    set: node => node.text(LONGER),
    second: (node, duration) => node.text('Goodbye', duration),
  }),
  defineCase({
    name: `txt replace (${look})`,
    component: 'Txt',
    snaps: look === 'snap',
    setup: view => txtNode(view, GREETING, {transitions}),
    animate: (node, duration) => node.text.replace([6, 11], 'there', duration),
    set: node => node.text.replace([6, 11], 'there'),
    second: (node, duration) => node.text.replace([6, 9], 'you', duration),
  }),
]);

export const Cases: MotionCase[] = [
  defineCase({
    name: 'layout width',
    component: 'Layout',
    routine: true,
    setup: view => container(view, {width: 300}),
    animate: (box, duration) => box.width(600, duration),
    set: box => box.width(600),
    second: (box, duration) => box.width(450, duration),
    interrupt: box => box.width(450),
    cacheTarget: box => box,
    reactive: {
      first: 600,
      second: 450,
      animate: (box, source, duration) => box.width(source, duration),
      bind: (box, source) => box.width(source),
    },
  }),
  defineCase({
    name: 'layout padding',
    component: 'Layout',
    setup: view => container(view, {width: 400, justifyContent: 'start'}),
    animate: (box, duration) => box.padding(40, duration),
    set: box => box.padding(40),
    second: (box, duration) => box.padding(80, duration),
  }),
  defineCase({
    name: 'layout child remove',
    component: 'Layout',
    setup: row,
    animate: ({second}, duration) => second.remove(duration),
    set: ({second}) => second.remove(),
  }),
  defineCase({
    name: 'layout child insert',
    component: 'Layout',
    setup: row,
    animate: ({parent}, duration) =>
      parent.insert(<Rect size={100} fill="#2ca02c" />, 1, duration),
    set: ({parent}) => parent.insert(<Rect size={100} fill="#2ca02c" />, 1),
  }),
  defineCase({
    name: 'layout percent child in a tweening parent',
    component: 'Layout',
    setup: view =>
      box(
        view,
        {width: 300, justifyContent: 'start'},
        <Rect width="50%" height={80} fill="#e13238" />,
      ),
    animate: (parent, duration) => parent.width(600, duration),
    set: parent => parent.width(600),
    second: (parent, duration) => parent.width(450, duration),
  }),
  defineCase({
    name: 'layout free percent child in a tweening parent',
    component: 'Layout',
    setup: view => freeChild(view, false),
    animate: (parent, duration) => parent.width(600, duration),
    set: parent => parent.width(600),
  }),
  defineCase({
    name: 'layout free reactive child in a tweening parent',
    component: 'Layout',
    setup: view => freeChild(view, true),
    animate: (parent, duration) => parent.width(600, duration),
    set: parent => parent.width(600),
  }),
  defineCase({
    name: 'layout padding back to default',
    component: 'Layout',
    setup: view =>
      container(view, {width: 400, justifyContent: 'start', padding: 40}),
    animate: (box, duration) => box.padding(DEFAULT, duration),
    set: box => box.padding(DEFAULT),
  }),
  defineCase({
    name: 'layout padding left',
    component: 'Layout',
    setup: view => container(view, {width: 400, justifyContent: 'start'}),
    animate: (box, duration) => box.padding.left(40, duration),
    set: box => box.padding.left(40),
    second: (box, duration) => box.padding.left(80, duration),
  }),
  defineCase({
    name: 'layout padding left over padding top',
    component: 'Layout',
    setup: view => container(view, {width: 400, justifyContent: 'start'}),
    animate: (box, duration) =>
      all(box.padding.top(40, duration), box.padding.left(80, duration / 10)),
    set: box => {
      box.padding.top(40);
      box.padding.left(80);
    },
  }),
  defineCase({
    name: 'layout size with an interpolation',
    component: 'Layout',
    setup: view => container(view, {width: 300}),
    animate: (box, duration) =>
      box.size([600, 300], duration, easeInOutCubic, Vector2.arcLerp),
    set: box => box.size([600, 300]),
    second: (box, duration) =>
      box.size([450, 250], duration, easeInOutCubic, Vector2.arcLerp),
  }),
  defineCase({
    name: 'layout size over a width tween',
    component: 'Layout',
    setup: view => container(view, {width: 300}),
    animate: (box, duration) => box.width(600, duration),
    set: box => box.width(600),
    second: (box, duration) => box.size([450, 300], duration),
  }),
  defineCase({
    name: 'layout size, then a plain width and a plain height',
    component: 'Layout',
    setup: view => container(view, {width: 300}),
    animate: (box, duration) => box.size([600, 400], duration),
    set: box => box.size([600, 400]),
    interrupt: box => {
      box.width(100);
      box.height(500);
    },
  }),
  defineCase({
    name: 'layout percent gap',
    component: 'Layout',
    setup: view => container(view, {width: 600}),
    animate: (box, duration) => box.gap('10%', duration),
    set: box => box.gap('10%'),
    second: (box, duration) => box.gap('25%', duration),
  }),
  defineCase({
    name: 'layout transitionTo another parent',
    component: 'Layout',
    setup: transferStage,
    animate: ({right, moving}, duration) =>
      moving.transitionTo(right, duration),
    set: ({right, moving}) => right.add(moving),
  }),
  defineCase({
    name: 'layout percent child remove',
    component: 'Layout',
    setup: view => row(view, '25%'),
    animate: ({second}, duration) => second.remove(duration),
    set: ({second}) => second.remove(),
  }),
  defineCase({
    name: 'code whole',
    component: 'Code',
    routine: true,
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) => node.code(GROWN_CODE, duration),
    set: node => node.code(GROWN_CODE),
    second: (node, duration) => node.code('let z = 0;', duration),
    cacheTarget: node => node,
    reactive: {
      first: GROWN_CODE,
      second: CODE_SAMPLE,
      animate: (node, source, duration) => node.code(source, duration),
      bind: (node, source) => node.code(source),
    },
  }),
  defineCase({
    name: 'code replace',
    component: 'Code',
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) =>
      node.code.replace(word(0, 4, 1), 'width', duration),
    set: node => node.code.replace(word(0, 4, 1), 'width'),
  }),
  defineCase({
    name: 'code rename to a longer name',
    component: 'Code',
    setup: view => codeNode(view, 'add(a, b);'),
    animate: (node, duration) =>
      node.code.replace(word(0, 0, 3), 'multiply', duration),
    set: node => node.code.replace(word(0, 0, 3), 'multiply'),
    outEnds: {share: 1 / 4, set: node => node.code('   (a, b);')},
  }),
  defineCase({
    name: 'code replace over a running replace',
    component: 'Code',
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) =>
      node.code.replace(word(0, 4, 1), 'width', duration),
    set: node => node.code.replace(word(0, 4, 1), 'width'),
    second: (node, duration) => node.code.replace(word(0, 4, 3), 'N', duration),
  }),
  defineCase({
    name: 'code append',
    component: 'Code',
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) => node.code.append('\nlet c = 3;', duration),
    set: node => node.code.append('\nlet c = 3;'),
    second: (node, duration) => node.code.append('\nlet d = 4;', duration),
    interrupt: node => node.code('let z = 0;'),
  }),
  defineCase({
    name: 'code remove',
    component: 'Code',
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) => node.code.remove(lines(1), duration),
    set: node => node.code.remove(lines(1)),
  }),
  defineCase({
    name: 'code nested signal',
    component: 'Code',
    setup: view => {
      const message = Code.createSignal('Hello');
      stage(view);
      view.add(
        <Code
          fontFamily="monospace"
          fontSize={48}
          fill="#000000"
          code={CODE`print('${message}');`}
        />,
      );
      return message;
    },
    animate: (message, duration) => message('Goodbye, world', duration),
    set: message => message('Goodbye, world'),
    second: (message, duration) => message('Hi', duration),
  }),
  defineCase({
    name: 'code selection',
    component: 'Code',
    setup: view => codeNode(view, CODE_SAMPLE),
    animate: (node, duration) => node.selection(lines(1), duration),
    set: node => node.selection(lines(1)),
    interrupt: node => node.selection(lines(0)),
  }),
  defineCase({
    name: 'code module-level signal',
    component: 'Code',
    setup: view => {
      SHARED_MESSAGE.reset();
      stage(view);
      view.add(
        <Code
          fontFamily="monospace"
          fontSize={48}
          fill="#000000"
          code={CODE`print('${SHARED_MESSAGE}');`}
        />,
      );
      return SHARED_MESSAGE;
    },
    animate: (message, duration) => message('Goodbye, world', duration),
    set: message => message('Goodbye, world'),
  }),
  defineCase({
    name: 'code nested signal recoloured',
    component: 'Code',
    setup: view => {
      const word = Code.createSignal('hello world', Quotes);
      stage(view);
      view.add(
        <Code
          fontFamily="monospace"
          fontSize={80}
          fill="#000000"
          highlighter={Quotes}
          code={CODE`${word}`}
        />,
      );
      return word;
    },
    animate: (word, duration) => word('"hello world"', duration),
    set: word => word('"hello world"'),
  }),
  defineCase({
    name: 'code signal in two hosts',
    component: 'Code',
    setup: view => {
      const message = Code.createSignal('Hello');
      stage(view);
      view.add(
        <>
          <Code
            y={-100}
            fontFamily="monospace"
            fontSize={48}
            fill="#000000"
            code={CODE`print('${message}');`}
          />
          <Code
            y={100}
            fontFamily="monospace"
            fontSize={24}
            fill="#000000"
            code={CODE`log(${message}, 2);\nend();`}
          />
        </>,
      );
      return message;
    },
    animate: (message, duration) => message('Goodbye, world', duration),
    set: message => message('Goodbye, world'),
    second: (message, duration) => message('Hi', duration),
  }),
  defineCase({
    name: 'code signal used twice',
    component: 'Code',
    setup: view => {
      const name = Code.createSignal('a');
      stage(view);
      view.add(
        <Code
          fontFamily="monospace"
          fontSize={48}
          fill="#000000"
          code={CODE`${name} + ${name} = 2 * ${name};`}
        />,
      );
      return name;
    },
    animate: (name, duration) => name('total', duration),
    set: name => name('total'),
  }),
  defineCase({
    name: 'code root edit during a nested edit',
    component: 'Code',
    setup: view => {
      const message = Code.createSignal('Hello');
      const node = createRef<Code>();
      stage(view);
      view.add(
        <Code
          ref={node}
          fontFamily="monospace"
          fontSize={48}
          fill="#000000"
          code={CODE`print('${message}');\nlet a = 1;\nlet b = 2;`}
        />,
      );
      return {message, node: node()};
    },
    animate: ({message}, duration) => message('Hello\nworld', duration),
    set: ({message}) => message('Hello\nworld'),
    second: ({node}, duration) => node.code.remove(lines(2), duration),
  }),
  defineCase({
    name: 'code nested signal gains a signal',
    component: 'Code',
    setup: view => {
      const inner = Code.createSignal('x');
      const message = Code.createSignal('a');
      stage(view);
      view.add(
        <Code
          fontFamily="monospace"
          fontSize={48}
          fill="#000000"
          code={CODE`f(${message});`}
        />,
      );
      return {message, inner};
    },
    animate: ({message, inner}, duration) =>
      message(CODE`a + ${inner}`, duration),
    set: ({message, inner}) => message(CODE`a + ${inner}`),
    second: ({message}, duration) => message('b', duration),
  }),
  defineCase({
    name: 'latex whole',
    component: 'Latex',
    routine: true,
    setup: view => latexNode(view, SUM),
    animate: (node, duration) => node.tex(SUM_AND_TERM, duration),
    set: node => node.tex(SUM_AND_TERM),
    second: (node, duration) => node.tex('{{x}}', duration),
    cacheTarget: node => node,
    reactive: {
      first: SUM_AND_TERM,
      second: SUM,
      animate: (node, source, duration) => node.tex(source, duration),
      bind: (node, source) => node.tex(source),
    },
  }),
  defineCase({
    name: 'latex tagged terms',
    component: 'Latex',
    setup: view => latexNode(view, PARABOLA),
    animate: (node, duration) => node.tex(PARABOLA_AND_TERM, duration),
    set: node => node.tex(PARABOLA_AND_TERM),
  }),
  defineCase({
    name: 'latex fixed width',
    component: 'Latex',
    setup: view => latexNode(view, SUM, 300),
    animate: (node, duration) => node.tex(SUM_AND_TERM, duration),
    set: node => node.tex(SUM_AND_TERM),
    second: (node, duration) => node.tex('{{x}}', duration),
  }),
  defineCase({
    name: 'latex from an empty formula',
    component: 'Latex',
    setup: view => latexNode(view, ''),
    animate: (node, duration) => node.tex(SUM, duration),
    set: node => node.tex(SUM),
    interrupt: node => node.tex(SUM_AND_TERM),
  }),
  defineCase({
    name: 'latex to an empty formula',
    component: 'Latex',
    setup: view => latexNode(view, SUM),
    animate: (node, duration) => node.tex('', duration),
    set: node => node.tex(''),
    interrupt: node => node.tex('{{x}}'),
  }),
  defineCase({
    name: 'latex swapped terms',
    component: 'Latex',
    setup: view => latexNode(view, SUM),
    animate: (node, duration) => node.tex('{{b}}+{{a}}', duration),
    set: node => node.tex('{{b}}+{{a}}'),
    interrupt: node => node.tex(SUM_AND_TERM),
  }),
  defineCase({
    name: 'svg whole',
    component: 'SVG',
    routine: true,
    setup: view => svgNode(view, BARS),
    animate: (node, duration) => node.svg(BAR_AND_DOT, duration),
    set: node => node.svg(BAR_AND_DOT),
    second: (node, duration) => node.svg(CIRCLE, duration),
    cacheTarget: node => node,
    reactive: {
      first: BAR_AND_DOT,
      second: BARS,
      animate: (node, source, duration) => node.svg(source, duration),
      bind: (node, source) => node.svg(source),
    },
  }),
  defineCase({
    name: 'svg shape change',
    component: 'SVG',
    setup: view => svgNode(view, CIRCLE),
    animate: (node, duration) => node.svg(SQUARE, duration),
    set: node => node.svg(SQUARE),
  }),
  defineCase({
    name: 'svg gradient fill to a colour',
    component: 'SVG',
    setup: view => gradientSvgNode(view, SQUARE),
    animate: (node, duration) => node.svg(SQUARE_IN_RED, duration),
    set: node => node.svg(SQUARE_IN_RED),
    switchesPaint: true,
  }),
  defineCase({
    name: 'svg from a document with no shapes',
    component: 'SVG',
    setup: view => svgNode(view, EMPTY),
    animate: (node, duration) => node.svg(BARS, duration),
    set: node => node.svg(BARS),
    second: (node, duration) => node.svg(CIRCLE, duration),
  }),
  defineCase({
    name: 'txt whole',
    component: 'Txt',
    routine: true,
    setup: view => txtNode(view, GREETING),
    animate: (node, duration) => node.text(LONGER, duration),
    set: node => node.text(LONGER),
    second: (node, duration) => node.text('Goodbye', duration),
    cacheTarget: node => node,
    reactive: {
      first: LONGER,
      second: GREETING,
      animate: (node, source, duration) => node.text(source, duration),
      bind: (node, source) => node.text(source),
    },
  }),
  defineCase({
    name: 'txt append',
    component: 'Txt',
    setup: view => txtNode(view, GREETING),
    animate: (node, duration) => node.text.append(' again', duration),
    set: node => node.text.append(' again'),
    second: (node, duration) => node.text.append(' once more', duration),
  }),
  defineCase({
    name: 'txt replace',
    component: 'Txt',
    setup: view => txtNode(view, GREETING),
    animate: (node, duration) => node.text.replace([6, 11], 'there', duration),
    set: node => node.text.replace([6, 11], 'there'),
    second: (node, duration) => node.text.replace([6, 9], 'you', duration),
    interrupt: node => node.text('Goodbye'),
  }),
  ...LookCases,
  defineCase({
    name: 'txt append centre-aligned',
    component: 'Txt',
    keepsText: true,
    setup: view => txtNode(view, GREETING, {width: 600, textAlign: 'center'}),
    animate: (node, duration) => node.text.append(' again', duration),
    set: node => node.text.append(' again'),
    second: (node, duration) => node.text.append(' once more', duration),
  }),
  defineCase({
    name: 'txt append right-aligned',
    component: 'Txt',
    keepsText: true,
    setup: view => txtNode(view, GREETING, {width: 600, textAlign: 'right'}),
    animate: (node, duration) => node.text.append(' again', duration),
    set: node => node.text.append(' again'),
    second: (node, duration) => node.text.append(' once more', duration),
  }),
  defineCase({
    name: 'txt whole with a styled nested span',
    component: 'Txt',
    setup: view => inlineTxt(view),
    animate: (node, duration) => node.text('Hello brave world', duration),
    set: node => node.text('Hello brave world'),
    second: (node, duration) => node.text('Goodbye', duration),
  }),
  defineCase({
    name: 'txt typed whole removing an inline child',
    component: 'Txt',
    setup: view => inlineTxt(view, TypedTransitions),
    animate: (node, duration) => node.text('Hello ', duration),
    set: node => node.text('Hello '),
  }),
  defineCase({
    name: 'txt whole removing an inline object',
    component: 'Txt',
    setup: inlineObjectTxt,
    animate: (node, duration) => node.text('ab wxyz', duration),
    set: node => node.text('ab wxyz'),
  }),
  defineCase({
    name: 'txt wrapping in a tweening layout',
    component: 'Txt',
    setup: wrappedInBox,
    animate: (parent, duration) => parent.width(600, duration),
    set: parent => parent.width(600),
    second: (parent, duration) => parent.width(450, duration),
  }),
];
