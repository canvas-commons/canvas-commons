---
'@canvas-commons/2d': minor
---

**Breaking:** A `size`, `width`, `height`, `padding`, `margin` or `gap` tween is
a layout edit: the signal takes the target at once and the flex tree glides from
where it was drawn. A cancelled tween ends at the target; a newer one takes
over. Fixes https://github.com/motion-canvas/motion-canvas/issues/1074.
