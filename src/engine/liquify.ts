import { LiquifyMode, Point2D, StrokePoint, VectorStroke } from './types';

/**
 * Photoshop-Grade Vector Liquify Brush Engine!
 * Automatically subdivides long segments inside the Liquify radius so even geometric shapes
 * and sparse curves deform smoothly like clay, then applies cosine-falloff displacement fields:
 *   - push (Forward Warp)
 *   - twirlCW / twirlCCW (Vortex Twirl)
 *   - bloat (Radial Expand)
 *   - pucker (Radial Pinch)
 *   - smooth (Laplacian Relaxation / Reconstruct)
 */
function subdivideNearBrush(
  points: StrokePoint[],
  center: Point2D,
  radius: number,
  closed = false
): StrokePoint[] {
  if (points.length < 2) return points;
  const maxSegLen = Math.max(5, radius * 0.22);
  const out: StrokePoint[] = [];
  const limit = closed ? points.length : points.length - 1;

  for (let i = 0; i < limit; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    out.push(a);

    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    const distToBrush = Math.hypot(midX - center.x, midY - center.y);
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);

    if (distToBrush < radius * 1.35 && segLen > maxSegLen && points.length < 260) {
      const steps = Math.min(6, Math.ceil(segLen / maxSegLen));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        out.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          pressure: a.pressure + (b.pressure - a.pressure) * t,
        });
      }
    }
  }
  if (!closed) {
    out.push(points[points.length - 1]);
  }
  return out;
}

export function applyLiquifyToPoint(
  pt: Point2D,
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number,
  mode: LiquifyMode
): Point2D {
  const rx = pt.x - center.x;
  const ry = pt.y - center.y;
  const dist = Math.hypot(rx, ry);
  if (dist >= radius || radius < 1) return pt;

  // Smooth C2 cosine bell falloff (1 at center, 0 at radius edge)
  const norm = dist / radius;
  const falloff = 0.5 * (1 + Math.cos(Math.PI * norm));
  const power = Math.max(0.05, Math.min(1, strength)) * falloff;

  if (mode === 'push') {
    return {
      x: pt.x + delta.x * power,
      y: pt.y + delta.y * power,
    };
  }

  if (mode === 'twirlCW' || mode === 'twirlCCW') {
    const dir = mode === 'twirlCW' ? 1 : -1;
    const angle = dir * power * 0.42;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return {
      x: center.x + rx * c - ry * s,
      y: center.y + rx * s + ry * c,
    };
  }

  if (mode === 'bloat' || mode === 'pucker') {
    const sign = mode === 'bloat' ? 1 : -1;
    if (dist < 0.5) return pt;
    const pushAmt = sign * power * radius * 0.16 * (1 - norm * 0.5);
    return {
      x: pt.x + (rx / dist) * pushAmt,
      y: pt.y + (ry / dist) * pushAmt,
    };
  }

  return pt;
}

export function applyLiquifyToStrokes(
  strokes: VectorStroke[],
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number,
  mode: LiquifyMode
): VectorStroke[] {
  return strokes.map((stroke) => {
    if (stroke.kind === 'text' || stroke.points.length < 2) return stroke;

    // Quick reject if no points near radius
    const anyNear = stroke.points.some(
      (p) => Math.hypot(p.x - center.x, p.y - center.y) < radius * 1.4
    );
    if (!anyNear) return stroke;

    const densePts = subdivideNearBrush(stroke.points, center, radius, Boolean(stroke.closed));

    if (mode === 'smooth') {
      const relaxed = densePts.map((pt, i) => {
        const dist = Math.hypot(pt.x - center.x, pt.y - center.y);
        if (dist >= radius || i === 0 || i === densePts.length - 1) return pt;
        const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / radius)));
        const factor = Math.min(0.75, strength * falloff * 0.6);
        const prev = densePts[i - 1];
        const next = densePts[i + 1];
        const avgX = (prev.x + next.x) * 0.5;
        const avgY = (prev.y + next.y) * 0.5;
        return {
          ...pt,
          x: pt.x + (avgX - pt.x) * factor,
          y: pt.y + (avgY - pt.y) * factor,
        };
      });
      return { ...stroke, points: relaxed };
    }

    const warpedPts = densePts.map((pt) => {
      const next = applyLiquifyToPoint(pt, center, delta, radius, strength, mode);
      return {
        ...pt,
        x: next.x,
        y: next.y,
        inHandle: pt.inHandle
          ? applyLiquifyToPoint(pt.inHandle, center, delta, radius, strength, mode)
          : undefined,
        outHandle: pt.outHandle
          ? applyLiquifyToPoint(pt.outHandle, center, delta, radius, strength, mode)
          : undefined,
      };
    });

    return { ...stroke, points: warpedPts };
  });
}
