# Change Log

## 0.5.0

### Patch Changes

- [#235](https://github.com/canvas-commons/canvas-commons/pull/235) [`1827684`](https://github.com/canvas-commons/canvas-commons/commit/1827684e3033ac7756f602fe999b6ba837c3e825) Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Speed up path morphs made by the default morpher, such as Latex and SVG glyph
  morphs.

- [#235](https://github.com/canvas-commons/canvas-commons/pull/235) [`11ab6a6`](https://github.com/canvas-commons/canvas-commons/commit/11ab6a631044e87e0c69a7762f5e62dd9a01e3e6) Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Keep unchanged glyphs in place when a Latex formula without `{{}}` fragments
  tweens, instead of morphing each glyph into its neighbor.

- [#241](https://github.com/canvas-commons/canvas-commons/pull/241) [`c363d2e`](https://github.com/canvas-commons/canvas-commons/commit/c363d2eef645d0ab878485fb7a0952428eae17d5) Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Upgrade `@preact/signals` to v2. `useSignalEffect` callbacks re-run on the next
  animation frame, and signal-to-DOM bindings in JSX update after the Preact
  render pass. An editor plugin that reads the DOM or subscribes to an event right
  after it writes a signal must wait a frame.

- [#286](https://github.com/canvas-commons/canvas-commons/pull/286) [`4556445`](https://github.com/canvas-commons/canvas-commons/commit/45564455505d7ef61a6bfb6c85eef777d368cb48) Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Fix a stack overflow when a node declares a signal named like an inherited
  accessor, such as `state` (`Node.getState`). A `get`, `set`, `tween` or
  `getDefault` method now counts as a signal's accessor only when the class that
  defines it also declares the signal.
- Updated dependencies [[`a1b99ed`](https://github.com/canvas-commons/canvas-commons/commit/a1b99ed4bd63e043a5e49a4371ec0320235aedc3), [`84d8766`](https://github.com/canvas-commons/canvas-commons/commit/84d876600a774547d5bf4765f1909a3c15e2b0fa), [`84d8766`](https://github.com/canvas-commons/canvas-commons/commit/84d876600a774547d5bf4765f1909a3c15e2b0fa), [`f241ef3`](https://github.com/canvas-commons/canvas-commons/commit/f241ef36811db7c6da3c0e645934097397c63158), [`52f97b5`](https://github.com/canvas-commons/canvas-commons/commit/52f97b580cf0e388fc5dc68d2defdc15f86a1387), [`9111bd8`](https://github.com/canvas-commons/canvas-commons/commit/9111bd86f9c73a0b126e20be3496004b23dafd1f), [`847d58c`](https://github.com/canvas-commons/canvas-commons/commit/847d58cd38c022b13b07d03dd474cdec5d42fd2c), [`a1b99ed`](https://github.com/canvas-commons/canvas-commons/commit/a1b99ed4bd63e043a5e49a4371ec0320235aedc3)]:
  - @canvas-commons/core@0.5.0

## 0.4.0

### Minor Changes

- [#157](https://github.com/canvas-commons/canvas-commons/pull/157)
  [`ee46230`](https://github.com/canvas-commons/canvas-commons/commit/ee46230701d0e2080388e0fd8b09bd7d9f4d23f3)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `Latex.edit`,
  which describes a change as one raw template whose holes carry both states of
  the fragment that occupies them, with `morph`, `fade` and `partialFade`
  choosing how each one animates.

- [#179](https://github.com/canvas-commons/canvas-commons/pull/179)
  [`8f01f1a`](https://github.com/canvas-commons/canvas-commons/commit/8f01f1a1dc57bfb7aa1859f837efe197e56468f4)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Latex` no longer
  takes its size from the x-height of the page font. `fontSize` now equals the
  size of the math font itself, so existing `Latex` nodes render about 10-15%
  smaller in the editor.

- [#157](https://github.com/canvas-commons/canvas-commons/pull/157)
  [`ebbea2d`](https://github.com/canvas-commons/canvas-commons/commit/ebbea2d3a6cade9e28cee283b497eeffea534351)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Tween `<Latex>`
  fragment by fragment, matching fragments by their sub-tex and their shapes by
  the glyph each renders, instead of pairing every shape in the formula by
  position. Adds `fragmentTransition` to choose how a changed fragment animates
  and `debugFragments` to outline and label each one.

- [#157](https://github.com/canvas-commons/canvas-commons/pull/157)
  [`9345c4a`](https://github.com/canvas-commons/canvas-commons/commit/9345c4ab2040a25f5c34a494491f5d22662a8aea)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `Latex.replace`,
  which matches edit fragments against the current formula so only the parts
  that change have to be written out.

- [#185](https://github.com/canvas-commons/canvas-commons/pull/185)
  [`5227033`](https://github.com/canvas-commons/canvas-commons/commit/52270337309ded9a83bd6605f1aed38280c3ca52)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Components of
  position, scale, and layout origin signals reach the coordinate spaces:
  `node.x.abs(value, 1)`, `node.right.x.view(value, 1)`. `relativeTo(node)` on
  layout origin signals (`left`, `right`, ...) returns the curried signal that
  its type declares. Layout origin `abs` and `view` give the correct point for
  nodes that are not at the origin of their parent.

  `position.relativeTo(node)` and layout origin `relativeTo(node)` read and set
  a point in `node`'s local space, so the anchor, rotation, and scale of `node`
  apply. For the previous offset in world axes, use
  `a.position.abs().sub(b.position.abs())`.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`0555a05`](https://github.com/canvas-commons/canvas-commons/commit/0555a053e37166f2321f1f59ba9e777fb476bda9)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `autoSize` to
  `<Txt>` — when enabled with a fixed `width` and `height`, the text takes the
  largest whole-pixel size at or below `fontSize` whose layout fits the box. A
  line beside an exclusion has to fit the band the exclusion leaves, so there
  the size can be smaller than one that fits the box alone.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`6c539a4`](https://github.com/canvas-commons/canvas-commons/commit/6c539a455e2f9f7487b66261f2138dbd27df6b1c)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `exclusions` to
  `<Txt>` — rect, polygon and node regions that text flows around, CSS
  `shape-outside`-style. Coordinates are Txt-local and center-origin; a rect's
  `x`/`y` is its center. A `{kind: 'node', node}` entry reads its shape from a
  live node. A flex layout may place the text, the node, or both. A node that
  this text's own flow places throws.

- [#108](https://github.com/canvas-commons/canvas-commons/pull/108)
  [`2a6f57c`](https://github.com/canvas-commons/canvas-commons/commit/2a6f57cf64ad2deb66091dc7ceed20c8685c4377)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Replace DOM-based
  layout and text with Yoga and Pretext.

  **Breaking:** `View2D.shadowRoot` and `Layout.element` / `Layout.styles` are
  removed; use `Layout.yogaNode` and `getDomContainer()` (for SVG / arc
  measurement) instead. `TxtLeaf` now extends `Node`, not `Shape` — direct
  `<TxtLeaf>` styling no longer applies; styles cascade from the enclosing
  `<Txt>`. `FlexBasis` / `LengthLimit` drop the unsupported content-keyword
  variants, `FlexContent` adds `'normal'`, `FlexItems` adds `'auto'`, and
  `textWrap` now defaults to `true` so width-bounded `<Txt>` wraps without
  opt-in.

  Text breaks and spaces as CSS does: a CRLF is one line break, a space or tab
  next to a line break is dropped, and a space at a soft wrap hangs past the
  line, so a wrapped `<Txt>` shrink-wraps to its ink. Runs of different sizes on
  one line share one baseline, and a word that a colour or font change cuts
  keeps the kerning of the whole word.

  Flex items keep the automatic minimum size CSS gives them: a `<Txt>` in a row
  stays as wide as the widest word it lays out, a container keeps room for the
  text under it, and an unconstrained column item keeps its content height. Set
  `minWidth={0}` or `minHeight={0}` to shrink past that.

  A nested `<Txt>` no longer lays out its own text: its `size()` is the extent
  of the text it paints in the root paragraph, across every line it wraps onto,
  not the size of its text set alone on one line. It ignores `width`, `height`
  and `padding`, and its `textLines()`, `textWords()` and `split()` read the
  root's layout.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`2ae5c9d`](https://github.com/canvas-commons/canvas-commons/commit/2ae5c9d666c0c5f95a5d49cf0f9a7cbee9642bbb)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add support for
  inline non-text children inside `<Txt>` — direct `Layout` children are placed
  in the text flow as atomic slots sized by their own `width` / `height`, and a
  line may break on either side of one, as beside a replaced element in CSS.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`108537f`](https://github.com/canvas-commons/canvas-commons/commit/108537f266037fc65a62da8c3bd3f2f5e2398aa8)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add
  `textAlign={'justify'}` and a `verticalAlign` signal to `<Txt>` — justify
  distributes line slack across word gaps and leaves a line that ends on a
  manual newline at its natural width, as CSS does; `verticalAlign` lines text
  up to the top, middle, or bottom of its box. A line wider than its box starts
  at its start edge and overflows past the other, whatever the alignment, as in
  CSS.

- [#187](https://github.com/canvas-commons/canvas-commons/pull/187)
  [`aa0f038`](https://github.com/canvas-commons/canvas-commons/commit/aa0f038532ee5b98c17630436786e6b81eb0d874)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Txt` wraps text
  around a closed `textPath` when `pathOffset` loops around the end. Open paths
  still clip.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`218c20b`](https://github.com/canvas-commons/canvas-commons/commit/218c20bb35fd4084a63bea3479ea94a0c233faaf)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add text-on-a-path to
  `<Txt>`: `textPath` lays a single line along SVG path data, a `CurveProfile`,
  or a live `Curve` node, with `pathOffset`, `pathAlign`, `pathSmoothness`, and
  `pathSplit` controlling placement, cross-path alignment, and shaping.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`8a38ad8`](https://github.com/canvas-commons/canvas-commons/commit/8a38ad8b0336bbd852a73a3b231a7081683cecb9)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `textWords` /
  `textGlyphs` / `textSentences` query accessors to `<Txt>` that return per-unit
  text and positions in Txt-local coordinates.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`91b80f5`](https://github.com/canvas-commons/canvas-commons/commit/91b80f5b4da4399a52528431338b65fe1049eec8)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add
  `Txt.split(granularity)` — explode a text node into one standalone,
  style-matched `Txt` per grapheme, word, or sentence, each positioned to
  reproduce the source render exactly (kerning included) so the pieces can be
  animated independently.

- [#123](https://github.com/canvas-commons/canvas-commons/pull/123)
  [`57faadb`](https://github.com/canvas-commons/canvas-commons/commit/57faadb7297d6628fa1be5b53ccc5bb6d4d47279)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `wrapMode`,
  `hyphenate` and `overflowWrap` to `<Txt>` — opt into Knuth-Plass line breaking
  and bring-your-own soft-hyphen insertion. `overflowWrap={'anywhere'}` breaks a
  word wider than the line at any grapheme; the default `'normal'` keeps it
  whole, as CSS `overflow-wrap` does.

### Patch Changes

- [#200](https://github.com/canvas-commons/canvas-commons/pull/200)
  [`128dd9a`](https://github.com/canvas-commons/canvas-commons/commit/128dd9a62720043773c6a08c6ede62153857a015)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Setting `scale.abs`,
  `scale.view`, or `scale.relativeTo` on a node rotated inside a non-uniformly
  scaled parent lands on the value that the same space reads back, so `reparent`
  keeps such a node's shape.

- [#173](https://github.com/canvas-commons/canvas-commons/pull/173)
  [`56a2618`](https://github.com/canvas-commons/canvas-commons/commit/56a2618548626e235fc0facd751535a20744ea86)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Wait for a web font
  that a text node requests before the scene draws, so the first frame no longer
  uses fallback metrics.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`637a133`](https://github.com/canvas-commons/canvas-commons/commit/637a1339a6903a8e88f250f750769016c893e641)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Cancelling a
  `Code.code` `replace`, `append`, or `prepend` tween holds the code at its
  current progress and avoids memory growth.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`289fcb7`](https://github.com/canvas-commons/canvas-commons/commit/289fcb769ee90be554739578642e8976a64932b0)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Creating many `Code`
  nodes uses less memory.

- [#168](https://github.com/canvas-commons/canvas-commons/pull/168)
  [`e86e7a8`](https://github.com/canvas-commons/canvas-commons/commit/e86e7a8e3b42f766ea546f800a118bd75c25a07a)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Respect aspect ratios
  on standalone nodes when only width or height is set.

- [#177](https://github.com/canvas-commons/canvas-commons/pull/177)
  [`b7c2580`](https://github.com/canvas-commons/canvas-commons/commit/b7c258029d0d56b250b5aba1064e7522bea1e8e8)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Collect a yielded
  node's asynchronous resources inside its scene, so an icon that finishes
  loading while the scene waits for it renders.

- [#158](https://github.com/canvas-commons/canvas-commons/pull/158)
  [`b879368`](https://github.com/canvas-commons/canvas-commons/commit/b8793686125f2e8044292bd282712a6eed28404b)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Knuth-Plass wrapping
  treats manual newlines as mandatory breaks instead of optional break
  candidates.

- [#175](https://github.com/canvas-commons/canvas-commons/pull/175)
  [`133b630`](https://github.com/canvas-commons/canvas-commons/commit/133b630efe326db3a5754f0564b482642febe2eb)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Knuth-Plass wrapping
  no longer plans a last line, or any line of text that is not justified, wider
  than the node. A word wider than the node now gets its own line instead of
  collapsing the whole paragraph onto one line.

- [#157](https://github.com/canvas-commons/canvas-commons/pull/157)
  [`8bf9390`](https://github.com/canvas-commons/canvas-commons/commit/8bf93903ce8c5a6a42ba70cca96123eec3cc1269)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Fix `<Latex>`
  fragments claiming glyphs that belong to a neighbouring fragment when MathJax
  does not emit their own contiguously, and repair fragments that a split leaves
  without the argument or the `\end` their commands need instead of reporting
  them as invalid MathJax.

- [#157](https://github.com/canvas-commons/canvas-commons/pull/157)
  [`56c7c57`](https://github.com/canvas-commons/canvas-commons/commit/56c7c576591a417c174b91abe99adedc2742fca3)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Honor a
  caller-supplied interpolation function when tweening `<Path>` data, and use it
  for the path morphs in `<SVG>` and `<Latex>` so they tween through their
  signals.

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`476f3bb`](https://github.com/canvas-commons/canvas-commons/commit/476f3bb8de19637c52a68e91bcb72b4965dd8c22)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Layout.add` /
  `insert` / `remove` accept an optional `duration`. Without it they behave as
  before; with it they return a `ThreadGenerator` that scales the child into or
  out of its slot while the surrounding flex layout reflows.

  ```tsx
  yield * row().insert(<Rect width={100} height={100} fill="red" />, 1, 0.6);
  yield * row().children()[0].remove(0.6);
  ```

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`7e8384c`](https://github.com/canvas-commons/canvas-commons/commit/7e8384cc710ecb196f06d6d0738dcb75ebdd527d)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add
  `Layout.editLayout(duration, mutator)` to animate a batch of layout properties
  (`direction`, `wrap`, `alignItems`, `padding`, `gap`, …) as one tween.
  Children glide from their pre-mutation positions to wherever the post-mutation
  layout places them.

  ```tsx
  yield *
    row().editLayout(0.3, n => {
      n.direction('column');
      n.alignItems('end');
    });
  ```

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`77a532c`](https://github.com/canvas-commons/canvas-commons/commit/77a532cf99bbdf879542d31cd519e4f6b51283fa)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add
  `Layout.freezeLayout` / `thawLayout`. `freezeLayout` snaps children to their
  current visual positions and turns `layoutChildren` off so they can be
  animated by hand; `thawLayout` turns it back on and tweens children to their
  flex slots.

  ```tsx
  row().freezeLayout();
  yield * row().children()[0].position.x(-200, 1).back(1);
  yield * row().thawLayout(0.3);
  ```

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`f46dd7e`](https://github.com/canvas-commons/canvas-commons/commit/f46dd7ec3800649600d85b9e48f3e4ff914e2d13)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Concurrent-tween
  fixes for `<Latex>`, `<Txt>`, and `<Layout>`. `padding`, `margin`, and `gap`
  tweens now compose with `size` tweens on the same node; `Latex.tweenTex`
  tweens the container size alongside the fragment morph; `Txt` text tweens stay
  smooth when `fontSize` animates at the same time.

  `Layout.lockLayout` / `releaseLayout` replace `lockSize` / `releaseSize`.

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`89ab100`](https://github.com/canvas-commons/canvas-commons/commit/89ab100d806fe36f49faa0f16a176179cf5ea49c)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Split `layout` on
  `<Layout>` into `layoutSelf` (does this node participate in its parent's flex)
  and `layoutChildren` (does this node lay out its own children). Both default
  to `null` and fall back to `layout`, so existing code is unaffected.
  `Layout.applyLayout` and `Layout.requestLayoutUpdate` are now public.

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`0d54f09`](https://github.com/canvas-commons/canvas-commons/commit/0d54f09aa26457cd17ec3f7c3b4e32dfdf860ac1)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add
  `Node.transitionTo(newParent, [index,] duration)` and
  `Node.morphTo(other, duration)`. `transitionTo` reparents a node while
  tweening its world position, rotation, and opacity from the old slot to the
  new one. `morphTo` cross-fades into a separate destination node.

  ```tsx
  yield * card.transitionTo(grid, 0, 0.6);
  yield * button.morphTo(modal, 0.4);
  ```

- [#110](https://github.com/canvas-commons/canvas-commons/pull/110)
  [`049e1d8`](https://github.com/canvas-commons/canvas-commons/commit/049e1d8f7048f4d72ff26d3a30d10e29e547c75a)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Add `translate` to
  `<Layout>` — a `Vector2Signal` (with `translateX` / `translateY` props) that
  visually offsets the node without disturbing siblings, analogous to CSS
  `transform: translate()`.

- [#192](https://github.com/canvas-commons/canvas-commons/pull/192)
  [`358fb59`](https://github.com/canvas-commons/canvas-commons/commit/358fb59d26607dce9c190926bd2154d486a3cd7f)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - A percent size on a
  node outside of a layout resolves against the nearest ancestor that has a size
  or a layout.

- [#191](https://github.com/canvas-commons/canvas-commons/pull/191)
  [`28ffc33`](https://github.com/canvas-commons/canvas-commons/commit/28ffc3389a8905d2bb4e8ef34641f77c2ea3d662)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Shaders receive the
  `frame` uniform.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`1be94fd`](https://github.com/canvas-commons/canvas-commons/commit/1be94fd8b8317cb709efa4898234e316aae81d45)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Text-heavy scenes
  avoid memory growth from disposed nodes and repeated measurements.

- [#169](https://github.com/canvas-commons/canvas-commons/pull/169)
  [`3136d86`](https://github.com/canvas-commons/canvas-commons/commit/3136d86d5151a1432912cfa153a7a8bd380ec598)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Keep the shear of an
  SVG matrix transform, and read SVG presentation properties from the `style`
  attribute as well as the matching attribute.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`3d1f75a`](https://github.com/canvas-commons/canvas-commons/commit/3d1f75a93d01fa5d32bd1b7a39056d4b448d7680)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - A `Txt` reuses its
  text leaves when reactive string children change.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`9903b5a`](https://github.com/canvas-commons/canvas-commons/commit/9903b5a04bf8394c15ad2e0546e0978d4dd7ebd8)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Txt` renders the
  string representation of non-string `text` values supplied by untyped code.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`cf288c7`](https://github.com/canvas-commons/canvas-commons/commit/cf288c74cc9de19cb617781f49c69b8a154b53ef)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Txt` renders empty
  text when its value resolves to `null` or `undefined`.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`df1d210`](https://github.com/canvas-commons/canvas-commons/commit/df1d210b9136ed568229a7bd6396e1d8f195b95a)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Txt` retains its
  text leaf when a reactive `text` value changes.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`fb40013`](https://github.com/canvas-commons/canvas-commons/commit/fb400136a62a8344714c047e06e1679f30faf1e9)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Right-to-left text
  renders at the positions reported by its layout.

- [#174](https://github.com/canvas-commons/canvas-commons/pull/174)
  [`c52fa28`](https://github.com/canvas-commons/canvas-commons/commit/c52fa28236cf62a1a706f4b522e99f6e194337d1)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - A `<Txt>` text tween
  whose target changes while it runs now re-wraps at the box width instead of
  laying the rest of the tween out on one line.

- [#158](https://github.com/canvas-commons/canvas-commons/pull/158)
  [`b879368`](https://github.com/canvas-commons/canvas-commons/commit/b8793686125f2e8044292bd282712a6eed28404b)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Keep `textWrap`
  active during text tweens on `Txt` nodes with a fixed width, a percent width
  or a `maxWidth`.

- [#190](https://github.com/canvas-commons/canvas-commons/pull/190)
  [`ebba660`](https://github.com/canvas-commons/canvas-commons/commit/ebba660467a370ad6fc80938adb2e704429ec520)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `Txt` wraps at a
  resolved layout width of zero instead of painting one line.

- [#155](https://github.com/canvas-commons/canvas-commons/pull/155)
  [`0b0301b`](https://github.com/canvas-commons/canvas-commons/commit/0b0301b1f782462d8b0b19681c2f0ebeb5328016)
  Thanks [@0byte-coding](https://github.com/0byte-coding)! - `<Video>` sources
  are now routed through the CORS proxy, the same as `<Img>` sources. Remote
  videos no longer taint the canvas when the proxy is enabled.

- [#200](https://github.com/canvas-commons/canvas-commons/pull/200)
  [`acb7ae4`](https://github.com/canvas-commons/canvas-commons/commit/acb7ae44bb48813a3216b04e484df8b835bf8299)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - `rotation.view` and
  `scale.view` are measured in the view's frame through every ancestor, as
  `position.view` is.
- Updated dependencies
  [[`5d2eecb`](https://github.com/canvas-commons/canvas-commons/commit/5d2eecbbafbf5715bf70a2bcda551599c7390481),
  [`8f84c05`](https://github.com/canvas-commons/canvas-commons/commit/8f84c05d7bd156194d408b3ef1ba346a956d2de7),
  [`2d44fca`](https://github.com/canvas-commons/canvas-commons/commit/2d44fca9cf34ddb1f193ef1c656930b9d949e42d),
  [`c7c1e79`](https://github.com/canvas-commons/canvas-commons/commit/c7c1e79fa15bd540cb0236e720f1a2392c91f7c5),
  [`b7c2580`](https://github.com/canvas-commons/canvas-commons/commit/b7c258029d0d56b250b5aba1064e7522bea1e8e8)]:
  - @canvas-commons/core@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies []:
  - @canvas-commons/core@0.3.1

## 0.3.0

### Patch Changes

- Updated dependencies []:
  - @canvas-commons/core@0.3.0

## 0.2.2

### Patch Changes

- Updated dependencies []:
  - @canvas-commons/core@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @canvas-commons/core@0.2.1

## 0.2.0

### Minor Changes

- [#59](https://github.com/canvas-commons/canvas-commons/pull/59)
  [`dc986d0`](https://github.com/canvas-commons/canvas-commons/commit/dc986d05c85ac203d46e3bfd82735cf896cd29cb)
  Thanks [@hhenrichsen](https://github.com/hhenrichsen)! - Modernize packaging,
  build, and release pipeline.
  - Closes the public API surface with explicit `exports` maps. Each package
    ships a single root entry (`.`) plus only the subpaths that genuinely need
    to be separate: `@canvas-commons/2d/{jsx-runtime,jsx-dev-runtime,editor}`,
    `@canvas-commons/ffmpeg/{client,server}`, `@canvas-commons/core/shaders/*`
    (for `#include` directives in user shaders), and the standard file exports
    (`./project`, `./tsconfig.project.json`, `./package.json`). Previously
    available subpaths like `@canvas-commons/core/scenes`,
    `@canvas-commons/2d/components`, etc. are gone — re-import the same symbols
    from the root entry. The packages are `sideEffects: false`, so tree-shaking
    removes anything you don't use.
  - Drops Lerna for pnpm workspaces + Changesets.
  - Bumps `engines.node` floor to `>=20.19.0`.
  - `@canvas-commons/vite-plugin` peerDep range broadened to
    `^4 || ^5 || ^7 || ^8`. The editor, player, template, and examples now build
    against Vite 8 (Rolldown-backed) by default, with Vitest 4 driving unit and
    end-to-end tests. The plugin emits Vite 8's `oxc.jsx` configuration in place
    of the deprecated `esbuild.jsx*` keys, resolves project entries to absolute
    paths so they survive resolution from virtual modules, and looks up the
    editor package from the consumer's cwd so pnpm's strict layout finds it.
  - `@canvas-commons/editor`'s library build now emits its CSS as `style.css` to
    match the `./style.css` export. Vite 8's library mode renamed the default
    CSS output, so the explicit `cssFileName: 'style'` keeps the
    consumer-visible filename stable.
  - `LogPayload.remarks` is markdown source now, not pre-rendered HTML. The
    canvas-commons editor renders it at display time; consumers that read
    `remarks` directly should pass it through a markdown parser like `marked`.
  - Library builds (`core`, `2d`, `vite-plugin`, `ffmpeg`) migrated from `tsc`
    to `tsdown` (Rolldown-based) and emit a bundled single-file `lib/index.js`
    to match the single-entry `exports` map. Published output is still ESM with
    `.d.ts` declarations and source maps.
  - `core` and `2d` no longer ship a separate `bundle` script. The regular build
    produces both the library (`lib/index.js`) and the minified single-file
    bundle (`dist/index.js`) used by the in-browser docs examples.
  - `@canvas-commons/ui` renamed to `@canvas-commons/editor`. Update your
    `package.json` deps and any imports. The package shape, exports map, and
    `./style.css` subpath are unchanged.
  - Upgrades Docusaurus to v3, enables future v4 changes, and migrates to
    React 18.

  Pre-1.0, so this ships as a minor across the linked `core`+`2d` group and the
  rest of the publishable packages.

### Patch Changes

- Updated dependencies
  [[`dc986d0`](https://github.com/canvas-commons/canvas-commons/commit/dc986d05c85ac203d46e3bfd82735cf896cd29cb)]:
  - @canvas-commons/core@0.2.0

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.17.2](https://github.com/motion-canvas/motion-canvas/compare/v3.17.1...v3.17.2) (2024-12-14)

**Note:** Version bump only for package @motion-canvas/2d

## [3.17.1](https://github.com/motion-canvas/motion-canvas/compare/v3.17.0...v3.17.1) (2024-08-17)

### Bug Fixes

- **2d:** handle empty LaTeX parts
  ([#1092](https://github.com/motion-canvas/motion-canvas/issues/1092))
  ([2ccc1f1](https://github.com/motion-canvas/motion-canvas/commit/2ccc1f1fc7e20e622673a1dba5611d3baddd42e6))

# [3.17.0](https://github.com/motion-canvas/motion-canvas/compare/v3.16.0...v3.17.0) (2024-08-13)

### Bug Fixes

- **2d:** fix line tweening
  ([#1075](https://github.com/motion-canvas/motion-canvas/issues/1075))
  ([5c707c1](https://github.com/motion-canvas/motion-canvas/commit/5c707c1adcf3cc23015c90299b35a1bb56ec90f8)),
  closes [#1070](https://github.com/motion-canvas/motion-canvas/issues/1070)
- **2d:** fix stack overflow for Code
  ([#1084](https://github.com/motion-canvas/motion-canvas/issues/1084))
  ([0275101](https://github.com/motion-canvas/motion-canvas/commit/0275101dbca825dd726abcdad300625b3638adac)),
  closes [#1056](https://github.com/motion-canvas/motion-canvas/issues/1056)
- **2d:** fix text alignment
  ([#1061](https://github.com/motion-canvas/motion-canvas/issues/1061))
  ([dd066c6](https://github.com/motion-canvas/motion-canvas/commit/dd066c6d6f0536029dea3a3e7e1b03821d7b409e))
- **2d:** prevent invalid cache sizes
  ([#1083](https://github.com/motion-canvas/motion-canvas/issues/1083))
  ([19c26cf](https://github.com/motion-canvas/motion-canvas/commit/19c26cf0f2d25073c18133ed952b3195ee1d42b0)),
  closes [#1033](https://github.com/motion-canvas/motion-canvas/issues/1033)

### Features

- **2d:** use SVG component in Latex and support tweening
  ([#800](https://github.com/motion-canvas/motion-canvas/issues/800))
  ([92a5659](https://github.com/motion-canvas/motion-canvas/commit/92a56590f740242e044e9e7a3e4af074af981d75))

# [3.16.0](https://github.com/motion-canvas/motion-canvas/compare/v3.15.2...v3.16.0) (2024-05-16)

### Bug Fixes

- **2d:** fix Code size calculation
  ([#1025](https://github.com/motion-canvas/motion-canvas/issues/1025))
  ([696fbad](https://github.com/motion-canvas/motion-canvas/commit/696fbade129af50f23b0a65ca0ba0f625c3ca9f1)),
  closes [#1024](https://github.com/motion-canvas/motion-canvas/issues/1024)
- **2d:** fix layout gap prop type
  ([#1039](https://github.com/motion-canvas/motion-canvas/issues/1039))
  ([944b48f](https://github.com/motion-canvas/motion-canvas/commit/944b48fff891c2cbbcc89ccb141ec197ecda4752)),
  closes [#1032](https://github.com/motion-canvas/motion-canvas/issues/1032)
- **2d:** fix shader destination uv
  ([#1026](https://github.com/motion-canvas/motion-canvas/issues/1026))
  ([b591c41](https://github.com/motion-canvas/motion-canvas/commit/b591c4103e7fe83773ed9a6e43fbe3f00404bea0)),
  closes [#1013](https://github.com/motion-canvas/motion-canvas/issues/1013)

### Features

- **2d:** access vertex data of Polygons
  ([#1045](https://github.com/motion-canvas/motion-canvas/issues/1045))
  ([6bfc25f](https://github.com/motion-canvas/motion-canvas/commit/6bfc25f84523e6640572bec38b3f5b5ff1e211c3)),
  closes [#1041](https://github.com/motion-canvas/motion-canvas/issues/1041)
- **2d:** add camera node
  ([#1019](https://github.com/motion-canvas/motion-canvas/issues/1019))
  ([4ca346b](https://github.com/motion-canvas/motion-canvas/commit/4ca346bcb80e8aba1d83ba407a483d60eb942c6c))
- mathematical operations for vector signals
  ([#1030](https://github.com/motion-canvas/motion-canvas/issues/1030))
  ([c5b02d1](https://github.com/motion-canvas/motion-canvas/commit/c5b02d18c984c5def49e723d733f9c03c69d45d1)),
  closes [#967](https://github.com/motion-canvas/motion-canvas/issues/967)

## [3.15.2](https://github.com/motion-canvas/motion-canvas/compare/v3.15.1...v3.15.2) (2024-04-02)

**Note:** Version bump only for package @motion-canvas/2d

## [3.15.1](https://github.com/motion-canvas/motion-canvas/compare/v3.15.0...v3.15.1) (2024-03-21)

**Note:** Version bump only for package @motion-canvas/2d

# [3.15.0](https://github.com/motion-canvas/motion-canvas/compare/v3.14.2...v3.15.0) (2024-03-21)

### Bug Fixes

- **2d:** fix code animations
  ([#998](https://github.com/motion-canvas/motion-canvas/issues/998))
  ([d4e1c9a](https://github.com/motion-canvas/motion-canvas/commit/d4e1c9a96fd69cb71937ad7034f86da18421e738))
- **2d:** fix spline warning for reactive points
  ([#981](https://github.com/motion-canvas/motion-canvas/issues/981))
  ([d426508](https://github.com/motion-canvas/motion-canvas/commit/d42650876b8be8e79a5bfd35519d937679610dcc)),
  closes [#979](https://github.com/motion-canvas/motion-canvas/issues/979)
- **2d:** respect offset in absolute positions
  ([#987](https://github.com/motion-canvas/motion-canvas/issues/987))
  ([491080d](https://github.com/motion-canvas/motion-canvas/commit/491080d3d05bd8ae97374577c7013471c1e4b787))
- account for italic fonts in cache
  ([#968](https://github.com/motion-canvas/motion-canvas/issues/968))
  ([abb0906](https://github.com/motion-canvas/motion-canvas/commit/abb090695c4257d9877d0cb11954093c49149ddc)),
  closes [#934](https://github.com/motion-canvas/motion-canvas/issues/934)

### Features

- **2d:** add withDefaults helper
  ([#982](https://github.com/motion-canvas/motion-canvas/issues/982))
  ([6bd072a](https://github.com/motion-canvas/motion-canvas/commit/6bd072ad22751930161969a15f568d93fedee67b))
- **2d:** code bounding box helpers
  ([#948](https://github.com/motion-canvas/motion-canvas/issues/948))
  ([0ffd56f](https://github.com/motion-canvas/motion-canvas/commit/0ffd56f5f8076913e687e5b908311aa7832d8b7b))
- **2d:** code range helpers
  ([#947](https://github.com/motion-canvas/motion-canvas/issues/947))
  ([044c9ac](https://github.com/motion-canvas/motion-canvas/commit/044c9acd6ee7e4e337fb4d51286126f583a8da6f))
- **2d:** improve Code node
  ([#989](https://github.com/motion-canvas/motion-canvas/issues/989))
  ([6e7aaf0](https://github.com/motion-canvas/motion-canvas/commit/6e7aaf0a28ade6ab6eeeb537c1c06ab38c4858cb))
- **2d:** make Code not experimental
  ([#1000](https://github.com/motion-canvas/motion-canvas/issues/1000))
  ([aa871a1](https://github.com/motion-canvas/motion-canvas/commit/aa871a11e8690bf08a47c5c582779dbe6aca1a16))
- **2d:** make Polygon extend Curve
  ([#961](https://github.com/motion-canvas/motion-canvas/issues/961))
  ([739c9fc](https://github.com/motion-canvas/motion-canvas/commit/739c9fccbc101f8b2eed680a11c00f317fdc4dd3))
- **2d:** respect view's cache padding
  ([#986](https://github.com/motion-canvas/motion-canvas/issues/986))
  ([6b2dab3](https://github.com/motion-canvas/motion-canvas/commit/6b2dab3ef53fb62cd49c4ba794f75cd7f733351a))
- **2d:** retain reactivity in code transitions
  ([#990](https://github.com/motion-canvas/motion-canvas/issues/990))
  ([7ccc1c3](https://github.com/motion-canvas/motion-canvas/commit/7ccc1c375ea5cd3591d136e6bbbe9a6b8c51ba65))
- **2d:** simplify highlighters
  ([#1002](https://github.com/motion-canvas/motion-canvas/issues/1002))
  ([8656336](https://github.com/motion-canvas/motion-canvas/commit/8656336ea992f8557c5523500b4ddc3441d120cb))
- **2d:** support letter spacing in Code
  ([#955](https://github.com/motion-canvas/motion-canvas/issues/955))
  ([2a87c37](https://github.com/motion-canvas/motion-canvas/commit/2a87c37c832de86c4b524b33fd68806627daec8b))
- **2d:** universal getter for cardinal points
  ([#988](https://github.com/motion-canvas/motion-canvas/issues/988))
  ([f7e53ec](https://github.com/motion-canvas/motion-canvas/commit/f7e53ecbb3acc3659a8259b8d4d6b8b36fd820a8))
- improve error logs
  ([#953](https://github.com/motion-canvas/motion-canvas/issues/953))
  ([3b528cc](https://github.com/motion-canvas/motion-canvas/commit/3b528cce13a3440c97641d1095ce09e737e89960))
- new Code node
  ([#946](https://github.com/motion-canvas/motion-canvas/issues/946))
  ([26e55a3](https://github.com/motion-canvas/motion-canvas/commit/26e55a37c416fb1313c8aadf40eed2824b45d330))

## [3.14.2](https://github.com/motion-canvas/motion-canvas/compare/v3.14.1...v3.14.2) (2024-02-08)

**Note:** Version bump only for package @motion-canvas/2d

## [3.14.1](https://github.com/motion-canvas/motion-canvas/compare/v3.14.0...v3.14.1) (2024-02-06)

### Bug Fixes

- **2d:** account for spawners in scene graph
  ([#935](https://github.com/motion-canvas/motion-canvas/issues/935))
  ([ca325f5](https://github.com/motion-canvas/motion-canvas/commit/ca325f5ad0ae987e76106f5e65fef3ed7b3ca08d))

# [3.14.0](https://github.com/motion-canvas/motion-canvas/compare/v3.13.0...v3.14.0) (2024-02-04)

### Features

- convert built-in types to webgl
  ([#929](https://github.com/motion-canvas/motion-canvas/issues/929))
  ([a0f0b7d](https://github.com/motion-canvas/motion-canvas/commit/a0f0b7d8996547e1a316097422ec02bddeeccec6))
- webgl shaders
  ([#920](https://github.com/motion-canvas/motion-canvas/issues/920))
  ([849216e](https://github.com/motion-canvas/motion-canvas/commit/849216ed34c4d29742c621b43a95ec4d99f8c755))

# [3.13.0](https://github.com/motion-canvas/motion-canvas/compare/v3.12.4...v3.13.0) (2024-01-10)

### Bug Fixes

- **2d:** minor fixes
  ([#915](https://github.com/motion-canvas/motion-canvas/issues/915))
  ([63cfc9e](https://github.com/motion-canvas/motion-canvas/commit/63cfc9e033f2c2ac6d6ed2a0d8f615fcf642ab59))
- **ui:** correctly drag time events
  ([#912](https://github.com/motion-canvas/motion-canvas/issues/912))
  ([81f6dd6](https://github.com/motion-canvas/motion-canvas/commit/81f6dd6e485be451a50a695a146ed6b69e30bbc2))

### Features

- **ui:** custom inspectors
  ([#913](https://github.com/motion-canvas/motion-canvas/issues/913))
  ([6c54424](https://github.com/motion-canvas/motion-canvas/commit/6c544248a2bd733f2d42676a0ed60c93b79ee574))
- **ui:** scene graph
  ([#909](https://github.com/motion-canvas/motion-canvas/issues/909))
  ([bf85c5b](https://github.com/motion-canvas/motion-canvas/commit/bf85c5b4a339719e79da1b87b1aed4492166ce79))
- **ui:** scene graph icons
  ([#914](https://github.com/motion-canvas/motion-canvas/issues/914))
  ([e92ddef](https://github.com/motion-canvas/motion-canvas/commit/e92ddef34860f5e710ff0f1a310758ec0ca95bcb))

## [3.12.4](https://github.com/motion-canvas/motion-canvas/compare/v3.12.3...v3.12.4) (2024-01-05)

### Bug Fixes

- **2d:** fix height when tweening text
  ([#905](https://github.com/motion-canvas/motion-canvas/issues/905))
  ([1c6a796](https://github.com/motion-canvas/motion-canvas/commit/1c6a7965be137c1ab69741cdd1e9aaa6df4208c4))

### Reverts

- ci(release): 3.12.4 [skip ci]
  ([#908](https://github.com/motion-canvas/motion-canvas/issues/908))
  ([86c5170](https://github.com/motion-canvas/motion-canvas/commit/86c517067c7225f827aa05b47e2397e0d90fe622))

## [3.12.3](https://github.com/motion-canvas/motion-canvas/compare/v3.12.2...v3.12.3) (2024-01-04)

### Bug Fixes

- **2d:** prevent src warnings in Icon and Latex
  ([#899](https://github.com/motion-canvas/motion-canvas/issues/899))
  ([5eebab7](https://github.com/motion-canvas/motion-canvas/commit/5eebab71d8061e233872e049e77b847f9fd077a1))
- **2d:** stop mutating children
  ([#903](https://github.com/motion-canvas/motion-canvas/issues/903))
  ([f9552a8](https://github.com/motion-canvas/motion-canvas/commit/f9552a8658ccde6c7b2466ad40b12cf28c6ec805))
- **ui:** remember state of custom tabs
  ([#900](https://github.com/motion-canvas/motion-canvas/issues/900))
  ([eac45b8](https://github.com/motion-canvas/motion-canvas/commit/eac45b88ed09fc7cddc3336e46d8697de5775b1f))

## [3.12.1](https://github.com/motion-canvas/motion-canvas/compare/v3.12.0...v3.12.1) (2023-12-31)

**Note:** Version bump only for package @motion-canvas/2d

# [3.12.0](https://github.com/motion-canvas/motion-canvas/compare/v3.11.0...v3.12.0) (2023-12-31)

### Bug Fixes

- **2d:** account for offset in cardinal points
  ([#883](https://github.com/motion-canvas/motion-canvas/issues/883))
  ([24da258](https://github.com/motion-canvas/motion-canvas/commit/24da258f5937087b363eeb9146a9d22747b02e70)),
  closes [#882](https://github.com/motion-canvas/motion-canvas/issues/882)
- **2d:** add missing middle property
  ([#891](https://github.com/motion-canvas/motion-canvas/issues/891))
  ([61e2e96](https://github.com/motion-canvas/motion-canvas/commit/61e2e96e3b8f37a68ebdddb432baba04858fd4f3))
- **2d:** calculate Txt cache bbox from contents
  ([#836](https://github.com/motion-canvas/motion-canvas/issues/836))
  ([33e1a12](https://github.com/motion-canvas/motion-canvas/commit/33e1a1296f21d26e9ed45ae92132825dca17054d)),
  closes [#465](https://github.com/motion-canvas/motion-canvas/issues/465)
- **2d:** fix line jitter under certain conditions
  ([#863](https://github.com/motion-canvas/motion-canvas/issues/863))
  ([fb110a2](https://github.com/motion-canvas/motion-canvas/commit/fb110a2f3583fc040bf2c39560934162bd146d9b))
- **2d:** fix tweening cardinal points
  ([#829](https://github.com/motion-canvas/motion-canvas/issues/829))
  ([cc16737](https://github.com/motion-canvas/motion-canvas/commit/cc16737cd59081582fbb488a880e8d3c11c14918))
- support legacy imports again
  ([#868](https://github.com/motion-canvas/motion-canvas/issues/868))
  ([77c4e2e](https://github.com/motion-canvas/motion-canvas/commit/77c4e2eeb8b0f73bdef1f72e3d81f34c79748929))

### Features

- **2d:** add playbackRate signal to Video component
  ([#831](https://github.com/motion-canvas/motion-canvas/issues/831))
  ([5902b82](https://github.com/motion-canvas/motion-canvas/commit/5902b824b36400876be0ee970e2c6211299faf21)),
  closes [#711](https://github.com/motion-canvas/motion-canvas/issues/711)
- **2d:** add querying helpers
  ([#852](https://github.com/motion-canvas/motion-canvas/issues/852))
  ([614de6b](https://github.com/motion-canvas/motion-canvas/commit/614de6bd8542322d1db4b123b875f6fad85cc4eb))
- **2d:** clamp opacity value between 0 and 1
  ([#835](https://github.com/motion-canvas/motion-canvas/issues/835))
  ([c54b2f8](https://github.com/motion-canvas/motion-canvas/commit/c54b2f837a8e8b872df3610f4cc6caa94a728500)),
  closes [#830](https://github.com/motion-canvas/motion-canvas/issues/830)
- **2d:** nested Txt nodes
  ([#861](https://github.com/motion-canvas/motion-canvas/issues/861))
  ([f2786d0](https://github.com/motion-canvas/motion-canvas/commit/f2786d0cd0d06065ca1e9eb9f6b4c11a74b6c283)),
  closes [#540](https://github.com/motion-canvas/motion-canvas/issues/540)
- **2d:** support tweening in applyState
  ([#859](https://github.com/motion-canvas/motion-canvas/issues/859))
  ([b7ed2e2](https://github.com/motion-canvas/motion-canvas/commit/b7ed2e24773227e5b576ff056eb23de9b9ff1676))
- **2d:** support tweening Line points
  ([#853](https://github.com/motion-canvas/motion-canvas/issues/853))
  ([4bf37d7](https://github.com/motion-canvas/motion-canvas/commit/4bf37d74d2e4bb9d9cc034aff121a32da9a6d146))
- better children and spawners
  ([#858](https://github.com/motion-canvas/motion-canvas/issues/858))
  ([9b5c23d](https://github.com/motion-canvas/motion-canvas/commit/9b5c23d2076180cf710656c817369a07b253e3ec))
- improve image error handling
  ([#847](https://github.com/motion-canvas/motion-canvas/issues/847))
  ([db09d53](https://github.com/motion-canvas/motion-canvas/commit/db09d5305a3c0507b035e3cd347eaa65b23d7d2e))
- introduce editor plugins
  ([#879](https://github.com/motion-canvas/motion-canvas/issues/879))
  ([2b72007](https://github.com/motion-canvas/motion-canvas/commit/2b720074d45fc254dc40b534785b591ae44a3f37))
- **ui:** add custom presentation overlays
  ([#884](https://github.com/motion-canvas/motion-canvas/issues/884))
  ([4696d3c](https://github.com/motion-canvas/motion-canvas/commit/4696d3c8cb8b68e3475406359f9cf6b875b1c838)),
  closes [#825](https://github.com/motion-canvas/motion-canvas/issues/825)

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.11.0](https://github.com/motion-canvas/motion-canvas/compare/v3.10.1...v3.11.0) (2023-10-13)

### Bug Fixes

- **2d:** add missing Curve properties to Circle
  ([#805](https://github.com/motion-canvas/motion-canvas/issues/805))
  ([38c7900](https://github.com/motion-canvas/motion-canvas/commit/38c79000403d7c3c99dde9e4c825a448d5f55054))
- **2d:** point arrow heads in correct direction
  ([#792](https://github.com/motion-canvas/motion-canvas/issues/792))
  ([52ed52e](https://github.com/motion-canvas/motion-canvas/commit/52ed52e963cc69a066a0353680acaca35b9c937a)),
  closes [#783](https://github.com/motion-canvas/motion-canvas/issues/783)

### Features

- **2d:** add line counter for CodeBlock
  ([#802](https://github.com/motion-canvas/motion-canvas/issues/802))
  ([c3f9676](https://github.com/motion-canvas/motion-canvas/commit/c3f9676b6984731a09a44ab0b1fcfc226975fa08))
- **2d:** add skew property
  ([#803](https://github.com/motion-canvas/motion-canvas/issues/803))
  ([eff7c7b](https://github.com/motion-canvas/motion-canvas/commit/eff7c7be0c013139140b398350242457736d48c7))
- **2d:** add SVG component
  ([#763](https://github.com/motion-canvas/motion-canvas/issues/763))
  ([8eadc11](https://github.com/motion-canvas/motion-canvas/commit/8eadc11937d4201545894f2f5b204d477a3f9094))
- **2d:** warn about missing image source
  ([#817](https://github.com/motion-canvas/motion-canvas/issues/817))
  ([6dcdb5f](https://github.com/motion-canvas/motion-canvas/commit/6dcdb5f3b83d4860b1557e4745972e0af68f92f3))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.10.1](https://github.com/motion-canvas/motion-canvas/compare/v3.10.0...v3.10.1) (2023-07-25)

### Bug Fixes

- **2d:** improve Curve hitbox
  ([#778](https://github.com/motion-canvas/motion-canvas/issues/778))
  ([8af723c](https://github.com/motion-canvas/motion-canvas/commit/8af723c0322de39d2defe0363bba03f4f9542f08))
- **2d:** remove circular dependencies
  ([#780](https://github.com/motion-canvas/motion-canvas/issues/780))
  ([cdf3af5](https://github.com/motion-canvas/motion-canvas/commit/cdf3af500a58151ee3549c6e728751aab3e6f75c))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.10.0](https://github.com/motion-canvas/motion-canvas/compare/v3.9.0...v3.10.0) (2023-07-23)

### Features

- **2d:** add Path component
  ([#700](https://github.com/motion-canvas/motion-canvas/issues/700))
  ([2128b6b](https://github.com/motion-canvas/motion-canvas/commit/2128b6bf871cabe19e1abc749f18945c78c01f84))
- **2d:** add start and end signals to Grid node
  ([#761](https://github.com/motion-canvas/motion-canvas/issues/761))
  ([e37ea80](https://github.com/motion-canvas/motion-canvas/commit/e37ea806b94e93c6324d8e1b502468925b731e8e))
- **2d:** always clip images and videos
  ([#773](https://github.com/motion-canvas/motion-canvas/issues/773))
  ([3938c59](https://github.com/motion-canvas/motion-canvas/commit/3938c59394bfc42e5562504687d783ff306d7d32))
- **2d:** immediate restore
  ([#736](https://github.com/motion-canvas/motion-canvas/issues/736))
  ([634d51d](https://github.com/motion-canvas/motion-canvas/commit/634d51d2afe8a536673c364874f8f3d1a450b846))
- **2d:** make Circle extend Curve
  ([#771](https://github.com/motion-canvas/motion-canvas/issues/771))
  ([4c8cf19](https://github.com/motion-canvas/motion-canvas/commit/4c8cf1954093958eac507921dc18f67dd64b2052))
- **2d:** make Rect extend Curve
  ([#759](https://github.com/motion-canvas/motion-canvas/issues/759))
  ([9810212](https://github.com/motion-canvas/motion-canvas/commit/9810212648824b9a2fa2ecd6b597e3319d20b325))
- add coordinates to preview
  ([#737](https://github.com/motion-canvas/motion-canvas/issues/737))
  ([330c1f9](https://github.com/motion-canvas/motion-canvas/commit/330c1f962fb920269301e7ee8a2c49cbfc723d85))
- add middle cardinal point
  ([#758](https://github.com/motion-canvas/motion-canvas/issues/758))
  ([b036eaf](https://github.com/motion-canvas/motion-canvas/commit/b036eafc00381831c08267a78cf9d74973f4025a))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.9.0](https://github.com/motion-canvas/motion-canvas/compare/v3.8.0...v3.9.0) (2023-05-29)

### Bug Fixes

- **2d:** fix package.json entry
  ([#720](https://github.com/motion-canvas/motion-canvas/issues/720))
  ([12e9bf6](https://github.com/motion-canvas/motion-canvas/commit/12e9bf6f40ab7afc02e2f55260544f3864920ded))

### Features

- export everything from entry points
  ([#710](https://github.com/motion-canvas/motion-canvas/issues/710))
  ([3c885d9](https://github.com/motion-canvas/motion-canvas/commit/3c885d9083b52fbbaccf1e2560ae50817949bc52))
- use ES modules in fiddles
  ([#712](https://github.com/motion-canvas/motion-canvas/issues/712))
  ([dbe2ad5](https://github.com/motion-canvas/motion-canvas/commit/dbe2ad5644219c5a98d38c6557abfb66d793c821))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.8.0](https://github.com/motion-canvas/motion-canvas/compare/v3.7.0...v3.8.0) (2023-05-13)

### Bug Fixes

- **2d:** correctly support external image urls
  ([#678](https://github.com/motion-canvas/motion-canvas/issues/678))
  ([a08556b](https://github.com/motion-canvas/motion-canvas/commit/a08556b6e2822a55db593f610ea4dd6cb8494adb)),
  closes [#677](https://github.com/motion-canvas/motion-canvas/issues/677)
- **2d:** ignore children with disabled layout
  ([#669](https://github.com/motion-canvas/motion-canvas/issues/669))
  ([b98c462](https://github.com/motion-canvas/motion-canvas/commit/b98c4625c3634495e86ca23d19355035e457db06)),
  closes [#580](https://github.com/motion-canvas/motion-canvas/issues/580)

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.7.0](https://github.com/motion-canvas/motion-canvas/compare/v3.6.2...v3.7.0) (2023-05-10)

**Note:** Version bump only for package @motion-canvas/2d

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.6.2](https://github.com/motion-canvas/motion-canvas/compare/v3.6.1...v3.6.2) (2023-05-09)

### Bug Fixes

- **2d:** fix types
  ([#659](https://github.com/motion-canvas/motion-canvas/issues/659))
  ([a32af29](https://github.com/motion-canvas/motion-canvas/commit/a32af29ef3bd2e5dbf08697ebfee53230fceadc1))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.6.1](https://github.com/motion-canvas/motion-canvas/compare/v3.6.0...v3.6.1) (2023-05-08)

### Bug Fixes

- prevent consumePromises from halting
  ([#657](https://github.com/motion-canvas/motion-canvas/issues/657))
  ([363a189](https://github.com/motion-canvas/motion-canvas/commit/363a189b0c7f5926c9d5ae00b58b48e8ed4d9b48))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.6.0](https://github.com/motion-canvas/motion-canvas/compare/v3.5.1...v3.6.0) (2023-05-08)

### Bug Fixes

- **2d:** correctly append Txt nodes to view
  ([#644](https://github.com/motion-canvas/motion-canvas/issues/644))
  ([24bb51a](https://github.com/motion-canvas/motion-canvas/commit/24bb51aa04778c33ce327926b27332efaa554e5f))
- **2d:** fix cyclic dependency in cardinal points
  ([#645](https://github.com/motion-canvas/motion-canvas/issues/645))
  ([def23f9](https://github.com/motion-canvas/motion-canvas/commit/def23f925ee7200c8740ecd51c7f6117d67b6ef8))

### Features

- **2d:** add arcLength helper methods to Curve
  ([#627](https://github.com/motion-canvas/motion-canvas/issues/627))
  ([3c7546e](https://github.com/motion-canvas/motion-canvas/commit/3c7546e7a509deb6fff8f669c3df0a69b492bd2e))
- **2d:** add cardinal points
  ([#636](https://github.com/motion-canvas/motion-canvas/issues/636))
  ([2136a25](https://github.com/motion-canvas/motion-canvas/commit/2136a2558a9ed968ee505e4e5cce33d989dfdc13)),
  closes [#391](https://github.com/motion-canvas/motion-canvas/issues/391)
- **2d:** add completion property for curves
  ([#635](https://github.com/motion-canvas/motion-canvas/issues/635))
  ([6577d6d](https://github.com/motion-canvas/motion-canvas/commit/6577d6ddfaf779ba02f3862d2a357166138b99ca))
- **2d:** add Ray node
  ([#628](https://github.com/motion-canvas/motion-canvas/issues/628))
  ([649447c](https://github.com/motion-canvas/motion-canvas/commit/649447cd5f2089afc64cc7bd4b0276e69d1e9a30))
- **2d:** support HMR for images
  ([#641](https://github.com/motion-canvas/motion-canvas/issues/641))
  ([cf17520](https://github.com/motion-canvas/motion-canvas/commit/cf17520aa8ddf19dcfc419c63cf7255892d45b71))
- add DEG2RAD and RAD2DEG constants
  ([#630](https://github.com/motion-canvas/motion-canvas/issues/630))
  ([01801e8](https://github.com/motion-canvas/motion-canvas/commit/01801e8766058e75a6a020400650fb00f8f430cc))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.5.1](https://github.com/motion-canvas/motion-canvas/compare/v3.5.0...v3.5.1) (2023-04-08)

### Bug Fixes

- **2d:** fix curve arrow alignment when animating start signal
  ([#615](https://github.com/motion-canvas/motion-canvas/issues/615))
  ([2fefc40](https://github.com/motion-canvas/motion-canvas/commit/2fefc4026050159ba204c7629832ad83e8bfa51b))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.5.0](https://github.com/motion-canvas/motion-canvas/compare/v3.4.0...v3.5.0) (2023-04-06)

### Bug Fixes

- **2d:** calculate arrow orientations for curves correctly
  ([#597](https://github.com/motion-canvas/motion-canvas/issues/597))
  ([1626811](https://github.com/motion-canvas/motion-canvas/commit/1626811ec4cd1bd2a3d43e393ced40a7da462c3a))
- **2d:** smoothly play videos when presenting
  ([#600](https://github.com/motion-canvas/motion-canvas/issues/600))
  ([294fe6a](https://github.com/motion-canvas/motion-canvas/commit/294fe6ac056ab074c77214fcf9035f53fac9258c)),
  closes [#578](https://github.com/motion-canvas/motion-canvas/issues/578)
- **2d:** wait for reused async resources
  ([#599](https://github.com/motion-canvas/motion-canvas/issues/599))
  ([280e065](https://github.com/motion-canvas/motion-canvas/commit/280e065fe69e9a744b7b12eb4609e7d87f76bb63)),
  closes [#593](https://github.com/motion-canvas/motion-canvas/issues/593)

### Features

- **2d:** add Bézier nodes
  ([#603](https://github.com/motion-canvas/motion-canvas/issues/603))
  ([9841cfd](https://github.com/motion-canvas/motion-canvas/commit/9841cfdc3947ca4e6d6e42ed21eae88e855f855d))
- **2d:** improve Video node
  ([#601](https://github.com/motion-canvas/motion-canvas/issues/601))
  ([3801d83](https://github.com/motion-canvas/motion-canvas/commit/3801d83415bbdeeee5d6d53d0c18e5d9e78fba56))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.4.0](https://github.com/motion-canvas/motion-canvas/compare/v3.3.4...v3.4.0) (2023-03-28)

### Bug Fixes

- **2d:** clone size correctly
  ([#562](https://github.com/motion-canvas/motion-canvas/issues/562))
  ([cdd3df1](https://github.com/motion-canvas/motion-canvas/commit/cdd3df1bff25b04b905e289264831d8d328caaab)),
  closes [#559](https://github.com/motion-canvas/motion-canvas/issues/559)
- **2d:** fix CodeBlock types
  ([#563](https://github.com/motion-canvas/motion-canvas/issues/563))
  ([25160fa](https://github.com/motion-canvas/motion-canvas/commit/25160fa4d92af88429110356e42f6e3b4f88a90f)),
  closes [#560](https://github.com/motion-canvas/motion-canvas/issues/560)

### Features

- **2d:** add spline node
  ([#514](https://github.com/motion-canvas/motion-canvas/issues/514))
  ([3ce2111](https://github.com/motion-canvas/motion-canvas/commit/3ce2111309e698450dc4c6e2ad47024995863e73))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.3.4](https://github.com/motion-canvas/motion-canvas/compare/v3.3.3...v3.3.4) (2023-03-19)

### Bug Fixes

- **2d:** fix circle segment
  ([#557](https://github.com/motion-canvas/motion-canvas/issues/557))
  ([adebff4](https://github.com/motion-canvas/motion-canvas/commit/adebff492b76a512d79151b00adf1b383d25c5b5))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.3.3](https://github.com/motion-canvas/motion-canvas/compare/v3.3.2...v3.3.3) (2023-03-18)

### Bug Fixes

- **2d:** fix nested cache canvases
  ([#554](https://github.com/motion-canvas/motion-canvas/issues/554))
  ([e601441](https://github.com/motion-canvas/motion-canvas/commit/e6014413b215af6fb1a7953f8db83893d4025f0b)),
  closes [#551](https://github.com/motion-canvas/motion-canvas/issues/551)

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.3.2](https://github.com/motion-canvas/motion-canvas/compare/v3.3.1...v3.3.2) (2023-03-18)

### Bug Fixes

- **2d:** add missing Fragment export
  ([#553](https://github.com/motion-canvas/motion-canvas/issues/553))
  ([229afb4](https://github.com/motion-canvas/motion-canvas/commit/229afb4fe7d95f09b480ab4a813f8dff549f381f))

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.3.1](https://github.com/motion-canvas/motion-canvas/compare/v3.3.0...v3.3.1) (2023-03-18)

### Bug Fixes

- **2d:** add missing jsx dev runtime
  ([#547](https://github.com/motion-canvas/motion-canvas/issues/547))
  ([d61cb7d](https://github.com/motion-canvas/motion-canvas/commit/d61cb7dd24ab66ae17d5bd6f5ccb34c4fd1e7569)),
  closes [#545](https://github.com/motion-canvas/motion-canvas/issues/545)

# Change Log

All notable changes to this project will be documented in this file. See
[Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [3.3.0](https://github.com/motion-canvas/motion-canvas/compare/v3.2.1...v3.3.0) (2023-03-18)

### Bug Fixes

- **2d:** better error handling
  ([#524](https://github.com/motion-canvas/motion-canvas/issues/524))
  ([b7475ba](https://github.com/motion-canvas/motion-canvas/commit/b7475ba5ff35d37ee198577d1205d6ecd6fd2092))
- **2d:** fix Txt decorators
  ([#526](https://github.com/motion-canvas/motion-canvas/issues/526))
  ([25b30ed](https://github.com/motion-canvas/motion-canvas/commit/25b30ed3861f46d72147335480912ce5f564be79))
- **2d:** textWrap not working in Firefox
  ([#541](https://github.com/motion-canvas/motion-canvas/issues/541))
  ([f10e057](https://github.com/motion-canvas/motion-canvas/commit/f10e057fd13ed9dcc70ebc0ca63963708ec159c8)),
  closes [#517](https://github.com/motion-canvas/motion-canvas/issues/517)
- restrict size of cache canvas
  ([#544](https://github.com/motion-canvas/motion-canvas/issues/544))
  ([49ec554](https://github.com/motion-canvas/motion-canvas/commit/49ec55490718e503d9a39437ae13c189dc4fe9ea))

### Features

- **core:** tree shaking
  ([#523](https://github.com/motion-canvas/motion-canvas/issues/523))
  ([65fec78](https://github.com/motion-canvas/motion-canvas/commit/65fec7825fda33812b13f57bfeb1d82193a5d190))
- **docs:** fiddle editor
  ([#542](https://github.com/motion-canvas/motion-canvas/issues/542))
  ([3c68fef](https://github.com/motion-canvas/motion-canvas/commit/3c68fefdf7bf375ee9345aba7dbf9e5ff35e3c3d))

# [3.2.0](https://github.com/motion-canvas/motion-canvas/compare/v3.1.0...v3.2.0) (2023-03-10)

### Bug Fixes

- **2d:** fix line arc length
  ([#503](https://github.com/motion-canvas/motion-canvas/issues/503))
  ([4f1cd59](https://github.com/motion-canvas/motion-canvas/commit/4f1cd59e6bcba0b16b36be88b28a60ae46d4d9ab)),
  closes [#497](https://github.com/motion-canvas/motion-canvas/issues/497)

### Features

- **2d:** add Polygon component
  ([#463](https://github.com/motion-canvas/motion-canvas/issues/463))
  ([15adb3e](https://github.com/motion-canvas/motion-canvas/commit/15adb3e312a4998b44c0b9c5fe5b5236f51c71c9)),
  closes [#455](https://github.com/motion-canvas/motion-canvas/issues/455)
- world space cache
  ([#498](https://github.com/motion-canvas/motion-canvas/issues/498))
  ([633e9e1](https://github.com/motion-canvas/motion-canvas/commit/633e9e140dfbbe397df6ddc1f96ed30782ddce94)),
  closes [#342](https://github.com/motion-canvas/motion-canvas/issues/342)

# [3.1.0](https://github.com/motion-canvas/motion-canvas/compare/v3.0.2...v3.1.0) (2023-03-07)

### Bug Fixes

- **2d:** fix cache bbox for lines
  ([#467](https://github.com/motion-canvas/motion-canvas/issues/467))
  ([9fd1444](https://github.com/motion-canvas/motion-canvas/commit/9fd144417bb0b6301da6c522a988775f5ff142ac)),
  closes [#466](https://github.com/motion-canvas/motion-canvas/issues/466)
- **2d:** fix letterSpacing
  ([#448](https://github.com/motion-canvas/motion-canvas/issues/448))
  ([bb5ffc4](https://github.com/motion-canvas/motion-canvas/commit/bb5ffc48efa82b9db818e8e52aa35e9c2ad8ce89)),
  closes [#447](https://github.com/motion-canvas/motion-canvas/issues/447)
- support multiple async players
  ([#450](https://github.com/motion-canvas/motion-canvas/issues/450))
  ([d7ec469](https://github.com/motion-canvas/motion-canvas/commit/d7ec469e747eefd909f4dd59dd713f5d86308222)),
  closes [#434](https://github.com/motion-canvas/motion-canvas/issues/434)

### Features

- **2d:** add textAlign property
  ([#451](https://github.com/motion-canvas/motion-canvas/issues/451))
  ([3d15825](https://github.com/motion-canvas/motion-canvas/commit/3d15825f3cc5a35ba081a31510741b824f3bc6ab)),
  closes [#303](https://github.com/motion-canvas/motion-canvas/issues/303)

## [3.0.2](https://github.com/motion-canvas/motion-canvas/compare/v3.0.1...v3.0.2) (2023-02-27)

### Bug Fixes

- **2d:** correct layout defaults
  ([#442](https://github.com/motion-canvas/motion-canvas/issues/442))
  ([c116c35](https://github.com/motion-canvas/motion-canvas/commit/c116c355179ba3b2487634fb82b9a5bc2ea266bf))

# [3.0.0](https://github.com/motion-canvas/motion-canvas/compare/v2.6.0...v3.0.0) (2023-02-27)

### Bug Fixes

- **2d:** fix initial value of endOffset
  ([#433](https://github.com/motion-canvas/motion-canvas/issues/433))
  ([9fe82b3](https://github.com/motion-canvas/motion-canvas/commit/9fe82b3d21ba0150a2378e541a4652ca707c2d15))
- **2d:** textDirection property for RTL/LTR text
  ([#404](https://github.com/motion-canvas/motion-canvas/issues/404))
  ([f240b1b](https://github.com/motion-canvas/motion-canvas/commit/f240b1bd140a884f6901b7cfcb97ce3e9ce4b48d))

### Code Refactoring

- introduce improved names
  ([#425](https://github.com/motion-canvas/motion-canvas/issues/425))
  ([4a2188d](https://github.com/motion-canvas/motion-canvas/commit/4a2188d339587fa658b2134befc3fe63c835c5d7))

### Features

- new playback architecture
  ([#402](https://github.com/motion-canvas/motion-canvas/issues/402))
  ([bbe3e2a](https://github.com/motion-canvas/motion-canvas/commit/bbe3e2a24de068a88f49ed7a2f13e9717039733b)),
  closes [#166](https://github.com/motion-canvas/motion-canvas/issues/166)

### Reverts

- feat: upgrade code-fns for new theme options and lazy loading
  ([#435](https://github.com/motion-canvas/motion-canvas/issues/435))
  ([3f5e439](https://github.com/motion-canvas/motion-canvas/commit/3f5e43968f7add7c6322c9c8358d3b6fc178c2fe))

### BREAKING CHANGES

- multiple name changes

To avoid collisions, names of certain classes have changed:

- `Text => Txt`
- `Image => Img`
- `Rect (type) => BBox`

Cache related methods of `Node` have changed:

- `getCacheRect => getCacheBBox`
- `cacheRect => cacheBBox`
- `fullCacheRect => fullCacheBBox`

The `CodeBlock` property has changed:

- `CodeBlock.selectionOpacity => CodeBlock.unselectedOpacity`

* `makeProject` no longer accepts some settings.

Settings such as `background` and `audioOffset` are now stored in the project
meta file.

# [2.6.0](https://github.com/motion-canvas/motion-canvas/compare/v2.5.0...v2.6.0) (2023-02-24)

### Bug Fixes

- **2d:** handle division by zero in lines
  ([#407](https://github.com/motion-canvas/motion-canvas/issues/407))
  ([a17871a](https://github.com/motion-canvas/motion-canvas/commit/a17871a2ce63dd5bb32bc719037327c4e9dde217))

### Features

- **2d:** add Icon Component
  ([#306](https://github.com/motion-canvas/motion-canvas/issues/306))
  ([3479631](https://github.com/motion-canvas/motion-canvas/commit/3479631ef34e39f90a8d8de441317672be1840d9)),
  closes [#305](https://github.com/motion-canvas/motion-canvas/issues/305)
- **2d:** add save and restore methods to nodes
  ([#406](https://github.com/motion-canvas/motion-canvas/issues/406))
  ([870e194](https://github.com/motion-canvas/motion-canvas/commit/870e1947d97382bc6d82857c077140bbef7cf7e8))
- **2d:** add z-index property to nodes
  ([#398](https://github.com/motion-canvas/motion-canvas/issues/398))
  ([4280af3](https://github.com/motion-canvas/motion-canvas/commit/4280af3b4b7bd5970fe5e743949a0fcca2c314f3))
- add missing flexbox properties
  ([#405](https://github.com/motion-canvas/motion-canvas/issues/405))
  ([4e78b4b](https://github.com/motion-canvas/motion-canvas/commit/4e78b4b2fe4df42ce0a8da6fd41ad38b0104e7f5))
- upgrade code-fns for new theme options and lazy loading
  ([#401](https://github.com/motion-canvas/motion-canvas/issues/401))
  ([8965ab1](https://github.com/motion-canvas/motion-canvas/commit/8965ab1bef8b6ae919c8001d0527f5793293b285)),
  closes [#396](https://github.com/motion-canvas/motion-canvas/issues/396)
  [#322](https://github.com/motion-canvas/motion-canvas/issues/322)
- **vite-plugin:** add CORS Proxy
  ([#357](https://github.com/motion-canvas/motion-canvas/issues/357))
  ([a3c5822](https://github.com/motion-canvas/motion-canvas/commit/a3c58228b7d3dab08fc27414d19870d35773b280)),
  closes [#338](https://github.com/motion-canvas/motion-canvas/issues/338)

# [2.5.0](https://github.com/motion-canvas/motion-canvas/compare/v2.4.0...v2.5.0) (2023-02-20)

### Bug Fixes

- **2d:** fix signal initialization
  ([#382](https://github.com/motion-canvas/motion-canvas/issues/382))
  ([ea36e79](https://github.com/motion-canvas/motion-canvas/commit/ea36e791a20bfd1b491ffa9917be686c51bc3899))
- **2d:** handle floating point errors in acos
  ([#381](https://github.com/motion-canvas/motion-canvas/issues/381))
  ([5bca8fd](https://github.com/motion-canvas/motion-canvas/commit/5bca8fd0bbdcf28f2793c124b7d6b0afd560c4b8))
- plug memory leaks
  ([#385](https://github.com/motion-canvas/motion-canvas/issues/385))
  ([de0af00](https://github.com/motion-canvas/motion-canvas/commit/de0af00a7d2e019e2a933791c62b7901755be7b0))
- support color to null tweening
  ([#387](https://github.com/motion-canvas/motion-canvas/issues/387))
  ([02e9f22](https://github.com/motion-canvas/motion-canvas/commit/02e9f22027a1c3a85ffcc259aeca913318fb6f54))

### Features

- **2d:** add closed property for circle
  ([#378](https://github.com/motion-canvas/motion-canvas/issues/378))
  ([62a9605](https://github.com/motion-canvas/motion-canvas/commit/62a9605d4c54e7bf2d2d44d47bf769f5b27378a5))
- **2d:** make `View2D` extend `Rect`
  ([#379](https://github.com/motion-canvas/motion-canvas/issues/379))
  ([93db5fc](https://github.com/motion-canvas/motion-canvas/commit/93db5fc41617c0902e85fda90fbfc930c2b4634b))

# [2.4.0](https://github.com/motion-canvas/motion-canvas/compare/v2.3.0...v2.4.0) (2023-02-18)

### Bug Fixes

- **2d:** fix Gradient and Pattern signals
  ([#376](https://github.com/motion-canvas/motion-canvas/issues/376))
  ([6e0dc8a](https://github.com/motion-canvas/motion-canvas/commit/6e0dc8af8d19f93fd6a42addca2b3a2958b4dd33))
- **2d:** fix layout calculation for nodes not explicitly added to view
  ([#331](https://github.com/motion-canvas/motion-canvas/issues/331))
  ([528e2d5](https://github.com/motion-canvas/motion-canvas/commit/528e2d5a0abec99819e022d2848b256ece9f869a))
- **2d:** format whitespaces according to HTML
  ([#372](https://github.com/motion-canvas/motion-canvas/issues/372))
  ([83fb565](https://github.com/motion-canvas/motion-canvas/commit/83fb565742d98f060c0400c8cbaf9961b69f34d0)),
  closes [#370](https://github.com/motion-canvas/motion-canvas/issues/370)
- typo on codeblock remove comments
  ([#368](https://github.com/motion-canvas/motion-canvas/issues/368))
  ([2025adc](https://github.com/motion-canvas/motion-canvas/commit/2025adc6e7aa11d81b6f5f6989e8eae18cf86cb7))

### Features

- **2d:** add default computed values for signals
  ([#259](https://github.com/motion-canvas/motion-canvas/issues/259))
  ([18f61a6](https://github.com/motion-canvas/motion-canvas/commit/18f61a668420dec8afba52d52a6557e7a7919ba2))
- **2d:** add moveBelow, moveAbove and moveTo methods to Node
  ([#365](https://github.com/motion-canvas/motion-canvas/issues/365))
  ([16752a3](https://github.com/motion-canvas/motion-canvas/commit/16752a3b8ae7461b33d6208a9675729f374e8324))
- **2d:** unify layout properties
  ([#355](https://github.com/motion-canvas/motion-canvas/issues/355))
  ([3cae97e](https://github.com/motion-canvas/motion-canvas/commit/3cae97ea704d0533020fa87326dacadcc037d517)),
  closes [#352](https://github.com/motion-canvas/motion-canvas/issues/352)

# [2.3.0](https://github.com/motion-canvas/motion-canvas/compare/v2.2.0...v2.3.0) (2023-02-11)

### Bug Fixes

- **2d:** make Text respect textWrap=pre
  ([#287](https://github.com/motion-canvas/motion-canvas/issues/287))
  ([cb07f4b](https://github.com/motion-canvas/motion-canvas/commit/cb07f4bdf07edc8a086b934ca5ab769682b9a010))

### Features

- **2d:** add antialiased signal to Shape
  ([#282](https://github.com/motion-canvas/motion-canvas/issues/282))
  ([7c6905d](https://github.com/motion-canvas/motion-canvas/commit/7c6905d72c6c2f49e10f0a80704c0afe3504d01b))
- **2d:** add LaTeX component
  ([#228](https://github.com/motion-canvas/motion-canvas/issues/228))
  ([4c26d2a](https://github.com/motion-canvas/motion-canvas/commit/4c26d2aaf0c697486639aa917cd5c585d3d0ea74))
- **2d:** add smooth corners and sharpness to rect
  ([#310](https://github.com/motion-canvas/motion-canvas/issues/310))
  ([f7fbefd](https://github.com/motion-canvas/motion-canvas/commit/f7fbefd27f7f6972cfb5a45a68e5d0aed9593ae4))
- added a theme property to the CodeBlock component
  ([#279](https://github.com/motion-canvas/motion-canvas/issues/279))
  ([fe34fa8](https://github.com/motion-canvas/motion-canvas/commit/fe34fa8ebfe66cd356fb1c3d85adedef11e03b45))

# [2.2.0](https://github.com/motion-canvas/motion-canvas/compare/v2.1.0...v2.2.0) (2023-02-09)

### Features

- **2d:** add video component property getter
  ([#240](https://github.com/motion-canvas/motion-canvas/issues/240))
  ([59de5ab](https://github.com/motion-canvas/motion-canvas/commit/59de5ab2c089589773a2f9ad7588eda7d72693a7))

# [2.1.0](https://github.com/motion-canvas/motion-canvas/compare/v2.0.0...v2.1.0) (2023-02-07)

### Bug Fixes

- **2d:** fix font ligatures in CodeBlock
  ([#231](https://github.com/motion-canvas/motion-canvas/issues/231))
  ([11ee3fe](https://github.com/motion-canvas/motion-canvas/commit/11ee3fef5ad878313cf19833df6881333ced4dac))
- **2d:** fix Line cache
  ([#232](https://github.com/motion-canvas/motion-canvas/issues/232))
  ([a953b64](https://github.com/motion-canvas/motion-canvas/commit/a953b64540c020657845efc84d4179142a7a0974)),
  closes [#205](https://github.com/motion-canvas/motion-canvas/issues/205)
- **2d:** handle lines with no points
  ([#233](https://github.com/motion-canvas/motion-canvas/issues/233))
  ([8108474](https://github.com/motion-canvas/motion-canvas/commit/81084743dfad7b6419760796fda825047909d4d4)),
  closes [#212](https://github.com/motion-canvas/motion-canvas/issues/212)
- **2d:** improve Rect radius
  ([#221](https://github.com/motion-canvas/motion-canvas/issues/221))
  ([3437e42](https://github.com/motion-canvas/motion-canvas/commit/3437e42713a3f4a8d44d246ee01e2eb23b61e06a)),
  closes [#207](https://github.com/motion-canvas/motion-canvas/issues/207)
- **2d:** stop code highlighting from jumping
  ([#230](https://github.com/motion-canvas/motion-canvas/issues/230))
  ([67ef1c4](https://github.com/motion-canvas/motion-canvas/commit/67ef1c497056dd1f8f9e20d1d7fc1af03ec3849e))
- fix compound property setter
  ([#218](https://github.com/motion-canvas/motion-canvas/issues/218))
  ([6cd1b95](https://github.com/motion-canvas/motion-canvas/commit/6cd1b952df950554eb637c9f8e82947c415d00c5)),
  closes [#208](https://github.com/motion-canvas/motion-canvas/issues/208)
  [#210](https://github.com/motion-canvas/motion-canvas/issues/210)

# 2.0.0 (2023-02-04)

### Bug Fixes

- **2d:** add missing shape export
  ([#111](https://github.com/motion-canvas/motion-canvas/issues/111))
  ([02a1fa7](https://github.com/motion-canvas/motion-canvas/commit/02a1fa7ea62155e498809f2e57ff29a18c82ac12))
- **2d:** fix import order
  ([#94](https://github.com/motion-canvas/motion-canvas/issues/94))
  ([bcc0bcf](https://github.com/motion-canvas/motion-canvas/commit/bcc0bcffae47855bd8f7ab06454aaebe93c4aa24)),
  closes [#76](https://github.com/motion-canvas/motion-canvas/issues/76)
- **2d:** fix Line overview crashing
  ([#142](https://github.com/motion-canvas/motion-canvas/issues/142))
  ([6bd5fd9](https://github.com/motion-canvas/motion-canvas/commit/6bd5fd941e583e44f5d920ecd20215efb1eed58a))
- **2d:** some signal setters not returning owners
  ([#143](https://github.com/motion-canvas/motion-canvas/issues/143))
  ([09ab7f9](https://github.com/motion-canvas/motion-canvas/commit/09ab7f96afcaae608399a653c0b4878ba9b467d4))
- **2d:** switch iframes to ShadowDOM
  ([#90](https://github.com/motion-canvas/motion-canvas/issues/90))
  ([86176be](https://github.com/motion-canvas/motion-canvas/commit/86176be055c08aba59272afcda00ed586f6c7ad6))
- fix scaffolding
  ([#93](https://github.com/motion-canvas/motion-canvas/issues/93))
  ([95c55ed](https://github.com/motion-canvas/motion-canvas/commit/95c55ed338127dad22f42b24c8f6b101b8863be7))
- previous scene being rendered twice
  ([#97](https://github.com/motion-canvas/motion-canvas/issues/97))
  ([90205bd](https://github.com/motion-canvas/motion-canvas/commit/90205bdc1a086abe5f73b04cb4616c6af5ec4377))
- use correct scene sizes
  ([#146](https://github.com/motion-canvas/motion-canvas/issues/146))
  ([f279638](https://github.com/motion-canvas/motion-canvas/commit/f279638f9ad7ed1f4c44900d48c10c2d6560946e))

### Code Refactoring

- remove legacy package
  ([6a84120](https://github.com/motion-canvas/motion-canvas/commit/6a84120d949a32dff0ad413a9f359510ff109af1))

### Features

- **2d:** add methods for rearranging children
  ([#81](https://github.com/motion-canvas/motion-canvas/issues/81))
  ([63f6c1a](https://github.com/motion-canvas/motion-canvas/commit/63f6c1aa51ac4ecd093151c8cd30910f2e72bcac))
- **2d:** add option for preformatted text
  ([#147](https://github.com/motion-canvas/motion-canvas/issues/147))
  ([989be53](https://github.com/motion-canvas/motion-canvas/commit/989be532d86642e1125bb7fa62a801b09c1b8f26))
- **2d:** code selection and modification
  ([#163](https://github.com/motion-canvas/motion-canvas/issues/163))
  ([e8e884a](https://github.com/motion-canvas/motion-canvas/commit/e8e884a1a5574425dbf15272718911c12cfa2327))
- **2d:** construct lines using signals
  ([#133](https://github.com/motion-canvas/motion-canvas/issues/133))
  ([2968a24](https://github.com/motion-canvas/motion-canvas/commit/2968a2426564469fb4f4343fe71a6d30e95361f2))
- **2d:** improve property declarations
  ([27e7d26](https://github.com/motion-canvas/motion-canvas/commit/27e7d267ee91bf1e8ca79686b6ec31347f9f4d41))
- **2d:** improve Rect corner radius
  ([#120](https://github.com/motion-canvas/motion-canvas/issues/120))
  ([b471fe0](https://github.com/motion-canvas/motion-canvas/commit/b471fe0e37c0a426d3af8299c9c3c22539e7df05))
- **2d:** simplify layout prop
  ([c24cb12](https://github.com/motion-canvas/motion-canvas/commit/c24cb12a22b7c85fdfb051917fa9ee1e0911717c))
- **2d:** unify desired sizes
  ([#118](https://github.com/motion-canvas/motion-canvas/issues/118))
  ([401a799](https://github.com/motion-canvas/motion-canvas/commit/401a79946b034a96b9abff2f3fb5efd6cc9080f3))
- add advanced caching
  ([#69](https://github.com/motion-canvas/motion-canvas/issues/69))
  ([2a644c9](https://github.com/motion-canvas/motion-canvas/commit/2a644c9315acfcc5280a5eacc9904df140a61e4f))
- add base class for shapes
  ([#67](https://github.com/motion-canvas/motion-canvas/issues/67))
  ([d38c172](https://github.com/motion-canvas/motion-canvas/commit/d38c1724e129c553739cbfc27c4e5cd8f737f067))
- add basic logger
  ([#88](https://github.com/motion-canvas/motion-canvas/issues/88))
  ([3d82e86](https://github.com/motion-canvas/motion-canvas/commit/3d82e863af3dc88b3709adbcd0b84e790d05c3b8)),
  closes [#17](https://github.com/motion-canvas/motion-canvas/issues/17)
- add basic transform to Node class
  ([#83](https://github.com/motion-canvas/motion-canvas/issues/83))
  ([9e114c8](https://github.com/motion-canvas/motion-canvas/commit/9e114c8830a99c78e6a4fd9265b0e7552758af14))
- add cloning ([#80](https://github.com/motion-canvas/motion-canvas/issues/80))
  ([47d7a0f](https://github.com/motion-canvas/motion-canvas/commit/47d7a0fa5da9a03d8ed91557db651f6f960e28b1))
- add CodeBlock component based on code-fns to 2D
  ([#78](https://github.com/motion-canvas/motion-canvas/issues/78))
  ([ad346f1](https://github.com/motion-canvas/motion-canvas/commit/ad346f118d63b1e321ec315e1c70b925670124a1))
- add default renderer
  ([#63](https://github.com/motion-canvas/motion-canvas/issues/63))
  ([9255490](https://github.com/motion-canvas/motion-canvas/commit/92554900965fe088538f5e703dbab2fd84f904d7)),
  closes [#56](https://github.com/motion-canvas/motion-canvas/issues/56)
  [#58](https://github.com/motion-canvas/motion-canvas/issues/58)
- add Grid node
  ([e1f83da](https://github.com/motion-canvas/motion-canvas/commit/e1f83da1f43d20d392df4acb11e3df9cc457585d))
- add inspection
  ([#82](https://github.com/motion-canvas/motion-canvas/issues/82))
  ([4d7f2ae](https://github.com/motion-canvas/motion-canvas/commit/4d7f2aee6daeda1a2146b632dfdc28b455295776))
- add markdown logs
  ([#138](https://github.com/motion-canvas/motion-canvas/issues/138))
  ([e42447a](https://github.com/motion-canvas/motion-canvas/commit/e42447a0c07a8192c06d21c5f1801f0266279075))
- add missing layout props
  ([#72](https://github.com/motion-canvas/motion-canvas/issues/72))
  ([f808a56](https://github.com/motion-canvas/motion-canvas/commit/f808a562b192fd03dba4b0d353284db344d6a80b))
- add node spawners
  ([#149](https://github.com/motion-canvas/motion-canvas/issues/149))
  ([da18a4e](https://github.com/motion-canvas/motion-canvas/commit/da18a4e24104022a84ecd6cec1666b520186058f))
- add polyline ([#84](https://github.com/motion-canvas/motion-canvas/issues/84))
  ([4ceaf84](https://github.com/motion-canvas/motion-canvas/commit/4ceaf842915ac43d81f292c58a4dc73a8d1bb8e9))
- add random number generator
  ([#116](https://github.com/motion-canvas/motion-canvas/issues/116))
  ([d505312](https://github.com/motion-canvas/motion-canvas/commit/d5053123eef308c7a2a61d92b6e76c637f4ed0b8)),
  closes [#14](https://github.com/motion-canvas/motion-canvas/issues/14)
- add reparent helper
  ([80b95a9](https://github.com/motion-canvas/motion-canvas/commit/80b95a9ce89d4a2eeea7e467257486e961602d69))
- add Text and Image components
  ([#70](https://github.com/motion-canvas/motion-canvas/issues/70))
  ([85c7dcd](https://github.com/motion-canvas/motion-canvas/commit/85c7dcdb4f8ca2f0bfb03950c85a8d6f6652fcdf))
- add video node
  ([#86](https://github.com/motion-canvas/motion-canvas/issues/86))
  ([f4aa654](https://github.com/motion-canvas/motion-canvas/commit/f4aa65437a18cc85b00199f80cd5e04654c00c4b))
- better dependencies between packages
  ([#152](https://github.com/motion-canvas/motion-canvas/issues/152))
  ([a0a37b3](https://github.com/motion-canvas/motion-canvas/commit/a0a37b3645fcb91206e65fd0a95b2f486b308c75))
- better dependencies between packages
  ([#153](https://github.com/motion-canvas/motion-canvas/issues/153))
  ([59a73d4](https://github.com/motion-canvas/motion-canvas/commit/59a73d49a7b92c416e1f836a0f53bb676e9f924b))
- **core:** switch to vitest
  ([#99](https://github.com/motion-canvas/motion-canvas/issues/99))
  ([762eeb0](https://github.com/motion-canvas/motion-canvas/commit/762eeb0a99c2f378d20dbd147f815ba6736099d9)),
  closes [#48](https://github.com/motion-canvas/motion-canvas/issues/48)
- filter reordering
  ([#119](https://github.com/motion-canvas/motion-canvas/issues/119))
  ([2398d0f](https://github.com/motion-canvas/motion-canvas/commit/2398d0f9d57f36b47c9c66a988ca5607e9a3a30e))
- implement absolute scale setter
  ([842079a](https://github.com/motion-canvas/motion-canvas/commit/842079a6547af4032719c85837df3db7c1c6d30a))
- improve async signals
  ([#156](https://github.com/motion-canvas/motion-canvas/issues/156))
  ([db27b9d](https://github.com/motion-canvas/motion-canvas/commit/db27b9d5fb69a88f42afd98c86c4a1cdceb88ea1))
- introduce basic caching
  ([#68](https://github.com/motion-canvas/motion-canvas/issues/68))
  ([6420d36](https://github.com/motion-canvas/motion-canvas/commit/6420d362d0e4ae058f55b6ff6bb2a3a32dec559b))
- merge properties and signals
  ([#124](https://github.com/motion-canvas/motion-canvas/issues/124))
  ([da3ba83](https://github.com/motion-canvas/motion-canvas/commit/da3ba83d82ee74f5a5c3631b07597f08cdf9e8e4))
- minor improvements
  ([403c7c2](https://github.com/motion-canvas/motion-canvas/commit/403c7c27ad969880a14c498ec6cefb9e7e7b7544))
- minor improvements
  ([#77](https://github.com/motion-canvas/motion-canvas/issues/77))
  ([7c6e584](https://github.com/motion-canvas/motion-canvas/commit/7c6e584aca353c9af55f0acb61b32b5f99727dba))
- navigate to scene and node source
  ([#144](https://github.com/motion-canvas/motion-canvas/issues/144))
  ([86d495d](https://github.com/motion-canvas/motion-canvas/commit/86d495d01a9f8f0a58e676fedb6df9c12a14d14a))
- new animator ([#91](https://github.com/motion-canvas/motion-canvas/issues/91))
  ([d85f2f8](https://github.com/motion-canvas/motion-canvas/commit/d85f2f8a54c0f8bbfbc451884385f30e5b3ec206))
- signal error handling
  ([#89](https://github.com/motion-canvas/motion-canvas/issues/89))
  ([472ac65](https://github.com/motion-canvas/motion-canvas/commit/472ac65938b804a6b698c8522ec0c3b6bdbcf1b1))
- simplify size access
  ([#65](https://github.com/motion-canvas/motion-canvas/issues/65))
  ([3315e64](https://github.com/motion-canvas/motion-canvas/commit/3315e64641e9778bc48ea3fb707e3c0eeb581dfe))
- simplify size access further
  ([#66](https://github.com/motion-canvas/motion-canvas/issues/66))
  ([9091a5e](https://github.com/motion-canvas/motion-canvas/commit/9091a5e05d8fadf72c50832c7c4467ac4424b72c))
- switch to signals
  ([#64](https://github.com/motion-canvas/motion-canvas/issues/64))
  ([d22d237](https://github.com/motion-canvas/motion-canvas/commit/d22d23728597e6fa82ea5c5a99a6c0a56819bded))
- turn Layout into node
  ([#75](https://github.com/motion-canvas/motion-canvas/issues/75))
  ([cdf8dc0](https://github.com/motion-canvas/motion-canvas/commit/cdf8dc0a35522482dee2dd78a69606b79f52246e))
- unify core types
  ([#71](https://github.com/motion-canvas/motion-canvas/issues/71))
  ([9c5853d](https://github.com/motion-canvas/motion-canvas/commit/9c5853d8bc65204693c38109a25d1fefd44241b7))
- unify references and signals
  ([#137](https://github.com/motion-canvas/motion-canvas/issues/137))
  ([063aede](https://github.com/motion-canvas/motion-canvas/commit/063aede0842f948d2c6704c6edd426e954bb4668))

### Reverts

- ci(release): 1.0.1 [skip ci]
  ([#175](https://github.com/motion-canvas/motion-canvas/issues/175))
  ([161a046](https://github.com/motion-canvas/motion-canvas/commit/161a04647ecdc8203daf2d887a6a44c79a92ee20))
- ci(release): 2.0.0 [skip ci]
  ([#176](https://github.com/motion-canvas/motion-canvas/issues/176))
  ([551096b](https://github.com/motion-canvas/motion-canvas/commit/551096bf636a791ea7c7c1d38d8e03c360433008))

### BREAKING CHANGES

- remove legacy package
