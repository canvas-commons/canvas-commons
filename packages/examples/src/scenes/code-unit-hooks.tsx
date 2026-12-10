import {
  Code,
  CodeTransitions,
  DrawHooks,
  makeScene2D,
} from '@canvas-commons/2d';
import {
  Vector2,
  clamp,
  createRef,
  createSignal,
  waitFor,
} from '@canvas-commons/core';

const Source = `\
const user = load();
const key = "sk-live-123";

send(user, key);`;

/** Lines move one after another; a token that changes places arcs over the rest. */
const Staggered: Partial<CodeTransitions> = {
  move: (pose, progress, delta, unit) => {
    const delay = 0.08 * (unit.line ?? 0);
    const local = clamp(0, 1, (progress - delay) / 0.6);
    const lift = unit.role === 'moving' ? Math.sin(Math.PI * local) : 0;
    return {
      ...pose,
      position: pose.position
        .add(Vector2.lerp(delta, Vector2.zero, local))
        .addY(-0.6 * lift),
    };
  },
};

export default makeScene2D(function* (view) {
  const code = createRef<Code>();
  const redacted = createSignal<ReadonlySet<number>>(new Set([1]));
  const marked = createSignal<ReadonlySet<number>>(new Set([3]));

  const hooks: DrawHooks = {
    token(ctx, text, position, color, selection, unit) {
      ctx.fillStyle = color;
      if (redacted().has(unit.line) && text.includes('"')) {
        ctx.fillRect(
          position.x,
          position.y + 12,
          ctx.measureText(text).width,
          20,
        );
      } else {
        ctx.globalAlpha *= 0.4 + 0.6 * selection;
        ctx.fillText(text, position.x, position.y);
      }
    },
    line(ctx, position, unit) {
      const old = unit.progress < 0.5 ? unit.before : null;
      const number = old ? old.start[0] : unit.line;
      ctx.fillStyle = '#666';
      ctx.fillText(`${number + 1}`, position.x - 80, position.y);
      if (marked().has(unit.line)) {
        ctx.fillStyle = '#e13238';
        ctx.fillRect(position.x - 24, position.y, 8, 40);
      }
    },
  };

  view.add(
    <Code
      ref={code}
      fontSize={40}
      anchor={[-1, 0]}
      x={-600}
      code={Source}
      drawHooks={hooks}
      transitions={Staggered}
    />,
  );

  yield* waitFor(0.5);
  const header = code().code.prepend(
    '// session setup\nimport {load} from "./db";\n',
    1.2,
  );
  redacted(new Set([3]));
  marked(new Set([5]));
  yield* header;
  yield* waitFor(0.5);

  const swap = code().code(
    `\
// session setup
import {load} from "./db";
const key = "sk-live-123";
const user = load();

send(key, user);`,
    1.2,
  );
  redacted(new Set([2]));
  yield* swap;
  yield* waitFor(0.5);
});
