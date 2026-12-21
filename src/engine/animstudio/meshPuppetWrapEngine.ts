/**
 * Exact Mesh Warp Puppet Wrap (MWP) engine ported directly from chavankrushna660-hub/AnimStudio
 * (src/anim/utils/meshPuppetWrapEngine.ts) and wired natively to ToonSe vector strokes.
 */

import { StrokePoint, VectorStroke } from '../types';
import { AnimPoint } from './math';

export interface MWPTransformPoint {
  id: string;
  x: number;
  y: number;
  radius?: number;
}

export type MWPProperty = 'rotate' | 'scale' | 'height' | 'width' | 'skew' | 'move';
export type MWPAxis = 'x' | 'y' | 'z' | 'all';

export interface MeshWarpPuppetState {
  activeMode: 'pins' | 'transform' | 'cage';
  transformPoints: MWPTransformPoint[];
  hudBoxPosition: { x: number; y: number };
  hudTransformProperty: MWPProperty;
  hudIncrementValue: number;
  hudDecrementValue: number;
  hudAxis: MWPAxis;
  isDeleteMode: boolean;
  influenceRadius: number;
}

export const initialMWPState: MeshWarpPuppetState = {
  activeMode: 'transform',
  transformPoints: [],
  hudBoxPosition: { x: 120, y: 120 },
  hudTransformProperty: 'scale',
  hudIncrementValue: 0,
  hudDecrementValue: 0,
  hudAxis: 'all',
  isDeleteMode: false,
  influenceRadius: 140,
};

export function applyStrictTransformByPoints(
  originalPoints: AnimPoint[],
  controlPoints: MWPTransformPoint[],
  property: MWPProperty,
  netValue: number,
  axis: MWPAxis
): AnimPoint[] {
  if (
    !originalPoints ||
    originalPoints.length === 0 ||
    !controlPoints ||
    controlPoints.length === 0 ||
    netValue === 0
  ) {
    return originalPoints.map((p) => ({ ...p }));
  }

  let cx = 0;
  let cy = 0;
  for (const cp of controlPoints) {
    cx += cp.x;
    cy += cp.y;
  }
  cx /= controlPoints.length;
  cy /= controlPoints.length;

  return originalPoints.map((pt) => {
    let maxWeight = 0;
    for (const cp of controlPoints) {
      const r = cp.radius || 140;
      const dist = Math.hypot(pt.x - cp.x, pt.y - cp.y);
      if (dist < r) {
        const w = Math.pow(1 - dist / r, 2);
        if (w > maxWeight) maxWeight = w;
      }
    }
    if (maxWeight <= 0) return { ...pt };

    let x = pt.x - cx;
    let y = pt.y - cy;
    const val = netValue * maxWeight;

    if (property === 'move') {
      if (axis === 'x' || axis === 'all') x += val * 2;
      if (axis === 'y' || axis === 'all') y += val * 2;
    } else if (property === 'scale') {
      const s = 1 + val * 0.02;
      if (axis === 'x' || axis === 'all') x *= s;
      if (axis === 'y' || axis === 'all') y *= s;
    } else if (property === 'width') {
      x *= 1 + val * 0.02;
    } else if (property === 'height') {
      y *= 1 + val * 0.02;
    } else if (property === 'rotate') {
      const rad = (val * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const nx = x * cos - y * sin;
      const ny = x * sin + y * cos;
      x = nx;
      y = ny;
    } else if (property === 'skew') {
      x += y * (val * 0.015);
    }

    return { ...pt, x: x + cx, y: y + cy };
  });
}

/**
 * Applies AnimStudio's exact MWP transform across a ToonSe stroke array
 * (optionally clamping output inside the canvas boundaries).
 */
export function applyMWPToVectorStrokes(
  strokes: VectorStroke[],
  controlPoints: MWPTransformPoint[],
  property: MWPProperty,
  netValue: number,
  axis: MWPAxis,
  canvasWidth?: number,
  canvasHeight?: number
): VectorStroke[] {
  if (controlPoints.length === 0 || netValue === 0) return strokes;
  return strokes.map((s) => {
    const transformed = applyStrictTransformByPoints(
      s.points,
      controlPoints,
      property,
      netValue,
      axis
    );
    const nextPts: StrokePoint[] = transformed.map((pt, idx) => {
      const orig = s.points[idx];
      const clampedX =
        canvasWidth !== undefined ? Math.max(0, Math.min(canvasWidth, pt.x)) : pt.x;
      const clampedY =
        canvasHeight !== undefined ? Math.max(0, Math.min(canvasHeight, pt.y)) : pt.y;
      return {
        ...orig,
        x: clampedX,
        y: clampedY,
      };
    });
    return { ...s, points: nextPts };
  });
}
