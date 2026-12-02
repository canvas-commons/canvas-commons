import {patienceDiff} from './diff';
import type {Tokenizer} from './tokenize';
import type {Replacement} from './units';

/** The old text `[from, to)` shows again at `at` in the new text, out of order. */
export interface Move {
  readonly from: number;
  readonly to: number;
  readonly at: number;
}

/** The replacements of an edit and the parts of them that move. */
export interface ContentDiff {
  readonly replacements: readonly Replacement[];
  readonly moves: readonly Move[];
}

/** Plans the replacements and moves that turn one text into another. */
export interface EditDiffer {
  diff(before: string, after: string, tokenize: Tokenizer): ContentDiff;
}

/** The replacements a patience diff of the tokens of two texts finds. */
export function pairText(
  before: string,
  after: string,
  tokenize: Tokenizer,
): Replacement[] {
  const replacements: Replacement[] = [];
  let offset = 0;
  let from = 0;
  let removed = 0;
  let inserted = 0;
  let lastInserted = false;
  const flush = () => {
    if (removed > 0 || inserted > 0) {
      replacements.push({from, to: from + removed, length: inserted});
    }
    from = offset;
    removed = 0;
    inserted = 0;
  };
  for (const {line, aIndex, bIndex} of patienceDiff(
    tokenize(before),
    tokenize(after),
  ).lines) {
    if (aIndex === -1) {
      if (inserted > 0 && !lastInserted) flush();
      lastInserted = true;
      inserted += line.length;
    } else if (bIndex === -1) {
      if (removed > 0 && lastInserted) flush();
      lastInserted = false;
      removed += line.length;
      offset += line.length;
    } else {
      flush();
      offset += line.length;
      from = offset;
    }
  }
  flush();
  return replacements;
}

/**
 * Diff by tokens, then pair removed and inserted text that is equal so it
 * moves. A kept run of fewer than `minKeptWords` words between two changes is
 * replaced with them.
 */
export function editDiffer({
  minKeptWords = 0,
}: {readonly minKeptWords?: number} = {}): EditDiffer {
  return {
    diff(before, after, tokenize) {
      const replacements = joinShortRuns(
        before,
        pairText(before, after, tokenize),
        minKeptWords,
      );
      return {replacements, moves: findMoves(before, after, replacements)};
    },
  };
}

/** Diff by tokens, then pair removed and inserted text that is equal so it moves. */
export const DefaultEditDiffer: EditDiffer = editDiffer();

/** Join replacements that keep fewer than `minKeptWords` words between them. */
function joinShortRuns(
  before: string,
  replacements: readonly Replacement[],
  minKeptWords: number,
): Replacement[] {
  const joined: Replacement[] = [];
  for (const next of replacements) {
    const last = joined[joined.length - 1];
    const kept = last ? before.slice(last.to, next.from) : '';
    if (last && (kept.match(/\S+/g)?.length ?? 0) < minKeptWords) {
      joined[joined.length - 1] = {
        from: last.from,
        to: next.to,
        length: last.length + kept.length + next.length,
      };
    } else {
      joined.push(next);
    }
  }
  return joined;
}

/** Diff by tokens; removed text fades out and inserted text fades in, nothing moves. */
export const ReplacingDiffer: EditDiffer = {
  diff: (before, after, tokenize) => ({
    replacements: pairText(before, after, tokenize),
    moves: [],
  }),
};

/** Replace the text from the first token that differs to the end, as a text tween types it. */
export const OverwriteDiffer: EditDiffer = {
  diff(before, after, tokenize) {
    const old = tokenize(before);
    const next = tokenize(after);
    let from = 0;
    for (let i = 0; i < old.length && old[i] === next[i]; i++) {
      from += old[i].length;
    }
    return {
      replacements:
        before === after
          ? []
          : [{from, to: before.length, length: after.length - from}],
      moves: [],
    };
  },
};

/** The transitions of one edit, and the differ it plans with when it diffs. */
export type EditOptions<TTransitions> = Partial<TTransitions> & {
  readonly differ?: EditDiffer;
};

/** Characters both sides of a diff may hold before moves are not looked for. */
const MaxMoveSearch = 1_000_000;

const WordCharacter = /[\p{L}\p{N}_$]/u;

/**
 * The share of the word characters of each side that a move must hold. A
 * smaller common run is a name that a rewritten block happens to reuse, not
 * text that went somewhere.
 */
const MinMoveShare = 0.5;

function wordCount(text: string): number {
  let count = 0;
  for (const character of text) {
    if (WordCharacter.test(character)) count++;
  }
  return count;
}

function isShared(
  before: string,
  old: Segment,
  after: string,
  next: Segment,
  move: Move,
): boolean {
  const words = wordCount(before.slice(move.from, move.to));
  return (
    words >= MinMoveShare * wordCount(before.slice(old.from, old.to)) &&
    words >= MinMoveShare * wordCount(after.slice(next.from, next.to))
  );
}

interface Segment {
  readonly from: number;
  readonly to: number;
}

/** Where each replacement starts in the new text. */
export function replacementStarts(
  replacements: readonly Replacement[],
): number[] {
  const starts: number[] = [];
  let shift = 0;
  for (const {from, to, length} of replacements) {
    starts.push(from + shift);
    shift += length - (to - from);
  }
  return starts;
}

/** Pair removed text with equal inserted text, longest first, so it moves instead of fading. */
export function findMoves(
  before: string,
  after: string,
  replacements: readonly Replacement[],
): Move[] {
  const starts = replacementStarts(replacements);
  let removed: Segment[] = replacements
    .filter(({from, to}) => to > from)
    .map(({from, to}) => ({from, to}));
  let inserted: Segment[] = replacements
    .map(({length}, i) => ({from: starts[i], to: starts[i] + length}))
    .filter(({from, to}) => to > from);
  const size = (segments: Segment[]) =>
    segments.reduce((sum, {from, to}) => sum + to - from, 0);
  if (size(removed) * size(inserted) > MaxMoveSearch) return [];

  const moves: Move[] = [];
  for (;;) {
    let best: {old: Segment; next: Segment; move: Move} | null = null;
    for (const old of removed) {
      for (const next of inserted) {
        const move = commonRun(before, old, after, next);
        if (
          move &&
          isShared(before, old, after, next, move) &&
          (!best || move.to - move.from > best.move.to - best.move.from)
        ) {
          best = {old, next, move};
        }
      }
    }
    if (!best) return moves.sort((a, b) => a.from - b.from);
    const {old, next, move} = best;
    const length = move.to - move.from;
    moves.push(move);
    removed = split(removed, old, move.from, move.to);
    inserted = split(inserted, next, move.at, move.at + length);
  }
}

function split(
  segments: Segment[],
  segment: Segment,
  from: number,
  to: number,
): Segment[] {
  return segments.flatMap(one =>
    one === segment
      ? [
          {from: one.from, to: from},
          {from: to, to: one.to},
        ].filter(part => part.to > part.from)
      : [one],
  );
}

interface Token {
  readonly from: number;
  readonly to: number;
  readonly text: string;
  /** The word characters the token holds. */
  readonly words: number;
}

const TokenPattern = /[\p{L}\p{N}_$]+|\s+|[^\s\p{L}\p{N}_$]/gu;

function tokens(text: string, {from, to}: Segment): Token[] {
  return [...text.slice(from, to).matchAll(TokenPattern)].map(match => ({
    from: from + match.index,
    to: from + match.index + match[0].length,
    text: match[0],
    words: WordCharacter.test(match[0]) ? match[0].length : 0,
  }));
}

/** The run of whole tokens `old` and `next` share with the most word characters, without the spaces at its ends. */
function commonRun(
  before: string,
  old: Segment,
  after: string,
  next: Segment,
): Move | null {
  const a = tokens(before, old);
  const b = tokens(after, next);
  const words = [0];
  for (const token of a) words.push(words[words.length - 1] + token.words);
  let best = {score: 0, end: 0, endB: 0, length: 0};
  let previous = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1].text !== b[j - 1].text) continue;
      row[j] = previous[j - 1] + 1;
      const score = words[i] - words[i - row[j]];
      if (
        score > best.score ||
        (score === best.score && score > 0 && row[j] > best.length)
      ) {
        best = {score, end: i, endB: j, length: row[j]};
      }
    }
    previous = row;
  }
  if (best.score === 0) return null;
  let start = best.end - best.length;
  let end = best.end;
  const blank = (token: Token) => token.words === 0 && /^\s+$/.test(token.text);
  while (blank(a[start])) start++;
  while (blank(a[end - 1])) end--;
  const shift = start - (best.end - best.length);
  return {
    from: a[start].from,
    to: a[end - 1].to,
    at: b[best.endB - best.length + shift].from,
  };
}
