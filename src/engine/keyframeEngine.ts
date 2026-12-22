import { interpolateDeformerKeyframes } from './deformers';
import { evaluateLayerStateAtFrame, getExposedDrawingId } from './math';
import {
  ArcDeformConfig,
  CurveDeformerPose,
  DEFAULT_EASING,
  EasingCurve,
  Keyframe,
  Point2D,
  StudioLayer,
  Transform2D,
} from './types';

export interface KeyframePatchInput {
  transform?: Partial<Transform2D>;
  boneAngles?: Record<string, number>;
  curvePose?: CurveDeformerPose;
  envelopePoints?: Point2D[];
  meshVertices?: Point2D[];
  puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
  arcDeformPose?: ArcDeformConfig;
  easing?: EasingCurve;
  shapeTween?: boolean;
}

function cloneDeformerSnapshot(layer: StudioLayer, frame: number, boneAngles: Record<string, number>) {
  const deform = interpolateDeformerKeyframes(layer, frame, boneAngles);
  const snap: Partial<Keyframe> = {};
  if (deform.curvePosed) {
    snap.curvePose = {
      p0: { ...deform.curvePosed.p0 },
      c0: { ...deform.curvePosed.c0 },
      c1: { ...deform.curvePosed.c1 },
      p1: { ...deform.curvePosed.p1 },
    };
  }
  if (deform.envelopePosed) {
    snap.envelopePoints = deform.envelopePosed.map((p) => ({ ...p }));
  }
  if (deform.meshPosed) {
    snap.meshVertices = deform.meshPosed.map((p) => ({ ...p }));
  }
  if (Object.keys(deform.puppetOffsets).length > 0) {
    const offsets: Record<string, { dx: number; dy: number; rot?: number }> = {};
    for (const [k, v] of Object.entries(deform.puppetOffsets)) {
      offsets[k] = { ...v };
    }
    snap.puppetPinOffsets = offsets;
  }
  if (deform.arcDeform) {
    snap.arcDeformPose = {
      ...deform.arcDeform,
      bounds: { ...deform.arcDeform.bounds },
    };
  }
  return snap;
}

/**
 * Ensures a drawing layer has an exposed cell at `frame` so newly recorded keyframes
 * on later frames never render invisible/blank during playback or video export.
 */
function ensureExposureAtFrame(layer: StudioLayer, frame: number): Record<number, string> {
  if (layer.type !== 'drawing') return layer.exposures;
  if (layer.exposures[frame]) return layer.exposures;
  const fallbackId =
    getExposedDrawingId(layer, frame) ||
    Object.keys(layer.drawings)[0] ||
    null;
  if (!fallbackId) return layer.exposures;

  // Fill exposure smoothly from the nearest prior exposed frame up to `frame`
  const nextExp: Record<number, string> = { ...layer.exposures };
  let startFill = frame;
  for (let f = frame - 1; f >= 1; f--) {
    if (nextExp[f]) {
      startFill = f + 1;
      break;
    }
    startFill = 1;
  }
  for (let f = startFill; f <= frame; f++) {
    if (!nextExp[f]) nextExp[f] = fallbackId;
  }
  return nextExp;
}

/**
 * Bulletproof keyframe recorder/upserter:
 * 1. Always captures full evaluated transform, bone angles, and active deformer poses.
 * 2. CRITICAL: Whenever recording/editing a keyframe on `frame > 1` with NO earlier keyframe,
 *    automatically anchors a baseline keyframe at Frame 1 with the pre-edit state so
 *    Frame 1 -> Frame N immediately animates visibly!
 * 3. Always upserts at `frame` (never silently no-ops if a keyframe already exists).
 * 4. Keeps drawing cell exposed at `frame` so playback & export always show the animation.
 */
export function upsertLayerKeyframe(
  layer: StudioLayer,
  frame: number,
  patch: KeyframePatchInput = {},
  options?: { anchorFrameOne?: boolean; snapshotDeformers?: boolean }
): StudioLayer {
  if (layer.locked) return layer;
  const safeFrame = Math.max(1, Math.round(frame));
  const evaluated = evaluateLayerStateAtFrame(layer.keyframes, safeFrame);
  const preDeformSnap = cloneDeformerSnapshot(layer, safeFrame, evaluated.boneAngles);

  const nextKfs: Keyframe[] = [...layer.keyframes];

  // Auto-anchor Frame 1 baseline if modifying/recording on frame > 1 and no prior keyframe exists
  const shouldAnchor = options?.anchorFrameOne !== false;
  if (shouldAnchor && safeFrame > 1 && !nextKfs.some((k) => k.frame < safeFrame)) {
    const f1Eval = evaluateLayerStateAtFrame(layer.keyframes, 1);
    const f1Deform = cloneDeformerSnapshot(layer, 1, f1Eval.boneAngles);
    nextKfs.push({
      frame: 1,
      transform: { ...f1Eval.transform },
      boneAngles: { ...f1Eval.boneAngles },
      easing: { ...DEFAULT_EASING },
      ...f1Deform,
    });
  }

  const nextTransform: Transform2D = {
    ...evaluated.transform,
    ...(patch.transform ?? {}),
  };
  const nextBones: Record<string, number> = {
    ...evaluated.boneAngles,
    ...(patch.boneAngles ?? {}),
  };

  const existingIdx = nextKfs.findIndex((k) => k.frame === safeFrame);
  const baseDeform = options?.snapshotDeformers ? preDeformSnap : {};
  const deformOverrides: Partial<Keyframe> = {};
  if (patch.curvePose !== undefined) deformOverrides.curvePose = patch.curvePose;
  if (patch.envelopePoints !== undefined) deformOverrides.envelopePoints = patch.envelopePoints;
  if (patch.meshVertices !== undefined) deformOverrides.meshVertices = patch.meshVertices;
  if (patch.puppetPinOffsets !== undefined) deformOverrides.puppetPinOffsets = patch.puppetPinOffsets;
  if (patch.arcDeformPose !== undefined) deformOverrides.arcDeformPose = patch.arcDeformPose;

  if (existingIdx >= 0) {
    const cur = nextKfs[existingIdx];
    nextKfs[existingIdx] = {
      ...cur,
      ...baseDeform,
      transform: nextTransform,
      boneAngles: nextBones,
      easing: patch.easing ?? cur.easing,
      shapeTween: patch.shapeTween !== undefined ? patch.shapeTween : cur.shapeTween,
      ...deformOverrides,
    };
  } else {
    nextKfs.push({
      frame: safeFrame,
      transform: nextTransform,
      boneAngles: nextBones,
      easing: patch.easing ?? { ...DEFAULT_EASING },
      shapeTween: patch.shapeTween,
      ...baseDeform,
      ...deformOverrides,
    });
  }

  nextKfs.sort((a, b) => a.frame - b.frame);

  return {
    ...layer,
    exposures: ensureExposureAtFrame(layer, safeFrame),
    keyframes: nextKfs,
  };
}

/**
 * Determines whether dragging a selected drawing / bounding box handle on the 2D canvas
 * should animate via layer transform keyframes (instead of mutating static stroke geometry).
 */
export function shouldDragAnimateLayerTransform(
  layer: StudioLayer,
  currentFrame: number,
  autoRecordMode: boolean
): boolean {
  if (layer.locked) return false;
  if (autoRecordMode && currentFrame > 1) return true;
  if (currentFrame > 1 && layer.keyframes.some((k) => k.frame < currentFrame)) return true;
  if (autoRecordMode && layer.keyframes.length >= 1 && currentFrame > 1) return true;
  return false;
}
