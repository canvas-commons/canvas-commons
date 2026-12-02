import {ThreadGenerator, useLogger} from '@canvas-commons/core';
import type {LatexTransition} from './Latex';

/**
 * Both states of the sub-tex occupying one slot of an {@link Latex.edit}
 * template.
 */
export interface LatexEditFragment {
  before: string;
  after: string;
  transition?: LatexTransition;
}

export interface LatexEditGenerator {
  (
    strings: TemplateStringsArray,
    ...fragments: LatexEditFragment[]
  ): ThreadGenerator;
}

/**
 * Create an edit fragment whose glyphs morph into their replacements.
 *
 * @remarks
 * An empty `before` inserts the fragment and an empty `after` removes it.
 *
 * @param before - The sub-tex to change from.
 * @param after - The sub-tex to change to.
 */
export function morph(before: string, after: string): LatexEditFragment {
  return {before, after, transition: 'morph'};
}

/**
 * Create an edit fragment that crosses over with its replacement.
 *
 * @remarks
 * Glyphs the two states share fade with the rest; use {@link partialFade} to
 * keep them. An empty `before` inserts the fragment and an empty `after` removes
 * it.
 *
 * @param before - The sub-tex to change from.
 * @param after - The sub-tex to change to.
 */
export function fade(before: string, after: string): LatexEditFragment {
  return {before, after, transition: 'fade'};
}

/**
 * Create an edit fragment whose replaced glyphs cross over while the rest move.
 *
 * @remarks
 * Glyphs the two states share travel to their new place instead of fading, so
 * `x^2` becoming `y^2` keeps its exponent. An empty `before` inserts the
 * fragment and an empty `after` removes it.
 *
 * @param before - The sub-tex to change from.
 * @param after - The sub-tex to change to.
 */
export function partialFade(before: string, after: string): LatexEditFragment {
  return {before, after, transition: 'partialFade'};
}

export function applyReplacements(
  parts: string[],
  replacements: LatexEditFragment[],
): LatexEditFragment[] {
  const pending = replacements.filter(({before}) => before.length > 0);
  const slots: LatexEditFragment[] = [];

  for (const part of parts) {
    let rest = part;
    let matched = true;
    while (matched && rest.length > 0) {
      matched = false;
      for (const [index, replacement] of pending.entries()) {
        const at = rest.indexOf(replacement.before);
        if (at === -1) continue;

        pending.splice(index, 1);
        if (at > 0) {
          slots.push(morph(rest.slice(0, at), rest.slice(0, at)));
        }
        slots.push(replacement);
        rest = rest.slice(at + replacement.before.length);
        matched = true;
        break;
      }
    }
    if (rest.length > 0) {
      slots.push(morph(rest, rest));
    }
  }

  for (const {before} of pending) {
    useLogger().warn({
      message: `Latex: "${before}" does not occur in the current formula, or spans two of its parts.`,
      object: {formula: parts},
    });
  }

  slots.push(...replacements.filter(({before}) => before.length === 0));
  return slots;
}

export function resolveSlots(
  slots: LatexEditFragment[],
  state: 'before' | 'after',
): {slot: number; tex: string}[] {
  return slots
    .map((fragment, slot) => ({slot, tex: fragment[state]}))
    .filter(({tex}) => tex.trim().length > 0);
}
