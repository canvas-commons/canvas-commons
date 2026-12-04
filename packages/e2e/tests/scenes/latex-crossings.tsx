import {Latex, Rect, makeScene2D, morph} from '@canvas-commons/2d';
import {ThreadGenerator, all, waitFor} from '@canvas-commons/core';

export default makeScene2D(function* (view) {
  view.add(<Rect size={[1920, 1080]} fill="#ffffff" />);

  const growing = new Latex({tex: '{{a}}+{{b}}', fill: '#000000', y: -200});
  view.add(growing);
  view.add(
    <Latex
      tex="{{a}}+{{b}}+{{c}}"
      fill="#000000"
      fontSize={96}
      x={480}
      y={-200}
    />,
  );

  const restored = new Latex({tex: '{{x}}={{1}}', fill: '#000000', y: 200});
  view.add(restored);
  view.add(<Latex tex="{{x}}={{1}}" fill="#000000" x={480} y={200} />);
  restored.save();
  restored.tex('{{x}}={{1}}+{{y}}');

  const replaced = new Latex({tex: 'a', fill: '#000000', y: 400});
  view.add(replaced);
  view.add(<Latex tex="c" fill="#000000" x={480} y={400} />);

  yield replaced.tex('b', 2);
  yield (function* (): ThreadGenerator {
    yield* waitFor(0.5);
    yield* replaced.replace(0.25, morph('b', 'c'));
  })();

  yield* all(
    growing.tex('{{a}}+{{b}}+{{c}}', 1),
    growing.fontSize(96, 1),
    restored.restore(1),
  );
  yield* waitFor(1.5);
});
