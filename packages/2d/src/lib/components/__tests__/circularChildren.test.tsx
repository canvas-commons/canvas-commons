import {createComputed, useLogger} from '@canvas-commons/core';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {useScene2D} from '../../scenes';
import {Layout} from '../Layout';
import {Node} from '../Node';
import {mockScene2D} from './mockScene2D';

describe('adding children inside a computation', () => {
  mockScene2D();

  it('does not depend on the parent of the node it builds', () => {
    let runs = 0;
    const build = createComputed(() => {
      runs++;
      const group = new Node({});
      group.add(new Node({}));
      return group;
    });

    const group = build();
    useScene2D().getView().add(group);

    expect(build()).toBe(group);
    expect(runs).toBe(1);
  });
});

describe('adding a node under itself', () => {
  mockScene2D();
  afterEach(() => vi.restoreAllMocks());

  function nest<T extends Node>(inner: T) {
    const outer = new Node({children: [inner]});
    useScene2D().getView().add(outer);
    return {inner, outer};
  }

  it('reports each rejected node when setting children', () => {
    const error = vi.spyOn(useLogger(), 'error').mockImplementation(() => {});
    const {inner, outer} = nest(new Node({}));
    expect(error).not.toHaveBeenCalled();

    inner.children([outer, new Node({})]);

    expect(error).toHaveBeenCalledExactlyOnceWith({
      message: 'Cannot add a node to itself or to one of its descendants.',
      inspect: outer.key,
    });
    expect(inner.children()).toHaveLength(1);
    expect(outer.parent()).toBe(useScene2D().getView());
  });

  it('reports each rejected node when adding or inserting', () => {
    const error = vi.spyOn(useLogger(), 'error').mockImplementation(() => {});
    const {inner, outer} = nest(new Node({}));

    inner.insert([outer, inner, new Node({})]);

    expect(error.mock.calls).toEqual([
      [
        {
          message:
            'Cannot insert a node into itself or one of its descendants.',
          inspect: outer.key,
        },
      ],
      [
        {
          message:
            'Cannot insert a node into itself or one of its descendants.',
          inspect: inner.key,
        },
      ],
    ]);
    expect(inner.children()).toHaveLength(1);
  });

  it('reports the rejected node when inserting with a duration', () => {
    const error = vi.spyOn(useLogger(), 'error').mockImplementation(() => {});
    const {inner, outer} = nest(new Layout({}));

    const task = inner.insert(outer, 0, 1);
    task.next();

    expect(error).toHaveBeenCalledExactlyOnceWith({
      message:
        'Cannot animate inserting a node into itself or one of its descendants.',
      inspect: outer.key,
    });
    expect(inner.children()).toHaveLength(0);
  });
});
