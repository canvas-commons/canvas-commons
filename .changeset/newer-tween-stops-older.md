---
'@canvas-commons/core': minor
'@canvas-commons/2d': minor
---

**Breaking:** A newer tween of a signal stops an older one, even when the older
one ends later. Tweens of `size` and `width` share only `width`.
