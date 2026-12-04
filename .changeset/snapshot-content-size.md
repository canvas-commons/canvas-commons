---
'@canvas-commons/2d': patch
---

`save` keeps each declared size, so an automatic or percent width or height
stays so after `restore`. `snapshotClone` does the same below its top node; the
top node keeps the pixels a layout gave it. A `Latex` or `Txt` snapshot resizes
with its content.
