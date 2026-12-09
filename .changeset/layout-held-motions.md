---
'@canvas-commons/core': minor
'@canvas-commons/2d': minor
---

A signal can hold the target of its tween from the first frame with `runMotion`
and `runHeld`, and layout tweens of different properties add up.

**Breaking:** a later tween of a signal takes over from an older one. `size`,
`padding`, `margin` and `gap` tweens hold their target, `freezeLayout` keeps
flex on, `transitionTo` moves a plain `Node`, and `morphTo` and
`Layout.runFreezeThawTween` are removed. See the 0.5.0 migration guide.
