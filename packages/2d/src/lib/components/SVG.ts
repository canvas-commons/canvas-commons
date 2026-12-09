import {
  Color,
  HeldMotion,
  SerializedVector2,
  SignalValue,
  SimpleSignal,
  Vector2,
  boolLerp,
  clampRemap,
  createSignal,
  easeInOutSine,
  lazy,
  map,
  useLogger,
} from '@canvas-commons/core';
import {computed, signal} from '../decorators';
import {PathMorpher, defaultMorpher} from '../morphers';
import {CanvasStyle, DesiredLength} from '../partials';
import {applyTransformDiff, getTransformDiff} from '../utils/diff';
import {getDomContainer} from '../utils/domContainer';
import {RecentCache} from '../utils/RecentCache';
import {Circle, CircleProps} from './Circle';
import {Img, ImgProps} from './Img';
import {Layout} from './Layout';
import {Line, LineProps} from './Line';
import {Node} from './Node';
import {
  getElementStyle,
  getMatrixTransformation,
  parseSVGRoot,
  processSVGColor,
} from './parseSVG';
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

/** What a morph starts from: the document, the size and the shapes drawn. */
interface SVGMorphStart {
  left: SVGDocument;
  drawnSize: Vector2;
  shapes: SVGShape[];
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

  /** The morph drawn, started last; the svg is its target. */
  private readonly morph = createSignal<SVGMorph | null>(null);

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
   * Bind the shape of `from` to the way to the shape of `to`.
   * @param from - The node that moves.
   * @param to - The node it becomes.
   * @param at - How far along the way `from` is, from 0 to 1.
   */
  protected transformWith(from: Node, to: Node, at: () => number) {
    follow(from.position, to.position(), Vector2.lerp, at);
    follow(from.scale, to.scale(), Vector2.lerp, at);
    follow(from.rotation, to.rotation(), map, at);
    follow(from.skew, to.skew(), Vector2.lerp, at);
    follow(from.opacity, to.opacity(), map, at);
    if (
      from instanceof Path &&
      to instanceof Path &&
      from.data() !== to.data()
    ) {
      const interpolator = this.morpher.createInterpolator(
        from.data(),
        to.data(),
      );
      from.data(() => interpolator(at()));
    }
    if (from instanceof Layout && to instanceof Layout) {
      follow(from.size, to.size(), Vector2.lerp, at);
    }
    if (from instanceof Shape && to instanceof Shape) {
      followStyle(from.fill, to.fill(), at);
      followStyle(from.stroke, to.stroke(), at);
      follow(from.lineWidth, to.lineWidth(), map, at);
    }

    const fromChildren = from.children();
    const toChildren = to.children();
    for (let i = 0; i < Math.min(fromChildren.length, toChildren.length); i++) {
      this.transformWith(fromChildren[i], toChildren[i], at);
    }
  }

  /** Bind a shape to the way to its partner, opening a clip its partner lacks. */
  private transformShapeWith(
    from: SVGShape,
    to: SVGShape,
    documentSize: Vector2,
    at: () => number,
  ) {
    if (!from.children || to.children) {
      this.transformWith(from.shape, to.shape, at);
      return;
    }

    follow(from.shape.position, Vector2.zero, Vector2.lerp, at);
    follow(from.shape.scale, Vector2.one, Vector2.lerp, at);
    follow(from.shape.rotation, 0, map, at);
    follow(from.shape.skew, Vector2.zero, Vector2.lerp, at);
    follow(from.shape.opacity, 1, map, at);
    if (from.shape instanceof Layout) {
      follow(from.shape.size, documentSize, Vector2.lerp, at);
    }
    for (const child of from.children) {
      this.transformWith(child.shape, to.shape, at);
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

  protected motionSvg(): HeldMotion<SVGMorphStart> {
    return {
      capture: () => {
        const left = this.document();
        return {
          left,
          drawnSize: this.drawnDocumentSize(),
          shapes: (this.morph()?.shapes ?? left.nodes).map(cloneShape),
        };
      },
      plan: (start, progress) => this.planMorph(start, progress),
      release: progress => {
        const morph = this.morph();
        if (morph?.progress === progress) this.endMorph(morph);
      },
      releaseAll: () => {
        const morph = this.morph();
        if (morph) this.endMorph(morph);
      },
    };
  }

  private planMorph(
    {left, drawnSize, shapes}: SVGMorphStart,
    progress: SimpleSignal<number>,
  ) {
    const right = this.document();
    if (left !== right) {
      for (const {shape} of left.nodes) shape.dispose();
    }
    const from = drawnSize.x > 0 || drawnSize.y > 0 ? drawnSize : right.size;

    const diff = getTransformDiff(shapes, right.nodes);
    for (const item of diff.inserted) {
      item.current = cloneShape(item.current);
    }
    applyTransformDiff(shapes, diff, cloneShape);
    for (const item of diff.transformed) {
      if (!item.from.current.children && item.to.current.children) {
        item.from.current = SVG.enterViewport(shapes, from, item.from.current);
      }
    }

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
    const at = () => clampRemap(MORPH_START, MORPH_END, 0, 1, progress());
    for (const item of diff.transformed) {
      this.transformShapeWith(
        item.from.current,
        item.to.current,
        right.size,
        at,
      );
    }

    const older = this.morph();
    if (older) this.endMorph(older);
    this.morph({progress, shapes, from});
  }

  private endMorph(morph: SVGMorph) {
    this.morph(null);
    for (const {shape} of morph.shapes) shape.dispose();
  }

  public override dispose() {
    const morph = this.morph();
    if (morph) this.endMorph(morph);
    this.morph.context.dispose();
    super.dispose();
  }

  @computed()
  protected wrapperScale(): Vector2 {
    return this.calculateWrapperScale(
      this.drawnDocumentSize(),
      this.getCurrentSize(),
    );
  }

  /** The document size drawn: the target's, or a morph's way to it. */
  @computed()
  private drawnDocumentSize(): Vector2 {
    const size = this.document().size;
    const morph = this.morph();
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
    return this.morph()?.shapes.map(({shape}) => shape) ?? this.documentNodes();
  }

  /** Convert the SVG colors of a shape to Canvas Commons colors. */
  private elementStyle({
    fill,
    stroke,
    lineWidth,
    strokeFirst,
  }: ShapeProps): ShapeProps {
    return {
      fill: fill === 'currentColor' ? this.fill : processSVGColor(fill),
      stroke:
        stroke === undefined || stroke === 'currentColor'
          ? this.stroke
          : processSVGColor(stroke),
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

    const builder = parseSVGRoot(svgRoot);
    SVG.svgNodesPool.set(svg, builder);
    return builder;
  }

  protected static getMatrixTransformation(transform: DOMMatrix): ShapeProps {
    return getMatrixTransformation(transform);
  }

  protected static getElementStyle(
    element: SVGGraphicsElement,
    inheritedStyle: ShapeProps,
  ): ShapeProps {
    return getElementStyle(element, inheritedStyle);
  }
}

/** Copy a drawn shape with the values it has now. */
function cloneShape(shape: SVGShape): SVGShape {
  return pairShapes(shape, shape.shape.snapshotClone());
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

interface Followable<T> {
  (): T;
  (value: () => T): unknown;
}

/** Bind `signal` to the way from its value now to `to`. */
function follow<T>(
  signal: Followable<T>,
  to: T,
  lerp: (from: T, to: T, value: number) => T,
  at: () => number,
) {
  const from = signal();
  signal(() => lerp(from, to, at()));
}

/** Bind a paint to the way to `to`; a paint that is not a color switches halfway. */
function followStyle(
  signal: Followable<CanvasStyle>,
  to: CanvasStyle,
  at: () => number,
) {
  const from = signal();
  if (
    (from === null || from instanceof Color) &&
    (to === null || to instanceof Color)
  ) {
    signal(() => Color.lerp(from, to, at()));
  } else {
    signal(() => boolLerp(from, to, at()));
  }
}
