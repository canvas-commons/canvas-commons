---
'@canvas-commons/2d': minor
---

`Latex` tweens move each glyph, and `Latex.edit` takes `insert`, `remove` and
`replace` fragments. `SVG` and `Latex` draw the content of links, `Latex` draws
numbered equations, and morphs keep the holes of shapes.

**Breaking:** `tex()` and `svg()` hold the target of a tween, a formula with no
marked parts is one fragment, `SVGShapeData` names its node with `kind`, nested
`<svg>` viewports are sized and clipped, and `Latex` fades follow eased
progress. `Latex` drops the protected `texToSvg` and `tweenTex`, and `SVG` drops
`generateTransformer` and `tweenSvg`. See the 0.5.0 migration guide.
