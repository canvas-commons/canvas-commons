import {SimpleSignal} from '@canvas-commons/core';
import {describe, expect, it} from 'vitest';
import {initial, signal} from '../../decorators';
import '../Circle';
import {Node, NodeProps} from '../Node';
import {mockScene2D} from './mockScene2D';

interface HolderProps extends NodeProps {
  state?: string;
  parsedChildren?: string;
}

// Names of inherited Node methods: getState and setParsedChildren.
class Holder extends Node {
  @initial('idle')
  @signal()
  declare public readonly state: SimpleSignal<string, this>;

  @initial('none')
  @signal()
  declare public readonly parsedChildren: SimpleSignal<string, this>;

  public constructor(props: HolderProps) {
    super(props);
  }
}

class OwnAccessor extends Node {
  @initial(1)
  @signal()
  declare public readonly size2: SimpleSignal<number, this>;

  protected getSize2() {
    return 42;
  }
}

describe('signal named like an inherited accessor', () => {
  mockScene2D();

  it('is an ordinary signal', () => {
    const holder = new Holder({state: 'a'});
    expect(holder.state()).toBe('a');
    expect(holder.parsedChildren()).toBe('none');
    holder.parsedChildren('b');
    expect(holder.parsedChildren()).toBe('b');
    expect(holder.getState().state).toBe('a');
  });

  it('still uses an accessor declared next to the signal', () => {
    expect(new OwnAccessor({}).size2()).toBe(42);
  });
});
