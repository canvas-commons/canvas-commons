---
'@canvas-commons/2d': patch
---

A snapshot or `save` taken while a layout is locked no longer copies the lock,
so the clone can grow and shrink in its own layout.
