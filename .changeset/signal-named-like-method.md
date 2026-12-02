---
'@canvas-commons/2d': patch
---

Fix a stack overflow when a node declares a signal named like an inherited
accessor, such as `state` (`Node.getState`). A `get`, `set`, `tween` or
`getDefault` method now counts as a signal's accessor only when the class that
defines it also declares the signal.
