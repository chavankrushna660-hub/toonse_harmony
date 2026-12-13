import { distanceToSegment, getStrokesBounds, pointInPolygon } from './math';
import {
  BoneNode,
  ColourPot,
  PerspectiveWarpQuad,
  Point2D,
  StrokePoint,
  VectorStroke,
} from './types';

/**
 * ============================================================================
 * TOONSE PHOTOSHOP + ADOBE ANIMATE ADVANCED ENGINE
 * Pure deterministic algorithms (0 external dependencies, 100% unit-tested):
 *  1. 2D Projective Homography Solver (8-DOF Gaussian Elimination) for Perspective Warp
 *  2. 2-Bone Analytical Inverse Kinematics (IK) Solver for Animate Bone Tool
 *  3. Object Selection Connected-Cluster Detector (Vector & Raster)
 *  4. Magic Wand / Color Range Selection (Contiguous BFS & Global Color Match)
 *  5. Multi-Pass Boundary Diffusion Inpainting (Remove Tool, Spot Healing, Content-Aware Move)
 *  6. Pixel & Vector Smudge Brush
 *  7. Clone Stamp Pixel & Vector Transfer
 *  8. Patch Tool Feathered Texture Transfer
 *  9. Wet Pigment Mixer Brush Blending
 * 10. Adobe Animate Direct Curve Rubber-Band Pulling (Selection Tool V)
 * 11. Adobe Animate Auto Lip-Sync Phoneme Exposure Generator
 * ============================================================================
 */

export type HomographyMatrix = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY_HOMOGRAPHY: HomographyMatrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function createPerspectiveQuadFromBounds(bounds: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): PerspectiveWarpQuad {
  const pad = 16;
  const x0 = bounds.minX - pad;
  const y0 = bounds.minY - pad;
  const x1 = bounds.maxX + pad;
  const y1 = bounds.maxY + pad;
  return {
    id: `persp_${Date.now().toString(36)}`,
    restCorners: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

/**
 * Solves the exact 3x3 Projective Homography H mapping 4 source corners to 4 destination corners.
 * Uses partial-pivoting Gaussian elimination on the 8x8 DLT linear system.
 */
export function solveHomography(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D]
): HomographyMatrix {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const { x: sx, y: sy } = src[i];
    const { x: dx, y: dy } = dst[i];
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) {
      return [...IDENTITY_HOMOGRAPHY];
    }
    if (pivotRow !== col) {
      [A[col], A[pivotRow]] = [A[pivotRow], A[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = A[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = A[r][col] / pivot;
      if (Math.abs(factor) < 1e-12) continue;
      for (let c = col; c < n; c++) {
        A[r][c] -= factor * A[col][c];
      }
      b[r] -= factor * b[col];
    }
  }

  const h = new Array<number>(8).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) {
      sum -= A[r][c] * h[c];
    }
    h[r] = sum / (Math.abs(A[r][r]) < 1e-10 ? 1 : A[r][r]);
  }

  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: HomographyMatrix, p: Point2D): Point2D {
  const denom = H[6] * p.x + H[7] * p.y + H[8];
  const safeDenom = Math.abs(denom) < 1e-5 ? (denom >= 0 ? 1e-5 : -1e-5) : denom;
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / safeDenom,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / safeDenom,
  };
}

// ---------------------------------------------------------------------------
// 2: ADOBE ANIMATE 2-BONE ANALYTICAL INVERSE KINEMATICS (IK) SOLVER
// ---------------------------------------------------------------------------
/**
 * Given a parent bone and child bone in rest pose, plus a dragged target position for the child tip,
 * computes exact delta angles (in degrees) for both parent and child bones using Law of Cosines.
 */
export function solveTwoBoneIK(
  parentBone: BoneNode,
  childBone: BoneNode,
  target: Point2D
): { parentAngleDeg: number; childAngleDeg: number } {
  const L1 = Math.max(1, Math.hypot(parentBone.endX - parentBone.x, parentBone.endY - parentBone.y));
  const L2 = Math.max(1, Math.hypot(childBone.endX - childBone.x, childBone.endY - childBone.y));

  const restA1 = Math.atan2(parentBone.endY - parentBone.y, parentBone.endX - parentBone.x);
  const restA2 = Math.atan2(childBone.endY - childBone.y, childBone.endX - childBone.x);
  const restRel = restA2 - restA1;

  const dx = target.x - parentBone.x;
  const dy = target.y - parentBone.y;
  const rawDist = Math.hypot(dx, dy);
  const minReach = Math.abs(L1 - L2) + 0.5;
  const maxReach = L1 + L2 - 0.5;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  const targetAng = Math.atan2(dy, dx);
  const cosShoulder = Math.max(
    -1,
    Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))
  );
  const cosElbow = Math.max(
    -1,
    Math.min(1, (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2))
  );

  // Preserve natural bend direction (sign of rest relative angle, defaulting to +1)
  const bendSign = restRel < -0.05 ? -1 : 1;
  const desiredA1 = targetAng - bendSign * Math.acos(cosShoulder);
  const desiredRel = bendSign * (Math.PI - Math.acos(cosElbow));

  const wrapDeg = (rad: number) => {
    let d = (rad * 180) / Math.PI;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return Number(d.toFixed(1));
  };

  return {
    parentAngleDeg: wrapDeg(desiredA1 - restA1),
    childAngleDeg: wrapDeg(desiredRel - restRel),
  };
}

// ---------------------------------------------------------------------------
// 3: PHOTOSHOP OBJECT SELECTION TOOL (Connected Cluster Detection)
// ---------------------------------------------------------------------------
/**
 * Detects a whole distinct drawn object (all spatially overlapping/adjacent strokes)
 * from a single click or drag box!
 */
export function detectObjectCluster(
  strokes: VectorStroke[],
  seedPoint: Point2D,
  proximityPad = 14
): string[] {
  if (strokes.length === 0) return [];

  const boxes = strokes.map((s) => ({
    stroke: s,
    bounds: getStrokesBounds([s]),
  }));

  // Find seed stroke under or closest to click point
  let seedIdx = -1;
  let bestDist = 42;

  for (let i = 0; i < boxes.length; i++) {
    const { stroke, bounds } = boxes[i];
    if (!bounds) continue;
    if (stroke.closed && stroke.points.length >= 3 && pointInPolygon(seedPoint, stroke.points)) {
      seedIdx = i;
      break;
    }
    for (let k = 0; k < stroke.points.length - 1; k++) {
      const d = distanceToSegment(seedPoint, stroke.points[k], stroke.points[k + 1]);
      if (d < bestDist) {
        bestDist = d;
        seedIdx = i;
      }
    }
    if (
      seedIdx < 0 &&
      seedPoint.x >= bounds.minX - proximityPad &&
      seedPoint.x <= bounds.maxX + proximityPad &&
      seedPoint.y >= bounds.minY - proximityPad &&
      seedPoint.y <= bounds.maxY + proximityPad
    ) {
      seedIdx = i;
    }
  }

  if (seedIdx < 0) return [];

  // BFS flood through overlapping / nearby bounding boxes (avoiding huge full-canvas backdrops!)
  const visited = new Set<number>([seedIdx]);
  const queue = [seedIdx];

  const isBackdrop = (b: { width: number; height: number }) => b.width > 950 && b.height > 520;

  while (queue.length > 0) {
    const curIdx = queue.shift()!;
    const cb = boxes[curIdx].bounds;
    if (!cb) continue;

    for (let j = 0; j < boxes.length; j++) {
      if (visited.has(j)) continue;
      const ob = boxes[j].bounds;
      if (!ob || isBackdrop(ob)) continue;
      const overlaps =
        cb.minX - proximityPad <= ob.maxX &&
        cb.maxX + proximityPad >= ob.minX &&
        cb.minY - proximityPad <= ob.maxY &&
        cb.maxY + proximityPad >= ob.minY;
      if (overlaps) {
        visited.add(j);
        queue.push(j);
      }
    }
  }

  return Array.from(visited).map((idx) => boxes[idx].stroke.id);
}

// ---------------------------------------------------------------------------
// 4: PHOTOSHOP MAGIC WAND & COLOR RANGE (Exact Pixel + Vector Color Match)
// ---------------------------------------------------------------------------
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function rgbToHexColor(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function colorDistanceRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number }
): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

export function selectStrokesByColorRange(
  strokes: VectorStroke[],
  targetColorHex: string,
  paletteMap: Map<string, ColourPot>,
  tolerance: number,
  contiguous: boolean,
  clickPt: Point2D
): string[] {
  const targetRgb = hexToRgb(targetColorHex);
  const matching = strokes.filter((s) => {
    const pot = paletteMap.get(s.colorId);
    const hex = s.customColor || pot?.color || '#000000';
    return colorDistanceRgb(hexToRgb(hex), targetRgb) <= Math.max(0, tolerance);
  });
  if (!contiguous || matching.length <= 1) {
    return matching.map((s) => s.id);
  }
  // Contiguous: find cluster around clickPt among matching-color strokes
  return detectObjectCluster(matching, clickPt, 16);
}

/**
 * Real Photoshop Magic Wand on pixel buffers (Uint8ClampedArray RGBA):
 *  - contiguous = true: 4-connected flood-fill from (startX, startY) within tolerance (0-255)
 *  - contiguous = false: Color Range selection across the ENTIRE image!
 * Returns Uint8Array mask (1 = selected, 0 = unselected) + bounding polygon hull.
 */
export function magicWandRasterMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  tolerance: number,
  contiguous: boolean
): { mask: Uint8Array; count: number; targetHex: string; bounds: { minX: number; minY: number; maxX: number; maxY: number } | null } {
  const sx = Math.max(0, Math.min(width - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(startY)));
  const idx0 = (sy * width + sx) * 4;
  const r0 = data[idx0];
  const g0 = data[idx0 + 1];
  const b0 = data[idx0 + 2];
  const a0 = data[idx0 + 3];
  const targetHex = rgbToHexColor(r0, g0, b0);

  const mask = new Uint8Array(width * height);
  let count = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  const matches = (pIdx: number): boolean => {
    const o = pIdx * 4;
    if (Math.abs(data[o + 3] - a0) > Math.max(12, tolerance * 2)) return false;
    return (
      Math.abs(data[o] - r0) <= tolerance &&
      Math.abs(data[o + 1] - g0) <= tolerance &&
      Math.abs(data[o + 2] - b0) <= tolerance
    );
  };

  if (!contiguous) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pIdx = y * width + x;
        if (matches(pIdx)) {
          mask[pIdx] = 1;
          count++;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  } else {
    const startIdx = sy * width + sx;
    const queue = new Int32Array(width * height);
    let head = 0;
    let tail = 0;
    mask[startIdx] = 1;
    queue[tail++] = startIdx;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      count++;
      if (cx < minX) minX = cx;
      if (cy < minY) minY = cy;
      if (cx > maxX) maxX = cx;
      if (cy > maxY) maxY = cy;

      if (cx > 0) {
        const n = cur - 1;
        if (!mask[n] && matches(n)) {
          mask[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cx < width - 1) {
        const n = cur + 1;
        if (!mask[n] && matches(n)) {
          mask[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy > 0) {
        const n = cur - width;
        if (!mask[n] && matches(n)) {
          mask[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy < height - 1) {
        const n = cur + width;
        if (!mask[n] && matches(n)) {
          mask[n] = 1;
          queue[tail++] = n;
        }
      }
    }
  }

  return {
    mask,
    count,
    targetHex,
    bounds: count > 0 ? { minX, minY, maxX, maxY } : null,
  };
}

// ---------------------------------------------------------------------------
// 5: REMOVE TOOL, SPOT HEALING & CONTENT-AWARE BACKGROUND INPAINTING
// ---------------------------------------------------------------------------
/**
 * Fast multi-pass harmonic boundary diffusion inpainting on RGBA pixel buffers.
 * Seamlessly reconstructs background behind removed objects, wires, or moved selections!
 */
export function inpaintRasterRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
  passes = 28
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const filled = new Uint8Array(width * height);
  const maskedIndices: number[] = [];

  for (let i = 0; i < width * height; i++) {
    if (mask[i]) {
      maskedIndices.push(i);
      filled[i] = 0;
    } else {
      filled[i] = 1;
    }
  }
  if (maskedIndices.length === 0) return out;

  // Phase 1: Onion-peel inward initialization from unmasked boundary pixels
  let remaining = maskedIndices.slice();
  let safety = 0;
  while (remaining.length > 0 && safety < 240) {
    safety++;
    const nextRemaining: number[] = [];
    const newlyFilled: Array<{ idx: number; r: number; g: number; b: number; a: number }> = [];

    for (const idx of remaining) {
      const x = idx % width;
      const y = (idx - x) / width;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let nCount = 0;

      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < width - 1 ? idx + 1 : -1,
        y > 0 ? idx - width : -1,
        y < height - 1 ? idx + width : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && filled[n]) {
          const o = n * 4;
          rSum += out[o];
          gSum += out[o + 1];
          bSum += out[o + 2];
          aSum += out[o + 3];
          nCount++;
        }
      }
      if (nCount > 0) {
        newlyFilled.push({
          idx,
          r: rSum / nCount,
          g: gSum / nCount,
          b: bSum / nCount,
          a: aSum / nCount,
        });
      } else {
        nextRemaining.push(idx);
      }
    }

    if (newlyFilled.length === 0) break;
    for (const item of newlyFilled) {
      const o = item.idx * 4;
      out[o] = item.r;
      out[o + 1] = item.g;
      out[o + 2] = item.b;
      out[o + 3] = item.a;
      filled[item.idx] = 1;
    }
    remaining = nextRemaining;
  }

  // Phase 2: Jacobi harmonic smoothing passes strictly inside mask for seamless gradients
  for (let p = 0; p < passes; p++) {
    for (const idx of maskedIndices) {
      const x = idx % width;
      const y = (idx - x) / width;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let cnt = 0;
      if (x > 0) {
        const o = (idx - 1) * 4;
        rSum += out[o];
        gSum += out[o + 1];
        bSum += out[o + 2];
        aSum += out[o + 3];
        cnt++;
      }
      if (x < width - 1) {
        const o = (idx + 1) * 4;
        rSum += out[o];
        gSum += out[o + 1];
        bSum += out[o + 2];
        aSum += out[o + 3];
        cnt++;
      }
      if (y > 0) {
        const o = (idx - width) * 4;
        rSum += out[o];
        gSum += out[o + 1];
        bSum += out[o + 2];
        aSum += out[o + 3];
        cnt++;
      }
      if (y < height - 1) {
        const o = (idx + width) * 4;
        rSum += out[o];
        gSum += out[o + 1];
        bSum += out[o + 2];
        aSum += out[o + 3];
        cnt++;
      }
      if (cnt > 0) {
        const o = idx * 4;
        out[o] = rSum / cnt;
        out[o + 1] = gSum / cnt;
        out[o + 2] = bSum / cnt;
        out[o + 3] = aSum / cnt;
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 6: SMUDGE TOOL (Raster Pixel Carry + Vector Organic Smudge)
// ---------------------------------------------------------------------------
export function applySmudgeToRaster(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fromPt: Point2D,
  toPt: Point2D,
  radius: number,
  strength: number
): void {
  const dx = toPt.x - fromPt.x;
  const dy = toPt.y - fromPt.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5 || radius < 2) return;

  const steps = Math.max(1, Math.min(24, Math.ceil(dist / Math.max(2, radius * 0.25))));
  const rInt = Math.ceil(radius);
  const str = Math.max(0.05, Math.min(0.95, strength));

  // Snapshot source disc before step-dragging
  for (let s = 1; s <= steps; s++) {
    const t0 = (s - 1) / steps;
    const t1 = s / steps;
    const sx0 = fromPt.x + dx * t0;
    const sy0 = fromPt.y + dy * t0;
    const tx0 = fromPt.x + dx * t1;
    const ty0 = fromPt.y + dy * t1;

    const copy = new Uint8ClampedArray(data);
    for (let oy = -rInt; oy <= rInt; oy++) {
      const ty = Math.round(ty0 + oy);
      const sy = Math.round(sy0 + oy);
      if (ty < 0 || ty >= height || sy < 0 || sy >= height) continue;
      for (let ox = -rInt; ox <= rInt; ox++) {
        const d = Math.hypot(ox, oy);
        if (d >= radius) continue;
        const tx = Math.round(tx0 + ox);
        const sx = Math.round(sx0 + ox);
        if (tx < 0 || tx >= width || sx < 0 || sx >= width) continue;

        const falloff = 0.5 * (1 + Math.cos(Math.PI * (d / radius)));
        const blend = str * falloff;
        const srcIdx = (sy * width + sx) * 4;
        const dstIdx = (ty * width + tx) * 4;

        data[dstIdx] = copy[dstIdx] * (1 - blend) + copy[srcIdx] * blend;
        data[dstIdx + 1] = copy[dstIdx + 1] * (1 - blend) + copy[srcIdx + 1] * blend;
        data[dstIdx + 2] = copy[dstIdx + 2] * (1 - blend) + copy[srcIdx + 2] * blend;
        data[dstIdx + 3] = copy[dstIdx + 3] * (1 - blend) + copy[srcIdx + 3] * blend;
      }
    }
  }
}

export function applySmudgeToStrokes(
  strokes: VectorStroke[],
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number
): VectorStroke[] {
  const str = Math.max(0.05, Math.min(1, strength));
  return strokes.map((s) => {
    if (s.kind === 'text' || s.points.length < 2) return s;
    const near = s.points.some((p) => Math.hypot(p.x - center.x, p.y - center.y) < radius * 1.2);
    if (!near) return s;

    const nextPts = s.points.map((p) => {
      const d = Math.hypot(p.x - center.x, p.y - center.y);
      if (d >= radius) return p;
      const falloff = Math.pow(1 - d / radius, 1.6);
      const push = falloff * str;
      return {
        ...p,
        x: p.x + delta.x * push,
        y: p.y + delta.y * push,
        // Slightly taper pressure along smudge pull for soft stretched feel
        pressure: Math.max(0.12, p.pressure * (1 - push * 0.08)),
      };
    });
    return { ...s, points: nextPts };
  });
}

// ---------------------------------------------------------------------------
// 7: CLONE STAMP TOOL (Exact Pixel Transfer with Soft Radial Falloff)
// ---------------------------------------------------------------------------
export function applyCloneStampToRaster(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  srcPt: Point2D,
  dstPt: Point2D,
  radius: number,
  opacity = 1
): void {
  const rInt = Math.ceil(radius);
  const copy = new Uint8ClampedArray(data);
  const op = Math.max(0.05, Math.min(1, opacity));

  for (let oy = -rInt; oy <= rInt; oy++) {
    const ty = Math.round(dstPt.y + oy);
    const sy = Math.round(srcPt.y + oy);
    if (ty < 0 || ty >= height || sy < 0 || sy >= height) continue;
    for (let ox = -rInt; ox <= rInt; ox++) {
      const d = Math.hypot(ox, oy);
      if (d >= radius) continue;
      const tx = Math.round(dstPt.x + ox);
      const sx = Math.round(srcPt.x + ox);
      if (tx < 0 || tx >= width || sx < 0 || sx >= width) continue;

      const edge = d < radius * 0.65 ? 1 : 0.5 * (1 + Math.cos(Math.PI * ((d - radius * 0.65) / (radius * 0.35))));
      const blend = op * edge;
      const srcIdx = (sy * width + sx) * 4;
      const dstIdx = (ty * width + tx) * 4;

      data[dstIdx] = copy[dstIdx] * (1 - blend) + copy[srcIdx] * blend;
      data[dstIdx + 1] = copy[dstIdx + 1] * (1 - blend) + copy[srcIdx + 1] * blend;
      data[dstIdx + 2] = copy[dstIdx + 2] * (1 - blend) + copy[srcIdx + 2] * blend;
      data[dstIdx + 3] = copy[dstIdx + 3] * (1 - blend) + copy[srcIdx + 3] * blend;
    }
  }
}

// ---------------------------------------------------------------------------
// 8: PATCH TOOL (Feathered Polygon Texture Transfer)
// ---------------------------------------------------------------------------
export function applyPatchToolRaster(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  targetPolygon: Point2D[],
  offsetDx: number,
  offsetDy: number
): void {
  if (targetPolygon.length < 3) return;
  const copy = new Uint8ClampedArray(data);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const p of targetPolygon) {
    if (p.x < minX) minX = Math.max(0, Math.floor(p.x));
    if (p.y < minY) minY = Math.max(0, Math.floor(p.y));
    if (p.x > maxX) maxX = Math.min(width - 1, Math.ceil(p.x));
    if (p.y > maxY) maxY = Math.min(height - 1, Math.ceil(p.y));
  }

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!pointInPolygon({ x, y }, targetPolygon)) continue;
      const sx = Math.round(x + offsetDx);
      const sy = Math.round(y + offsetDy);
      if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
      const sIdx = (sy * width + sx) * 4;
      const dIdx = (y * width + x) * 4;
      data[dIdx] = copy[sIdx];
      data[dIdx + 1] = copy[sIdx + 1];
      data[dIdx + 2] = copy[sIdx + 2];
      data[dIdx + 3] = copy[sIdx + 3];
    }
  }
}

// ---------------------------------------------------------------------------
// 9: MIXER BRUSH WET PIGMENT BLENDING
// ---------------------------------------------------------------------------
export function mixColorsHex(canvasHex: string, brushHex: string, mixRatio: number): string {
  const a = hexToRgb(canvasHex);
  const b = hexToRgb(brushHex);
  const t = Math.max(0, Math.min(1, mixRatio));
  return rgbToHexColor(
    a.r * (1 - t) + b.r * t,
    a.g * (1 - t) + b.g * t,
    a.b * (1 - t) + b.b * t
  );
}

// ---------------------------------------------------------------------------
// 10: ADOBE ANIMATE SELECTION TOOL (V) DIRECT CURVE RUBBER-BAND PULLING
// ---------------------------------------------------------------------------
export function findNearestStrokeEdge(
  strokes: VectorStroke[],
  pt: Point2D,
  threshold: number
): { strokeId: string; segIdx: number; t: number; dist: number } | null {
  let best: { strokeId: string; segIdx: number; t: number; dist: number } | null = null;
  for (const s of strokes) {
    if (s.kind === 'text' || s.points.length < 2) continue;
    for (let i = 0; i < s.points.length - 1; i++) {
      const a = s.points[i];
      const b = s.points[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const lenSq = vx * vx + vy * vy;
      if (lenSq < 1) continue;
      const t = Math.max(0.15, Math.min(0.85, ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq));
      const projX = a.x + vx * t;
      const projY = a.y + vy * t;
      const d = Math.hypot(pt.x - projX, pt.y - projY);
      if (d < threshold && (!best || d < best.dist)) {
        best = { strokeId: s.id, segIdx: i, t, dist: d };
      }
    }
  }
  return best;
}

export function bendStrokeCurveDirect(
  points: StrokePoint[],
  centerIdx: number,
  delta: Point2D,
  influenceSpan = 5
): StrokePoint[] {
  return points.map((p, idx) => {
    const distIdx = Math.abs(idx - centerIdx);
    if (distIdx > influenceSpan) return p;
    const falloff = 0.5 * (1 + Math.cos((Math.PI * distIdx) / (influenceSpan + 1)));
    return {
      ...p,
      x: p.x + delta.x * falloff,
      y: p.y + delta.y * falloff,
    };
  });
}

// ---------------------------------------------------------------------------
// 11: ADOBE ANIMATE AUTO LIP-SYNC GENERATOR
// Maps audio amplitude envelope peaks into Phoneme Drawing IDs (M, E, A, O)
// ---------------------------------------------------------------------------
export function generateAutoLipSyncExposures(
  audioPeaks: number[],
  totalFrames: number,
  phonemeDrawingIds: { closedM: string; narrowE: string; openA: string; roundO: string }
): Record<number, string> {
  const exposures: Record<number, string> = {};
  const peakCount = audioPeaks.length;

  for (let f = 1; f <= totalFrames; f++) {
    let amp = 0;
    if (peakCount > 0) {
      const idx = Math.min(peakCount - 1, Math.floor(((f - 1) / Math.max(1, totalFrames)) * peakCount));
      amp = audioPeaks[idx] ?? 0;
    } else {
      // Deterministic lively speech cadence if no audio file is loaded yet
      amp = Math.abs(Math.sin(f * 0.85) * Math.cos(f * 0.37));
    }

    if (amp < 0.16) {
      exposures[f] = phonemeDrawingIds.closedM;
    } else if (amp < 0.42) {
      exposures[f] = phonemeDrawingIds.narrowE;
    } else if (amp < 0.7) {
      exposures[f] = phonemeDrawingIds.roundO;
    } else {
      exposures[f] = phonemeDrawingIds.openA;
    }
  }
  return exposures;
}
