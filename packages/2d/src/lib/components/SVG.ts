import {
  BBox,
  Matrix2D,
  PossibleSpacing,
  RAD2DEG,
  SerializedVector2,
  SignalValue,
  SimpleSignal,
  ThreadGenerator,
  TimingFunction,
  TweenerResult,
  Vector2,
  all,
  clampRemap,
  createSignal,
  delay,
  easeInOutSine,
  isReactive,
  lazy,
  threadable,
  useLogger,
} from '@canvas-commons/core';
import {computed, signal} from '../decorators';
import {PathMorpher, defaultMorpher} from '../morphers';
import {DesiredLength, PossibleCanvasStyle} from '../partials';
import {applyTransformDiff, getTransformDiff} from '../utils/diff';
import {getDomContainer} from '../utils/domContainer';
import {RecentCache} from '../utils/RecentCache';
import {Circle, CircleProps} from './Circle';
import {Img, ImgProps} from './Img';
import {Layout} from './Layout';
import {Line, LineProps} from './Line';
import {Node} from './Node';
import {Path, PathProps} from './Path';
import {Rect, RectProps} from './Rect';
import {Shape, ShapeProps} from './Shape';

// A reactive svg string makes a new document on every frame it changes.
const MAX_DOCUMENTS = 256;
// The parts of a morph's progress in which shapes change and fade.
const MORPH_START = 0.2;
const MORPH_END = 0.8;
const FADE_OVERLAP = 0.15;

/**
 * Represent SVG shape.
 * This only used single time because `node` may have reference to parent SVG renderer.
 */
export interface SVGShape {
  id: string;
  shape: Node;
  children?: SVGShape[];
}

/** What every kind of {@link SVGShapeData} holds. */
export interface SVGShapeDataBase {
  id: string;
  children?: SVGShapeData[];
}

/**
 * Data of SVGShape, keyed by the kind of node it builds.
 * This can used many times  because it do not reference parent SVG.
 * This must build into SVGShape
 */
export type SVGShapeData = SVGShapeDataBase &
  (
    | {kind: 'path'; props: PathProps}
    | {kind: 'rect'; props: RectProps}
    | {kind: 'circle'; props: CircleProps}
    | {kind: 'line'; props: LineProps}
    | {kind: 'image'; props: ImgProps}
  );

/**
 * Represent SVG document that contains SVG shapes.
 * This only used single time because `nodes` have reference to parent SVG renderer.
 */
export interface SVGDocument {
  size: Vector2;
  nodes: SVGShape[];
}

/**
 * Data of SVGDocument.
 * This can used many times because it do not reference parent SVG.
 * This must build into SVGDocument
 */
export interface SVGDocumentData {
  size: Vector2;
  nodes: SVGShapeData[];
}

export interface SVGProps extends ShapeProps {
  svg: SignalValue<string>;
  morpher?: PathMorpher;
}

/** A morph in flight: the shapes it draws and the document size it left. */
interface SVGMorph {
  progress: SimpleSignal<number>;
  shapes: SVGShape[];
  from: Vector2;
}

/**
A Node for drawing and animating SVG images.

@remarks
If you're not interested in animating SVG, you can use {@link Img} instead.
 */
export class SVG extends Shape {
  @lazy(() => {
    const element = document.createElement('div');
    getDomContainer().appendChild(element);
    return element;
  })
  protected static containerElement: HTMLDivElement;
  private static svgNodesPool = new RecentCache<SVGDocumentData>(MAX_DOCUMENTS);

  /**
   * SVG string to be rendered
   */
  @signal()
  declare public readonly svg: SimpleSignal<string, this>;

  /**
   * Child to wrap all SVG node
   */
  public wrapper: Node;

  protected readonly morpher: PathMorpher;

  /** The morphs in flight; the last one is drawn. The svg is their target. */
  private readonly morphs = createSignal<readonly SVGMorph[]>([]);

  public constructor(props: SVGProps) {
    const {morpher, ...rest} = props;
    super(rest);
    this.morpher = morpher ?? defaultMorpher();
    this.wrapper = new Node({});
    this.wrapper.children(this.drawnNodes);
    this.wrapper.scale(this.wrapperScale);
    this.addOwned(this.wrapper);
  }

  /**
   * Get all SVG nodes with the given id.
   * @param id - An id to query.
   */
  public getChildrenById(id: string) {
    const drawn = (shapes: SVGShape[]): SVGShape[] =>
      shapes.flatMap(shape =>
        shape.children ? drawn(shape.children) : [shape],
      );
    return drawn(this.document().nodes)
      .filter(node => node.id === id)
      .map(({shape}) => shape);
  }

  protected override desiredSize(): SerializedVector2<DesiredLength> {
    const docSize = this.drawnDocumentSize();
    const scale = this.calculateWrapperScale(
      docSize,
      super.desiredSize() as SerializedVector2<number | null>,
    );
    return docSize.mul(scale);
  }

  protected getCurrentSize() {
    return {
      x: this.width.isInitial() ? null : this.width(),
      y: this.height.isInitial() ? null : this.height(),
    };
  }

  protected calculateWrapperScale(
    documentSize: Vector2,
    parentSize: SerializedVector2<number | null>,
  ) {
    const result = new Vector2(1, 1);
    if (parentSize.x && parentSize.y) {
      result.x = parentSize.x / documentSize.width;
      result.y = parentSize.y / documentSize.height;
    } else if (parentSize.x && !parentSize.y) {
      result.x = parentSize.x / documentSize.width;
      result.y = result.x;
    } else if (!parentSize.x && parentSize.y) {
      result.y = parentSize.y / documentSize.height;
      result.x = result.y;
    }
    return result;
  }

  /**
   * Convert `SVGDocumentData` to `SVGDocument`.
   * @param data - `SVGDocumentData` to convert.
   */
  protected buildDocument(data: SVGDocumentData): SVGDocument {
    return {
      size: data.size,
      nodes: data.nodes.map(ch => this.buildShape(ch)),
    };
  }

  /**
   * Convert `SVGShapeData` to `SVGShape`.
   * @param data - `SVGShapeData` to convert.
   */
  protected buildShape(data: SVGShapeData): SVGShape {
    const built = data.children?.map(ch => this.buildShape(ch));
    return {
      id: data.id,
      shape: this.buildNode(
        data,
        built?.map(ch => ch.shape),
      ),
      children: built,
    };
  }

  private buildNode(data: SVGShapeData, children: Node[] | undefined): Node {
    const style = this.elementStyle(data.props);
    switch (data.kind) {
      case 'path':
        return new Path({...data.props, ...style, children});
      case 'rect':
        return new Rect({...data.props, ...style, children});
      case 'circle':
        return new Circle({...data.props, ...style, children});
      case 'line':
        return new Line({...data.props, ...style, children});
      case 'image':
        return new Img({...data.props, ...style, children});
    }
  }

  /**
   * Convert an SVG string to `SVGDocument`.
   * @param svg - An SVG string to be parsed.
   */
  protected parseSVG(svg: string): SVGDocument {
    return this.buildDocument(SVG.parseSVGData(svg));
  }

  /**
   * Create a tweening list to tween between two SVG nodes.
   * @param from - The initial node,
   * @param to - The final node.
   * @param duration - The duration of the tween.
   * @param timing - The timing function.
   */
  protected *generateTransformer(
    from: Node,
    to: Node,
    duration: number,
    timing: TimingFunction,
  ): Generator<ThreadGenerator> {
    yield from.position(to.position(), duration, timing);
    yield from.scale(to.scale(), duration, timing);
    yield from.rotation(to.rotation(), duration, timing);
    yield from.skew(to.skew(), duration, timing);
    yield from.opacity(to.opacity(), duration, timing);
    if (
      from instanceof Path &&
      to instanceof Path &&
      from.data() !== to.data()
    ) {
      const toData = to.data();
      const interpolator = this.morpher.createInterpolator(from.data(), toData);

      yield from.data(toData, duration, timing, (_from, _to, value) =>
        interpolator(value),
      );
    }
    if (from instanceof Layout && to instanceof Layout) {
      yield from.size(to.size(), duration, timing);
    }
    if (from instanceof Shape && to instanceof Shape) {
      yield from.fill(to.fill(), duration, timing);
      yield from.stroke(to.stroke(), duration, timing);
      yield from.lineWidth(to.lineWidth(), duration, timing);
    }

    const fromChildren = from.children();
    const toChildren = to.children();
    for (let i = 0; i < Math.min(fromChildren.length, toChildren.length); i++) {
      yield* this.generateTransformer(
        fromChildren[i],
        toChildren[i],
        duration,
        timing,
      );
    }
  }

  /** Tween a shape into its partner, opening a clip its partner lacks. */
  private *generateShapeTransformer(
    from: SVGShape,
    to: SVGShape,
    documentSize: Vector2,
    duration: number,
    timing: TimingFunction,
  ): Generator<ThreadGenerator> {
    if (!from.children || to.children) {
      yield* this.generateTransformer(from.shape, to.shape, duration, timing);
      return;
    }

    yield from.shape.position(Vector2.zero, duration, timing);
    yield from.shape.scale(Vector2.one, duration, timing);
    yield from.shape.rotation(0, duration, timing);
    yield from.shape.skew(Vector2.zero, duration, timing);
    if (from.shape instanceof Layout) {
      yield from.shape.size(documentSize, duration, timing);
    }
    for (const child of from.children) {
      yield* this.generateTransformer(child.shape, to.shape, duration, timing);
    }
  }

  /** Wrap a shape of `shapes` in a clip of a document of `size`, in place. */
  private static enterViewport(
    shapes: SVGShape[],
    size: Vector2,
    shape: SVGShape,
  ) {
    const clipped: SVGShape = {
      id: shape.id,
      shape: new Rect({
        size,
        clip: true,
        fill: null,
        stroke: null,
        layout: false,
        children: [shape.shape],
      }),
      children: [shape],
    };
    shapes[shapes.indexOf(shape)] = clipped;
    return clipped;
  }

  @threadable()
  protected *tweenSvg(
    value: SignalValue<string>,
    time: number,
    timingFunction: TimingFunction,
  ): ThreadGenerator<TweenerResult> {
    const left = this.document();
    const from = this.drawnDocumentSize();
    const shapes = (this.drawnMorph()?.shapes ?? left.nodes).map(cloneShape);
    this.svg.context.setter(isReactive(value) ? value() : value);
    const target = this.document();
    if (shapes.length === 0 || target.nodes.length === 0) {
      for (const {shape} of shapes) shape.dispose();
      return 'applied';
    }

    const diff = getTransformDiff(shapes, target.nodes);
    for (const item of diff.inserted) {
      item.current = cloneShape(item.current);
    }
    applyTransformDiff(shapes, diff, cloneShape);
    for (const item of diff.transformed) {
      if (!item.from.current.children && item.to.current.children) {
        item.from.current = SVG.enterViewport(shapes, from, item.from.current);
      }
    }

    const progress = createSignal(0);
    for (const {current} of diff.deleted) {
      const opacity = current.shape.opacity();
      current.shape.opacity(
        () =>
          opacity * clampRemap(0, MORPH_START + FADE_OVERLAP, 1, 0, progress()),
      );
    }
    for (const {current} of diff.inserted) {
      const opacity = current.shape.opacity();
      current.shape.opacity(
        () =>
          opacity * clampRemap(MORPH_END - FADE_OVERLAP, 1, 0, 1, progress()),
      );
    }
    const transformers = diff.transformed.flatMap(item => [
      ...this.generateShapeTransformer(
        item.from.current,
        item.to.current,
        target.size,
        (MORPH_END - MORPH_START) * time,
        timingFunction,
      ),
    ]);

    const morph: SVGMorph = {progress, shapes, from};
    this.morphs([...this.morphs(), morph]);
    try {
      yield* all(
        progress(1, time, timingFunction),
        delay(MORPH_START * time, all(...transformers)),
      );
    } finally {
      this.morphs(this.morphs().filter(other => other !== morph));
      for (const {shape} of shapes) shape.dispose();
      if (left !== target) {
        for (const {shape} of left.nodes) shape.dispose();
      }
      progress.context.dispose();
    }
    return 'applied';
  }

  @computed()
  protected wrapperScale(): Vector2 {
    return this.calculateWrapperScale(
      this.drawnDocumentSize(),
      this.getCurrentSize(),
    );
  }

  @computed()
  private drawnMorph(): SVGMorph | null {
    return this.morphs().at(-1) ?? null;
  }

  /** The document size drawn: the target's, or a morph's way to it. */
  @computed()
  private drawnDocumentSize(): Vector2 {
    const size = this.document().size;
    const morph = this.drawnMorph();
    if (!morph) return size;
    const shift = clampRemap(MORPH_START, MORPH_END, 0, 1, morph.progress());
    return new Vector2(
      easeInOutSine(shift, morph.from.x, size.x),
      easeInOutSine(shift, morph.from.y, size.y),
    );
  }

  /**
   * Get the current `SVGDocument`.
   */
  @computed()
  protected document(): SVGDocument {
    try {
      return this.parseSVG(this.svg());
    } catch (e) {
      useLogger().warn(`Failed to parse SVG document: ${e}`);
      return {
        size: new Vector2(0, 0),
        nodes: [],
      };
    }
  }

  /**
   * Get current document nodes.
   */
  @computed()
  protected documentNodes() {
    return this.document().nodes.map(node => node.shape);
  }

  @computed()
  private drawnNodes(): Node[] {
    return (
      this.drawnMorph()?.shapes.map(({shape}) => shape) ?? this.documentNodes()
    );
  }

  /** Convert the SVG colors of a shape to Canvas Commons colors. */
  private elementStyle({
    fill,
    stroke,
    lineWidth,
    strokeFirst,
  }: ShapeProps): ShapeProps {
    return {
      fill: fill === 'currentColor' ? this.fill : SVG.processSVGColor(fill),
      stroke:
        stroke === undefined || stroke === 'currentColor'
          ? this.stroke
          : SVG.processSVGColor(stroke),
      lineWidth: lineWidth || this.lineWidth,
      strokeFirst: strokeFirst ?? this.strokeFirst,
    };
  }

  /**
   * Parse an SVG string as `SVGDocumentData`.
   * @param svg - And SVG string to be parsed.
   * @returns `SVGDocumentData` that can be used to build SVGDocument.
   */
  protected static parseSVGData(svg: string): SVGDocumentData {
    const cached = SVG.svgNodesPool.get(svg);
    if (cached && (cached.size.x > 0 || cached.size.y > 0)) return cached;

    SVG.containerElement.innerHTML = svg;

    const svgRoot = SVG.containerElement.querySelector('svg');

    if (!svgRoot) {
      useLogger().error({
        message: 'Invalid SVG',
        object: svg,
      });
      return {size: new Vector2(0, 0), nodes: []};
    }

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
      SVG.extractGroupNodes(
        svgRoot,
        svgRoot,
        rootTransform,
        SVG.getElementStyle(svgRoot, {}),
        viewBox.size,
      ),
    );

    const builder: SVGDocumentData = {
      size,
      nodes,
    };
    SVG.svgNodesPool.set(svg, builder);
    return builder;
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
  protected static getMatrixTransformation(transform: DOMMatrix): ShapeProps {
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
  private static processSVGColor(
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
  private static getElementTransformation(
    element: SVGGraphicsElement,
    parentTransform: DOMMatrix,
    viewport: Vector2,
  ) {
    const transform = element.transform.baseVal.consolidate();
    const transformMatrix = (
      transform ? parentTransform.multiply(transform.matrix) : parentTransform
    ).translate(
      SVG.parseLengthAttribute(element, 'x', viewport.width),
      SVG.parseLengthAttribute(element, 'y', viewport.height),
    );
    return transformMatrix;
  }

  private static parseLineCap(name: string | null): CanvasLineCap | null {
    if (!name) return null;
    if (name === 'butt' || name === 'round' || name === 'square') return name;

    useLogger().warn(`SVG: invalid line cap "${name}"`);
    return null;
  }

  private static parseLineJoin(name: string | null): CanvasLineJoin | null {
    if (!name) return null;
    if (name === 'bevel' || name === 'miter' || name === 'round') return name;

    if (name === 'arcs' || name === 'miter-clip') {
      useLogger().warn(`SVG: line join is not supported "${name}"`);
    } else {
      useLogger().warn(`SVG: invalid line join "${name}"`);
    }
    return null;
  }

  private static parseLineDash(value: string | null): number[] | null {
    if (!value) return null;

    const list = value.split(/,|\s+/);
    if (list.findIndex(str => str.endsWith('%')) > 0) {
      useLogger().warn(`SVG: percentage line dash are ignored`);
      return null;
    }
    return list.map(str => parseFloat(str));
  }

  private static parseDashOffset(value: string | null): number | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (trimmed.endsWith('%')) {
      useLogger().warn(`SVG: percentage line dash offset are ignored`);
    }
    return parseFloat(trimmed);
  }

  private static parseOpacity(value: string | null): number | null {
    if (!value) return null;
    if (value.endsWith('%')) return parseFloat(value) / 100;
    return parseFloat(value);
  }

  /** Read a presentation property, preferring `style` over the attribute. */
  private static getPresentationProperty(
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
  protected static getElementStyle(
    element: SVGGraphicsElement,
    inheritedStyle: ShapeProps,
  ): ShapeProps {
    const lineWidth = this.getPresentationProperty(element, 'stroke-width');

    return {
      fill:
        this.getPresentationProperty(element, 'fill') ?? inheritedStyle.fill,
      stroke:
        this.getPresentationProperty(element, 'stroke') ??
        inheritedStyle.stroke,
      lineWidth:
        lineWidth === null ? inheritedStyle.lineWidth : parseFloat(lineWidth),
      lineCap:
        this.parseLineCap(
          this.getPresentationProperty(element, 'stroke-linecap'),
        ) ?? inheritedStyle.lineCap,
      lineJoin:
        this.parseLineJoin(
          this.getPresentationProperty(element, 'stroke-linejoin'),
        ) ?? inheritedStyle.lineJoin,
      lineDash:
        this.parseLineDash(
          this.getPresentationProperty(element, 'stroke-dasharray'),
        ) ?? inheritedStyle.lineDash,
      lineDashOffset:
        this.parseDashOffset(
          this.getPresentationProperty(element, 'stroke-dashoffset'),
        ) ?? inheritedStyle.lineDashOffset,
      opacity:
        this.parseOpacity(this.getPresentationProperty(element, 'opacity')) ??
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
  private static *extractGroupNodes(
    element: SVGElement,
    svgRoot: Element,
    parentTransform: DOMMatrix,
    inheritedStyle: ShapeProps,
    viewport: Vector2,
  ): Generator<SVGShapeData> {
    for (const child of element.children) {
      if (!(child instanceof SVGGraphicsElement)) continue;

      yield* this.extractElementNodes(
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
  private static *extractViewportNodes(
    element: SVGSVGElement,
    svgRoot: Element,
    transformMatrix: DOMMatrix,
    style: ShapeProps,
    parentViewport: Vector2,
  ): Generator<SVGShapeData> {
    const width = SVG.parseLengthAttribute(
      element,
      'width',
      parentViewport.width,
      '100%',
    );
    const height = SVG.parseLengthAttribute(
      element,
      'height',
      parentViewport.height,
      '100%',
    );

    let viewport = new DOMMatrix();
    let viewportSize = new Vector2(width, height);
    if (element.hasAttribute('viewBox')) {
      const vb = element.viewBox.baseVal;
      if (vb.width <= 0 || vb.height <= 0) return;
      viewport = SVG.viewBoxTransform(
        new BBox(vb.x, vb.y, vb.width, vb.height),
        new Vector2(width, height),
        element.getAttribute('preserveAspectRatio'),
      );
      viewportSize = new Vector2(vb.width, vb.height);
    }

    const overflow = SVG.getPresentationProperty(element, 'overflow');
    const clips = overflow !== 'visible' && overflow !== 'auto';
    if (clips && (width <= 0 || height <= 0)) return;
    if (!clips) {
      yield* SVG.extractGroupNodes(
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
      ...SVG.getMatrixTransformation(
        transformMatrix.translate(width / 2, height / 2),
      ),
    };
    const shapes = SVG.extractGroupNodes(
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
  private static viewBoxTransform(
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
        fit === 'slice'
          ? Math.max(scale.x, scale.y)
          : Math.min(scale.x, scale.y);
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
  private static parseLengthAttribute(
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
  private static parseNumberAttribute(
    element: SVGElement,
    name: string,
  ): number {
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
  private static *extractElementNodes(
    child: SVGGraphicsElement,
    svgRoot: Element,
    parentTransform: DOMMatrix,
    inheritedStyle: ShapeProps,
    viewport: Vector2,
  ): Generator<SVGShapeData> {
    const transformMatrix = SVG.getElementTransformation(
      child,
      parentTransform,
      viewport,
    );
    const style = SVG.getElementStyle(child, inheritedStyle);
    const id = child.id ?? '';
    if (child.tagName === 'g' || child.tagName === 'a') {
      yield* SVG.extractGroupNodes(
        child,
        svgRoot,
        transformMatrix,
        style,
        viewport,
      );
    } else if (child.tagName === 'svg' && child instanceof SVGSVGElement) {
      yield* SVG.extractViewportNodes(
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

      yield* SVG.extractElementNodes(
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
          ...SVG.getMatrixTransformation(transformation),
          ...style,
        },
      };
    } else if (child.tagName === 'rect') {
      const width = SVG.parseNumberAttribute(child, 'width');
      const height = SVG.parseNumberAttribute(child, 'height');
      const rx = SVG.parseNumberAttribute(child, 'rx');
      const ry = SVG.parseNumberAttribute(child, 'ry');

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
          ...SVG.getMatrixTransformation(transformation),
          ...style,
        },
      };
    } else if (['circle', 'ellipse'].includes(child.tagName)) {
      const cx = SVG.parseNumberAttribute(child, 'cx');
      const cy = SVG.parseNumberAttribute(child, 'cy');
      const size: PossibleSpacing =
        child.tagName === 'circle'
          ? SVG.parseNumberAttribute(child, 'r') * 2
          : [
              SVG.parseNumberAttribute(child, 'rx') * 2,
              SVG.parseNumberAttribute(child, 'ry') * 2,
            ];

      const transformation = transformMatrix.translate(cx, cy);

      yield {
        id: id || child.tagName,
        kind: 'circle',
        props: {
          size,
          ...style,
          ...SVG.getMatrixTransformation(transformation),
        },
      };
    } else if (['line', 'polyline', 'polygon'].includes(child.tagName)) {
      const numbers =
        child.tagName === 'line'
          ? ['x1', 'y1', 'x2', 'y2'].map(attr =>
              SVG.parseNumberAttribute(child, attr),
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
          ...SVG.getMatrixTransformation(transformMatrix),
        },
      };
    } else if (child.tagName === 'image') {
      const x = SVG.parseNumberAttribute(child, 'x');
      const y = SVG.parseNumberAttribute(child, 'y');
      const width = SVG.parseNumberAttribute(child, 'width');
      const height = SVG.parseNumberAttribute(child, 'height');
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
          ...SVG.getMatrixTransformation(transformation),
        },
      };
    }
  }
}

/** Copy a drawn shape with the opacity it has now. */
function cloneShape(shape: SVGShape): SVGShape {
  return pairShapes(shape, shape.shape.clone({opacity: shape.shape.opacity()}));
}

function pairShapes(shape: SVGShape, node: Node): SVGShape {
  const nodes = node.children();
  return {
    id: shape.id,
    shape: node,
    children: shape.children?.map((child, index) =>
      pairShapes(child, nodes[index]),
    ),
  };
}
