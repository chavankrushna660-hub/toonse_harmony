import { LiquifyFreezeZone, LiquifyMode, Point2D, StrokePoint, VectorStroke } from './types';

/**
 * Photoshop-Grade Vector Liquify Brush Engine!
 * Automatically subdivides long segments inside the Liquify radius so even geometric shapes
 * and sparse curves deform smoothly like clay, then applies cosine-falloff displacement fields:
 *   - push (Forward Warp)
 *   - twirlCW / twirlCCW (Vortex Twirl)
 *   - bloat (Radial Expand)
 *   - pucker (Radial Pinch)
 *   - smooth (Laplacian Relaxation / Reconstruct)
 *   - freeze / thaw (Photoshop Freeze Mask protection — frozen regions do NOT move!)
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

/**
 * Computes Freeze Mask damping factor in [0..1] (0 = completely frozen, 1 = completely unfrozen).
 */
export function computeFreezeMaskFactor(
  pt: Point2D,
  freezeZones?: LiquifyFreezeZone[]
): number {
  if (!freezeZones || freezeZones.length === 0) return 1;
  let mobility = 1;
  for (const z of freezeZones) {
    const d = Math.hypot(pt.x - z.x, pt.y - z.y);
    if (d < z.r * 0.72) return 0; // Core frozen zone -> 100% locked
    if (d < z.r) {
      const feather = (d - z.r * 0.72) / Math.max(1, z.r * 0.28);
      mobility = Math.min(mobility, feather);
    }
  }
  return mobility;
}

export function applyLiquifyToPoint(
  pt: Point2D,
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number,
  mode: LiquifyMode,
  freezeZones?: LiquifyFreezeZone[]
): Point2D {
  if (mode === 'freeze' || mode === 'thaw') return pt;
  const rx = pt.x - center.x;
  const ry = pt.y - center.y;
  const dist = Math.hypot(rx, ry);
  if (dist >= radius || radius < 1) return pt;

  const freezeFactor = computeFreezeMaskFactor(pt, freezeZones);
  if (freezeFactor <= 1e-4) return pt;

  // Smooth C2 cosine bell falloff (1 at center, 0 at radius edge)
  const norm = dist / radius;
  const falloff = 0.5 * (1 + Math.cos(Math.PI * norm));
  const power = Math.max(0.05, Math.min(1, strength)) * falloff * freezeFactor;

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
  mode: LiquifyMode,
  freezeZones?: LiquifyFreezeZone[],
  selectedStrokeIds?: string[]
): VectorStroke[] {
  if (mode === 'freeze' || mode === 'thaw') return strokes;
  const selectedSet =
    selectedStrokeIds && selectedStrokeIds.length > 0 ? new Set(selectedStrokeIds) : null;

  return strokes.map((stroke) => {
    if (stroke.kind === 'text' || stroke.points.length < 2) return stroke;
    if (selectedSet && !selectedSet.has(stroke.id)) return stroke;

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
        const freezeFactor = computeFreezeMaskFactor(pt, freezeZones);
        if (freezeFactor <= 1e-4) return pt;
        const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / radius)));
        const factor = Math.min(0.75, strength * falloff * 0.6 * freezeFactor);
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
      const next = applyLiquifyToPoint(pt, center, delta, radius, strength, mode, freezeZones);
      return {
        ...pt,
        x: next.x,
        y: next.y,
        inHandle: pt.inHandle
          ? applyLiquifyToPoint(pt.inHandle, center, delta, radius, strength, mode, freezeZones)
          : undefined,
        outHandle: pt.outHandle
          ? applyLiquifyToPoint(pt.outHandle, center, delta, radius, strength, mode, freezeZones)
          : undefined,
      };
    });

    return { ...stroke, points: warpedPts };
  });
}

/**
 * Applies Photoshop Liquify warp directly onto a Raster / PNG pixel buffer!
 * Uses inverse-mapping bilinear sampling with Freeze Mask protection.
 */
export function applyLiquifyToRaster(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number,
  mode: LiquifyMode,
  freezeZones?: LiquifyFreezeZone[]
): void {
  if (mode === 'freeze' || mode === 'thaw' || radius < 2) return;
  const copy = new Uint8ClampedArray(data);
  const x0 = Math.max(0, Math.floor(center.x - radius));
  const y0 = Math.max(0, Math.floor(center.y - radius));
  const x1 = Math.min(width - 1, Math.ceil(center.x + radius));
  const y1 = Math.min(height - 1, Math.ceil(center.y + radius));
  const str = Math.max(0.05, Math.min(1, strength));

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const rx = x - center.x;
      const ry = y - center.y;
      const dist = Math.hypot(rx, ry);
      if (dist >= radius) continue;

      const freeze = computeFreezeMaskFactor({ x, y }, freezeZones);
      if (freeze <= 1e-4) continue;

      const norm = dist / radius;
      const falloff = 0.5 * (1 + Math.cos(Math.PI * norm)) * str * freeze;

      let sx = x;
      let sy = y;
      if (mode === 'push') {
        sx = x - delta.x * falloff;
        sy = y - delta.y * falloff;
      } else if (mode === 'twirlCW' || mode === 'twirlCCW') {
        const dir = mode === 'twirlCW' ? -1 : 1; // inverse mapping
        const ang = dir * falloff * 0.45;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        sx = center.x + rx * c - ry * s;
        sy = center.y + rx * s + ry * c;
      } else if (mode === 'bloat' || mode === 'pucker') {
        const sign = mode === 'bloat' ? -1 : 1; // inverse mapping
        const push = sign * falloff * radius * 0.16 * (1 - norm * 0.5);
        if (dist > 0.5) {
          sx = x + (rx / dist) * push;
          sy = y + (ry / dist) * push;
        }
      }

      const ix = Math.max(0, Math.min(width - 2, Math.floor(sx)));
      const iy = Math.max(0, Math.min(height - 2, Math.floor(sy)));
      const fx = Math.max(0, Math.min(1, sx - ix));
      const fy = Math.max(0, Math.min(1, sy - iy));

      const i00 = (iy * width + ix) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + width * 4;
      const i11 = i01 + 4;
      const dstIdx = (y * width + x) * 4;

      for (let ch = 0; ch < 4; ch++) {
        const top = copy[i00 + ch] * (1 - fx) + copy[i10 + ch] * fx;
        const bot = copy[i01 + ch] * (1 - fx) + copy[i11 + ch] * fx;
        data[dstIdx + ch] = top * (1 - fy) + bot * fy;
      }
    }
  }
}
