import {
  BBox,
  Matrix2D,
  PossibleSpacing,
  RAD2DEG,
  SignalValue,
  Vector2,
  useLogger,
} from '@canvas-commons/core';
import {PossibleCanvasStyle} from '../partials';
import type {SVGDocumentData, SVGShapeData} from './SVG';
import type {ShapeProps} from './Shape';

/** Convert the children of a parsed `<svg>` root into shape data. */
export function parseSVGRoot(svgRoot: SVGSVGElement): SVGDocumentData {
  let viewBox = new BBox();
  let size = new Vector2();

  const hasViewBox = svgRoot.hasAttribute('viewBox');
  const hasSize =
    svgRoot.hasAttribute('width') || svgRoot.hasAttribute('height');

  if (hasViewBox) {
    const {x, y, width, height} = svgRoot.viewBox.baseVal;
    viewBox = new BBox(x, y, width, height);

    if (!hasSize) size = viewBox.size;
  }

  if (hasSize) {
    size = new Vector2(
      svgRoot.width.baseVal.value,
      svgRoot.height.baseVal.value,
    );

    if (!hasViewBox) viewBox = new BBox(0, 0, size.width, size.height);
  }

  if (!hasViewBox && !hasSize) {
    viewBox = new BBox(svgRoot.getBBox());
    size = viewBox.size;
  }

  const scale = size.div(viewBox.size);
  const center = viewBox.center;

  const rootTransform = new DOMMatrix()
    .scaleSelf(scale.x, scale.y)
    .translateSelf(-center.x, -center.y);

  const nodes = Array.from(
    extractGroupNodes(
      svgRoot,
      svgRoot,
      rootTransform,
      getElementStyle(svgRoot, {}),
      viewBox.size,
    ),
  );

  return {size, nodes};
}

/**
 * Get position, rotation, scale and skew from Matrix transformation as Shape
 * properties.
 *
 * A node applies skew last, so a QR decomposition keeps the shear.
 *
 * @param transform - Matrix transformation
 * @returns CanvasCommons Shape properties
 */
export function getMatrixTransformation(transform: DOMMatrix): ShapeProps {
  const matrix = new Matrix2D(transform);
  const scaleX = matrix.x.magnitude;
  const degenerate = scaleX === 0;

  return {
    position: matrix.translation,
    rotation: matrix.rotation,
    scale: {
      x: scaleX,
      y: degenerate ? matrix.y.magnitude : matrix.determinant / scaleX,
    },
    skew: {
      x: degenerate
        ? 0
        : Math.atan(matrix.x.dot(matrix.y) / (scaleX * scaleX)) * RAD2DEG,
      y: 0,
    },
  };
}

/**
 * Convert an SVG color into a Canvas Commons color.
 * @param color - SVG color.
 * @returns Canvas Commons color.
 */
export function processSVGColor(
  color: SignalValue<PossibleCanvasStyle> | undefined,
): SignalValue<PossibleCanvasStyle> | undefined {
  if (color === 'transparent' || color === 'none') {
    return null;
  }

  return color;
}

/**
 * Get the final transformation matrix for the given SVG element.
 * @param element - SVG element.
 * @param parentTransform - The transformation matrix of the parent.
 */
function getElementTransformation(
  element: SVGGraphicsElement,
  parentTransform: DOMMatrix,
  viewport: Vector2,
) {
  const transform = element.transform.baseVal.consolidate();
  const transformMatrix = (
    transform ? parentTransform.multiply(transform.matrix) : parentTransform
  ).translate(
    parseLengthAttribute(element, 'x', viewport.width),
    parseLengthAttribute(element, 'y', viewport.height),
  );
  return transformMatrix;
}

function parseLineCap(name: string | null): CanvasLineCap | null {
  if (!name) return null;
  if (name === 'butt' || name === 'round' || name === 'square') return name;

  useLogger().warn(`SVG: invalid line cap "${name}"`);
  return null;
}

function parseLineJoin(name: string | null): CanvasLineJoin | null {
  if (!name) return null;
  if (name === 'bevel' || name === 'miter' || name === 'round') return name;

  if (name === 'arcs' || name === 'miter-clip') {
    useLogger().warn(`SVG: line join is not supported "${name}"`);
  } else {
    useLogger().warn(`SVG: invalid line join "${name}"`);
  }
  return null;
}

function parseLineDash(value: string | null): number[] | null {
  if (!value) return null;

  const list = value.split(/,|\s+/);
  if (list.findIndex(str => str.endsWith('%')) > 0) {
    useLogger().warn(`SVG: percentage line dash are ignored`);
    return null;
  }
  return list.map(str => parseFloat(str));
}

function parseDashOffset(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) {
    useLogger().warn(`SVG: percentage line dash offset are ignored`);
  }
  return parseFloat(trimmed);
}

function parseOpacity(value: string | null): number | null {
  if (!value) return null;
  if (value.endsWith('%')) return parseFloat(value) / 100;
  return parseFloat(value);
}

/** Read a presentation property, preferring `style` over the attribute. */
function getPresentationProperty(
  element: SVGGraphicsElement,
  name: string,
): string | null {
  return element.style.getPropertyValue(name) || element.getAttribute(name);
}

/**
 * Convert the SVG element's style to a Canvas Commons Shape properties.
 * @param element - An SVG element whose style should be converted.
 * @param inheritedStyle - The parent style that should be inherited.
 */
export function getElementStyle(
  element: SVGGraphicsElement,
  inheritedStyle: ShapeProps,
): ShapeProps {
  const lineWidth = getPresentationProperty(element, 'stroke-width');

  return {
    fill: getPresentationProperty(element, 'fill') ?? inheritedStyle.fill,
    stroke: getPresentationProperty(element, 'stroke') ?? inheritedStyle.stroke,
    lineWidth:
      lineWidth === null ? inheritedStyle.lineWidth : parseFloat(lineWidth),
    lineCap:
      parseLineCap(getPresentationProperty(element, 'stroke-linecap')) ??
      inheritedStyle.lineCap,
    lineJoin:
      parseLineJoin(getPresentationProperty(element, 'stroke-linejoin')) ??
      inheritedStyle.lineJoin,
    lineDash:
      parseLineDash(getPresentationProperty(element, 'stroke-dasharray')) ??
      inheritedStyle.lineDash,
    lineDashOffset:
      parseDashOffset(getPresentationProperty(element, 'stroke-dashoffset')) ??
      inheritedStyle.lineDashOffset,
    opacity:
      parseOpacity(getPresentationProperty(element, 'opacity')) ??
      inheritedStyle.opacity,
    layout: false,
  };
}

/**
 * Extract `SVGShapeData` list from the SVG element's children.
 * This will not extract the current element's shape.
 * @param element - An element whose children will be extracted.
 * @param svgRoot - The SVG root ("svg" tag) of the element.
 * @param parentTransform - The transformation matrix applied to the parent.
 * @param inheritedStyle - The style of the current SVG `element` that the children should inherit.
 * @param viewport - The size of the nearest viewport, which percentages refer to.
 */
function* extractGroupNodes(
  element: SVGElement,
  svgRoot: Element,
  parentTransform: DOMMatrix,
  inheritedStyle: ShapeProps,
  viewport: Vector2,
): Generator<SVGShapeData> {
  for (const child of element.children) {
    if (!(child instanceof SVGGraphicsElement)) continue;

    yield* extractElementNodes(
      child,
      svgRoot,
      parentTransform,
      inheritedStyle,
      viewport,
    );
  }
}

/**
 * Extract the shapes of a nested `<svg>`, each wrapped in a clip of the
 * viewport under the shape's own id.
 */
function* extractViewportNodes(
  element: SVGSVGElement,
  svgRoot: Element,
  transformMatrix: DOMMatrix,
  style: ShapeProps,
  parentViewport: Vector2,
): Generator<SVGShapeData> {
  const width = parseLengthAttribute(
    element,
    'width',
    parentViewport.width,
    '100%',
  );
  const height = parseLengthAttribute(
    element,
    'height',
    parentViewport.height,
    '100%',
  );

  let viewport = new DOMMatrix();
  let viewportSize = new Vector2(width, height);
  if (element.hasAttribute('viewBox')) {
    const vb = element.viewBox.baseVal;
    if (vb.width <= 0 || vb.height <= 0) {
      useLogger().warn(
        `SVG: nested <svg> has an invalid viewBox and is skipped`,
      );
      return;
    }
    viewport = viewBoxTransform(
      new BBox(vb.x, vb.y, vb.width, vb.height),
      new Vector2(width, height),
      element.getAttribute('preserveAspectRatio'),
    );
    viewportSize = new Vector2(vb.width, vb.height);
  }

  const overflow = getPresentationProperty(element, 'overflow');
  const clips = overflow !== 'visible' && overflow !== 'auto';
  if (clips && (width <= 0 || height <= 0)) {
    useLogger().warn(`SVG: nested <svg> has no size to clip to and is skipped`);
    return;
  }
  if (!clips) {
    yield* extractGroupNodes(
      element,
      svgRoot,
      transformMatrix.multiply(viewport),
      style,
      viewportSize,
    );
    return;
  }

  const clip = {
    width,
    height,
    clip: true,
    fill: null,
    stroke: null,
    layout: false,
    ...getMatrixTransformation(
      transformMatrix.translate(width / 2, height / 2),
    ),
  };
  const shapes = extractGroupNodes(
    element,
    svgRoot,
    new DOMMatrix().translate(-width / 2, -height / 2).multiply(viewport),
    style,
    viewportSize,
  );
  for (const shape of shapes) {
    yield {id: shape.id, kind: 'rect', props: clip, children: [shape]};
  }
}

/** Map a viewBox onto a viewport the way `preserveAspectRatio` says. */
function viewBoxTransform(
  viewBox: BBox,
  size: Vector2,
  preserveAspectRatio: string | null,
): DOMMatrix {
  const [align = 'xMidYMid', fit = 'meet'] = (preserveAspectRatio ?? '')
    .trim()
    .split(/\s+/)
    .filter(word => word !== '' && word !== 'defer');
  let scale = size.div(viewBox.size);
  if (align !== 'none') {
    const uniform =
      fit === 'slice' ? Math.max(scale.x, scale.y) : Math.min(scale.x, scale.y);
    scale = new Vector2(uniform);
  }
  const slack = size.sub(viewBox.size.mul(scale));
  const [, alignX, alignY] =
    align.match(/^x(Min|Mid|Max)Y(Min|Mid|Max)$/) ?? [];
  const share = (part: string | undefined) =>
    part === 'Mid' ? 0.5 : part === 'Max' ? 1 : 0;
  return new DOMMatrix()
    .translate(slack.x * share(alignX), slack.y * share(alignY))
    .scale(scale.x, scale.y)
    .translate(-viewBox.x, -viewBox.y);
}

/** Parse a length attribute, resolving a percentage against `reference`. */
function parseLengthAttribute(
  element: SVGElement,
  name: string,
  reference: number,
  fallback = '0',
): number {
  const value = (element.getAttribute(name) ?? fallback).trim();
  const number = parseFloat(value);
  return value.endsWith('%') ? (number / 100) * reference : number;
}

/**
 * Parse a number from an SVG element attribute.
 * @param element - SVG element whose attribute will be parsed.
 * @param name - The name of the attribute to parse.
 * @returns a parsed number or `0` if the attribute is not defined.
 */
function parseNumberAttribute(element: SVGElement, name: string): number {
  return parseFloat(element.getAttribute(name) ?? '0');
}

/**
 * Extract `SVGShapeData` list from the SVG element.
 * This will also recursively extract shapes from its children.
 * @param child - An SVG element to extract.
 * @param svgRoot - The SVG root ("svg" tag) of the element.
 * @param parentTransform - The transformation matrix applied to the parent.
 * @param inheritedStyle - The style of the parent SVG element that the element should inherit.
 * @param viewport - The size of the nearest viewport, which percentages refer to.
 */
function* extractElementNodes(
  child: SVGGraphicsElement,
  svgRoot: Element,
  parentTransform: DOMMatrix,
  inheritedStyle: ShapeProps,
  viewport: Vector2,
): Generator<SVGShapeData> {
  const transformMatrix = getElementTransformation(
    child,
    parentTransform,
    viewport,
  );
  const style = getElementStyle(child, inheritedStyle);
  const id = child.id ?? '';
  if (child.tagName === 'g' || child.tagName === 'a') {
    yield* extractGroupNodes(child, svgRoot, transformMatrix, style, viewport);
  } else if (child.tagName === 'svg' && child instanceof SVGSVGElement) {
    yield* extractViewportNodes(
      child,
      svgRoot,
      transformMatrix,
      style,
      viewport,
    );
  } else if (child.tagName === 'use') {
    const href = child instanceof SVGUseElement ? child.href.baseVal : '';
    const hrefElement = href ? svgRoot.querySelector(href) : null;
    if (!(hrefElement instanceof SVGGraphicsElement)) {
      useLogger().warn(`invalid SVG use tag. element "${child.outerHTML}"`);
      return;
    }

    yield* extractElementNodes(
      hrefElement,
      svgRoot,
      transformMatrix,
      inheritedStyle,
      viewport,
    );
  } else if (child.tagName === 'path') {
    const data = child.getAttribute('d');
    if (!data) {
      useLogger().warn('blank path data at ' + child.id);
      return;
    }
    const transformation = transformMatrix;
    yield {
      id: id || 'path',
      kind: 'path',
      props: {
        data,
        ...getMatrixTransformation(transformation),
        ...style,
      },
    };
  } else if (child.tagName === 'rect') {
    const width = parseNumberAttribute(child, 'width');
    const height = parseNumberAttribute(child, 'height');
    const rx = parseNumberAttribute(child, 'rx');
    const ry = parseNumberAttribute(child, 'ry');

    const bbox = new BBox(0, 0, width, height);
    const center = bbox.center;
    const transformation = transformMatrix.translate(center.x, center.y);

    yield {
      id: id || 'rect',
      kind: 'rect',
      props: {
        width,
        height,
        radius: [rx, ry],
        ...getMatrixTransformation(transformation),
        ...style,
      },
    };
  } else if (['circle', 'ellipse'].includes(child.tagName)) {
    const cx = parseNumberAttribute(child, 'cx');
    const cy = parseNumberAttribute(child, 'cy');
    const size: PossibleSpacing =
      child.tagName === 'circle'
        ? parseNumberAttribute(child, 'r') * 2
        : [
            parseNumberAttribute(child, 'rx') * 2,
            parseNumberAttribute(child, 'ry') * 2,
          ];

    const transformation = transformMatrix.translate(cx, cy);

    yield {
      id: id || child.tagName,
      kind: 'circle',
      props: {
        size,
        ...style,
        ...getMatrixTransformation(transformation),
      },
    };
  } else if (['line', 'polyline', 'polygon'].includes(child.tagName)) {
    const numbers =
      child.tagName === 'line'
        ? ['x1', 'y1', 'x2', 'y2'].map(attr =>
            parseNumberAttribute(child, attr),
          )
        : (child.getAttribute('points')?.match(/-?[\d.e+-]+/g) ?? []).map(
            value => parseFloat(value),
          );
    const points: Vector2[] = [];
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      points.push(new Vector2(numbers[i], numbers[i + 1]));
    }
    if (child.tagName === 'polygon' && points.length > 0) {
      points.push(points[0]);
    }

    yield {
      id: id || child.tagName,
      kind: 'line',
      props: {
        points,
        ...style,
        ...getMatrixTransformation(transformMatrix),
      },
    };
  } else if (child.tagName === 'image') {
    const x = parseNumberAttribute(child, 'x');
    const y = parseNumberAttribute(child, 'y');
    const width = parseNumberAttribute(child, 'width');
    const height = parseNumberAttribute(child, 'height');
    const href = child.getAttribute('href') ?? '';

    const bbox = new BBox(x, y, width, height);
    const center = bbox.center;
    const transformation = transformMatrix.translate(center.x, center.y);

    yield {
      id: id || child.tagName,
      kind: 'image',
      props: {
        src: href,
        ...style,
        ...getMatrixTransformation(transformation),
      },
    };
  }
}
