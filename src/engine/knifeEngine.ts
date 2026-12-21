import { clampStrokeToCanvas } from './canvasBounds';
import { KnifeKeepSide, Point2D, StrokePoint, VectorStroke } from './types';

export interface KnifeSliceOptions {
  keepSide?: KnifeKeepSide;
  separateDistance?: number;
  sceneW: number;
  sceneH: number;
}

export interface KnifeSliceResult {
  nextStrokes: VectorStroke[];
  cutCount: number;
  createdIds: string[];
}

const EPS = 1e-6;

function cross2(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

/**
 * Signed perpendicular distance from point p to directed line a -> b.
 * Positive = left side, Negative = right side.
 */
function signedSide(p: Point2D, a: Point2D, b: Point2D): number {
  return cross2(b.x - a.x, b.y - a.y, p.x - a.x, p.y - a.y);
}

/**
 * Exact segment-segment intersection between p1->p2 and q1->q2.
 * Returns { t, u, x, y } where t in [0, 1] along p1->p2 and u in [0, 1] along q1->q2.
 */
export function intersectSegments(
  p1: Point2D,
  p2: Point2D,
  q1: Point2D,
  q2: Point2D
): { t: number; u: number; x: number; y: number } | null {
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const sx = q2.x - q1.x;
  const sy = q2.y - q1.y;
  const denom = cross2(rx, ry, sx, sy);
  if (Math.abs(denom) < EPS) return null;

  const qpx = q1.x - p1.x;
  const qpy = q1.y - p1.y;
  const t = cross2(qpx, qpy, sx, sy) / denom;
  const u = cross2(qpx, qpy, rx, ry) / denom;
  if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) {
    const tc = Math.max(0, Math.min(1, t));
    return {
      t: tc,
      u: Math.max(0, Math.min(1, u)),
      x: p1.x + rx * tc,
      y: p1.y + ry * tc,
    };
  }
  return null;
}

/**
 * Sutherland-Hodgman polygon clip against a half-plane defined by line a->b.
 * keepPositive = true keeps points where signedSide >= 0 (left),
 * keepPositive = false keeps points where signedSide <= 0 (right).
 */
function clipPolygonHalfPlane(
  poly: StrokePoint[],
  a: Point2D,
  b: Point2D,
  keepPositive: boolean
): StrokePoint[] {
  if (poly.length < 3) return [];
  const out: StrokePoint[] = [];
  const inside = (p: StrokePoint) => {
    const s = signedSide(p, a, b);
    return keepPositive ? s >= -EPS : s <= EPS;
  };

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % poly.length];
    const currIn = inside(curr);
    const nextIn = inside(next);

    if (currIn && nextIn) {
      out.push({ x: next.x, y: next.y, pressure: next.pressure });
    } else if (currIn && !nextIn) {
      const s1 = signedSide(curr, a, b);
      const s2 = signedSide(next, a, b);
      const denom = s1 - s2;
      if (Math.abs(denom) > EPS) {
        const t = Math.max(0, Math.min(1, s1 / denom));
        out.push({
          x: curr.x + (next.x - curr.x) * t,
          y: curr.y + (next.y - curr.y) * t,
          pressure: curr.pressure + (next.pressure - curr.pressure) * t,
        });
      }
    } else if (!currIn && nextIn) {
      const s1 = signedSide(curr, a, b);
      const s2 = signedSide(next, a, b);
      const denom = s1 - s2;
      if (Math.abs(denom) > EPS) {
        const t = Math.max(0, Math.min(1, s1 / denom));
        out.push({
          x: curr.x + (next.x - curr.x) * t,
          y: curr.y + (next.y - curr.y) * t,
          pressure: curr.pressure + (next.pressure - curr.pressure) * t,
        });
      }
      out.push({ x: next.x, y: next.y, pressure: next.pressure });
    }
  }
  return out;
}

function polygonArea(pts: StrokePoint[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function translatePoints(pts: StrokePoint[], dx: number, dy: number): StrokePoint[] {
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) return pts;
  return pts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
}

function strokeSegmentHitsCut(pts: StrokePoint[], closed: boolean, a: Point2D, b: Point2D): boolean {
  const n = pts.length;
  if (n < 2) return false;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    if (intersectSegments(p1, p2, a, b)) return true;
  }
  return false;
}

/**
 * Slices a single vector stroke (open brush/pencil path OR closed shape/fill polygon)
 * along cut line a -> b. Returns null if the cut line does not cross the stroke.
 */
export function sliceStrokeWithLine(
  stroke: VectorStroke,
  lineStart: Point2D,
  lineEnd: Point2D,
  options: KnifeSliceOptions
): VectorStroke[] | null {
  if (stroke.kind === 'text' || stroke.points.length < 2) return null;
  const dxLine = lineEnd.x - lineStart.x;
  const dyLine = lineEnd.y - lineStart.y;
  const lineLen = Math.hypot(dxLine, dyLine);
  if (lineLen < 2) return null;

  const isClosed = Boolean(stroke.closed || stroke.kind === 'fill');
  if (!strokeSegmentHitsCut(stroke.points, isClosed, lineStart, lineEnd)) {
    return null;
  }

  // Unit left normal of cut line a->b
  const nx = -dyLine / lineLen;
  const ny = dxLine / lineLen;
  const keepSide: KnifeKeepSide = options.keepSide ?? 'both';
  const sep = Math.max(0, Math.min(80, options.separateDistance ?? 10)) * 0.5;
  const uidBase = `${stroke.id}_cut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (isClosed && stroke.points.length >= 3) {
    // Strip duplicate closing vertex if present
    const first = stroke.points[0];
    const last = stroke.points[stroke.points.length - 1];
    const cleanPoly =
      stroke.points.length > 3 && Math.hypot(first.x - last.x, first.y - last.y) < 0.5
        ? stroke.points.slice(0, -1)
        : stroke.points;

    const leftPoly = clipPolygonHalfPlane(cleanPoly, lineStart, lineEnd, true);
    const rightPoly = clipPolygonHalfPlane(cleanPoly, lineStart, lineEnd, false);

    const pieces: VectorStroke[] = [];
    if ((keepSide === 'both' || keepSide === 'left') && leftPoly.length >= 3 && polygonArea(leftPoly) > 4) {
      const shifted = translatePoints(leftPoly, nx * sep, ny * sep);
      pieces.push(
        clampStrokeToCanvas(
          {
            ...stroke,
            id: `${uidBase}_L`,
            closed: true,
            points: shifted,
          },
          options.sceneW,
          options.sceneH
        )
      );
    }
    if ((keepSide === 'both' || keepSide === 'right') && rightPoly.length >= 3 && polygonArea(rightPoly) > 4) {
      const shifted = translatePoints(rightPoly, -nx * sep, -ny * sep);
      pieces.push(
        clampStrokeToCanvas(
          {
            ...stroke,
            id: `${uidBase}_R`,
            closed: true,
            points: shifted,
          },
          options.sceneW,
          options.sceneH
        )
      );
    }
    return pieces.length > 0 ? pieces : null;
  }

  // Open stroke splitting at every exact segment intersection (handles cuts passing directly through vertices!)
  const segments: Array<{ pts: StrokePoint[]; side: 'left' | 'right' }> = [];
  let current: StrokePoint[] = [{ ...stroke.points[0] }];
  let currentSide: 'left' | 'right' = signedSide(stroke.points[0], lineStart, lineEnd) >= 0 ? 'left' : 'right';

  const pathLength = (pts: StrokePoint[]): number => {
    let total = 0;
    for (let k = 0; k < pts.length - 1; k++) {
      total += Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
    }
    return total;
  };

  for (let i = 0; i < stroke.points.length - 1; i++) {
    const p1 = stroke.points[i];
    const p2 = stroke.points[i + 1];
    const hit = intersectSegments(p1, p2, lineStart, lineEnd);
    if (hit) {
      const hitPt: StrokePoint = {
        x: hit.x,
        y: hit.y,
        pressure: p1.pressure + (p2.pressure - p1.pressure) * hit.t,
      };
      const last = current[current.length - 1];
      if (!last || Math.hypot(last.x - hitPt.x, last.y - hitPt.y) > 1e-3) {
        current.push(hitPt);
      }
      if (current.length >= 2 && pathLength(current) > 1e-2) {
        segments.push({ pts: current, side: currentSide });
      }
      const nextSideRaw = signedSide(p2, lineStart, lineEnd);
      if (Math.abs(nextSideRaw) > EPS) {
        currentSide = nextSideRaw >= 0 ? 'left' : 'right';
      }
      current = [{ ...hitPt }];
      if (Math.hypot(p2.x - hitPt.x, p2.y - hitPt.y) > 1e-3) {
        current.push({ ...p2 });
      }
    } else {
      current.push({ ...p2 });
    }
  }
  if (current.length >= 2 && pathLength(current) > 1e-2) {
    segments.push({ pts: current, side: currentSide });
  }

  if (segments.length < 2) return null;

  const pieces: VectorStroke[] = [];
  segments.forEach((seg, idx) => {
    if (keepSide === 'left' && seg.side !== 'left') return;
    if (keepSide === 'right' && seg.side !== 'right') return;
    const dir = seg.side === 'left' ? 1 : -1;
    const shifted = translatePoints(seg.pts, nx * sep * dir, ny * sep * dir);
    pieces.push(
      clampStrokeToCanvas(
        {
          ...stroke,
          id: `${uidBase}_${idx}`,
          points: shifted,
        },
        options.sceneW,
        options.sceneH
      )
    );
  });

  return pieces;
}

/**
 * Slices all matching strokes in a sub-layer along the cut line.
 * If targetStrokeIds is non-empty, restricts slicing strictly to those selected strokes;
 * otherwise slices every stroke crossed by the knife line.
 */
export function sliceStrokesWithLine(
  strokes: VectorStroke[],
  targetStrokeIds: string[] | null,
  lineStart: Point2D,
  lineEnd: Point2D,
  options: KnifeSliceOptions
): KnifeSliceResult {
  const targetSet = targetStrokeIds && targetStrokeIds.length > 0 ? new Set(targetStrokeIds) : null;
  const nextStrokes: VectorStroke[] = [];
  const createdIds: string[] = [];
  let cutCount = 0;

  for (const stroke of strokes) {
    if (targetSet && !targetSet.has(stroke.id)) {
      nextStrokes.push(stroke);
      continue;
    }
    const sliced = sliceStrokeWithLine(stroke, lineStart, lineEnd, options);
    if (sliced !== null) {
      cutCount++;
      for (const piece of sliced) {
        nextStrokes.push(piece);
        createdIds.push(piece.id);
      }
    } else {
      nextStrokes.push(stroke);
    }
  }

  return { nextStrokes, cutCount, createdIds };
}
