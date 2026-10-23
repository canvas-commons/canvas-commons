---
'@canvas-commons/2d': patch
---

A clone of an `SVG` or `Latex` node builds its own shapes. Before, it took the
shapes of the node it was cloned from, so the source went blank and the clone
followed the source's tweens. A custom component gets the same with `addOwned`.
