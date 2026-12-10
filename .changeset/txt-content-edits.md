---
'@canvas-commons/2d': minor
---

`Txt.text` takes the edit helpers of `Code`, and `Txt` takes `transitions` with
snap, fade, wipe and typed looks, also along a `textPath`.

**Breaking:** `Txt.text(value, duration)` runs as one edit that holds the target
from the first frame, and the protected `Txt.tweenText` is removed. Padding
wraps the text inside it, a nested `Txt` draws under its own transform, and
diffed edits move relocated text. See the 0.5.0 migration guide.
