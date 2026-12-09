---
'@canvas-commons/2d': minor
---

`Code` edits take `transitions` looks and `phases`, and animate a nested signal
in each host.

**Breaking:** A `Code` signal holds the code its edits end with. Edits run in
`out`, `move` and `in` phases and move text that the diff relocates.
`DrawHooks.token` is optional and gets the unit, `highlighterCache()` returns
one cache, and the interpolation function of `code` and `selection` tweens is
ignored. `CodeCursor`, `extractRange`, `oldSelection` and `selectionProgress`
are removed, and `@codeSignal()` needs a `highlighter` signal and takes an
optional `differ`. See the 0.5.0 migration guide.
