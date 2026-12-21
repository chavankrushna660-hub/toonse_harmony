/**
 * Exact math & geometry utilities ported directly from chavankrushna660-hub/AnimStudio
 * (src/anim/utils/math.ts) and owned natively by ToonSe.
 */

export interface AnimPoint {
  x: number;
  y: number;
  z?: number;
  pressure?: number;
  cx1?: number;
  cy1?: number;
  cx2?: number;
  cy2?: number;
}

export interface AnimTransform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX?: number;
  skewY?: number;
  rotateX?: number;
  rotateY?: number;
  width?: number;
  height?: number;
}

export interface AnimView360 {
  id: string;
  angle: number;
  label: string;
  drawingId: string;
}

export function rotatePoint(
  x: number,
  y: number,
  angleDeg: number
): { x: number; y: number } {
  if (!angleDeg) return { x, y };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

export function localToWorld(
  pt: { x: number; y: number },
  transform?: AnimTransform
): { x: number; y: number } {
  if (!transform) return { x: pt.x, y: pt.y };
  const sx = transform.scaleX ?? 1;
  const sy = transform.scaleY ?? 1;
  let x = pt.x * sx;
  let y = pt.y * sy;
  if (transform.skewX || transform.skewY) {
    const ox = x;
    const oy = y;
    x = ox + oy * Math.tan(((transform.skewX || 0) * Math.PI) / 180);
    y = oy + ox * Math.tan(((transform.skewY || 0) * Math.PI) / 180);
  }
  const rot = rotatePoint(x, y, transform.rotation || 0);
  return {
    x: rot.x + (transform.x || 0),
    y: rot.y + (transform.y || 0),
  };
}

export function worldToLocal(
  pt: { x: number; y: number },
  transform?: AnimTransform
): { x: number; y: number } {
  if (!transform) return { x: pt.x, y: pt.y };
  const dx = pt.x - (transform.x || 0);
  const dy = pt.y - (transform.y || 0);
  const unrot = rotatePoint(dx, dy, -(transform.rotation || 0));
  const sx = transform.scaleX || 1;
  const sy = transform.scaleY || 1;
  return {
    x: sx !== 0 ? unrot.x / sx : unrot.x,
    y: sy !== 0 ? unrot.y / sy : unrot.y,
  };
}

export function calculateBoundingBox(
  points: AnimPoint[],
  transform?: AnimTransform
) {
  if (!points || points.length === 0) {
    const cx = transform?.x || 0;
    const cy = transform?.y || 0;
    return {
      minX: cx - 10,
      minY: cy - 10,
      maxX: cx + 10,
      maxY: cy + 10,
      width: 20,
      height: 20,
      cx,
      cy,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const wp = transform ? localToWorld(points[i], transform) : points[i];
    if (wp.x < minX) minX = wp.x;
    if (wp.y < minY) minY = wp.y;
    if (wp.x > maxX) maxX = wp.x;
    if (wp.y > maxY) maxY = wp.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
  };
}

export function unifyStrokesToSinglePath(strokes: AnimPoint[][]): AnimPoint[] {
  const result: AnimPoint[] = [];
  for (const stroke of strokes) {
    for (const p of stroke) {
      result.push({ x: p.x, y: p.y, pressure: p.pressure });
    }
  }
  return result;
}

export function isPointInPolygon(
  pt: { x: number; y: number },
  polygon: { x: number; y: number }[]
): boolean {
  if (!polygon || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findClosestView360(
  views: AnimView360[],
  angle: number
): AnimView360 | null {
  if (!views || views.length === 0) return null;
  const norm = ((angle % 360) + 360) % 360;
  let best = views[0];
  let bestDist = Infinity;
  for (const v of views) {
    const vNorm = ((v.angle % 360) + 360) % 360;
    const diff = Math.abs(vNorm - norm);
    const dist = Math.min(diff, 360 - diff);
    if (dist < bestDist) {
      bestDist = dist;
      best = v;
    }
  }
  return best;
}

/** Fast Douglas-Peucker point simplification for Dynamic LOD */
export function simplifyDouglasPeucker(
  points: AnimPoint[],
  tolerance: number
): AnimPoint[] {
  if (!points || points.length <= 3 || tolerance <= 0) return points;
  const sqTol = tolerance * tolerance;
  const getSqSegDist = (p: AnimPoint, a: AnimPoint, b: AnimPoint) => {
    let x = a.x;
    let y = a.y;
    let dx = b.x - x;
    let dy = b.y - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) {
        x = b.x;
        y = b.y;
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    dx = p.x - x;
    dy = p.y - y;
    return dx * dx + dy * dy;
  };
  const out: AnimPoint[] = [points[0]];
  const stack: [number, number][] = [[0, points.length - 1]];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxSq = sqTol;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const sq = getSqSegDist(points[i], points[first], points[last]);
      if (sq > maxSq) {
        idx = i;
        maxSq = sq;
      }
    }
    if (idx !== -1) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  for (let i = 1; i < points.length; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}
