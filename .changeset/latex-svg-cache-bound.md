---
'@canvas-commons/2d': patch
---

`Latex` and `SVG` keep at most 256 parsed formulas and documents, so a reactive
`tex` or `svg` no longer grows memory on every frame it changes.
