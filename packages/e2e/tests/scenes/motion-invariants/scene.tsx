import {makeScene2D} from '@canvas-commons/2d';
import {waitFor} from '@canvas-commons/core';
import {Cases, DURATION, POST, PRE, RUNS} from './cases';

export default makeScene2D(function* (view) {
  const request = window.motionInvariant;
  const motionCase = Cases.find(({name}) => name === request?.caseName);
  const run = RUNS.find(name => name === request?.run);
  if (motionCase && run) {
    yield* motionCase.play(view, run);
  } else {
    yield* waitFor(PRE + DURATION + POST);
  }
});
