import { clampStrokeToCanvas } from './canvasBounds';
import { BooleanOpType, Point2D, StrokePoint, VectorStroke } from './types';

export interface BooleanResult {
  strokes: VectorStroke[];
  gridAreaPx: number;
}

/**
 * Converts an open polyline stroke into a closed capsule polygon of width `radius * 2`
 * so even open brush/pencil strokes work cleanly with Union/Subtract/Intersect/Exclude.
 */
export function strokeToClosedPolygon(stroke: VectorStroke): Point2D[] {
  const pts = stroke.points;
  if (pts.length < 2) return [];
  const isClosed = Boolean(stroke.closed || stroke.kind === 'fill');
  if (isClosed && pts.length >= 3) {
    return pts.map((p) => ({ x: p.x, y: p.y }));
  }

  const r = Math.max(3, (stroke.size || 8) * 0.5);
  const leftSide: Point2D[] = [];
  const rightSide: Point2D[] = [];

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const rad = r * Math.max(0.35, pts[i].pressure ?? 1);
    leftSide.push({ x: pts[i].x + nx * rad, y: pts[i].y + ny * rad });
    rightSide.push({ x: pts[i].x - nx * rad, y: pts[i].y - ny * rad });
  }
  rightSide.reverse();
  return [...leftSide, ...rightSide];
}

/**
 * Pure scanline even-odd polygon rasterizer onto a Uint8Array mask (zero DOM dependencies).
 */
function rasterizePolygonMask(
  poly: Point2D[],
  mask: Uint8Array,
  gw: number,
  gh: number,
  minX: number,
  minY: number,
  scale: number
): void {
  const n = poly.length;
  if (n < 3) return;
  const xs: number[] = [];

  for (let py = 0; py < gh; py++) {
    const wy = minY + (py + 0.5) / scale;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if ((a.y <= wy && b.y > wy) || (b.y <= wy && a.y > wy)) {
        const ix = a.x + ((wy - a.y) * (b.x - a.x)) / (b.y - a.y);
        xs.push(ix);
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const rowOff = py * gw;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const startCol = Math.max(0, Math.floor((xs[k] - minX) * scale));
      const endCol = Math.min(gw - 1, Math.ceil((xs[k + 1] - minX) * scale));
      for (let px = startCol; px <= endCol; px++) {
        mask[rowOff + px] = 1;
      }
    }
  }
}

/**
 * Ramer-Douglas-Peucker simplification for smooth, clean vector contours.
 */
export function simplifyPointsRDP(pts: Point2D[], epsilon: number): Point2D[] {
  if (pts.length <= 3) return pts;
  let maxDist = 0;
  let splitIdx = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;

  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    let dist: number;
    if (lenSq < 1e-8) {
      dist = Math.hypot(p.x - a.x, p.y - a.y);
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
      dist = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    }
    if (dist > maxDist) {
      maxDist = dist;
      splitIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPointsRDP(pts.slice(0, splitIdx + 1), epsilon);
    const right = simplifyPointsRDP(pts.slice(splitIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

function chaikinSmoothClosed(pts: Point2D[], iterations: number): Point2D[] {
  let curr = pts;
  for (let it = 0; it < iterations; it++) {
    if (curr.length < 3 || curr.length > 400) break;
    const next: Point2D[] = [];
    for (let i = 0; i < curr.length; i++) {
      const a = curr[i];
      const b = curr[(i + 1) % curr.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    curr = next;
  }
  return curr;
}

/**
 * Extracts closed contour loops from a binary mask using Marching Squares edge chaining.
 * Handles concave shapes, multiple islands, and thin parts reliably without infinite loops.
 */
export function extractContoursMarchingSquares(
  mask: Uint8Array,
  gw: number,
  gh: number,
  minX: number,
  minY: number,
  scale: number
): Point2D[][] {
  const sample = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= gw || y >= gh) return 0;
    return mask[y * gw + x];
  };

  // Build directed boundary segments on the (gw+1) x (gh+1) dual grid using key string map
  // Edge midpoints in half-integer coordinates (2*x, 2*y) so keys are exact integers
  const edges = new Map<number, number[]>();
  const stride = (gw + 2) * 2;
  const encode = (hx: number, hy: number) => hy * stride + hx;
  const decode = (k: number): Point2D => {
    const hy = Math.floor(k / stride);
    const hx = k - hy * stride;
    return { x: minX + (hx * 0.5) / scale, y: minY + (hy * 0.5) / scale };
  };

  const addSeg = (ax: number, ay: number, bx: number, by: number) => {
    const ka = encode(ax, ay);
    const kb = encode(bx, by);
    const list = edges.get(ka);
    if (list) list.push(kb);
    else edges.set(ka, [kb]);
  };

  // Marching squares cell corners (tl, tr, br, bl) over padded grid [-1..gw]
  for (let y = -1; y < gh; y++) {
    for (let x = -1; x < gw; x++) {
      const tl = sample(x, y);
      const tr = sample(x + 1, y);
      const br = sample(x + 1, y + 1);
      const bl = sample(x, y + 1);
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      // Half-coords of cell edges: top=(2x+2, 2y+1), right=(2x+3, 2y+2), bottom=(2x+2, 2y+3), left=(2x+1, 2y+2)
      const tx = 2 * x + 2;
      const ty = 2 * y + 1;
      const rx = 2 * x + 3;
      const ry = 2 * y + 2;
      const bx = 2 * x + 2;
      const by = 2 * y + 3;
      const lx = 2 * x + 1;
      const ly = 2 * y + 2;

      switch (code) {
        case 1: addSeg(bx, by, lx, ly); break;
        case 2: addSeg(rx, ry, bx, by); break;
        case 3: addSeg(rx, ry, lx, ly); break;
        case 4: addSeg(tx, ty, rx, ry); break;
        case 5: addSeg(tx, ty, lx, ly); addSeg(bx, by, rx, ry); break;
        case 6: addSeg(tx, ty, bx, by); break;
        case 7: addSeg(tx, ty, lx, ly); break;
        case 8: addSeg(lx, ly, tx, ty); break;
        case 9: addSeg(bx, by, tx, ty); break;
        case 10: addSeg(lx, ly, bx, by); addSeg(rx, ry, tx, ty); break;
        case 11: addSeg(rx, ry, tx, ty); break;
        case 12: addSeg(lx, ly, rx, ry); break;
        case 13: addSeg(bx, by, rx, ry); break;
        case 14: addSeg(lx, ly, bx, by); break;
      }
    }
  }

  const contours: Point2D[][] = [];
  for (const startKey of Array.from(edges.keys())) {
    while (true) {
      const nextList = edges.get(startKey);
      if (!nextList || nextList.length === 0) break;

      const loop: Point2D[] = [decode(startKey)];
      let curr = nextList.pop()!;
      let safety = 0;
      while (curr !== startKey && safety < 20000) {
        safety++;
        loop.push(decode(curr));
        const nl = edges.get(curr);
        if (!nl || nl.length === 0) break;
        curr = nl.pop()!;
      }

      if (loop.length >= 6) {
        const simplified = simplifyPointsRDP(loop, Math.max(1.0, 1.35 / scale));
        if (simplified.length >= 3) {
          contours.push(chaikinSmoothClosed(simplified, 1));
        }
      }
    }
  }

  contours.sort((a, b) => b.length - a.length);
  return contours;
}

/**
 * Pure TypeScript Vector Boolean Operations Engine (Union / Subtract / Intersect / Exclude).
 * Works identically in browser and Node.js unit tests with zero DOM dependency.
 */
export function computeVectorBoolean(
  strokeA: VectorStroke,
  strokeB: VectorStroke,
  op: BooleanOpType,
  sceneW: number,
  sceneH: number
): BooleanResult | null {
  const polyA = strokeToClosedPolygon(strokeA);
  const polyB = strokeToClosedPolygon(strokeB);
  if (polyA.length < 3 || polyB.length < 3) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of [...polyA, ...polyB]) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const pad = 12;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const spanW = Math.max(1, maxX - minX);
  const spanH = Math.max(1, maxY - minY);
  const maxDim = 220;
  const scale = Math.min(2.0, maxDim / Math.max(spanW, spanH));
  const gw = Math.max(8, Math.ceil(spanW * scale));
  const gh = Math.max(8, Math.ceil(spanH * scale));

  const maskA = new Uint8Array(gw * gh);
  const maskB = new Uint8Array(gw * gh);
  rasterizePolygonMask(polyA, maskA, gw, gh, minX, minY, scale);
  rasterizePolygonMask(polyB, maskB, gw, gh, minX, minY, scale);

  const outMask = new Uint8Array(gw * gh);
  let filledCells = 0;
  for (let i = 0; i < gw * gh; i++) {
    const a = maskA[i];
    const b = maskB[i];
    let val = 0;
    if (op === 'union') val = a | b;
    else if (op === 'subtract') val = a && !b ? 1 : 0;
    else if (op === 'intersect') val = a & b;
    else if (op === 'exclude') val = a ^ b;
    outMask[i] = val;
    filledCells += val;
  }

  if (filledCells < 4) return null;

  const contours = extractContoursMarchingSquares(outMask, gw, gh, minX, minY, scale);
  if (contours.length === 0) return null;

  const uidBase = `bool_${op}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const strokes: VectorStroke[] = contours.slice(0, 6).map((pts, idx) => {
    const strokePts: StrokePoint[] = pts.map((p) => ({ x: p.x, y: p.y, pressure: 1 }));
    return clampStrokeToCanvas(
      {
        ...strokeA,
        id: `${uidBase}_${idx}`,
        kind: strokeA.kind === 'fill' ? 'fill' : 'shape',
        closed: true,
        fillColorId: strokeA.fillColorId || strokeA.colorId,
        points: strokePts,
      },
      sceneW,
      sceneH
    );
  });

  return {
    strokes,
    gridAreaPx: filledCells / (scale * scale),
  };
}
