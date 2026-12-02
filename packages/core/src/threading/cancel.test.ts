/* eslint-disable @typescript-eslint/no-unused-vars */

import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {PlaybackManager} from '../app/PlaybackManager';
import {PlaybackStatus} from '../app/PlaybackStatus';
import {waitFor} from '../flow/scheduling';
import {endPlayback, startPlayback} from '../utils/usePlayback';
import {useTime} from '../utils/useTime';
import {cancel} from './cancel';
import {join} from './join';
import {spawn} from './spawn';
import {threads} from './threads';

describe('cancel()', () => {
  const playback = new PlaybackManager();
  const status = new PlaybackStatus(playback);
  beforeAll(() => startPlayback(status));
  afterAll(() => endPlayback(status));

  test('Elapsed time when canceling a thread', () => {
    let time = NaN;
    const task = threads(function* () {
      const waitTask = yield waitFor(2);
      cancel(waitTask);
      yield* join(waitTask);
      time = useTime();
    });

    playback.fps = 10;
    playback.frame = 0;
    for (const _ of task) {
      playback.frame++;
    }

    expect(time).toBeCloseTo(0);
  });

  test('Canceling a task spawned on the same frame', () => {
    let started = false;
    const task = threads(function* () {
      const spawned = spawn(function* () {
        started = true;
        yield;
      });
      cancel(spawned);
      yield;
      yield;
    });

    void [...task];

    expect(started).toBe(false);
  });
});
