import {
  BBox,
  createSignal,
  deepLerp,
  InterpolationFunction,
  isReactive,
  SignalValue,
  SimpleSignal,
  threadable,
  TimingFunction,
  tween,
  Vector2,
} from '@canvas-commons/core';
import {CurveProfile} from '../curves';
import {createCurveProfileLerp} from '../curves/createCurveProfileLerp';
import {getPathProfile} from '../curves/getPathProfile';
import {computed, signal} from '../decorators';
import {drawLine, drawPivot} from '../utils';
import {Curve, CurveProps} from './Curve';

export interface PathProps extends CurveProps {
  data: SignalValue<string>;
}

export class Path extends Curve {
  private currentProfile = createSignal<CurveProfile | null>(null);
  // A glyph takes about 0.3 ms to parse, and every glyph a Latex tween keeps
  // recomputes its profile from the same data when the tween ends.
  private dataProfile: {data: string; profile: CurveProfile} | null = null;
  @signal()
  declare public readonly data: SimpleSignal<string, this>;

  public constructor(props: PathProps) {
    super(props);
    this.canHaveSubpath = true;
  }

  @computed()
  public override profile(): CurveProfile {
    const current = this.currentProfile();
    if (current) return current;
    const data = this.data();
    if (this.dataProfile?.data !== data) {
      this.dataProfile = {data, profile: getPathProfile(data)};
    }
    return this.dataProfile.profile;
  }

  protected override childrenBBox() {
    const points = this.profile().segments.flatMap(segment => segment.points);
    return BBox.fromPoints(...points);
  }

  protected override lineWidthCoefficient(): number {
    const join = this.lineJoin();

    let coefficient = super.lineWidthCoefficient();

    if (join === 'miter') {
      const {minSin} = this.profile();
      if (minSin > 0) {
        coefficient = Math.max(coefficient, 0.5 / minSin);
      }
    }

    return coefficient;
  }

  protected override processSubpath(
    path: Path2D,
    startPoint: Vector2 | null,
    endPoint: Vector2 | null,
  ): void {
    if (startPoint && endPoint && startPoint.equals(endPoint)) {
      path.closePath();
    }
  }

  @threadable()
  protected *tweenData(
    newPath: SignalValue<string>,
    time: number,
    timingFunction: TimingFunction,
    interpolationFunction: InterpolationFunction<string>,
  ) {
    const to = isReactive(newPath) ? newPath() : newPath;

    // A caller that supplied an interpolation function knows how to blend the
    // two paths, so it drives the tween instead of the profile lerp.
    if (interpolationFunction !== deepLerp) {
      const from = this.data();
      yield* tween(
        time,
        value =>
          this.data(interpolationFunction(from, to, timingFunction(value))),
        () => this.data(to),
      );
      return;
    }

    const fromProfile = this.profile();
    const interpolator = createCurveProfileLerp(
      fromProfile,
      getPathProfile(to),
    );

    this.currentProfile(fromProfile);
    yield* tween(
      time,
      value => {
        const progress = timingFunction(value);
        this.currentProfile(interpolator(progress));
      },
      () => {
        this.currentProfile(null);
        this.data(newPath);
      },
    );
  }

  public override drawOverlay(
    context: CanvasRenderingContext2D,
    matrix: DOMMatrix,
  ): void {
    const box = this.childrenBBox().transformCorners(matrix);
    const size = this.computedSize();
    const offset = size.mul(this.anchor()).scale(0.5).transformAsPoint(matrix);
    const segments = this.profile().segments;

    context.lineWidth = 1;
    context.strokeStyle = 'white';
    context.fillStyle = 'white';

    context.save();
    context.setTransform(matrix);
    let endPoint: Vector2 | null = null;
    let path = new Path2D();

    for (const segment of segments) {
      if (endPoint && !segment.getPoint(0).position.equals(endPoint)) {
        context.stroke(path);
        path = new Path2D();
        endPoint = null;
      }
      const [, end] = segment.draw(path, 0, 1, endPoint == null);
      endPoint = end.position;
    }
    context.stroke(path);
    context.restore();

    context.beginPath();
    drawPivot(context, offset);
    context.stroke();

    context.beginPath();
    drawLine(context, box);
    context.closePath();
    context.stroke();
  }
}
