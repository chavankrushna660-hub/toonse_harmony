import { Matrix2D } from './math';
import { Point2D, StrokePoint, Transform2D, VectorStroke } from './types';

/**
 * Sanitizes any numeric value so NaN, Infinity, or -Infinity can never corrupt
 * canvas geometry, transforms, or rendering paths.
 */
export function sanitizeNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Clamps a numeric value safely into [min, max], falling back cleanly on non-finite input.
 */
export function clampNumber(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Strictly checks whether a stage-space coordinate lies inside the canvas rectangle
 * [0..width] x [0..height].
 */
export function isPointInsideCanvas(
  pt: Point2D,
  width: number,
  height: number,
  inset = 0,
): boolean {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
  const minX = Math.max(0, inset);
  const minY = Math.max(0, inset);
  const maxX = Math.max(minX, width - inset);
  const maxY = Math.max(minY, height - inset);
  return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
}

/**
 * Strictly clamps any 2D coordinate into the canvas rectangle [0..width] x [0..height].
 */
export function clampPointToCanvas(
  pt: Point2D,
  width: number,
  height: number,
): Point2D {
  const safeW = Math.max(1, sanitizeNumber(width, 1920));
  const safeH = Math.max(1, sanitizeNumber(height, 1080));
  return {
    x: clampNumber(pt.x, 0, safeW),
    y: clampNumber(pt.y, 0, safeH),
  };
}

/**
 * Clamps a StrokePoint's coordinates strictly into [0..width] x [0..height] while
 * sanitizing pressure and Bezier handles.
 */
export function clampStrokePointToCanvas(
  pt: StrokePoint,
  width: number,
  height: number,
): StrokePoint {
  const clamped = clampPointToCanvas(pt, width, height);
  return {
    ...pt,
    x: clamped.x,
    y: clamped.y,
    pressure: clampNumber(pt.pressure ?? 0.65, 0.05, 1),
    inHandle: pt.inHandle ? clampPointToCanvas(pt.inHandle, width, height) : undefined,
    outHandle: pt.outHandle ? clampPointToCanvas(pt.outHandle, width, height) : undefined,
  };
}

/**
 * Clamps every point in an array of StrokePoints strictly into the canvas rect.
 */
export function clampStrokePointsToCanvas(
  points: StrokePoint[],
  width: number,
  height: number,
): StrokePoint[] {
  const out = new Array<StrokePoint>(points.length);
  for (let i = 0; i < points.length; i++) {
    out[i] = clampStrokePointToCanvas(points[i], width, height);
  }
  return out;
}

/**
 * Clamps a stage-space point to [0..width] x [0..height] FIRST, then applies
 * the inverse layer matrix so even transformed/rotated/scaled layers strictly
 * stay inside the canvas paper boundary.
 */
export function clampStageToLocal(
  stagePt: Point2D,
  invLayerMatrix: Matrix2D,
  width: number,
  height: number,
): Point2D {
  const clampedStage = clampPointToCanvas(stagePt, width, height);
  const lx =
    invLayerMatrix.a * clampedStage.x +
    invLayerMatrix.c * clampedStage.y +
    invLayerMatrix.e;
  const ly =
    invLayerMatrix.b * clampedStage.x +
    invLayerMatrix.d * clampedStage.y +
    invLayerMatrix.f;
  return {
    x: sanitizeNumber(lx, clampedStage.x),
    y: sanitizeNumber(ly, clampedStage.y),
  };
}

/**
 * Clamps a VectorStroke's local points against stage canvas bounds using the
 * layer's forward & inverse matrices (or identity if none provided).
 */
export function clampStrokeToCanvas(
  stroke: VectorStroke,
  width: number,
  height: number,
  layerMatrix?: Matrix2D,
  invLayerMatrix?: Matrix2D,
): VectorStroke {
  if (!stroke.points.length) return stroke;
  if (!layerMatrix || !invLayerMatrix) {
    return {
      ...stroke,
      points: clampStrokePointsToCanvas(stroke.points, width, height),
    };
  }
  const clamped: StrokePoint[] = new Array(stroke.points.length);
  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    const sx = layerMatrix.a * p.x + layerMatrix.c * p.y + layerMatrix.e;
    const sy = layerMatrix.b * p.x + layerMatrix.d * p.y + layerMatrix.f;
    const localClamped = clampStageToLocal(
      { x: sx, y: sy },
      invLayerMatrix,
      width,
      height,
    );
    clamped[i] = {
      ...p,
      x: localClamped.x,
      y: localClamped.y,
      pressure: clampNumber(p.pressure ?? 0.65, 0.05, 1),
    };
  }
  return {
    ...stroke,
    points: clamped,
  };
}

/**
 * Sanitizes a Transform2D so corrupted NaN/Infinity values cannot break matrices or canvas calls.
 */
export function sanitizeTransform2D(t: Transform2D): Transform2D {
  return {
    ...t,
    x: sanitizeNumber(t.x, 0),
    y: sanitizeNumber(t.y, 0),
    z: sanitizeNumber(t.z, 0),
    rotation: sanitizeNumber(t.rotation, 0),
    rotateX: sanitizeNumber(t.rotateX, 0),
    rotateY: sanitizeNumber(t.rotateY, 0),
    scaleX: Math.abs(sanitizeNumber(t.scaleX, 1)) < 0.001 ? 0.001 : sanitizeNumber(t.scaleX, 1),
    scaleY: Math.abs(sanitizeNumber(t.scaleY, 1)) < 0.001 ? 0.001 : sanitizeNumber(t.scaleY, 1),
    scaleZ:
      t.scaleZ === undefined
        ? 1
        : Math.abs(sanitizeNumber(t.scaleZ, 1)) < 0.001
          ? 0.001
          : sanitizeNumber(t.scaleZ, 1),
    skewX: sanitizeNumber(t.skewX, 0),
    skewY: sanitizeNumber(t.skewY ?? 0, 0),
    perspectiveX: sanitizeNumber(t.perspectiveX ?? 0, 0),
    perspectiveY: sanitizeNumber(t.perspectiveY ?? 0, 0),
    pivotX: sanitizeNumber(t.pivotX, 0),
    pivotY: sanitizeNumber(t.pivotY, 0),
    opacity: clampNumber(t.opacity, 0, 1),
  };
}
