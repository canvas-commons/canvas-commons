---
'@canvas-commons/2d': minor
---

**Breaking:** `Layout.runFreezeThawTween` is removed. `freezeLayout` keeps flex
on, pins the children and holds the frozen size until `thawLayout`. Layout
transitions compose and each decays on its own: `editLayout`, `reparent`,
`transitionTo`, `morphTo`, freeze, thaw and animated `insert`, `add`, `remove`.
