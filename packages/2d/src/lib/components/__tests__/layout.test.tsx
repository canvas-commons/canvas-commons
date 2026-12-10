import {
  DEFAULT,
  Vector2,
  createRef,
  easeOutBack,
  linear,
  useLogger,
  waitFor,
} from '@canvas-commons/core';
import {afterAll, afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {useScene2D} from '../../scenes';
import {Layout} from '../Layout';
import {Node} from '../Node';
import {Rect} from '../Rect';
import {Txt} from '../Txt';
import {View2D} from '../View2D';
import {generatorTest} from './generatorTest';
import {mockScene2D} from './mockScene2D';
import {mockTextContext} from './mockTextContext';
import {recordingTextContext} from './recordingTextContext';

describe('Layout (yoga)', () => {
  mockScene2D();

  describe('basic sizing', () => {
    it('should report correct computedSize for explicit dimensions', () => {
      const view = useScene2D().getView();
      const rect = (<Rect layout={true} width={200} height={100} />) as Rect;
      view.add(rect);

      const size = rect.size();
      expect(size.x).toBe(200);
      expect(size.y).toBe(100);
    });

    it('should auto-size to fit children in a row', () => {
      const view = useScene2D().getView();
      const parent = (
        <Layout layout={true}>
          <Rect layout={true} width={100} height={50} />
          <Rect layout={true} width={80} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const size = parent.size();
      expect(size.x).toBe(180);
      expect(size.y).toBe(50);
    });

    it('should resolve a percent-sized layout root against its parent', () => {
      const view = useScene2D().getView();
      const rect = (<Rect width={'50%'} height={'50%'} />) as Rect;
      view.add(rect);

      const size = rect.size();
      expect(size.x).toBe(960);
      expect(size.y).toBe(540);
    });

    it('should resolve stacked percent-sized layout roots recursively', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Rect width={'50%'} height={'50%'}>
          <Rect ref={child} width={'50%'} height={'50%'} />
        </Rect>
      ) as Rect;
      view.add(parent);

      expect(child().size.x()).toBe(480);
      expect(child().size.y()).toBe(270);
    });

    it('should keep a fractional root size when a later pass changes nothing', () => {
      const view = useScene2D().getView();
      const rect = (<Rect width={126.4} height={126.4} />) as Rect;
      view.add(rect);

      const first = rect.size();
      view.fontSize(77);
      const second = rect.size();

      expect(first.x).toBeCloseTo(126.4);
      expect(second).toEqual(first);
    });

    it('should report View2D root size', () => {
      const view = useScene2D().getView();
      const size = view.size();
      expect(size.x).toBe(1920);
      expect(size.y).toBe(1080);
    });
  });

  describe('flex direction', () => {
    it('should position children in a row', () => {
      const view = useScene2D().getView();
      const childA = createRef<Rect>();
      const childB = createRef<Rect>();
      const parent = (
        <Layout layout={true}>
          <Rect ref={childA} layout={true} width={100} height={50} />
          <Rect ref={childB} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const posA = childA().computedPosition();
      const posB = childB().computedPosition();
      expect(posA.x).toBe(-50);
      expect(posA.y).toBe(0);
      expect(posB.x).toBe(50);
      expect(posB.y).toBe(0);
    });

    it('should position children in a column', () => {
      const view = useScene2D().getView();
      const childA = createRef<Rect>();
      const childB = createRef<Rect>();
      const parent = (
        <Layout layout={true} direction={'column'}>
          <Rect ref={childA} layout={true} width={100} height={50} />
          <Rect ref={childB} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const posA = childA().computedPosition();
      const posB = childB().computedPosition();
      expect(posA.x).toBe(0);
      expect(posA.y).toBe(-25);
      expect(posB.x).toBe(0);
      expect(posB.y).toBe(25);
    });
  });

  describe('coordinate conversion', () => {
    it('should convert yoga top-left coords to center-origin', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout layout={true} width={400} height={300} alignItems={'start'}>
          <Rect ref={child} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(-150);
      expect(pos.y).toBe(-125);
    });

    it('should apply anchor to computed position', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout layout={true} width={400} height={300} alignItems={'start'}>
          <Rect
            ref={child}
            layout={true}
            width={100}
            height={50}
            anchor={[-1, -1]}
          />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(-200);
      expect(pos.y).toBe(-150);
    });
  });

  describe('layout root detection', () => {
    it('should treat layout child of View2D as a root', () => {
      const view = useScene2D().getView();
      const node = (<Layout layout={true} />) as Layout;
      view.add(node);

      expect(node.isLayoutRoot()).toBe(true);
    });

    it('should treat nested layout child as non-root', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      const parent = (
        <Layout layout={true}>
          <Layout ref={child} layout={true} />
        </Layout>
      ) as Layout;
      view.add(parent);

      expect(parent.isLayoutRoot()).toBe(true);
      expect(child().isLayoutRoot()).toBe(false);
    });

    it('should treat node without layout as a root', () => {
      const view = useScene2D().getView();
      const node = (<Layout />) as Layout;
      view.add(node);

      expect(node.isLayoutRoot()).toBe(true);
    });

    it('should treat child of a non-flex-hosting parent as a root', () => {
      const view = useScene2D().getView();
      const inline = (<Rect width={32} height={32} />) as Rect;
      const wrapper = (
        <Layout layout={true}>
          <Txt fontSize={10}>
            before
            {inline}
            after
          </Txt>
        </Layout>
      ) as Layout;
      view.add(wrapper);

      // Txt never hosts yoga children, so the inline Rect detaches from the
      // yoga tree and self-calculates its declared size.
      expect(inline.isLayoutRoot()).toBe(true);
      expect(inline.size().x).toBe(32);
      expect(inline.size().y).toBe(32);
    });
  });

  describe('layout inheritance', () => {
    it('Inherits layout=true from parent when unset', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      const parent = (
        <Layout layout={true}>
          <Layout ref={child} />
        </Layout>
      ) as Layout;
      view.add(parent);

      expect(child().layoutEnabled()).toBe(true);
    });
  });

  describe('padding and margin', () => {
    it('should offset children by padding', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout
          layout={true}
          width={400}
          height={300}
          padding={20}
          alignItems={'start'}
        >
          <Rect ref={child} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(-130);
      expect(pos.y).toBe(-105);
    });

    it('should apply margin to children', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout layout={true} width={400} height={300} alignItems={'start'}>
          <Rect ref={child} layout={true} width={100} height={50} margin={10} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(-140);
      expect(pos.y).toBe(-115);
    });
  });

  describe('gap', () => {
    it('should apply gap between row children', () => {
      const view = useScene2D().getView();
      const childA = createRef<Rect>();
      const childB = createRef<Rect>();
      const parent = (
        <Layout layout={true} gap={20}>
          <Rect ref={childA} layout={true} width={100} height={50} />
          <Rect ref={childB} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const parentSize = parent.size();
      expect(parentSize.x).toBe(220);
      expect(parentSize.y).toBe(50);

      const posA = childA().computedPosition();
      const posB = childB().computedPosition();
      expect(posA.x).toBe(-60);
      expect(posB.x).toBe(60);
    });
  });

  describe('flex grow and shrink', () => {
    it('should distribute extra space with flex grow', () => {
      const view = useScene2D().getView();
      const childA = createRef<Rect>();
      const childB = createRef<Rect>();
      const parent = (
        <Layout layout={true} width={400} height={100} direction={'row'}>
          <Rect ref={childA} layout={true} width={100} height={50} grow={1} />
          <Rect ref={childB} layout={true} width={100} height={50} grow={1} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const sizeA = childA().size();
      const sizeB = childB().size();
      expect(sizeA.x).toBe(200);
      expect(sizeB.x).toBe(200);
    });
  });

  describe('justify and align', () => {
    it('should center child with justify-content center', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout
          layout={true}
          width={400}
          height={200}
          justifyContent={'center'}
          alignItems={'start'}
        >
          <Rect ref={child} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(0);
      expect(pos.y).toBe(-75);
    });

    it('should center child with align-items center', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout layout={true} width={400} height={200} alignItems={'center'}>
          <Rect ref={child} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const pos = child().computedPosition();
      expect(pos.x).toBe(-150);
      expect(pos.y).toBe(0);
    });
  });

  describe('percentage sizing', () => {
    it('should resolve percentage width and height', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      const parent = (
        <Layout layout={true} width={400} height={200}>
          <Layout ref={child} layout={true} width={'50%'} height={'50%'} />
        </Layout>
      ) as Layout;
      view.add(parent);

      const size = child().size();
      expect(size.x).toBe(200);
      expect(size.y).toBe(100);
    });

    it('should resolve percentage width in auto-sized parent', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      const Sibling = createRef<Layout>();
      const parent = (
        <Layout layout={true} direction={'column'}>
          <Layout ref={Sibling} layout={true} width={300} height={50} />
          <Layout ref={child} layout={true} width={'100%'} height={10} />
        </Layout>
      ) as Layout;
      view.add(parent);

      expect(child().size().x).toBe(300);
    });

    it('should resolve percentage height in auto-sized parent', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      const Sibling = createRef<Layout>();
      const parent = (
        <Layout layout={true} direction={'row'}>
          <Layout ref={Sibling} layout={true} width={50} height={200} />
          <Layout ref={child} layout={true} width={10} height={'100%'} />
        </Layout>
      ) as Layout;
      view.add(parent);

      expect(child().size().y).toBe(200);
    });

    it('should resolve a percent root past sizeless non-layout ancestors', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      view.add(
        <Layout>
          <Layout>
            <Rect ref={child} width={'100%'} height={700} clip />
          </Layout>
        </Layout>,
      );

      expect(child().size()).toEqual(new Vector2(1920, 700));
    });

    it('should resolve a percent root against a sized non-layout parent', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      view.add(
        <Rect width={400} height={200}>
          <Rect ref={child} width={'50%'} height={'50%'} />
        </Rect>,
      );

      expect(child().size()).toEqual(new Vector2(200, 100));
    });

    it('should resolve a percent root against an auto-sized flex parent', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      view.add(
        <Layout layout>
          <Rect width={300} height={50} />
          <Rect ref={child} layout={false} width={'50%'} height={10} />
        </Layout>,
      );

      expect(child().size().x).toBe(150);
    });

    it('should resolve a percent root against a zero-sized parent', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = createRef<Layout>();
      view.add(
        <Layout ref={parent} width={0} height={0}>
          <Rect ref={child} layout width={'100%'} height={'100%'}>
            <Rect width={50} height={10} />
          </Rect>
        </Layout>,
      );

      expect(child().size()).toEqual(new Vector2(0, 0));
      parent().size(100);
      expect(child().size()).toEqual(new Vector2(100, 100));
    });

    it('should resolve nested percent roots past sizeless ancestors', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      view.add(
        <Layout>
          <Rect width={'50%'} height={'50%'}>
            <Layout>
              <Rect ref={child} width={'50%'} height={'50%'} />
            </Layout>
          </Rect>
        </Layout>,
      );

      expect(child().size()).toEqual(new Vector2(480, 270));
    });
  });

  describe('dispose', () => {
    it('should tolerate disposing a layout tree more than once', () => {
      const view = useScene2D().getView();
      const child = createRef<Rect>();
      const parent = (
        <Layout layout={true}>
          <Rect ref={child} layout={true} width={100} height={50} />
        </Layout>
      ) as Layout;
      view.add(parent);
      parent.size();

      expect(() => {
        child().dispose();
        parent.dispose();
        child().dispose();
        parent.dispose();
      }).not.toThrow();
    });
  });
});

describe('Layout', () => {
  mockScene2D();

  describe('translate', () => {
    it('defaults to zero', () => {
      const layout = (<Layout />) as Layout;
      expect(layout.translate().equals(Vector2.zero)).toBe(true);
    });

    it('reads x and y from props', () => {
      const layout = (<Layout translateX={20} translateY={-15} />) as Layout;
      expect(layout.translate().x).toBe(20);
      expect(layout.translate().y).toBe(-15);
    });

    it('reads a compound translate prop', () => {
      const layout = (<Layout translate={[10, 30]} />) as Layout;
      expect(layout.translate().x).toBe(10);
      expect(layout.translate().y).toBe(30);
    });

    it('is independently tweenable from position', () => {
      const layout = (<Layout x={10} translate={[40, 50]} />) as Layout;
      expect(layout.position.x()).toBe(10);
      expect(layout.translate().x).toBe(40);

      layout.translate([0, 0]);
      expect(layout.translate().x).toBe(0);
      expect(layout.position.x()).toBe(10);
    });
  });

  it(
    'tweens an origin to DEFAULT as the zero point',
    generatorTest(function* (view) {
      const rect = new Rect({x: 300, size: 100});
      view.add(rect);

      yield* rect.middle(DEFAULT, 1);

      expect(rect.middle()).toEqual(Vector2.zero);
    }),
  );

  describe('layoutSelf / layoutChildren split', () => {
    it('defaults both to null so the legacy `layout` is the source of truth', () => {
      const layout = (<Layout layout />) as Layout;
      expect(layout.layoutSelf()).toBe(null);
      expect(layout.layoutChildren()).toBe(null);
      expect(layout.layoutEnabled()).toBe(true);
      expect(layout.canLayoutChildren()).toBe(true);
    });

    it('falls back to `layout` when the new signals are null', () => {
      const off = (<Layout layout={false} />) as Layout;
      expect(off.layoutEnabled()).toBe(false);
      expect(off.canLayoutChildren()).toBe(false);

      const on = (<Layout layout />) as Layout;
      expect(on.layoutEnabled()).toBe(true);
      expect(on.canLayoutChildren()).toBe(true);
    });

    it('`layoutSelf` overrides `layout` for the self axis only', () => {
      const layout = (<Layout layout={false} layoutSelf />) as Layout;
      expect(layout.layoutEnabled()).toBe(true);
      expect(layout.canLayoutChildren()).toBe(false);
    });

    it('`layoutChildren` overrides `layout` for the children axis only', () => {
      const layout = (<Layout layout layoutChildren={false} />) as Layout;
      expect(layout.layoutEnabled()).toBe(true);
      expect(layout.canLayoutChildren()).toBe(false);
    });

    it('a parent with `layoutChildren=false` stops a layoutSelf=true child from being laid out', () => {
      const view = useScene2D().getView();
      const parent = createRef<Layout>();
      const child = createRef<Layout>();
      view.add(
        <Layout ref={parent} layout layoutChildren={false}>
          <Layout ref={child} layoutSelf />
        </Layout>,
      );

      expect(parent().canLayoutChildren()).toBe(false);
      expect(child().layoutEnabled()).toBe(true);
      expect(child().isLayoutRoot()).toBe(true);
    });
  });

  describe('layout lock', () => {
    it('holds a growing node at its own width until every lock is released', () => {
      const view = useScene2D().getView();
      const child = createRef<Layout>();
      view.add(
        <Layout layout direction="row" width={300} height={100}>
          <Layout ref={child} width={50} height={100} grow={1} />
        </Layout>,
      );

      expect(child().size().x).toBe(300);

      child().lockLayout();
      expect(child().size().x).toBe(50);

      child().lockLayout();
      child().releaseLayout();
      expect(child().size().x).toBe(50);

      child().releaseLayout();
      expect(child().size().x).toBe(300);
    });

    it(
      'reads the drawn size during a size tween while flex holds the target',
      generatorTest(function* () {
        const view = useScene2D().getView();
        const row = createRef<Layout>();
        const child = createRef<Layout>();
        const sibling = createRef<Layout>();
        view.add(
          <Layout ref={row} layout direction="row">
            <Layout ref={child} width={100} height={100} />
            <Layout ref={sibling} width={100} height={100} />
          </Layout>,
        );

        yield child().width(300, 1, linear);
        yield* waitFor(0.5);
        expect(child().width.context.getter()).toBe(300);
        expect(child().width()).toBeCloseTo(200, 0);
        expect(row().width()).toBeCloseTo(300, 0);
        expect(sibling().position.x()).toBeCloseTo(100, 0);
      }),
    );

    it(
      'reports a property tween as tweening until it ends',
      generatorTest(function* () {
        const view = useScene2D().getView();
        const node = createRef<Layout>();
        view.add(<Layout ref={node} layout width={100} height={100} />);

        yield node().width(300, 1);
        yield node().padding.left(40, 1);
        yield* waitFor(0.5);
        expect(node().width.context.isTweening()).toBe(true);
        expect(node().padding.left.context.isTweening()).toBe(true);
        yield* waitFor(1);
        expect(node().width.context.isTweening()).toBe(false);
        expect(node().padding.left.context.isTweening()).toBe(false);
      }),
    );
  });

  describe('animated insert', () => {
    it(
      "doesn't mutate the user node's scale signal during the tween",
      generatorTest(function* () {
        const stack = createRef<Layout>();
        const view = useScene2D().getView();
        view.add(
          <Layout ref={stack} layout direction="row" gap={20}>
            <Rect width={100} height={100} />
            <Rect width={100} height={100} />
          </Layout>,
        );

        const newItem = (<Rect width={100} height={100} />) as Rect;
        const task = yield stack().insert(newItem, 1, 1);

        // The animation tweens a wrapper's scale, not the user node's.
        yield* waitFor(0.5);
        expect(newItem.scale.x()).toBe(1);
        expect(newItem.scale.y()).toBe(1);

        yield* task;
        expect(newItem.scale.x()).toBe(1);
        expect(newItem.scale.y()).toBe(1);
      }),
    );

    it(
      'inserts the node at the requested index after the tween',
      generatorTest(function* () {
        const stack = createRef<Layout>();
        const view = useScene2D().getView();
        view.add(
          <Layout ref={stack} layout direction="row" gap={20}>
            <Rect width={100} height={100} />
            <Rect width={100} height={100} />
          </Layout>,
        );

        const newItem = (<Rect width={120} height={80} />) as Rect;
        yield* stack().insert(newItem, 1, 0.5);

        expect(stack().children()[1]).toBe(newItem);
      }),
    );
  });

  describe('transitionTo', () => {
    it(
      'keeps free percent children sized against the drawn parent',
      generatorTest(function* (view) {
        const target = createRef<Layout>();
        const card = createRef<Rect>();
        const badge = createRef<Layout>();
        const label = createRef<Rect>();
        view.add(
          <Layout layout direction="column">
            <Layout layout width={400} height={100}>
              <Rect ref={card} layout width="50%" height={50}>
                <Layout
                  ref={badge}
                  layout={false}
                  layoutChildren
                  width="50%"
                  height={10}
                >
                  <Rect ref={label} layout width="50%" height={10} />
                </Layout>
              </Rect>
            </Layout>
            <Layout ref={target} layout width={800} height={100} />
          </Layout>,
        );

        yield card().transitionTo(target(), 1, linear);
        yield;
        expect(label().size().x).toBeCloseTo(card().size().x / 4);
        yield* waitFor(0.5);

        expect(badge().size().x).toBeCloseTo(card().size().x / 2);
        expect(label().size().x).toBeCloseTo(card().size().x / 4);
      }),
    );

    it(
      'ends a shorter return flight where the node rests',
      generatorTest(function* (view) {
        const card = new Rect({size: 100});
        const panel = new Node({x: 400});
        view.add([card, panel]);
        const rest = card.localToWorld().e;

        yield card.transitionTo(panel, 2, linear);
        yield* waitFor(0.5);
        yield* card.transitionTo(view, 0.25, linear);

        expect(card.localToWorld().e).toBeCloseTo(rest);
      }),
    );
  });
});

describe('a layout tween taken over one property at a time', () => {
  mockScene2D();

  it(
    'keeps no offset once both axes are written',
    generatorTest(function* () {
      const view = useScene2D().getView();
      const box = new Rect({layout: true, width: 300, height: 200});
      view.add(box);
      yield box.size([600, 400], 1);
      yield* waitFor(0.5);

      box.width(100);
      box.height(500);

      expect(view.boxOffsets.size()).toBe(0);
    }),
  );

  it(
    'takes over the size an editLayout changed',
    generatorTest(function* (view) {
      const box = new Rect({layout: true, width: 100, height: 100});
      view.add(box);
      yield box.editLayout(2, node => node.width(500), linear);
      yield* waitFor(0.25);

      yield* box.width(100, 0.25, linear);

      expect(box.size().x).toBeCloseTo(100);
    }),
  );

  it(
    'keeps the other sides of a padding tween moving',
    generatorTest(function* (view) {
      const box = new Rect({layout: true});
      box.add(new Rect({layout: true, width: 100, height: 100}));
      view.add(box);
      yield box.padding(40, 1, linear);
      yield* waitFor(0.5);
      const drawn = box.size();

      box.padding.left(40);

      expect(box.size()).toEqual(drawn);
    }),
  );

  it(
    'ends the motion of the only side that moved',
    generatorTest(function* (view) {
      const row = new Rect({layout: true, width: 200, height: 100});
      const child = new Rect({layout: true, width: 100, height: 50});
      row.add(child);
      view.add(row);
      const rest = child.absolutePosition();
      yield row.padding([0, 0, 0, 40], 1, linear);
      yield* waitFor(0.5);

      row.padding.left(0);

      expect(child.absolutePosition()).toEqual(rest);
    }),
  );

  it(
    'ends a tween of a side back to its own target',
    generatorTest(function* (view) {
      const row = new Rect({layout: true, width: 200, height: 100});
      const child = new Rect({layout: true, width: 100, height: 50});
      row.add(child);
      view.add(row);
      const rest = child.absolutePosition();
      yield row.padding([0, 0, 0, 40], 1, linear);
      yield* waitFor(0.5);
      yield row.padding.left(40, 0.5, linear);
      yield;

      row.padding.left(0);

      expect(child.absolutePosition()).toEqual(rest);
    }),
  );
});

describe('a size read during its own layout', () => {
  mockScene2D();
  mockTextContext(10);
  afterEach(() => vi.restoreAllMocks());

  it('logs an error naming the source and keeps its size', () => {
    const error = vi.spyOn(useLogger(), 'error').mockImplementation(() => {});
    const source = new Txt({text: 'abcd', fontSize: 10, lineHeight: 20});
    const reader = new Rect({height: () => source.size.y()});
    const card = new Rect({layout: true, alignItems: 'start'});
    card.add([source, reader]);
    useScene2D().getView().add(card);

    expect(reader.size().y).toBe(0);
    expect(source.size().toArray()).toEqual([40, 20]);
    expect(error).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining(source.key),
        remarks: expect.stringContaining('snapshotClone()'),
      }),
    );
  });
});

class AlphaProbe extends Node {
  public readonly alphas: number[] = [];

  protected override draw(context: CanvasRenderingContext2D) {
    this.alphas.push(context.globalAlpha);
  }
}

/** The alpha `view` draws `probe` with, or `undefined` if it skips it. */
function drawnAlpha(view: View2D, probe: AlphaProbe): number | undefined {
  const drawn = probe.alphas.length;
  view.render(recordingTextContext().context);
  return probe.alphas[drawn];
}

describe('the opacity of a node in flight', () => {
  mockScene2D();
  let original: typeof HTMLCanvasElement.prototype.getContext;
  beforeAll(() => {
    original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      return kind === '2d'
        ? Object.assign(recordingTextContext().context, {canvas: this})
        : null;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = original;
  });

  it(
    'fades a node and its children out as it flies under a hidden ancestor',
    generatorTest(function* (view) {
      const card = createRef<Node>();
      const target = createRef<Node>();
      const probe = new AlphaProbe({});
      view.add(<Node ref={card}>{probe}</Node>);
      view.add(
        <Node opacity={0}>
          <Node ref={target} />
        </Node>,
      );

      yield card().transitionTo(target(), 1, linear);
      yield* waitFor(0.5);

      expect(drawnAlpha(view, probe)).toBeCloseTo(0.5, 1);
    }),
  );

  it(
    'keeps the drawn opacity in range under an easing that overshoots',
    generatorTest(function* (view) {
      const card = createRef<Node>();
      const target = createRef<Node>();
      const probe = new AlphaProbe({});
      view.add(<Node ref={card}>{probe}</Node>);
      view.add(<Node ref={target} opacity={0} />);

      yield card().transitionTo(target(), 1, easeOutBack);
      yield* waitFor(0.5);

      expect(drawnAlpha(view, probe)).toBeCloseTo(0, 5);
    }),
  );

  it(
    'keeps the drawn opacity when a second flight starts during the first',
    generatorTest(function* (view) {
      const card = createRef<Node>();
      const faint = createRef<Node>();
      const solid = createRef<Node>();
      const probe = new AlphaProbe({});
      view.add(<Node ref={card}>{probe}</Node>);
      view.add(<Node ref={faint} opacity={0.5} />);
      view.add(<Node ref={solid} />);

      yield card().transitionTo(faint(), 1, linear);
      yield* waitFor(0.5);
      const before = drawnAlpha(view, probe);
      yield card().transitionTo(solid(), 1, linear);
      yield;

      expect(before).toBeCloseTo(0.75, 1);
      expect(drawnAlpha(view, probe)).toBeCloseTo(0.75, 1);
    }),
  );
});
