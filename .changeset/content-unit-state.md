---
'@canvas-commons/2d': minor
---

`Code` and `Txt` transition hooks and the `Code` draw hooks receive the unit
they handle: its role, line, and span before and after the edit. A new `line`
draw hook runs once per `Code` line; each draw hook is optional.
