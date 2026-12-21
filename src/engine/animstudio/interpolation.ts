/**
 * Exact frame-to-frame object & stroke interpolation ported directly from
 * chavankrushna660-hub/AnimStudio (src/anim/utils/interpolation.ts).
 */

import { StrokePoint, Transform2D } from '../types';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function interpolateTransformAnimStudio(
  a: Transform2D,
  b: Transform2D,
  t: number
): Transform2D {
  if (t <= 0) return { ...a };
  if (t >= 1) return { ...b };
  return {
    ...a,
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
    rotation: lerp(a.rotation, b.rotation, t),
    rotateX: lerp(a.rotateX, b.rotateX, t),
    rotateY: lerp(a.rotateY, b.rotateY, t),
    scaleX: lerp(a.scaleX, b.scaleX, t),
    scaleY: lerp(a.scaleY, b.scaleY, t),
    scaleZ: lerp(a.scaleZ ?? 1, b.scaleZ ?? 1, t),
    opacity: lerp(a.opacity, b.opacity, t),
  };
}

export function interpolateStrokePointsAnimStudio(
  aPoints: StrokePoint[],
  bPoints: StrokePoint[],
  t: number
): StrokePoint[] {
  if (t <= 0 || !bPoints || aPoints.length !== bPoints.length || aPoints.length > 2000) {
    return aPoints;
  }
  if (t >= 1) return bPoints;
  const out = new Array<StrokePoint>(aPoints.length);
  for (let i = 0; i < aPoints.length; i++) {
    out[i] = {
      ...aPoints[i],
      x: lerp(aPoints[i].x, bPoints[i].x, t),
      y: lerp(aPoints[i].y, bPoints[i].y, t),
      pressure: lerp(aPoints[i].pressure, bPoints[i].pressure, t),
    };
  }
  return out;
}
