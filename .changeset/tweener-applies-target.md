---
'@canvas-commons/core': patch
---

A signal tweener can return `'applied'` to say it set its target itself. The
tween then skips its final write, so it cannot undo a newer change.
