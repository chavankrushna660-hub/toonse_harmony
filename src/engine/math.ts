import { sanitizeNumber } from './canvasBounds';
import { findKeyframeSpan } from './perfEngine';
import {
  BoneNode,
  DEFAULT_TRANSFORM,
  EasingCurve,
  Keyframe,
  Point2D,
  StrokePoint,
  StudioLayer,
  Transform2D,
  VectorStroke,
} from './types';

export interface Matrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export function identityMatrix(): Matrix2D {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

export function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

export function applyMatrix(m: Matrix2D, p: Point2D): Point2D {
  return {
    x: m.a * p.x + m.c * p.y + m.e,
    y: m.b * p.x + m.d * p.y + m.f,
  };
}

export function invertMatrix(m: Matrix2D): Matrix2D {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-8) return identityMatrix();
  const inv = 1 / det;
  return {
    a: m.d * inv,
    b: -m.b * inv,
    c: -m.c * inv,
    d: m.a * inv,
    e: (m.c * m.f - m.d * m.e) * inv,
    f: (m.b * m.e - m.a * m.f) * inv,
  };
}

/**
 * Builds a Harmony-compatible 2D transform matrix around a pivot point:
 * Translate(x + pivotX, y + pivotY) * Rotate(rotation) * Skew(skewX, skewY) * Scale(scaleX, scaleY) * Translate(-pivotX, -pivotY)
 */
export function transformToMatrix(t: Transform2D): Matrix2D {
  const rotDeg = sanitizeNumber(t.rotation, 0);
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const skewXTan = Math.tan((sanitizeNumber(t.skewX, 0) * Math.PI) / 180);
  const skewYTan = Math.tan((sanitizeNumber(t.skewY ?? 0, 0) * Math.PI) / 180);
  const tx = sanitizeNumber(t.x, 0);
  const ty = sanitizeNumber(t.y, 0);
  const px = sanitizeNumber(t.pivotX, 0);
  const py = sanitizeNumber(t.pivotY, 0);
  const sx = sanitizeNumber(t.scaleX, 1);
  const sy = sanitizeNumber(t.scaleY, 1);

  const tToPivot: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: tx + px, f: ty + py };
  const rot: Matrix2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  const skew: Matrix2D = { a: 1, b: skewYTan, c: skewXTan, d: 1, e: 0, f: 0 };
  const scale: Matrix2D = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
  const tBack: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: -px, f: -py };

  return multiplyMatrix(
    multiplyMatrix(multiplyMatrix(multiplyMatrix(tToPivot, rot), skew), scale),
    tBack
  );
}

/**
 * Computes a projective 4-corner destination quad from horizontal/vertical perspective tilt sliders (-100..100).
 * Used to drive real 3x3 homography perspective distortion from Transform sliders.
 */
export function computePerspectiveQuadFromTilt(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  perspectiveX = 0,
  perspectiveY = 0
): {
  restCorners: [Point2D, Point2D, Point2D, Point2D];
  posedCorners: [Point2D, Point2D, Point2D, Point2D];
} {
  const { minX, minY, maxX, maxY } = bounds;
  const w = Math.max(8, maxX - minX);
  const h = Math.max(8, maxY - minY);
  const px = Math.max(-100, Math.min(100, perspectiveX)) / 100;
  const py = Math.max(-100, Math.min(100, perspectiveY)) / 100;

  // Horizontal perspective pinches left or right edge vertically; vertical perspective pinches top or bottom edge horizontally
  const leftInsetY = px > 0 ? px * h * 0.32 : 0;
  const rightInsetY = px < 0 ? -px * h * 0.32 : 0;
  const topInsetX = py > 0 ? py * w * 0.32 : 0;
  const botInsetX = py < 0 ? -py * w * 0.32 : 0;

  const restCorners: [Point2D, Point2D, Point2D, Point2D] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  const posedCorners: [Point2D, Point2D, Point2D, Point2D] = [
    { x: minX + topInsetX, y: minY + leftInsetY },
    { x: maxX - topInsetX, y: minY + rightInsetY },
    { x: maxX - botInsetX, y: maxY - rightInsetY },
    { x: minX + botInsetX, y: maxY - leftInsetY },
  ];
  return { restCorners, posedCorners };
}

/**
 * Transforms an array of StrokePoints (and optional Bezier handles) by a 2D affine matrix.
 */
export function transformStrokePointsByMatrix(
  points: StrokePoint[],
  matrix: Matrix2D
): StrokePoint[] {
  return points.map((pt) => {
    const mapped = applyMatrix(matrix, pt);
    return {
      ...pt,
      x: mapped.x,
      y: mapped.y,
      inHandle: pt.inHandle ? applyMatrix(matrix, pt.inHandle) : undefined,
      outHandle: pt.outHandle ? applyMatrix(matrix, pt.outHandle) : undefined,
    };
  });
}

/**
 * Evaluates a cubic Bezier easing curve y(x) for x in [0, 1] using binary search.
 */
export function evaluateEasing(curve: EasingCurve, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (curve.type === 'step') return clamped < 1 ? 0 : 1;
  if (curve.type === 'linear') return clamped;

  let x1 = curve.x1;
  let y1 = curve.y1;
  let x2 = curve.x2;
  let y2 = curve.y2;

  if (curve.type === 'easeIn') {
    x1 = 0.42;
    y1 = 0;
    x2 = 1;
    y2 = 1;
  } else if (curve.type === 'easeOut') {
    x1 = 0;
    y1 = 0;
    x2 = 0.58;
    y2 = 1;
  } else if (curve.type === 'easeInOut') {
    x1 = 0.42;
    y1 = 0;
    x2 = 0.58;
    y2 = 1;
  }

  const sampleX = (u: number) =>
    3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
  const sampleY = (u: number) =>
    3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;

  let low = 0;
  let high = 1;
  let mid = clamped;
  for (let i = 0; i < 14; i++) {
    mid = (low + high) * 0.5;
    const x = sampleX(mid);
    if (x < clamped) low = mid;
    else high = mid;
  }
  return sampleY(mid);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function interpolateTransform(a: Transform2D, b: Transform2D, t: number): Transform2D {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z || 0, b.z || 0, t),
    scaleX: lerp(a.scaleX, b.scaleX, t),
    scaleY: lerp(a.scaleY, b.scaleY, t),
    scaleZ: lerp(a.scaleZ ?? 1, b.scaleZ ?? 1, t),
    rotation: lerp(a.rotation, b.rotation, t),
    rotateX: lerp(a.rotateX || 0, b.rotateX || 0, t),
    rotateY: lerp(a.rotateY || 0, b.rotateY || 0, t),
    skewX: lerp(a.skewX || 0, b.skewX || 0, t),
    skewY: lerp(a.skewY || 0, b.skewY || 0, t),
    perspectiveX: lerp(a.perspectiveX || 0, b.perspectiveX || 0, t),
    perspectiveY: lerp(a.perspectiveY || 0, b.perspectiveY || 0, t),
    pivotX: lerp(a.pivotX, b.pivotX, t),
    pivotY: lerp(a.pivotY, b.pivotY, t),
    opacity: lerp(a.opacity, b.opacity, t),
  };
}

/**
 * Evaluates a layer's local Transform2D and animated bone angles at a given frame.
 */
export function evaluateLayerStateAtFrame(
  keyframes: Keyframe[],
  frame: number
): { transform: Transform2D; boneAngles: Record<string, number> } {
  if (!keyframes || keyframes.length === 0) {
    return { transform: { ...DEFAULT_TRANSFORM }, boneAngles: {} };
  }
  const { prev: k1, next: k2 } = findKeyframeSpan(keyframes, frame);
  if (!k1 && k2) {
    return {
      transform: { ...k2.transform },
      boneAngles: { ...(k2.boneAngles || {}) },
    };
  }
  if (k1 && !k2) {
    return {
      transform: { ...k1.transform },
      boneAngles: { ...(k1.boneAngles || {}) },
    };
  }
  if (!k1 || !k2) {
    return { transform: { ...DEFAULT_TRANSFORM }, boneAngles: {} };
  }
  if (frame <= k1.frame || k1.frame === k2.frame) {
    return {
      transform: { ...k1.transform },
      boneAngles: { ...(k1.boneAngles || {}) },
    };
  }

  const rawT = (frame - k1.frame) / (k2.frame - k1.frame);
  const easedT = evaluateEasing(k1.easing, rawT);
  const transform = interpolateTransform(k1.transform, k2.transform, easedT);

  const boneAngles: Record<string, number> = {};
  const b1 = k1.boneAngles;
  const b2 = k2.boneAngles;
  if (b1 || b2) {
    const keys = new Set([
      ...(b1 ? Object.keys(b1) : []),
      ...(b2 ? Object.keys(b2) : []),
    ]);
    for (const boneId of keys) {
      const a1 = b1?.[boneId] ?? 0;
      const a2 = b2?.[boneId] ?? 0;
      boneAngles[boneId] = lerp(a1, a2, easedT);
    }
  }
  return { transform, boneAngles };
}

/**
 * Computes the world transform matrix & compounded opacity for a layer by walking its Peg / Rig Parent chain.
 * When a child drawing is permanently bone-rigged to a parent layer's bone (`rigParentBoneId`),
 * the parent bone's posed deltaMatrix is composed directly so the child stays welded to the joint with 0 detachment.
 */
export function evaluateWorldTransform(
  layer: StudioLayer,
  allLayers: StudioLayer[],
  frame: number
): { matrix: Matrix2D; opacity: number; localTransform: Transform2D; boneAngles: Record<string, number> } {
  const byId = new Map(allLayers.map((l) => [l.id, l]));
  const chain: StudioLayer[] = [];
  let cursor: StudioLayer | undefined = layer;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  let matrix = identityMatrix();
  let opacity = 1;
  let localTransform = { ...DEFAULT_TRANSFORM };
  let boneAngles: Record<string, number> = {};

  for (let i = 0; i < chain.length; i++) {
    const item = chain[i];
    const nextChild = chain[i + 1];
    const state = evaluateLayerStateAtFrame(item.keyframes, frame);
    matrix = multiplyMatrix(matrix, transformToMatrix(state.transform));

    // Permanent cross-drawing bone attachment: weld child drawing directly to parent bone's posed matrix!
    if (nextChild && nextChild.rigParentBoneId && item.bones && item.bones.length > 0) {
      const posedParentBones = solveBoneChain(item.bones, state.boneAngles);
      const targetParentBone =
        posedParentBones.find((pb) => pb.bone.id === nextChild.rigParentBoneId) ??
        posedParentBones[posedParentBones.length - 1];
      if (targetParentBone) {
        matrix = multiplyMatrix(matrix, targetParentBone.deltaMatrix);
      }
    }

    opacity *= state.transform.opacity;
    if (item.id === layer.id) {
      localTransform = state.transform;
      boneAngles = state.boneAngles;
    }
  }

  return { matrix, opacity, localTransform, boneAngles };
}

/**
 * Distance from point P to line segment AB.
 */
export function distanceToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

/**
 * Ramer-Douglas-Peucker simplification preserving stroke pressures.
 */
export function simplifyStrokePoints(points: StrokePoint[], epsilon: number): StrokePoint[] {
  if (points.length <= 2 || epsilon <= 0) return points;

  let maxDist = 0;
  let index = 0;
  const first = points[0];
  const last = points[points.length - 1];

  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyStrokePoints(points.slice(0, index + 1), epsilon);
    const right = simplifyStrokePoints(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Chaikin corner-cutting smoothing for fluid Harmony-style vector curves.
 */
export function smoothStrokePoints(
  points: StrokePoint[],
  iterations: number,
  closed = false
): StrokePoint[] {
  if (points.length < 3 || iterations <= 0) return points;
  let current = points;

  for (let iter = 0; iter < iterations; iter++) {
    const next: StrokePoint[] = [];
    if (!closed) next.push(current[0]);
    const limit = closed ? current.length : current.length - 1;

    for (let i = 0; i < limit; i++) {
      const p0 = current[i];
      const p1 = current[(i + 1) % current.length];
      next.push({
        x: p0.x * 0.75 + p1.x * 0.25,
        y: p0.y * 0.75 + p1.y * 0.25,
        pressure: p0.pressure * 0.75 + p1.pressure * 0.25,
      });
      next.push({
        x: p0.x * 0.25 + p1.x * 0.75,
        y: p0.y * 0.25 + p1.y * 0.75,
        pressure: p0.pressure * 0.25 + p1.pressure * 0.75,
      });
    }

    if (!closed) next.push(current[current.length - 1]);
    current = next;
  }

  return current;
}

/**
 * Generates a closed variable-width vector outline polygon from pressure-bearing centerline points.
 * Used by ToonSe's authentic Harmony Vector Brush & G-Pen & Calligraphy tools.
 */
export function buildVariableWidthOutline(
  points: StrokePoint[],
  baseSize: number,
  minSizeRatio: number,
  calligraphyAngleDeg?: number
): Point2D[] {
  if (points.length === 0) return [];
  if (points.length === 1) {
    const r = Math.max(0.5, baseSize * 0.5 * (minSizeRatio + (1 - minSizeRatio) * points[0].pressure));
    const circle: Point2D[] = [];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      circle.push({ x: points[0].x + Math.cos(ang) * r, y: points[0].y + Math.sin(ang) * r });
    }
    return circle;
  }

  const leftEdge: Point2D[] = [];
  const rightEdge: Point2D[] = [];
  const hasCalligraphy = typeof calligraphyAngleDeg === 'number' && !Number.isNaN(calligraphyAngleDeg);
  const nibAngle = hasCalligraphy ? ((calligraphyAngleDeg as number) * Math.PI) / 180 : 0;

  for (let i = 0; i < points.length; i++) {
    const curr = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];

    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty);
    if (len < 1e-6) {
      tx = 1;
      ty = 0;
    } else {
      tx /= len;
      ty /= len;
    }

    let nx = -ty;
    let ny = tx;

    const pNorm = Math.max(0, Math.min(1, curr.pressure));
    let halfW = Math.max(0.4, baseSize * 0.5 * (minSizeRatio + (1 - minSizeRatio) * pNorm));

    if (hasCalligraphy) {
      const strokeAngle = Math.atan2(ty, tx);
      const angleFactor = Math.max(0.2, Math.abs(Math.sin(strokeAngle - nibAngle)));
      halfW *= angleFactor;
      nx = -Math.sin(nibAngle);
      ny = Math.cos(nibAngle);
    }

    leftEdge.push({ x: curr.x + nx * halfW, y: curr.y + ny * halfW });
    rightEdge.push({ x: curr.x - nx * halfW, y: curr.y - ny * halfW });
  }

  // Round start & end caps for clean Harmony ink ends
  const startCap: Point2D[] = [];
  const endCap: Point2D[] = [];
  const first = points[0];
  const second = points[1];
  const last = points[points.length - 1];
  const prevLast = points[points.length - 2];

  const startDir = Math.atan2(second.y - first.y, second.x - first.x);
  const startR = Math.hypot(leftEdge[0].x - first.x, leftEdge[0].y - first.y);
  for (let s = 1; s <= 4; s++) {
    const a = startDir + Math.PI * 0.5 + (s / 5) * Math.PI;
    startCap.push({ x: first.x + Math.cos(a) * startR, y: first.y + Math.sin(a) * startR });
  }

  const endDir = Math.atan2(last.y - prevLast.y, last.x - prevLast.x);
  const endR = Math.hypot(leftEdge[leftEdge.length - 1].x - last.x, leftEdge[leftEdge.length - 1].y - last.y);
  for (let s = 1; s <= 4; s++) {
    const a = endDir + Math.PI * 0.5 - (s / 5) * Math.PI;
    endCap.push({ x: last.x + Math.cos(a) * endR, y: last.y + Math.sin(a) * endR });
  }

  return [...leftEdge, ...endCap, ...rightEdge.reverse(), ...startCap];
}

/**
 * Evaluates a cubic Bezier segment between p0 and p1 when handles are present.
 */
export function sampleCubicBezier(
  p0: Point2D,
  c0: Point2D,
  c1: Point2D,
  p1: Point2D,
  steps = 12
): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * mt * p0.x + 3 * mt * mt * t * c0.x + 3 * mt * t * t * c1.x + t * t * t * p1.x,
      y: mt * mt * mt * p0.y + 3 * mt * mt * t * c0.y + 3 * mt * t * t * c1.y + t * t * t * p1.y,
    });
  }
  return out;
}

/**
 * Bone Deformer Forward Kinematics & Linear Blend Skinning (LBS).
 * Computes animated bone world matrices from rest-pose bones + per-bone angle deltas,
 * then smoothly warps any 2D point based on distance weights to each bone segment.
 */
export interface PosedBone {
  bone: BoneNode;
  posedStart: Point2D;
  posedEnd: Point2D;
  deltaMatrix: Matrix2D;
}

export function solveBoneChain(
  bones: BoneNode[],
  boneAngles: Record<string, number>
): PosedBone[] {
  if (!bones.length) return [];
  const byId = new Map(bones.map((b) => [b.id, b]));
  const deltaById = new Map<string, Matrix2D>();

  const computeDelta = (bone: BoneNode): Matrix2D => {
    const cached = deltaById.get(bone.id);
    if (cached) return cached;

    const parentDelta =
      bone.parentId && byId.has(bone.parentId)
        ? computeDelta(byId.get(bone.parentId)!)
        : identityMatrix();

    const angleDeg = boneAngles[bone.id] ?? 0;
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Local rotation around rest root (bone.x, bone.y)
    const tTo: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: bone.x, f: bone.y };
    const rot: Matrix2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
    const tBack: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: -bone.x, f: -bone.y };
    const localDelta = multiplyMatrix(multiplyMatrix(tTo, rot), tBack);

    const worldDelta = multiplyMatrix(parentDelta, localDelta);
    deltaById.set(bone.id, worldDelta);
    return worldDelta;
  };

  return bones.map((bone) => {
    const deltaMatrix = computeDelta(bone);
    return {
      bone,
      posedStart: applyMatrix(deltaMatrix, { x: bone.x, y: bone.y }),
      posedEnd: applyMatrix(deltaMatrix, { x: bone.endX, y: bone.endY }),
      deltaMatrix,
    };
  });
}

export function deformPointWithBones(p: Point2D, posedBones: PosedBone[]): Point2D {
  if (!posedBones.length) return p;

  let totalWeight = 0;
  let accumX = 0;
  let accumY = 0;

  for (const pb of posedBones) {
    const dist = distanceToSegment(
      p,
      { x: pb.bone.x, y: pb.bone.y },
      { x: pb.bone.endX, y: pb.bone.endY }
    );
    const radius = Math.max(20, pb.bone.radius);
    // Smooth inverse-distance weight
    const normalized = dist / radius;
    const w = 1 / (1 + normalized * normalized * 4);
    const warped = applyMatrix(pb.deltaMatrix, p);
    accumX += warped.x * w;
    accumY += warped.y * w;
    totalWeight += w;
  }

  if (totalWeight < 1e-6) return p;
  return { x: accumX / totalWeight, y: accumY / totalWeight };
}

export function deformStrokePoints(points: StrokePoint[], posedBones: PosedBone[]): StrokePoint[] {
  if (!posedBones.length) return points;
  return points.map((pt) => {
    const warped = deformPointWithBones(pt, posedBones);
    return {
      ...pt,
      x: warped.x,
      y: warped.y,
      inHandle: pt.inHandle ? deformPointWithBones(pt.inHandle, posedBones) : undefined,
      outHandle: pt.outHandle ? deformPointWithBones(pt.outHandle, posedBones) : undefined,
    };
  });
}

/**
 * Ray-casting point-in-polygon check (used for Lasso Cutter, Select, and Paint Hit-testing).
 */
export function pointInPolygon(p: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export function getStrokesBounds(strokes: VectorStroke[]): BoundingBox | null {
  if (!strokes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const s of strokes) {
    const pad = s.kind === 'fill' ? 0 : s.size * 0.5;
    for (const p of s.points) {
      if (p.x - pad < minX) minX = p.x - pad;
      if (p.y - pad < minY) minY = p.y - pad;
      if (p.x + pad > maxX) maxX = p.x + pad;
      if (p.y + pad > maxY) maxY = p.y + pad;
    }
    if (s.kind === 'text' && s.points[0]) {
      const w = (s.text?.length || 4) * s.size * 0.6;
      const h = s.size * 1.2;
      maxX = Math.max(maxX, s.points[0].x + w);
      maxY = Math.max(maxY, s.points[0].y + h);
      minY = Math.min(minY, s.points[0].y - h);
    }
  }

  if (!Number.isFinite(minX)) return null;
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

/**
 * Vector Eraser: splits strokes into surviving segments wherever points fall outside the eraser brush path.
 */
export function eraseStrokeWithCircle(
  stroke: VectorStroke,
  center: Point2D,
  radius: number
): VectorStroke[] {
  if (stroke.kind === 'fill' || stroke.kind === 'text') {
    const bounds = getStrokesBounds([stroke]);
    if (!bounds) return [stroke];
    if (stroke.kind === 'fill' && pointInPolygon(center, stroke.points)) {
      return [];
    }
    if (
      stroke.kind === 'text' &&
      center.x >= bounds.minX - radius &&
      center.x <= bounds.maxX + radius &&
      center.y >= bounds.minY - radius &&
      center.y <= bounds.maxY + radius
    ) {
      return [];
    }
    return [stroke];
  }

  const effectiveRadius = radius + stroke.size * 0.35;
  const survivingChunks: StrokePoint[][] = [];
  let current: StrokePoint[] = [];

  for (let i = 0; i < stroke.points.length; i++) {
    const pt = stroke.points[i];
    const dist = Math.hypot(pt.x - center.x, pt.y - center.y);
    if (dist > effectiveRadius) {
      current.push(pt);
    } else {
      if (current.length >= 2) {
        survivingChunks.push(current);
      }
      current = [];
    }
  }
  if (current.length >= 2) {
    survivingChunks.push(current);
  }

  if (survivingChunks.length === 1 && survivingChunks[0].length === stroke.points.length) {
    return [stroke];
  }

  return survivingChunks.map((pts, idx) => ({
    ...stroke,
    id: idx === 0 ? stroke.id : `${stroke.id}_e${Date.now().toString(36)}_${idx}`,
    points: pts,
    closed: false,
  }));
}

/**
 * Lasso Cutter: splits strokes into fragments INSIDE the lasso polygon and OUTSIDE the lasso polygon.
 */
export function cutStrokesByLasso(
  strokes: VectorStroke[],
  lasso: Point2D[]
): { inside: VectorStroke[]; outside: VectorStroke[] } {
  const inside: VectorStroke[] = [];
  const outside: VectorStroke[] = [];
  if (lasso.length < 3) return { inside, outside: strokes };

  for (const stroke of strokes) {
    if (stroke.kind === 'fill' || stroke.kind === 'text') {
      const b = getStrokesBounds([stroke]);
      if (b && pointInPolygon({ x: b.cx, y: b.cy }, lasso)) {
        inside.push(stroke);
      } else {
        outside.push(stroke);
      }
      continue;
    }

    let inChunk: StrokePoint[] = [];
    let outChunk: StrokePoint[] = [];
    let fragIdx = 0;

    const flushIn = () => {
      if (inChunk.length >= 2) {
        inside.push({
          ...stroke,
          id: `${stroke.id}_ci${fragIdx++}_${Date.now().toString(36)}`,
          points: inChunk,
          closed: false,
        });
      }
      inChunk = [];
    };

    const flushOut = () => {
      if (outChunk.length >= 2) {
        outside.push({
          ...stroke,
          id: `${stroke.id}_co${fragIdx++}_${Date.now().toString(36)}`,
          points: outChunk,
          closed: false,
        });
      }
      outChunk = [];
    };

    for (const pt of stroke.points) {
      if (pointInPolygon(pt, lasso)) {
        flushOut();
        inChunk.push(pt);
      } else {
        flushIn();
        outChunk.push(pt);
      }
    }
    flushIn();
    flushOut();
  }

  return { inside, outside };
}

/**
 * Hit-test strokes from top to bottom and return the first matching stroke id.
 */
export function hitTestStrokes(
  strokes: VectorStroke[],
  point: Point2D,
  tolerance = 8
): VectorStroke | null {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const s = strokes[i];
    if (s.kind === 'fill' && s.points.length >= 3) {
      if (pointInPolygon(point, s.points)) return s;
      continue;
    }
    if (s.kind === 'text' && s.points[0]) {
      const b = getStrokesBounds([s]);
      if (
        b &&
        point.x >= b.minX - tolerance &&
        point.x <= b.maxX + tolerance &&
        point.y >= b.minY - tolerance &&
        point.y <= b.maxY + tolerance
      ) {
        return s;
      }
      continue;
    }
    const threshold = Math.max(tolerance, s.size * 0.65);
    for (let j = 0; j < s.points.length - 1; j++) {
      if (distanceToSegment(point, s.points[j], s.points[j + 1]) <= threshold) {
        return s;
      }
    }
    if (s.points.length === 1 && Math.hypot(point.x - s.points[0].x, point.y - s.points[0].y) <= threshold) {
      return s;
    }
  }
  return null;
}

/**
 * Resolves the active drawing cell ID exposed on a given frame (1-based) for a layer.
 */
export function getExposedDrawingId(layer: StudioLayer, frame: number): string | null {
  const id = layer.exposures[frame];
  return id ?? null;
}
