import {Vector2} from '@canvas-commons/core';
import {CurveProfile} from '../../curves/CurveProfile';
import {LineSegment} from '../../curves/LineSegment';

/** An arch over the top of a circle of `radius`, left to right, as short straight segments (jsdom cannot measure curved SVG data). */
export function archProfile(radius = 150, steps = 96): CurveProfile {
  const profile: CurveProfile = {segments: [], arcLength: 0, minSin: 1};
  const at = (step: number) => {
    const angle = Math.PI + (Math.PI * step) / steps;
    return new Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
  };
  for (let step = 0; step < steps; step++) {
    const segment = new LineSegment(at(step), at(step + 1));
    profile.segments.push(segment);
    profile.arcLength += segment.arcLength;
  }
  return profile;
}
