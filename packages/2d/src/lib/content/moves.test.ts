import {describe, expect, it} from 'vitest';
import {CodePieces, codePieces} from '../code/CodeContent';
import {DefaultEditDiffer, findMoves} from './moves';
import {defaultTokenize} from './tokenize';
import {rekey} from './units';

function moved(before: string, after: string): [string, string][] {
  const {moves} = DefaultEditDiffer.diff(before, after, defaultTokenize);
  return moves.map(({from, to, at}) => [
    before.slice(from, to),
    after.slice(at, at + to - from),
  ]);
}

describe('findMoves', () => {
  it('moves the parameters of a swap', () => {
    expect(
      moved(
        'function f(a: number, b: string) {}',
        'function f(b: string, a: number) {}',
      ),
    ).toEqual([
      ['a: number', 'a: number'],
      ['string', 'string'],
    ]);
  });

  it('moves a line to a new place', () => {
    expect(
      moved(
        'const a = 1;\nconst b = 2;\nlog(a);\n',
        'const b = 2;\nconst a = 1;\nlog(a);\n',
      ),
    ).toEqual([
      ['a = 1;', 'a = 1;'],
      ['const', 'const'],
    ]);
  });

  it('moves a word of a sentence', () => {
    expect(moved('hello brave world', 'brave world hello')).toEqual([
      ['hello', 'hello'],
    ]);
  });

  it('moves no name that a rewritten body reuses', () => {
    expect(
      moved(
        `function find(list, id) {
  for (const x of list) {
    if (x.id === id) return x;
  }
  return null;
}`,
        `function find(list, id) {
  const i = list.findIndex(x => x.id === id);
  return i < 0 ? null : list[i];
}`,
      ),
    ).toEqual([]);
  });

  it('moves single letters that only swap', () => {
    expect(moved('f(x, y)', 'f(y, x)')).toEqual([
      ['x', 'x'],
      ['y', 'y'],
    ]);
  });

  it('leaves punctuation and spaces in place', () => {
    expect(findMoves('a, b', 'c, d', [{from: 0, to: 4, length: 4}])).toEqual(
      [],
    );
  });
});

describe('rekey with moves', () => {
  it('keeps the key of moved text and leaves no removed part for it', () => {
    const old = codePieces('one\ntwo\n').map((piece, i) => ({
      key: 100 + i,
      piece,
    }));
    const next = codePieces('two\none\n');
    const {units, origins, removed} = rekey(
      CodePieces,
      old,
      next,
      [
        {from: 0, to: 4, length: 0},
        {from: 8, to: 8, length: 4},
      ],
      [{from: 0, to: 4, at: 4}],
    );
    expect(units.map(({key, piece}) => [key, piece])).toEqual([
      [101, 'two\n'],
      [100, 'one\n'],
    ]);
    expect(origins.get(100)).toMatchObject({offset: 0, moved: true});
    expect(removed).toEqual([]);
  });

  it('throws for a move whose text differs', () => {
    const old = codePieces('ab').map(piece => ({key: 200, piece}));
    expect(() =>
      rekey(
        CodePieces,
        old,
        codePieces('ba'),
        [{from: 0, to: 2, length: 2}],
        [{from: 0, to: 1, at: 0}],
      ),
    ).toThrow();
  });
});
