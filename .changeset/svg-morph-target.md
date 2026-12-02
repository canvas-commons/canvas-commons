---
'@canvas-commons/2d': patch
---

During an `svg(value, duration)` tween, `svg()` holds the target: a clone or a
cancel ends on it, a second tween starts from what is drawn, and a size tween
beside it no longer jumps when the morph ends.
