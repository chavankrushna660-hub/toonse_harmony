import { BoneNode, DEFAULT_EASING, Keyframe, Point2D } from './types';
import { evaluateLayerStateAtFrame } from './math';

export interface SolvedBoneChainResult {
  boneAngles: Record<string, number>;
  endEffector: Point2D;
  iterations: number;
}

function normalizeAngleDeg(deg: number): number {
  let a = deg;
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
}

export function getBoneChainToTip(bones: BoneNode[], tipBoneId: string): BoneNode[] {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const chain: BoneNode[] = [];
  let cursor = byId.get(tipBoneId);
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return chain;
}

/**
 * Forward-And-Backward Reaching Inverse Kinematics (FABRIK) solver for 2D bone chains.
 * Solves upper arm -> forearm -> hand naturally in real time when dragging the tip!
 */
export function solveBoneChainIK(
  bones: BoneNode[],
  tipBoneId: string,
  target: Point2D,
  existingAngles: Record<string, number> = {},
  options?: {
    maxIterations?: number;
    tolerance?: number;
    maxAnglePerJoint?: number;
  }
): SolvedBoneChainResult {
  const chain = getBoneChainToTip(bones, tipBoneId);
  if (chain.length === 0) {
    return { boneAngles: { ...existingAngles }, endEffector: { ...target }, iterations: 0 };
  }

  const maxIterations = options?.maxIterations ?? 18;
  const tolerance = options?.tolerance ?? 0.5;
  const maxAngle = options?.maxAnglePerJoint ?? 175;

  const lengths: number[] = [];
  const restWorldAngles: number[] = [];
  const joints: Point2D[] = [{ x: chain[0].x, y: chain[0].y }];

  for (let i = 0; i < chain.length; i++) {
    const b = chain[i];
    const len = Math.max(1, Math.hypot(b.endX - b.x, b.endY - b.y));
    lengths.push(len);
    restWorldAngles.push(Math.atan2(b.endY - b.y, b.endX - b.x));
    joints.push({ x: b.endX, y: b.endY });
  }

  let accumRad = 0;
  for (let i = 0; i < chain.length; i++) {
    const b = chain[i];
    accumRad += ((existingAngles[b.id] ?? 0) * Math.PI) / 180;
    const worldAngle = restWorldAngles[i] + accumRad;
    joints[i + 1] = {
      x: joints[i].x + Math.cos(worldAngle) * lengths[i],
      y: joints[i].y + Math.sin(worldAngle) * lengths[i],
    };
  }

  const root = { x: joints[0].x, y: joints[0].y };
  const totalLength = lengths.reduce((sum, l) => sum + l, 0);
  const distToTarget = Math.hypot(target.x - root.x, target.y - root.y);
  let iterations = 0;

  if (distToTarget >= totalLength - 1e-3) {
    const dirX = distToTarget > 1e-6 ? (target.x - root.x) / distToTarget : 1;
    const dirY = distToTarget > 1e-6 ? (target.y - root.y) / distToTarget : 0;
    for (let i = 0; i < chain.length; i++) {
      joints[i + 1] = {
        x: joints[i].x + dirX * lengths[i],
        y: joints[i].y + dirY * lengths[i],
      };
    }
    iterations = 1;
  } else {
    for (let iter = 0; iter < maxIterations; iter++) {
      iterations = iter + 1;
      const tip = joints[joints.length - 1];
      if (Math.hypot(tip.x - target.x, tip.y - target.y) <= tolerance) break;

      joints[joints.length - 1] = { x: target.x, y: target.y };
      for (let i = chain.length - 1; i >= 0; i--) {
        const next = joints[i + 1];
        const cur = joints[i];
        const d = Math.max(1e-6, Math.hypot(cur.x - next.x, cur.y - next.y));
        const lambda = lengths[i] / d;
        joints[i] = {
          x: next.x + (cur.x - next.x) * lambda,
          y: next.y + (cur.y - next.y) * lambda,
        };
      }

      joints[0] = { x: root.x, y: root.y };
      for (let i = 0; i < chain.length; i++) {
        const cur = joints[i];
        const next = joints[i + 1];
        const d = Math.max(1e-6, Math.hypot(next.x - cur.x, next.y - cur.y));
        const lambda = lengths[i] / d;
        joints[i + 1] = {
          x: cur.x + (next.x - cur.x) * lambda,
          y: cur.y + (next.y - cur.y) * lambda,
        };
      }
    }
  }

  const nextAngles: Record<string, number> = { ...existingAngles };
  let cumulativeDeltaDeg = 0;
  for (let i = 0; i < chain.length; i++) {
    const b = chain[i];
    const p0 = joints[i];
    const p1 = joints[i + 1];
    const solvedWorldRad = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const totalDeltaDeg = normalizeAngleDeg(((solvedWorldRad - restWorldAngles[i]) * 180) / Math.PI);
    let localDeltaDeg = normalizeAngleDeg(totalDeltaDeg - cumulativeDeltaDeg);
    localDeltaDeg = Math.max(-maxAngle, Math.min(maxAngle, localDeltaDeg));
    nextAngles[b.id] = Math.round(localDeltaDeg * 10) / 10;
    cumulativeDeltaDeg += localDeltaDeg;
  }

  return {
    boneAngles: nextAngles,
    endEffector: joints[joints.length - 1],
    iterations,
  };
}

/**
 * Damped Spring Secondary Motion / Follow-Through Physics Baker.
 */
export function bakeSecondaryMotionKeyframes(
  existingKeyframes: Keyframe[],
  bones: BoneNode[],
  totalFrames: number,
  options?: {
    stiffness?: number;
    damping?: number;
    amplitude?: number;
    stepFrames?: number;
  }
): Keyframe[] {
  const stiffness = options?.stiffness ?? 0.24;
  const damping = options?.damping ?? 0.78;
  const amplitude = options?.amplitude ?? 1.0;
  const stepFrames = Math.max(1, options?.stepFrames ?? 2);

  let prevY = evaluateLayerStateAtFrame(existingKeyframes, 1).transform.y;
  let prevX = evaluateLayerStateAtFrame(existingKeyframes, 1).transform.x;
  let springAngle = 0;
  let springVel = 0;

  const baked: Keyframe[] = [];
  for (let f = 1; f <= totalFrames; f++) {
    const evalState = evaluateLayerStateAtFrame(existingKeyframes, f);
    const velY = evalState.transform.y - prevY;
    const velX = evalState.transform.x - prevX;
    prevY = evalState.transform.y;
    prevX = evalState.transform.x;

    const impulse =
      Math.abs(velY) + Math.abs(velX) > 0.05
        ? (-velY * 0.55 + velX * 0.35) * amplitude
        : Math.sin((f / Math.max(4, totalFrames)) * Math.PI * 2) * 4.5 * amplitude;

    springVel = (springVel + (impulse - springAngle) * stiffness) * damping;
    springAngle += springVel;

    const isExistingKf = existingKeyframes.some((k) => k.frame === f);
    if (f === 1 || f === totalFrames || f % stepFrames === 0 || isExistingKf) {
      const nextBoneAngles: Record<string, number> = { ...evalState.boneAngles };
      if (bones.length > 0) {
        bones.forEach((b, idx) => {
          const base = evalState.boneAngles[b.id] ?? 0;
          const phaseFactor = 1 + idx * 0.35;
          nextBoneAngles[b.id] = Math.round((base + springAngle * phaseFactor) * 10) / 10;
        });
      }

      const existing = existingKeyframes.find((k) => k.frame === f);
      baked.push({
        ...(existing ?? {
          frame: f,
          transform: evalState.transform,
          easing: { ...DEFAULT_EASING },
        }),
        frame: f,
        transform:
          bones.length > 0
            ? evalState.transform
            : {
                ...evalState.transform,
                rotation: Math.round((evalState.transform.rotation + springAngle * 0.35) * 10) / 10,
              },
        boneAngles: nextBoneAngles,
      });
    }
  }

  return baked;
}
