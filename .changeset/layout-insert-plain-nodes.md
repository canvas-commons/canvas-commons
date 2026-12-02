---
'@canvas-commons/2d': patch
---

Animate `Layout.insert` and `Layout.add` with a duration when an entering node
is a plain `Node`: the Layouts inside it scale in. An entering node that is
already in the scene moves from where it was drawn, and its old siblings close
the gap over time.
