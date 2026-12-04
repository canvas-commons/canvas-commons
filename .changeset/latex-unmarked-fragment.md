---
'@canvas-commons/2d': minor
---

**Breaking:** A `Latex` formula with no marked parts is one fragment, as if
wrapped in `{{}}`, so `Latex.map` index 0 addresses the whole formula instead of
its first glyph.
