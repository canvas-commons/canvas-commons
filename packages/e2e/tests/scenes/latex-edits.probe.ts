export interface LatexEditsProbe {
  /** Nodes without a parent after each `tex` tween of the disposed formula. */
  detached: number[];
  /** Nodes without a parent before that formula was added. */
  before: number;
  /** Nodes without a parent once that formula is removed and disposed. */
  disposed: number;
}

/** Calls of a `move` hook, and calls with an entry and a progress it had before. */
export interface LatexMoveCalls {
  calls: number;
  repeats: number;
}

declare global {
  interface Window {
    latexEditsProbe?: Promise<LatexEditsProbe>;
    latexMoveCalls?: LatexMoveCalls;
  }
}
