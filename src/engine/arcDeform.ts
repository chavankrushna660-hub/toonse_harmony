import { ArcDeformConfig, Point2D, StrokePoint } from './types';

export const DEFAULT_ARC_DEFORM: ArcDeformConfig = {
  enabled: true,
  bendDeg: 0,
  twistDeg: 0,
  waveAmp: 0,
  waveFreq: 2,
  wavePhase: 0,
  taper: 0,
  bulge: 0,
  axis: 'vertical',
  bounds: { minX: 160, minY: 80, maxX: 800, maxY: 460 },
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function sanitizeArcDeform(cfg: Partial<ArcDeformConfig> | null | undefined): ArcDeformConfig {
  if (!cfg) return { ...DEFAULT_ARC_DEFORM, bounds: { ...DEFAULT_ARC_DEFORM.bounds } };
  const b = cfg.bounds ?? DEFAULT_ARC_DEFORM.bounds;
  return {
    enabled: cfg.enabled !== false,
    bendDeg: clamp(cfg.bendDeg ?? 0, -180, 180),
    twistDeg: clamp(cfg.twistDeg ?? 0, -180, 180),
    waveAmp: clamp(cfg.waveAmp ?? 0, 0, 120),
    waveFreq: clamp(cfg.waveFreq ?? 2, 1, 8),
    wavePhase: clamp(cfg.wavePhase ?? 0, -360, 360),
    taper: clamp(cfg.taper ?? 0, -0.8, 0.8),
    bulge: clamp(cfg.bulge ?? 0, -0.8, 0.8),
    axis: cfg.axis === 'horizontal' ? 'horizontal' : 'vertical',
    bounds: {
      minX: Number.isFinite(b.minX) ? b.minX : 0,
      minY: Number.isFinite(b.minY) ? b.minY : 0,
      maxX: Number.isFinite(b.maxX) && b.maxX > b.minX ? b.maxX : (Number.isFinite(b.minX) ? b.minX + 100 : 100),
      maxY: Number.isFinite(b.maxY) && b.maxY > b.minY ? b.maxY : (Number.isFinite(b.minY) ? b.minY + 100 : 100),
    },
  };
}

export function createArcDeformFromBounds(bounds: {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}): ArcDeformConfig {
  const pad = 16;
  return {
    enabled: true,
    bendDeg: 0,
    twistDeg: 0,
    waveAmp: 0,
    waveFreq: 2,
    wavePhase: 0,
    taper: 0,
    bulge: 0,
    axis: 'vertical',
    bounds: {
      minX: bounds.minX - pad,
      minY: bounds.minY - pad,
      maxX: bounds.maxX + pad,
      maxY: bounds.maxY + pad,
    },
  };
}

export function lerpArcDeform(
  a: ArcDeformConfig,
  b: ArcDeformConfig,
  t: number
): ArcDeformConfig {
  const k = clamp(t, 0, 1);
  const lerp = (x: number, y: number) => x + (y - x) * k;
  return {
    enabled: a.enabled || b.enabled,
    bendDeg: lerp(a.bendDeg, b.bendDeg),
    twistDeg: lerp(a.twistDeg, b.twistDeg),
    waveAmp: lerp(a.waveAmp, b.waveAmp),
    waveFreq: lerp(a.waveFreq, b.waveFreq),
    wavePhase: lerp(a.wavePhase, b.wavePhase),
    taper: lerp(a.taper, b.taper),
    bulge: lerp(a.bulge, b.bulge),
    axis: a.axis,
    bounds: a.bounds,
  };
}

export function hasActiveArcDeform(cfg: ArcDeformConfig | null | undefined): boolean {
  if (!cfg || !cfg.enabled) return false;
  return (
    Math.abs(cfg.bendDeg) > 0.01 ||
    Math.abs(cfg.twistDeg) > 0.01 ||
    Math.abs(cfg.waveAmp) > 0.01 ||
    Math.abs(cfg.taper) > 0.005 ||
    Math.abs(cfg.bulge) > 0.005
  );
}

/**
 * Distinct parametric Arc Bend, Twist, Wave, Taper & Bulge deformer.
 * Works identically on BOTH outline strokes and fill polygons so they never detach.
 *
 * Math order (along chosen spine axis u in [-1..+1], perpendicular offset v):
 *  1. Taper (linearly scales cross-section from base to tip)
 *  2. Bulge (sinusoidal mid-section expansion/pinch)
 *  3. Wave Ripple (sinusoidal lateral oscillation along spine)
 *  4. Twist/Swirl (rotates cross-section point around spine center proportional to radial distance)
 *  5. Arc Bend (maps spine into a true circular arc of sweep angle bendDeg)
 */
export function deformPointWithArcDeform(
  pt: Point2D,
  rawCfg: ArcDeformConfig
): Point2D {
  if (!hasActiveArcDeform(rawCfg)) return pt;
  const cfg = sanitizeArcDeform(rawCfg);
  const { minX, minY, maxX, maxY } = cfg.bounds;
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const spanW = Math.max(12, maxX - minX);
  const spanH = Math.max(12, maxY - minY);

  // Express point in spine coordinates:
  //   s = position along spine centered at 0 (-halfLen .. +halfLen)
  //   t = perpendicular offset from spine
  const isVert = cfg.axis === 'vertical';
  const length = isVert ? spanH : spanW;
  const halfLen = length * 0.5;
  let s = isVert ? pt.y - cy : pt.x - cx;
  let t = isVert ? pt.x - cx : pt.y - cy;

  // Normalized spine parameter: 0 at base (bottom/left), 1 at tip (top/right)
  const u01 = isVert ? clamp((maxY - pt.y) / spanH, -0.5, 1.5) : clamp((pt.x - minX) / spanW, -0.5, 1.5);
  const uCentered = clamp(s / Math.max(1, halfLen), -1.5, 1.5);

  // 1. Taper: 0 keeps width unchanged; +taper narrows tip & widens base; -taper does opposite
  if (Math.abs(cfg.taper) > 0.005) {
    const taperScale = Math.max(0.18, 1 - cfg.taper * (u01 * 2 - 1) * 0.72);
    t *= taperScale;
  }

  // 2. Bulge: smooth cosine bell peaking at spine center
  if (Math.abs(cfg.bulge) > 0.005) {
    const bell = Math.cos(clamp(uCentered, -1, 1) * Math.PI * 0.5);
    const bulgeScale = Math.max(0.25, 1 + cfg.bulge * bell * bell * 0.85);
    t *= bulgeScale;
  }

  // 3. Wave Ripple: sinusoidal lateral displacement traveling along spine
  if (Math.abs(cfg.waveAmp) > 0.01) {
    const phaseRad = (cfg.wavePhase * Math.PI) / 180;
    const wave = Math.sin(u01 * Math.PI * 2 * cfg.waveFreq + phaseRad);
    t += wave * cfg.waveAmp;
  }

  // 4. Twist / Swirl: smooth polar rotation radiating outward from bounds center
  if (Math.abs(cfg.twistDeg) > 0.01) {
    const maxR = Math.max(20, Math.hypot(spanW, spanH) * 0.55);
    const r = Math.hypot(s, t);
    const falloff = Math.max(0, 1 - r / maxR);
    const theta = ((cfg.twistDeg * Math.PI) / 180) * falloff * falloff;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const ns = s * cosT - t * sinT;
    const nt = s * sinT + t * cosT;
    s = ns;
    t = nt;
  }

  // 5. True Circular Arc Bend (exact circular mapping when |bendDeg| > 0.1)
  if (Math.abs(cfg.bendDeg) > 0.1) {
    const bendRad = (cfg.bendDeg * Math.PI) / 180;
    const radius = length / bendRad;
    const angle = s / radius;
    const localR = radius - t;
    s = localR * Math.sin(angle);
    t = radius - localR * Math.cos(angle);
  }

  const outX = isVert ? cx + t : cx + s;
  const outY = isVert ? cy + s : cy + t;

  return {
    x: Number.isFinite(outX) ? outX : pt.x,
    y: Number.isFinite(outY) ? outY : pt.y,
  };
}

export function applyArcDeformToStrokePoints(
  points: StrokePoint[],
  cfg: ArcDeformConfig
): StrokePoint[] {
  if (!hasActiveArcDeform(cfg)) return points;
  return points.map((pt) => {
    const warped = deformPointWithArcDeform(pt, cfg);
    return {
      ...pt,
      x: warped.x,
      y: warped.y,
      inHandle: pt.inHandle ? deformPointWithArcDeform(pt.inHandle, cfg) : undefined,
      outHandle: pt.outHandle ? deformPointWithArcDeform(pt.outHandle, cfg) : undefined,
    };
  });
}
