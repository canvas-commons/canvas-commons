import {LiteElement} from 'mathjax-full/js/adaptors/lite/Element.js';
import {liteAdaptor} from 'mathjax-full/js/adaptors/liteAdaptor.js';
import {RegisterHTMLHandler} from 'mathjax-full/js/handlers/html.js';
import {TeX} from 'mathjax-full/js/input/tex.js';
import {AllPackages} from 'mathjax-full/js/input/tex/AllPackages.js';
import {mathjax} from 'mathjax-full/js/mathjax.js';
import {SVG} from 'mathjax-full/js/output/svg.js';
import {OptionList} from 'mathjax-full/js/util/Options.js';

const Adaptor = liteAdaptor();
RegisterHTMLHandler(Adaptor);

const TexInputJax = new TeX({packages: AllPackages});
const SvgOutputJax = new SVG({fontCache: 'local'});
const JaxDocument = mathjax.document('', {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  InputJax: TexInputJax,
  // eslint-disable-next-line @typescript-eslint/naming-convention
  OutputJax: SvgOutputJax,
});

// MathJax sizes the root <svg> in `ex` of its own font. A browser resolves `ex`
// from the x-height of the container font, which differs between platforms.
const EX_TO_EM = SvgOutputJax.font.params.x_height;

function rootExToEm(svg: string): string {
  const rootTagEnd = svg.indexOf('>') + 1;
  const rootTag = svg
    .slice(0, rootTagEnd)
    .replace(
      /(-?[\d.]+)ex/g,
      (_, value: string) => `${Number(value) * EX_TO_EM}em`,
    );
  return rootTag + svg.slice(rootTagEnd);
}

// The pixels per ex that MathJax lays out with when the options name none.
const MATHJAX_EX = 8;

// MathJax gives a formula with tags the width of its container and leaves the
// overflow of its nested viewports to a stylesheet. A Latex node is as wide as
// MathJax needs to center the formula clear of its tags.
function fitContainer(container: LiteElement, ex: number) {
  const [root, ...viewports] = Adaptor.tags(container, 'svg');
  if (!root || Adaptor.getAttribute(root, 'width') !== '100%') return;

  const width = parseFloat(Adaptor.getStyle(root, 'min-width'));
  const height = parseFloat(Adaptor.getAttribute(root, 'height'));
  Adaptor.setAttribute(root, 'width', `${width}ex`);
  Adaptor.setAttribute(root, 'viewBox', `0 0 ${width * ex} ${height * ex}`);
  for (const viewport of viewports) {
    Adaptor.setAttribute(viewport, 'overflow', 'visible');
  }
}

export function convertTex(tex: string, options: OptionList): string {
  // Labels and equation numbers belong to one formula; macros stay shared.
  TexInputJax.reset();
  const container: LiteElement = JaxDocument.convert(tex, options);
  fitContainer(
    container,
    typeof options.ex === 'number' ? options.ex : MATHJAX_EX,
  );
  return rootExToEm(Adaptor.innerHTML(container));
}

export const MAX_TEX_REPAIRS = 4;

export function repairTex(tex: string, error: string): string | null {
  if (/^Missing (argument for|superscript or subscript)/.test(error)) {
    return `${tex}{\\quad}`;
  }

  const unclosed = error.match(/^Missing \\end\{(.*?)\}/);
  return unclosed ? `${tex}\\end{${unclosed[1]}}` : null;
}

/** Balance the left and right pairs and the braces of a fragment. */
export function balanceTex(subTex: string): string {
  let tex = subTex.trim();
  if (tex === '\\substack') tex = '\\quad';

  const numLeft = tex.match(/\\left[()[\]|.\\]/g)?.length ?? 0;
  const numRight = tex.match(/\\right[()[\]|.\\]/g)?.length ?? 0;
  if (numLeft !== numRight) {
    tex = tex.replace(/\\left/g, '\\big').replace(/\\right/g, '\\big');
  }

  const bracesLeft = tex.match(/((?<!\\)|(?<=\\\\)){/g)?.length ?? 0;
  const bracesRight = tex.match(/((?<!\\)|(?<=\\\\))}/g)?.length ?? 0;

  if (bracesLeft < bracesRight) {
    tex = '{'.repeat(bracesRight - bracesLeft) + tex;
  } else if (bracesRight < bracesLeft) {
    tex += '}'.repeat(bracesLeft - bracesRight);
  }
  return tex;
}
