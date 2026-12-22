import {
  applyMatrix,
  distanceToSegment,
  PosedBone,
  sampleCubicBezier,
  solveBoneChain,
} from './math';
import {
  deformPointWithArcDeform,
  hasActiveArcDeform,
  lerpArcDeform,
} from './arcDeform';
import {
  ArcDeformConfig,
  BoneNode,
  CurveDeformerNode,
  CurveDeformerPose,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  EnvelopeDeformer,
  Keyframe,
  MeshWarpGrid,
  Point2D,
  PuppetPin,
  StrokePoint,
  StudioLayer,
  Transform2D,
  VectorStroke,
} from './types';

/**
 * ============================================================================
 * TOONSE COMPLETE HARMONY 24/25 + PHOTOSHOP + ANIMATE DEFORMER ENGINE
 * 1. Bone Deformer (Smooth Linear Blend Skinning)
 * 2. Game Bone Deformer (Rigid 1-Bone Nearest-Influence Skinning for Game Export)
 * 3. Shape-Aware Deformer (Harmony 24/25 Anti-Pinch Volume-Preserving Skinning)
 * 4. Curve Deformer (Cubic Bezier Arc-Length + Normal Frame Deformation)
 * 5. Envelope Deformer (Closed Cage Contour Deformation via Inverse-Distance RBF)
 * 6. Free Form / Mesh Warp (Bilinear Patch Grid Cage Warp)
 * 7. Puppet Warp / Asset Warp (Moving Least Squares Similarity Deformation)
 * 8. Breakdown Pose Assistant (Harmony 25 Weighted Pose & Overshoot Calculator)
 * 9. Shape Morph Tweening (Adobe Animate Vector Contour Interpolation)
 * ============================================================================
 */

// ---------------------------------------------------------------------------
// 1, 2, 3: BONE / GAME BONE / HARMONY 24-25 SHAPE-AWARE ANTI-PINCH DEFORMER
// ---------------------------------------------------------------------------
export function deformPointWithBoneSuite(
  p: Point2D,
  posedBones: PosedBone[],
  boneAngles: Record<string, number>,
  mode: 'bone' | 'gameBone' | 'shapeAware' = 'bone'
): Point2D {
  if (!posedBones.length) return p;

  if (mode === 'gameBone') {
    // Game Bone: Rigid single-bone binding (closest bone takes 100% weight — clean game engine rig)
    let bestBone = posedBones[0];
    let bestDist = Infinity;
    for (const pb of posedBones) {
      const d = distanceToSegment(
        p,
        { x: pb.bone.x, y: pb.bone.y },
        { x: pb.bone.endX, y: pb.bone.endY }
      );
      if (d < bestDist) {
        bestDist = d;
        bestBone = pb;
      }
    }
    return applyMatrix(bestBone.deltaMatrix, p);
  }

  // Smooth LBS (Bone) OR Shape-Aware Volume-Preserving Skinning (Harmony 24/25)
  let totalWeight = 0;
  let accumX = 0;
  let accumY = 0;

  for (const pb of posedBones) {
    const dist = distanceToSegment(
      p,
      { x: pb.bone.x, y: pb.bone.y },
      { x: pb.bone.endX, y: pb.bone.endY }
    );
    const radius = Math.max(24, pb.bone.radius);
    const norm = dist / radius;
    // Shape-Aware uses sharper joint falloff + radial anti-pinch bulge compensation
    const falloffPower = mode === 'shapeAware' ? 5.2 : 4.0;
    const w = 1 / (1 + norm * norm * falloffPower);
    let warped = applyMatrix(pb.deltaMatrix, p);

    if (mode === 'shapeAware') {
      // Anti-pinch volume preservation around articulated joints!
      const jointDist = Math.hypot(p.x - pb.bone.x, p.y - pb.bone.y);
      const angleDeg = Math.abs(boneAngles[pb.bone.id] ?? 0);
      if (jointDist < radius * 0.85 && angleDeg > 4) {
        const jointProximity = Math.exp(-Math.pow(jointDist / (radius * 0.45), 2));
        const bendFactor = Math.min(0.42, (angleDeg / 90) * 0.24);
        const dirX = warped.x - pb.posedStart.x;
        const dirY = warped.y - pb.posedStart.y;
        const dirLen = Math.hypot(dirX, dirY);
        if (dirLen > 1) {
          // Push compressed joint vertices radially outward to maintain organic limb volume
          const bulge = bendFactor * jointProximity * Math.min(28, dirLen * 0.45);
          warped = {
            x: warped.x + (dirX / dirLen) * bulge,
            y: warped.y + (dirY / dirLen) * bulge,
          };
        }
      }
    }

    accumX += warped.x * w;
    accumY += warped.y * w;
    totalWeight += w;
  }

  if (totalWeight < 1e-6) return p;
  return { x: accumX / totalWeight, y: accumY / totalWeight };
}

// ---------------------------------------------------------------------------
// 4: HARMONY CURVE DEFORMER (Cubic Bezier Frame Transport)
// ---------------------------------------------------------------------------
interface CurveSample {
  pt: Point2D;
  tangent: Point2D;
  normal: Point2D;
}

export function buildCurveFrameTable(
  p0: Point2D,
  c0: Point2D,
  c1: Point2D,
  p1: Point2D,
  steps = 40
): CurveSample[] {
  const pts = sampleCubicBezier(p0, c0, c1, p1, steps);
  return pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    return {
      pt,
      tangent: { x: tx, y: ty },
      normal: { x: -ty, y: tx },
    };
  });
}

export function createCurveDeformerFromBounds(bounds: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): CurveDeformerNode {
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const h = Math.max(60, bounds.maxY - bounds.minY);
  return {
    id: `curve_${Date.now().toString(36)}`,
    restP0: { x: cx, y: bounds.maxY },
    restC0: { x: cx, y: bounds.maxY - h * 0.33 },
    restC1: { x: cx, y: bounds.minY + h * 0.33 },
    restP1: { x: cx, y: bounds.minY },
    radius: Math.max(120, Math.hypot(bounds.maxX - bounds.minX, h) * 0.9),
  };
}

export function deformPointWithCurve(
  p: Point2D,
  restTable: CurveSample[],
  posedTable: CurveSample[],
  radius: number
): Point2D {
  if (restTable.length < 2 || posedTable.length !== restTable.length) return p;

  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < restTable.length; i++) {
    const dx = p.x - restTable[i].pt.x;
    const dy = p.y - restTable[i].pt.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  const rSample = restTable[bestIdx];
  const pSample = posedTable[bestIdx];
  const dx = p.x - rSample.pt.x;
  const dy = p.y - rSample.pt.y;

  // Express local offset in rest Frenet frame (along tangent & normal)
  const localT = dx * rSample.tangent.x + dy * rSample.tangent.y;
  const localN = dx * rSample.normal.x + dy * rSample.normal.y;

  const targetX = pSample.pt.x + localT * pSample.tangent.x + localN * pSample.normal.x;
  const targetY = pSample.pt.y + localT * pSample.tangent.y + localN * pSample.normal.y;

  const dist = Math.sqrt(bestDistSq);
  const weight = 1 / (1 + Math.pow(dist / Math.max(40, radius * 1.4), 3));
  return {
    x: p.x + (targetX - p.x) * weight,
    y: p.y + (targetY - p.y) * weight,
  };
}

// ---------------------------------------------------------------------------
// 5: HARMONY ENVELOPE DEFORMER (Closed Contour Cage Deformation)
// ---------------------------------------------------------------------------
export function createEnvelopeFromBounds(bounds: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): EnvelopeDeformer {
  const pad = 16;
  const x0 = bounds.minX - pad;
  const y0 = bounds.minY - pad;
  const x1 = bounds.maxX + pad;
  const y1 = bounds.maxY + pad;
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  return {
    id: `env_${Date.now().toString(36)}`,
    closed: true,
    falloff: Math.max(90, Math.hypot(x1 - x0, y1 - y0) * 0.45),
    restPoints: [
      { x: x0, y: y0 },
      { x: cx, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: cy },
      { x: x1, y: y1 },
      { x: cx, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: cy },
    ],
  };
}

export function deformPointWithEnvelope(
  p: Point2D,
  restCage: Point2D[],
  posedCage: Point2D[],
  falloff = 120
): Point2D {
  if (restCage.length < 3 || posedCage.length !== restCage.length) return p;

  let wSum = 0;
  let dxSum = 0;
  let dySum = 0;
  const eps = Math.max(12, falloff * 0.15);

  for (let i = 0; i < restCage.length; i++) {
    const r = restCage[i];
    const q = posedCage[i];
    const d2 = (p.x - r.x) * (p.x - r.x) + (p.y - r.y) * (p.y - r.y);
    const w = 1 / (d2 + eps * eps);
    dxSum += (q.x - r.x) * w;
    dySum += (q.y - r.y) * w;
    wSum += w;
  }

  if (wSum < 1e-8) return p;
  return { x: p.x + dxSum / wSum, y: p.y + dySum / wSum };
}

// ---------------------------------------------------------------------------
// 6: FREE FORM / PHOTOSHOP MESH WARP GRID (Bilinear Patch Grid Deformation)
// ---------------------------------------------------------------------------
export function createMeshWarpGrid(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cols = 3,
  rows = 3
): MeshWarpGrid {
  const pad = 18;
  const minX = bounds.minX - pad;
  const minY = bounds.minY - pad;
  const maxX = bounds.maxX + pad;
  const maxY = bounds.maxY + pad;
  const restVertices: Point2D[] = [];
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      restVertices.push({
        x: minX + (maxX - minX) * u,
        y: minY + (maxY - minY) * v,
      });
    }
  }
  return {
    id: `mesh_${Date.now().toString(36)}`,
    cols,
    rows,
    bounds: { minX, minY, maxX, maxY },
    restVertices,
  };
}

export function deformPointWithMeshGrid(
  p: Point2D,
  grid: MeshWarpGrid,
  posedVertices: Point2D[]
): Point2D {
  const { cols, rows, bounds } = grid;
  const expected = (cols + 1) * (rows + 1);
  if (posedVertices.length !== expected) return p;

  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const gx = ((p.x - bounds.minX) / w) * cols;
  const gy = ((p.y - bounds.minY) / h) * rows;

  const c0 = Math.max(0, Math.min(cols - 1, Math.floor(gx)));
  const r0 = Math.max(0, Math.min(rows - 1, Math.floor(gy)));
  const u = gx - c0;
  const v = gy - r0;

  const stride = cols + 1;
  const p00 = posedVertices[r0 * stride + c0];
  const p10 = posedVertices[r0 * stride + (c0 + 1)];
  const p01 = posedVertices[(r0 + 1) * stride + c0];
  const p11 = posedVertices[(r0 + 1) * stride + (c0 + 1)];

  // Bilinear interpolation (supports smooth extrapolation slightly outside bounds too)
  const topX = p00.x + (p10.x - p00.x) * u;
  const topY = p00.y + (p10.y - p00.y) * u;
  const botX = p01.x + (p11.x - p01.x) * u;
  const botY = p01.y + (p11.y - p01.y) * u;

  return {
    x: topX + (botX - topX) * v,
    y: topY + (botY - topY) * v,
  };
}

// ---------------------------------------------------------------------------
// 7: PHOTOSHOP PUPPET WARP / ADOBE ANIMATE ASSET WARP (Moving Least Squares!)
// ---------------------------------------------------------------------------
export function deformPointWithPuppetMLS(
  v: Point2D,
  pins: PuppetPin[],
  offsets: Record<string, { dx: number; dy: number; rot?: number }>
): Point2D {
  if (pins.length === 0) return v;

  // Single pin: smooth radial translation + optional rotation
  if (pins.length === 1) {
    const pin = pins[0];
    const off = offsets[pin.id];
    if (!off) return v;
    const dx = v.x - pin.restX;
    const dy = v.y - pin.restY;
    const d = Math.hypot(dx, dy);
    const weight = Math.exp(-Math.pow(d / Math.max(40, pin.radius * 1.4), 2));
    const rad = ((off.rot || 0) * Math.PI) / 180;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad) - dx;
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad) - dy;
    return {
      x: v.x + (off.dx + rx) * weight,
      y: v.y + (off.dy + ry) * weight,
    };
  }

  // Multi-pin Moving Least Squares (MLS) Similarity Transformation (Schaefer et al. 2006)
  // Produces real Photoshop Puppet Warp rigid/similarity bending without shearing or tearing!
  let wSum = 0;
  let pStarX = 0;
  let pStarY = 0;
  let qStarX = 0;
  let qStarY = 0;

  const weights: number[] = [];
  const qPts: Point2D[] = [];

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const off = offsets[pin.id] ?? { dx: 0, dy: 0 };
    const q = { x: pin.restX + off.dx, y: pin.restY + off.dy };
    qPts.push(q);

    const d2 = (v.x - pin.restX) * (v.x - pin.restX) + (v.y - pin.restY) * (v.y - pin.restY);
    if (d2 < 1e-4) {
      return q;
    }
    const alpha = pin.stiffness || 1.25;
    const w = 1 / Math.pow(d2, alpha);
    weights.push(w);
    wSum += w;
    pStarX += w * pin.restX;
    pStarY += w * pin.restY;
    qStarX += w * q.x;
    qStarY += w * q.y;
  }

  if (wSum < 1e-9) return v;
  pStarX /= wSum;
  pStarY /= wSum;
  qStarX /= wSum;
  qStarY /= wSum;

  let mu = 0;
  let a = 0;
  let b = 0;

  for (let i = 0; i < pins.length; i++) {
    const px = pins[i].restX - pStarX;
    const py = pins[i].restY - pStarY;
    const qx = qPts[i].x - qStarX;
    const qy = qPts[i].y - qStarY;
    const w = weights[i];
    mu += w * (px * px + py * py);
    a += w * (px * qx + py * qy);
    b += w * (px * qy - py * qx);
  }

  if (mu < 1e-6) {
    return { x: v.x + (qStarX - pStarX), y: v.y + (qStarY - pStarY) };
  }

  // Similarity matrix components
  const scaleA = a / mu;
  const scaleB = b / mu;
  const vx = v.x - pStarX;
  const vy = v.y - pStarY;

  return {
    x: qStarX + scaleA * vx - scaleB * vy,
    y: qStarY + scaleB * vx + scaleA * vy,
  };
}

// ---------------------------------------------------------------------------
// UNIFIED LAYER DEFORMER STACK EVALUATOR
// ---------------------------------------------------------------------------
export interface EvaluatedDeformerState {
  posedBones: PosedBone[];
  boneAngles: Record<string, number>;
  boneMode: 'bone' | 'gameBone' | 'shapeAware';
  curveRestTable: CurveSample[] | null;
  curvePosedTable: CurveSample[] | null;
  curvePosed: CurveDeformerPose | null;
  curveRadius: number;
  envelopeRest: Point2D[] | null;
  envelopePosed: Point2D[] | null;
  envelopeFalloff: number;
  meshGrid: MeshWarpGrid | null;
  meshPosed: Point2D[] | null;
  puppetPins: PuppetPin[];
  puppetOffsets: Record<string, { dx: number; dy: number; rot?: number }>;
  arcDeform: ArcDeformConfig | null;
}

export function interpolateDeformerKeyframes(
  layer: StudioLayer,
  frame: number,
  boneAngles: Record<string, number>,
  masterOffset?: { x: number; y: number }
): EvaluatedDeformerState {
  const sorted = [...layer.keyframes].sort((a, b) => a.frame - b.frame);

  // Find surrounding keyframes for deformer pose interpolation
  let k1: Keyframe | undefined = sorted[0];
  let k2: Keyframe | undefined = sorted[sorted.length - 1];
  let t = 0;

  if (sorted.length > 1) {
    if (frame <= sorted[0].frame) {
      k1 = sorted[0];
      k2 = sorted[0];
      t = 0;
    } else if (frame >= sorted[sorted.length - 1].frame) {
      k1 = sorted[sorted.length - 1];
      k2 = sorted[sorted.length - 1];
      t = 0;
    } else {
      for (let i = 0; i < sorted.length - 1; i++) {
        if (frame >= sorted[i].frame && frame <= sorted[i + 1].frame) {
          k1 = sorted[i];
          k2 = sorted[i + 1];
          t = (frame - k1.frame) / Math.max(1, k2.frame - k1.frame);
          break;
        }
      }
    }
  }

  // Bone / GameBone / Shape-Aware
  const effBoneAngles = { ...boneAngles };
  if (masterOffset && layer.bones.length > 0) {
    for (const b of layer.bones) {
      effBoneAngles[b.id] = (effBoneAngles[b.id] ?? 0) + masterOffset.x * 24;
    }
  }
  const posedBones = solveBoneChain(layer.bones, effBoneAngles);
  const boneMode: 'bone' | 'gameBone' | 'shapeAware' =
    layer.deformerMode === 'gameBone'
      ? 'gameBone'
      : layer.deformerMode === 'shapeAware'
        ? 'shapeAware'
        : layer.bones[0]?.boneKind ?? 'bone';

  // Curve Deformer
  let curveRestTable: CurveSample[] | null = null;
  let curvePosedTable: CurveSample[] | null = null;
  let curvePosed: CurveDeformerPose | null = null;
  let curveRadius = 150;
  if (layer.curveDeformer) {
    const cd = layer.curveDeformer;
    curveRadius = cd.radius;
    curveRestTable = buildCurveFrameTable(cd.restP0, cd.restC0, cd.restC1, cd.restP1, 36);
    const defaultPose: CurveDeformerPose = {
      p0: cd.restP0,
      c0: cd.restC0,
      c1: cd.restC1,
      p1: cd.restP1,
    };
    const cp1 = k1?.curvePose ?? defaultPose;
    const cp2 = k2?.curvePose ?? cp1;
    const lerpPt = (a: Point2D, b: Point2D): Point2D => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
    const pose: CurveDeformerPose = {
      p0: lerpPt(cp1.p0, cp2.p0),
      c0: lerpPt(cp1.c0, cp2.c0),
      c1: lerpPt(cp1.c1, cp2.c1),
      p1: lerpPt(cp1.p1, cp2.p1),
    };
    if (masterOffset) {
      pose.c1 = { x: pose.c1.x + masterOffset.x * 45, y: pose.c1.y + masterOffset.y * 25 };
      pose.p1 = { x: pose.p1.x + masterOffset.x * 65, y: pose.p1.y + masterOffset.y * 35 };
    }
    curvePosed = pose;
    curvePosedTable = buildCurveFrameTable(pose.p0, pose.c0, pose.c1, pose.p1, 36);
  }

  // Envelope Deformer
  let envelopeRest: Point2D[] | null = null;
  let envelopePosed: Point2D[] | null = null;
  let envelopeFalloff = 120;
  if (layer.envelopeDeformer) {
    envelopeRest = layer.envelopeDeformer.restPoints;
    envelopeFalloff = layer.envelopeDeformer.falloff;
    const e1 = k1?.envelopePoints ?? envelopeRest;
    const e2 = k2?.envelopePoints ?? e1;
    envelopePosed = envelopeRest.map((rp, idx) => {
      const a = e1[idx] ?? rp;
      const b = e2[idx] ?? a;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    });
  }

  // Mesh Warp Grid
  let meshGrid: MeshWarpGrid | null = null;
  let meshPosed: Point2D[] | null = null;
  if (layer.meshWarp) {
    meshGrid = layer.meshWarp;
    const m1 = k1?.meshVertices ?? meshGrid.restVertices;
    const m2 = k2?.meshVertices ?? m1;
    meshPosed = meshGrid.restVertices.map((rv, idx) => {
      const a = m1[idx] ?? rv;
      const b = m2[idx] ?? a;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    });
  }

  // Puppet Warp Pins
  const puppetPins = layer.puppetPins ?? [];
  const puppetOffsets: Record<string, { dx: number; dy: number; rot?: number }> = {};
  if (puppetPins.length > 0) {
    for (const pin of puppetPins) {
      const o1 = k1?.puppetPinOffsets?.[pin.id] ?? { dx: 0, dy: 0, rot: 0 };
      const o2 = k2?.puppetPinOffsets?.[pin.id] ?? o1;
      puppetOffsets[pin.id] = {
        dx: o1.dx + (o2.dx - o1.dx) * t,
        dy: o1.dy + (o2.dy - o1.dy) * t,
        rot: (o1.rot || 0) + ((o2.rot || 0) - (o1.rot || 0)) * t,
      };
    }
  }

  // Distinct Parametric Arc Bend, Twist, Wave, Taper & Bulge Deformer
  let arcDeform: ArcDeformConfig | null = null;
  if (layer.arcDeform) {
    const a1 = k1?.arcDeformPose ?? layer.arcDeform;
    const a2 = k2?.arcDeformPose ?? a1;
    arcDeform = lerpArcDeform(a1, a2, t);
  } else if (k1?.arcDeformPose || k2?.arcDeformPose) {
    const a1 = k1?.arcDeformPose ?? k2!.arcDeformPose!;
    const a2 = k2?.arcDeformPose ?? a1;
    arcDeform = lerpArcDeform(a1, a2, t);
  }

  return {
    posedBones,
    boneAngles: effBoneAngles,
    boneMode,
    curveRestTable,
    curvePosedTable,
    curvePosed,
    curveRadius,
    envelopeRest,
    envelopePosed,
    envelopeFalloff,
    meshGrid,
    meshPosed,
    puppetPins,
    puppetOffsets,
    arcDeform,
  };
}

export function applyAllDeformersToPoint(
  pt: Point2D,
  state: EvaluatedDeformerState
): Point2D {
  let cur = pt;
  if (state.posedBones.length > 0) {
    cur = deformPointWithBoneSuite(cur, state.posedBones, state.boneAngles, state.boneMode);
  }
  if (state.curveRestTable && state.curvePosedTable) {
    cur = deformPointWithCurve(cur, state.curveRestTable, state.curvePosedTable, state.curveRadius);
  }
  if (state.envelopeRest && state.envelopePosed) {
    cur = deformPointWithEnvelope(cur, state.envelopeRest, state.envelopePosed, state.envelopeFalloff);
  }
  if (state.meshGrid && state.meshPosed) {
    cur = deformPointWithMeshGrid(cur, state.meshGrid, state.meshPosed);
  }
  if (state.puppetPins.length > 0) {
    cur = deformPointWithPuppetMLS(cur, state.puppetPins, state.puppetOffsets);
  }
  if (state.arcDeform && hasActiveArcDeform(state.arcDeform)) {
    cur = deformPointWithArcDeform(cur, state.arcDeform);
  }
  return cur;
}

export function applyAllDeformersToStrokePoints(
  points: StrokePoint[],
  state: EvaluatedDeformerState
): StrokePoint[] {
  const hasAny =
    state.posedBones.length > 0 ||
    state.curvePosedTable !== null ||
    state.envelopePosed !== null ||
    state.meshPosed !== null ||
    state.puppetPins.length > 0 ||
    hasActiveArcDeform(state.arcDeform);
  if (!hasAny) return points;

  return points.map((pt) => {
    const warped = applyAllDeformersToPoint(pt, state);
    return {
      ...pt,
      x: warped.x,
      y: warped.y,
      inHandle: pt.inHandle ? applyAllDeformersToPoint(pt.inHandle, state) : undefined,
      outHandle: pt.outHandle ? applyAllDeformersToPoint(pt.outHandle, state) : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// 8: HARMONY 25 BREAKDOWN POSE ASSISTANT
// Computes an editable breakdown keyframe with weight in [-0.35 .. 1.35]
// (allows anticipation < 0 or overshoot > 1!) between previous & next keyframes.
// ---------------------------------------------------------------------------
export function computeBreakdownKeyframe(
  keyframes: Keyframe[],
  targetFrame: number,
  biasWeight: number // 0 = prev pose, 0.5 = midpoint, 1 = next pose, >1 = overshoot, <0 = anticipation
): Keyframe {
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  let prevKf = sorted[0];
  let nextKf = sorted[sorted.length - 1];

  for (const kf of sorted) {
    if (kf.frame < targetFrame) prevKf = kf;
    if (kf.frame > targetFrame) {
      nextKf = kf;
      break;
    }
  }

  if (!prevKf || !nextKf) {
    return {
      frame: targetFrame,
      transform: { ...DEFAULT_TRANSFORM },
      easing: { ...DEFAULT_EASING },
    };
  }

  const blend = (a: number, b: number) => a + (b - a) * biasWeight;
  const pt = prevKf.transform;
  const nt = nextKf.transform;
  const transform: Transform2D = {
    x: Number(blend(pt.x, nt.x).toFixed(2)),
    y: Number(blend(pt.y, nt.y).toFixed(2)),
    z: Number(blend(pt.z || 0, nt.z || 0).toFixed(2)),
    scaleX: Number(Math.max(0.05, blend(pt.scaleX, nt.scaleX)).toFixed(3)),
    scaleY: Number(Math.max(0.05, blend(pt.scaleY, nt.scaleY)).toFixed(3)),
    rotation: Number(blend(pt.rotation, nt.rotation).toFixed(2)),
    rotateX: Number(blend(pt.rotateX || 0, nt.rotateX || 0).toFixed(2)),
    rotateY: Number(blend(pt.rotateY || 0, nt.rotateY || 0).toFixed(2)),
    skewX: Number(blend(pt.skewX || 0, nt.skewX || 0).toFixed(2)),
    skewY: Number(blend(pt.skewY || 0, nt.skewY || 0).toFixed(2)),
    perspectiveX: Number(blend(pt.perspectiveX || 0, nt.perspectiveX || 0).toFixed(2)),
    perspectiveY: Number(blend(pt.perspectiveY || 0, nt.perspectiveY || 0).toFixed(2)),
    pivotX: blend(pt.pivotX, nt.pivotX),
    pivotY: blend(pt.pivotY, nt.pivotY),
    opacity: Math.max(0, Math.min(1, blend(pt.opacity, nt.opacity))),
  };

  const boneAngles: Record<string, number> = {};
  const allBoneKeys = new Set([
    ...Object.keys(prevKf.boneAngles || {}),
    ...Object.keys(nextKf.boneAngles || {}),
  ]);
  for (const id of allBoneKeys) {
    boneAngles[id] = Number(
      blend(prevKf.boneAngles?.[id] ?? 0, nextKf.boneAngles?.[id] ?? 0).toFixed(2)
    );
  }

  return {
    frame: targetFrame,
    transform,
    boneAngles,
    easing: { ...DEFAULT_EASING },
  };
}

// ---------------------------------------------------------------------------
// 9: ADOBE ANIMATE VECTOR SHAPE TWEENING (Contour Resampling & Morphing)
// ---------------------------------------------------------------------------
export function resampleStrokePoints(points: StrokePoint[], targetCount: number): StrokePoint[] {
  if (points.length === 0) return [];
  if (points.length === 1 || targetCount <= 1) return [points[0]];

  const cumLen: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cumLen.push(cumLen[i - 1] + d);
  }
  const totalLen = cumLen[cumLen.length - 1];
  if (totalLen < 1e-4) {
    return Array.from({ length: targetCount }, () => ({ ...points[0] }));
  }

  const out: StrokePoint[] = [];
  for (let k = 0; k < targetCount; k++) {
    const dist = (k / (targetCount - 1)) * totalLen;
    let seg = 0;
    while (seg < cumLen.length - 2 && cumLen[seg + 1] < dist) seg++;
    const segLen = Math.max(1e-6, cumLen[seg + 1] - cumLen[seg]);
    const localT = (dist - cumLen[seg]) / segLen;
    const a = points[seg];
    const b = points[seg + 1];
    out.push({
      x: a.x + (b.x - a.x) * localT,
      y: a.y + (b.y - a.y) * localT,
      pressure: a.pressure + (b.pressure - a.pressure) * localT,
    });
  }
  return out;
}

export function morphVectorStrokes(
  strokesA: VectorStroke[],
  strokesB: VectorStroke[],
  t: number
): VectorStroke[] {
  const count = Math.min(strokesA.length, strokesB.length);
  const out: VectorStroke[] = [];
  for (let i = 0; i < count; i++) {
    const sa = strokesA[i];
    const sb = strokesB[i];
    const sampleCount = Math.max(12, Math.min(48, Math.max(sa.points.length, sb.points.length)));
    const ptsA = resampleStrokePoints(sa.points, sampleCount);
    const ptsB = resampleStrokePoints(sb.points, sampleCount);
    const morphedPts: StrokePoint[] = ptsA.map((pa, idx) => {
      const pb = ptsB[idx];
      return {
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        pressure: pa.pressure + (pb.pressure - pa.pressure) * t,
      };
    });
    out.push({
      ...sa,
      size: sa.size + (sb.size - sa.size) * t,
      opacity: sa.opacity + (sb.opacity - sa.opacity) * t,
      points: morphedPts,
    });
  }
  return out;
}
