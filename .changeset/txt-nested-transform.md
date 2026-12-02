---
'@canvas-commons/2d': patch
---

A `Txt` nested in a `Txt` draws under its own transform, about its laid-out box
with `anchor` as the pivot. Its `size()` no longer changes with its scale or
rotation. Its `textWords()` and `split()` report where the root lays the text
out, without its own offset, and no longer throw when it is rotated or scaled.
