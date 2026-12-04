---
'@canvas-commons/2d': patch
---

`SVG` sizes a nested `<svg>` as a browser does: percentages refer to the parent
viewport, a missing `width` or `height` is `100%`, and a `viewBox` keeps its
aspect ratio as `preserveAspectRatio` says.
