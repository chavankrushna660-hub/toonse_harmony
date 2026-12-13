import { Point2D, Point3D, StrokePoint, Transform2D } from './types';

/**
 * Real 3D Multiplane & 3D Rotation Math for ToonSe (Toon Boom Harmony 3D Layers).
 * Supports full X/Y/Z translation, 3D Pitch (rotateX), Yaw (rotateY), Roll (rotateZ),
 * Skew, Pivot, and Perspective Camera Projection with authentic Z-depth parallax.
 */
export interface Mat4 {
  m: Float64Array; // 4x4 column-major or row-major (we use row-major 16 floats)
}

export function mat4Identity(): Mat4 {
  const m = new Float64Array(16);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return { m };
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float64Array(16);
  const am = a.m;
  const bm = b.m;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      out[row * 4 + col] =
        am[row * 4 + 0] * bm[0 * 4 + col] +
        am[row * 4 + 1] * bm[1 * 4 + col] +
        am[row * 4 + 2] * bm[2 * 4 + col] +
        am[row * 4 + 3] * bm[3 * 4 + col];
    }
  }
  return { m: out };
}

export function mat4Translate(tx: number, ty: number, tz: number): Mat4 {
  const r = mat4Identity();
  r.m[3] = tx;
  r.m[7] = ty;
  r.m[11] = tz;
  return r;
}

export function mat4Scale(sx: number, sy: number, sz = 1): Mat4 {
  const r = mat4Identity();
  r.m[0] = sx;
  r.m[5] = sy;
  r.m[10] = sz;
  return r;
}

export function mat4RotateX(deg: number): Mat4 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const r = mat4Identity();
  r.m[5] = c;
  r.m[6] = -s;
  r.m[9] = s;
  r.m[10] = c;
  return r;
}

export function mat4RotateY(deg: number): Mat4 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const r = mat4Identity();
  r.m[0] = c;
  r.m[2] = s;
  r.m[8] = -s;
  r.m[10] = c;
  return r;
}

export function mat4RotateZ(deg: number): Mat4 {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const r = mat4Identity();
  r.m[0] = c;
  r.m[1] = -s;
  r.m[4] = s;
  r.m[5] = c;
  return r;
}

export function mat4SkewX(deg: number): Mat4 {
  const r = mat4Identity();
  r.m[1] = Math.tan(((deg || 0) * Math.PI) / 180);
  return r;
}

export function applyMat4ToPoint3D(mat: Mat4, p: Point3D): Point3D {
  const m = mat.m;
  return {
    x: m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3],
    y: m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7],
    z: m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11],
  };
}

/**
 * Builds a 4x4 3D Transform matrix for a Harmony Layer or Peg around its pivot point.
 */
export function transformToMat4(t: Transform2D, sceneW: number, sceneH: number): Mat4 {
  const px = t.pivotX !== 0 ? t.pivotX : sceneW * 0.5;
  const py = t.pivotY !== 0 ? t.pivotY : sceneH * 0.5;
  const toPivot = mat4Translate(t.x + px, t.y + py, t.z || 0);
  const rotY = mat4RotateY(t.rotateY || 0);
  const rotX = mat4RotateX(t.rotateX || 0);
  const rotZ = mat4RotateZ(t.rotation || 0);
  const skew = mat4SkewX(t.skewX || 0);
  const scale = mat4Scale(t.scaleX, t.scaleY, t.scaleZ ?? 1);
  const back = mat4Translate(-px, -py, 0);

  return mat4Multiply(
    mat4Multiply(
      mat4Multiply(
        mat4Multiply(mat4Multiply(mat4Multiply(toPivot, rotY), rotX), rotZ),
        skew
      ),
      scale
    ),
    back
  );
}

/**
 * Checks whether a layer transform uses non-trivial 3D depth or 3D pitch/yaw rotation.
 */
export function hasActive3DTransform(t: Transform2D): boolean {
  return (
    Math.abs(t.z || 0) > 0.01 ||
    Math.abs(t.rotateX || 0) > 0.01 ||
    Math.abs(t.rotateY || 0) > 0.01 ||
    Math.abs((t.scaleZ ?? 1) - 1) > 0.01
  );
}

/**
 * Projects a 3D world point through the Harmony 3D Camera onto the 2D Camera Stage plane.
 * Uses classic pinhole perspective projection:
 *   scale = focalLength / (focalLength + relZ)
 * Positive Z pushes layers further into the background (smaller + slower parallax);
 * Negative Z pulls layers closer to the foreground camera (larger + faster parallax).
 */
export function projectWorldPoint3D(
  worldPt: Point3D,
  camera: Transform2D,
  sceneW: number,
  sceneH: number,
  focalLength = 900
): { x: number; y: number; scale: number; depth: number; visible: boolean } {
  const cx = sceneW * 0.5;
  const cy = sceneH * 0.5;

  // Move into camera-centered space
  let rx = worldPt.x - (cx + camera.x);
  let ry = worldPt.y - (cy + camera.y);
  let rz = worldPt.z - (camera.z || 0);

  // Inverse camera 3D rotation (Yaw -> Pitch -> Roll)
  if (Math.abs(camera.rotateY || 0) > 0.01) {
    const rad = (-(camera.rotateY || 0) * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const nx = rx * c + rz * s;
    const nz = -rx * s + rz * c;
    rx = nx;
    rz = nz;
  }
  if (Math.abs(camera.rotateX || 0) > 0.01) {
    const rad = (-(camera.rotateX || 0) * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const ny = ry * c - rz * s;
    const nz = ry * s + rz * c;
    ry = ny;
    rz = nz;
  }
  if (Math.abs(camera.rotation || 0) > 0.01) {
    const rad = (-(camera.rotation || 0) * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const nx = rx * c - ry * s;
    const ny = rx * s + ry * c;
    rx = nx;
    ry = ny;
  }

  const camZoom = Math.max(0.1, (camera.scaleX + camera.scaleY) * 0.5);
  const f = Math.max(250, focalLength) / camZoom;
  const denom = f + rz;
  if (denom < 40) {
    return { x: cx + rx, y: cy + ry, scale: 1, depth: rz, visible: false };
  }

  const perspScale = f / denom;
  return {
    x: cx + rx * perspScale,
    y: cy + ry * perspScale,
    scale: perspScale,
    depth: rz,
    visible: true,
  };
}

/**
 * Projects an array of 2D local stroke points through a layer's 3D world matrix & Camera projection.
 */
export function projectStrokePoints3D(
  points: StrokePoint[],
  worldMat: Mat4,
  camera: Transform2D,
  sceneW: number,
  sceneH: number,
  focalLength = 900
): { points: StrokePoint[]; avgScale: number; avgDepth: number } {
  let scaleSum = 0;
  let depthSum = 0;
  const projected: StrokePoint[] = points.map((pt) => {
    const w3 = applyMat4ToPoint3D(worldMat, { x: pt.x, y: pt.y, z: 0 });
    const p2 = projectWorldPoint3D(w3, camera, sceneW, sceneH, focalLength);
    scaleSum += p2.scale;
    depthSum += p2.depth;

    let inHandle: Point2D | undefined;
    let outHandle: Point2D | undefined;
    if (pt.inHandle) {
      const hw = applyMat4ToPoint3D(worldMat, { x: pt.inHandle.x, y: pt.inHandle.y, z: 0 });
      const hp = projectWorldPoint3D(hw, camera, sceneW, sceneH, focalLength);
      inHandle = { x: hp.x, y: hp.y };
    }
    if (pt.outHandle) {
      const hw = applyMat4ToPoint3D(worldMat, { x: pt.outHandle.x, y: pt.outHandle.y, z: 0 });
      const hp = projectWorldPoint3D(hw, camera, sceneW, sceneH, focalLength);
      outHandle = { x: hp.x, y: hp.y };
    }

    return {
      ...pt,
      x: p2.x,
      y: p2.y,
      inHandle,
      outHandle,
    };
  });

  const count = Math.max(1, points.length);
  return {
    points: projected,
    avgScale: scaleSum / count,
    avgDepth: depthSum / count,
  };
}
