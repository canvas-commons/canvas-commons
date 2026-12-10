import {easeInOutCubic} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {
  linearPhases,
  phaseProgress,
  phaseSequence,
  phaseWindows,
} from './phases';
import type {EditShape} from './unitState';

const Shape: EditShape = {
  exits: true,
  glides: true,
  entries: true,
  appends: false,
};
const Linear = linearPhases(phaseSequence());

describe('phaseProgress', () => {
  it('runs a sequence back to back by its shares', () => {
    expect(phaseProgress(Linear, 0.125, Shape)).toEqual({
      out: 0.5,
      move: 0,
      in: 0,
    });
    expect(phaseProgress(Linear, 0.5, Shape)).toEqual({
      out: 1,
      move: 0.5,
      in: 0,
    });
    expect(phaseProgress(Linear, 0.875, Shape)).toEqual({
      out: 1,
      move: 1,
      in: 0.5,
    });
  });

  it('gives the time of an absent phase to the others', () => {
    const noOut = {...Shape, exits: false};
    expect(phaseProgress(Linear, 1 / 3, noOut).move).toBeCloseTo(0.5);
    expect(phaseProgress(Linear, 5 / 6, noOut).in).toBeCloseTo(0.5);
    const noMove = {...Shape, glides: false};
    expect(phaseProgress(Linear, 0.25, noMove)).toMatchObject({
      out: 0.5,
      in: 0,
    });
    expect(phaseProgress(Linear, 0.75, noMove)).toMatchObject({
      out: 1,
      in: 0.5,
    });
  });

  it('eases each phase by its own timing', () => {
    const phases = phaseSequence();
    expect(phaseProgress(phases, 0.25 + 0.5 * 0.3, Shape).move).toBeCloseTo(
      easeInOutCubic(0.3),
    );
    expect(phaseProgress(phases, 0.125, Shape).out).toBeCloseTo(0.5);
  });

  it('keeps explicit windows where they are', () => {
    const phases = phaseWindows({out: {window: [0, 0.5]}});
    expect(phaseProgress(phases, 0.25, {...Shape, glides: false})).toEqual({
      out: 0.5,
      move: 0.25,
      in: 0.25,
    });
  });

  it('completes a zero-length phase on the first frame after its time', () => {
    const snap = phaseWindows({move: {window: [0, 0]}});
    expect(phaseProgress(snap, 0, Shape).move).toBe(0);
    expect(phaseProgress(snap, 0.01, Shape).move).toBe(1);
    const late = phaseWindows({move: {window: [1, 1]}});
    expect(phaseProgress(late, 0.99, Shape).move).toBe(0);
    expect(phaseProgress(late, 1, Shape).move).toBe(1);
  });

  it('refuses a negative share or a window that ends before it starts', () => {
    expect(() => phaseSequence({out: {share: -1}})).toThrow(/out phase/);
    expect(() => phaseWindows({in: {window: [0.8, 0.2]}})).toThrow(/in phase/);
  });
});
