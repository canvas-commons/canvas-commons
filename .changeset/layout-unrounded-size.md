---
'@canvas-commons/2d': patch
---

Stop snapping layout sizes and positions to whole pixels. A size no longer
depends on earlier layout passes, and a tweened size no longer moves in
whole-pixel steps. Rendered frames can differ by a fraction of a pixel.
