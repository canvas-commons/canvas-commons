---
'@canvas-commons/2d': patch
---

A scene shared by several cameras stays visible when the camera that owns it is
hidden. A cached node no longer redraws its cache while an ancestor's opacity
changes.
