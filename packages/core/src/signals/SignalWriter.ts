import {findCurrentThread, useThread} from '../utils/useThread';

/** @internal The right of one tween to write to the signals that it claims. */
export class SignalWriter {
  public static isBlocked(this: void, leaf: WritableLeaf): boolean {
    const claimant = findCurrentThread()?.writer?.claimantOf(leaf);
    return claimant !== undefined && leaf.writer !== claimant;
  }

  /** Run a callback that is not a part of the current tween. */
  public static detach(callback: () => void) {
    const thread = findCurrentThread();
    if (!thread) {
      callback();
      return;
    }

    const writer = thread.writer;
    thread.writer = null;
    try {
      callback();
    } finally {
      thread.writer = writer;
    }
  }

  private readonly outer: SignalWriter | null;
  private readonly borrowed = new Map<WritableLeaf, SignalWriter>();

  public constructor(private readonly leaves: readonly WritableLeaf[]) {
    const thread = useThread();
    this.outer = thread.writer;
    thread.writer = this;

    for (const leaf of leaves) {
      const lender = this.outer?.claimantOf(leaf);
      if (lender) {
        if (!leaf.writer?.isInside(lender)) continue;
        this.borrowed.set(leaf, lender);
      }
      leaf.writer = this;
    }
  }

  public release() {
    useThread().writer = this.outer;
    for (const [leaf, lender] of this.borrowed) {
      if (leaf.writer === this) {
        leaf.writer = lender;
      }
    }
  }

  private claimantOf(leaf: WritableLeaf): SignalWriter | undefined {
    return this.leaves.includes(leaf) ? this : this.outer?.claimantOf(leaf);
  }

  private isInside(writer: SignalWriter): boolean {
    return this === writer || (this.outer?.isInside(writer) ?? false);
  }
}

export interface WritableLeaf {
  writer: SignalWriter | null;
}
