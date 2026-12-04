---
'@canvas-commons/2d': patch
'@canvas-commons/core': patch
---

Log an error that names the node when a size is read while its own layout is
being calculated, for example a `reactiveClone()` in the layout of its source.
The source keeps its size and the reading node is sized by its content.
