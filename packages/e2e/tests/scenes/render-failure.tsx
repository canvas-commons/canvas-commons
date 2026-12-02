import {makeScene2D} from '@canvas-commons/2d';
import {PlaybackState, usePlayback, waitFor} from '@canvas-commons/core';

const RenderFailureMessage = 'scene failed while rendering';

export default makeScene2D(function* () {
  yield* waitFor(0.2);
  if (usePlayback().state === PlaybackState.Rendering) {
    throw new Error(RenderFailureMessage);
  }
});
