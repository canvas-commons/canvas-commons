---
'@canvas-commons/2d': patch
---

`SVG` and `Latex` clip the content of a nested `<svg>` to its viewport, as a
browser does. Tall braces and long arrows in a `Latex` formula no longer draw
past their end pieces.
