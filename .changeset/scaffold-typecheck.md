---
'@canvas-commons/core': patch
'@canvas-commons/create': patch
---

Fix `tsc` errors in fresh TypeScript projects without `skipLibCheck`. Core now
depends on `@types/chroma-js` and declares asset modules with `export default`.
The TypeScript template no longer loads every `@types` package implicitly.
