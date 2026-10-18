---
'@canvas-commons/2d': minor
---

**Breaking:** `Latex` drops the protected `texToSvg`, `parseSVG` and
`buildShape` and changes `tweenTex`. `tex()` returns the formula a tween ends
with, a tween started during another starts from the drawn glyphs, fades run on
the eased progress, and `fragmentTransition` takes `LatexTransitions` hooks.
