/**
 * Exact AnimStudio interactive tool math (Direct Stroke Pull / SPD, Liquify, Shape Builder,
 * and exact 3D Ray-Plane Unprojection for editing flat 2D drawings inside 3D Space).
 */

import { applyMat4ToPoint3D, Mat4 } from '../projection3d';
import { Point2D, Point3D, StrokePoint, VectorStroke } from '../types';

export type AnimShapeType = 'rect' | 'circle' | 'triangle' | 'star' | 'polygon' | 'line';

/**
 * Exact shape point builder from AnimStudio CanvasArea.tsx (`buildShapePoints`)
 * extended with 6-sided polygon and straight line presets, returning world coordinates.
 */
export function buildAnimStudioShapePoints(
  shapeType: AnimShapeType,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { center: Point2D; points: StrokePoint[]; closed: boolean } {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const rx = Math.max(8, Math.abs(x1 - x0) * 0.5);
  const ry = Math.max(8, Math.abs(y1 - y0) * 0.5);
  const pts: StrokePoint[] = [];

  if (shapeType === 'line') {
    pts.push({ x: x0, y: y0, pressure: 1 }, { x: x1, y: y1, pressure: 1 });
    return { center: { x: cx, y: cy }, points: pts, closed: false };
  }

  if (shapeType === 'rect') {
    pts.push(
      { x: cx - rx, y: cy - ry, pressure: 1 },
      { x: cx + rx, y: cy - ry, pressure: 1 },
      { x: cx + rx, y: cy + ry, pressure: 1 },
      { x: cx - rx, y: cy + ry, pressure: 1 },
      { x: cx - rx, y: cy - ry, pressure: 1 }
    );
  } else if (shapeType === 'triangle') {
    pts.push(
      { x: cx, y: cy - ry, pressure: 1 },
      { x: cx + rx, y: cy + ry, pressure: 1 },
      { x: cx - rx, y: cy + ry, pressure: 1 },
      { x: cx, y: cy - ry, pressure: 1 }
    );
  } else if (shapeType === 'star') {
    const spikes = 5;
    for (let i = 0; i <= spikes * 2; i++) {
      const rFactor = i % 2 === 0 ? 1 : 0.45;
      const ang = (i * Math.PI) / spikes - Math.PI / 2;
      pts.push({
        x: cx + Math.cos(ang) * rx * rFactor,
        y: cy + Math.sin(ang) * ry * rFactor,
        pressure: 1,
      });
    }
  } else if (shapeType === 'polygon') {
    const sides = 6;
    for (let i = 0; i <= sides; i++) {
      const ang = (i * Math.PI * 2) / sides - Math.PI / 2;
      pts.push({
        x: cx + Math.cos(ang) * rx,
        y: cy + Math.sin(ang) * ry,
        pressure: 1,
      });
    }
  } else {
    // Smooth circle / ellipse
    const segs = 36;
    for (let i = 0; i <= segs; i++) {
      const ang = (i * Math.PI * 2) / segs;
      pts.push({
        x: cx + Math.cos(ang) * rx,
        y: cy + Math.sin(ang) * ry,
        pressure: 1,
      });
    }
  }

  return { center: { x: cx, y: cy }, points: pts, closed: true };
}

/**
 * Exact AnimStudio Direct Stroke Pull (SPD) / Elastic Liquify Push on vector strokes.
 * Works identically in 2D canvas and on flat 2D drawings standing inside 3D Space.
 */
export function applyDirectStrokePullToStrokes(
  strokes: VectorStroke[],
  center: Point2D,
  delta: Point2D,
  radius: number,
  strength: number,
  mode: 'push' | 'bloat' | 'pinch' | 'twirl' | 'smooth' = 'push',
  clampW?: number,
  clampH?: number
): VectorStroke[] {
  const safeRad = Math.max(8, radius);
  const str = Math.max(0.05, Math.min(1.5, strength));
  const clampX = (v: number) => (clampW !== undefined ? Math.max(0, Math.min(clampW, v)) : v);
  const clampY = (v: number) => (clampH !== undefined ? Math.max(0, Math.min(clampH, v)) : v);

  return strokes.map((stroke) => {
    const pts = stroke.points;
    if (pts.length === 0) return stroke;
    let touched = false;
    const nextPts: StrokePoint[] = pts.map((p, idx) => {
      const dx = p.x - center.x;
      const dy = p.y - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= safeRad) return p;
      touched = true;
      const falloff = 1 - dist / safeRad;
      const smoothW = falloff * falloff * (3 - 2 * falloff);

      let nx = p.x;
      let ny = p.y;

      if (mode === 'push') {
        nx = p.x + delta.x * smoothW * str;
        ny = p.y + delta.y * smoothW * str;
      } else if (mode === 'bloat') {
        const len = Math.max(1e-4, dist);
        const amt = smoothW * str * 14;
        nx = p.x + (dx / len) * amt;
        ny = p.y + (dy / len) * amt;
      } else if (mode === 'pinch') {
        const len = Math.max(1e-4, dist);
        const amt = Math.min(dist * 0.8, smoothW * str * 14);
        nx = p.x - (dx / len) * amt;
        ny = p.y - (dy / len) * amt;
      } else if (mode === 'twirl') {
        const ang = smoothW * str * 0.35;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        nx = center.x + dx * c - dy * s;
        ny = center.y + dx * s + dy * c;
      } else if (mode === 'smooth') {
        const prev = pts[Math.max(0, idx - 1)];
        const next = pts[Math.min(pts.length - 1, idx + 1)];
        const avgX = (prev.x + p.x + next.x) / 3;
        const avgY = (prev.y + p.y + next.y) / 3;
        nx = p.x + (avgX - p.x) * smoothW * str;
        ny = p.y + (avgY - p.y) * smoothW * str;
      }

      return { ...p, x: clampX(nx), y: clampY(ny) };
    });

    return touched ? { ...stroke, points: nextPts } : stroke;
  });
}

export interface OrbitCameraParams {
  viewportW: number;
  viewportH: number;
  sceneW: number;
  sceneH: number;
  yawDeg: number;
  pitchDeg: number;
  zoom: number;
  panX?: number;
  panY?: number;
  panZ?: number;
  camDist?: number;
}

/**
 * Forward 3D orbit projection used by Stage3DView (pure function so Stage3DView and
 * ray-plane unprojection share 100% identical math, including hand pan X/Y and depth pan Z).
 */
export function projectPoint3DOrbit(
  p: Point3D,
  cam: OrbitCameraParams
): { x: number; y: number; depth: number; scale: number } {
  const yawRad = (cam.yawDeg * Math.PI) / 180;
  const pitchRad = (cam.pitchDeg * Math.PI) / 180;
  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);

  const cx = cam.viewportW * 0.5 + (cam.panX ?? 0);
  const cyScr = cam.viewportH * 0.52 + (cam.panY ?? 0);
  const panZ = cam.panZ ?? 0;
  const worldScale =
    Math.min(
      cam.viewportW / Math.max(640, cam.sceneW * 1.25),
      cam.viewportH / Math.max(420, cam.sceneH * 1.25)
    ) * cam.zoom;
  const camDist = cam.camDist ?? 1450;

  const lx = p.x - cam.sceneW * 0.5;
  const ly = p.y - cam.sceneH * 0.5;
  const lz = p.z;

  const x1 = lx * cy + lz * sy;
  const z1 = -lx * sy + lz * cy;
  const y2 = ly * cp - z1 * sp;
  const z2 = ly * sp + z1 * cp;

  const zCam = z2 - panZ;
  const persp = camDist / Math.max(80, camDist + zCam);
  return {
    x: cx + x1 * worldScale * persp,
    y: cyScr + y2 * worldScale * persp,
    depth: zCam,
    scale: worldScale * persp,
  };
}

/**
 * Mathematically exact inverse of `projectPoint3DOrbit` intersected with a flat 2D drawing's
 * 3D plane (`mat4`). Given a pointer `(screenX, screenY)` on the 3D Stage canvas, returns the
 * exact 2D local drawing coordinate `(u, v)` on that flat drawing card!
 */
export function unprojectScreenToLayerPlane3D(
  screenX: number,
  screenY: number,
  layerMat4: Mat4,
  cam: OrbitCameraParams
): Point2D | null {
  const yawRad = (cam.yawDeg * Math.PI) / 180;
  const pitchRad = (cam.pitchDeg * Math.PI) / 180;
  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);

  const cx = cam.viewportW * 0.5 + (cam.panX ?? 0);
  const cyScr = cam.viewportH * 0.52 + (cam.panY ?? 0);
  const panZ = cam.panZ ?? 0;
  const worldScale =
    Math.min(
      cam.viewportW / Math.max(640, cam.sceneW * 1.25),
      cam.viewportH / Math.max(420, cam.sceneH * 1.25)
    ) * cam.zoom;
  const camDist = cam.camDist ?? 1450;

  // Inverse of camera rotation R = R_pitch * R_yaw -> R^-1 = R_yaw^T * R_pitch^T
  const camToWorldDir = (x1: number, y2: number, z2: number): Point3D => {
    const ly = y2 * cp + z2 * sp;
    const z1 = -y2 * sp + z2 * cp;
    const lx = x1 * cy - z1 * sy;
    const lz = x1 * sy + z1 * cy;
    return { x: lx, y: ly, z: lz };
  };

  // Ray in camera space: Origin_cam = (0, 0, panZ - camDist), Dir_cam = (dx, dy, camDist)
  const dx = (screenX - cx) / Math.max(1e-6, worldScale);
  const dy = (screenY - cyScr) / Math.max(1e-6, worldScale);

  const oRel = camToWorldDir(0, 0, panZ - camDist);
  const rayOrigin: Point3D = {
    x: oRel.x + cam.sceneW * 0.5,
    y: oRel.y + cam.sceneH * 0.5,
    z: oRel.z,
  };
  const rayDir = camToWorldDir(dx, dy, camDist);

  // Layer plane basis in world space: P(u, v) = O + u*Ux + v*Uy
  const O = applyMat4ToPoint3D(layerMat4, { x: 0, y: 0, z: 0 });
  const P1 = applyMat4ToPoint3D(layerMat4, { x: 1, y: 0, z: 0 });
  const P2 = applyMat4ToPoint3D(layerMat4, { x: 0, y: 1, z: 0 });
  const Ux: Point3D = { x: P1.x - O.x, y: P1.y - O.y, z: P1.z - O.z };
  const Uy: Point3D = { x: P2.x - O.x, y: P2.y - O.y, z: P2.z - O.z };

  // Plane normal N = Ux × Uy
  const N: Point3D = {
    x: Ux.y * Uy.z - Ux.z * Uy.y,
    y: Ux.z * Uy.x - Ux.x * Uy.z,
    z: Ux.x * Uy.y - Ux.y * Uy.x,
  };

  const denom = rayDir.x * N.x + rayDir.y * N.y + rayDir.z * N.z;
  if (Math.abs(denom) < 1e-6) return null;

  const diffO: Point3D = {
    x: O.x - rayOrigin.x,
    y: O.y - rayOrigin.y,
    z: O.z - rayOrigin.z,
  };
  const t = (diffO.x * N.x + diffO.y * N.y + diffO.z * N.z) / denom;
  if (t <= 0) return null;

  const H: Point3D = {
    x: rayOrigin.x + rayDir.x * t,
    y: rayOrigin.y + rayDir.y * t,
    z: rayOrigin.z + rayDir.z * t,
  };

  const rel: Point3D = { x: H.x - O.x, y: H.y - O.y, z: H.z - O.z };
  const a = Ux.x * Ux.x + Ux.y * Ux.y + Ux.z * Ux.z;
  const b = Ux.x * Uy.x + Ux.y * Uy.y + Ux.z * Uy.z;
  const c = Uy.x * Uy.x + Uy.y * Uy.y + Uy.z * Uy.z;
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-9) return null;

  const d0 = rel.x * Ux.x + rel.y * Ux.y + rel.z * Ux.z;
  const d1 = rel.x * Uy.x + rel.y * Uy.y + rel.z * Uy.z;

  return {
    x: (c * d0 - b * d1) / det,
    y: (a * d1 - b * d0) / det,
  };
}
