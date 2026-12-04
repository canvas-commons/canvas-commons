---
'@canvas-commons/2d': patch
---

Fix `Code.getPointBBox()` returning a box one line too high for a point at
column 0. A point on an empty line, or in empty code, now returns a zero-width
box on that line.
