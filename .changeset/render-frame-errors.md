---
'@canvas-commons/core': patch
'@canvas-commons/editor': patch
---

Reject the promise of `Renderer.renderFrame` with the error that stopped the
frame. It used to log the error and resolve as if the frame was saved.
