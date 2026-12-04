---
'@canvas-commons/2d': patch
---

Under `textWrap="pre"`, spaces before a newline or at the end of the text count
toward the width and the alignment of their line, as Chrome draws
`white-space: pre-wrap`. Spaces at a wrap still hang.
