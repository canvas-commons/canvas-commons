# @canvas-commons/docs

The documentation website at canvascommons.io. Docusaurus 3 with a custom MDX
setup that embeds live Canvas Commons animations via the player web component
and interactive code editors via CodeMirror.

See the [root `AGENTS.md`](../../AGENTS.md) for repo-wide standards.

## Commands

```bash
pnpm docs:dev          # docusaurus start --no-open
pnpm docs:build        # docusaurus build
pnpm docs:serve        # docusaurus serve (preview built output)
pnpm docs:blog         # generate a draft from pending Changesets
pnpm --filter @canvas-commons/docs run typedoc       # API reference generation
pnpm --filter @canvas-commons/docs run typecheck     # tsc
pnpm --filter @canvas-commons/docs run swizzle       # docusaurus swizzle
pnpm --filter @canvas-commons/docs run write-translations
```

Build `core`, `2d`, `fiddle` and `player` (`pnpm run build`) and `examples`
(`pnpm examples:build`) before the docs. The vendored fiddle runtime and the
embedded animations come from that output.

Run `pnpm docs:blog` before `pnpm run version` consumes the pending changesets.
It prints the next release's blog draft to stdout. Pass
`--output release-draft.mdx` to create a file relative to this package; existing
files are never overwritten. The draft uses `Issue` and `IssueGroup`, with
features and fixes classified by the commits that introduce the changesets. PR
numbers and closing issue references come from git; direct commits get commit
links. An authenticated `gh` CLI enriches PR links and contributor attribution
in one API request. If it is unavailable, git links still work.

## Where things live

API reference pages are generated from TSDoc comments in `@canvas-commons/core`
and `@canvas-commons/2d`. The typedoc script handles the extraction.

## Traps

**This package is React 19, not Preact.** Docusaurus pulls in React, and so does
anything in this package's `src/`. The runtime story here is unrelated to the
editor or 2d. Don't carry React imports out of this package.

**The homepage and MDX fiddles use `@canvas-commons/fiddle`.** Each preview runs
in a sandboxed iframe with its own compiler worker, released again when the
fiddle scrolls well clear of the viewport. The lazy editor modules and
TypeScript language service stay cached across client-side page changes. Editors
dispose their documents and previews when unmounted. `fiddle.js` writes the
shared vendored runtime and type pack into `static/fiddle`.

**`remark-fiddle` validates fences only.** It compiles and type-checks ` ``` `
blocks marked `editor`, with the diagnostics the editor shows, but not the
`<Fiddle>` JSX blocks that MDX pages can also use.

**Live examples use the player web component, not direct core imports.** Code
blocks tagged as Canvas Commons get rendered through `<canvas-commons-player>`,
which bundles its own runtime. Don't try to share a runtime between the docs
page and the player.

**TSDoc examples are part of the public API.** TypeDoc renders them into the
reference site. Breaking an `@example` block in `core` or `2d` shows up here as
a broken example page.

**`pnpm docs:serve` sends no CORS headers.** Preview a build that includes the
playground with `npx http-server packages/docs/build --cors -c-1` instead. This
site does not set `allowSameOrigin`.

## Don't touch without thinking

- `docusaurus.config.ts`: site URL, base path, plugin configuration.
- `sidebars.ts`: page ordering. Reordering changes URLs if slugs aren't pinned.
- `typedoc-standalone.js`: controls what shows up in the API reference.
- `static/llms.txt` and `static/llms-full.txt`: generated artifacts.

## Used in the wild

Public site at canvascommons.io. Build output is also deployed via
`docusaurus deploy` to GitHub Pages.

A doc page embeds an example by referencing one of the scenes in
`@canvas-commons/examples` and pointing the player at the built output. The
specifics live in the theme overrides under `src/`; when you need to introduce a
new example, add a scene to the examples package first, then reference it from
MDX.
