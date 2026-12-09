---
'@canvas-commons/core': patch
---

Release the render lock when an `onFinished` listener throws. Previously the
next `render()` call never started.
