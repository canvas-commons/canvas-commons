export default `A node in this layout takes its size from a node that this layout
sizes. The two depend on each other, so neither has a size. This happens when
a \`reactiveClone()\` sits in the layout of its source, or when a size is a
function of a node inside the same layout.

Use one of these instead:

- \`clone()\` or \`snapshotClone()\` for a copy that sits in the same layout.
- Add the reactive clone outside the layout that sizes its source.
- Set \`layout={false}\` on the reactive clone.

The node that read the size is sized by its content until you set the property again.

[Learn more](https://canvascommons.io/docs/layouts) about layouts.
`;
