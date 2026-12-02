---
'@canvas-commons/core': patch
---

Stop the exporter when a render is aborted before the first frame. Previously
the exporter's `stop()` was never called, and the renderer kept a reference to
it.
