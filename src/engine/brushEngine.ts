import { buildVariableWidthOutline, sampleCubicBezier } from './math';
import { getOrBuildStrokePath2D, getStrokeBoundsFast } from './perfEngine';
import { BrushTextureId, ColourPot, Point2D, StrokePoint, VectorStroke } from './types';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function resolvePotStyle(
  ctx: CanvasRenderingContext2D,
  pot: ColourPot | undefined,
  bounds?: { minX: number; minY: number; maxX: number; maxY: number },
  tintOverride?: string
): string | CanvasGradient {
  if (tintOverride) return tintOverride;
  if (!pot) return '#18181B';

  const { r, g, b } = hexToRgb(pot.color);
  const alpha = Math.max(0, Math.min(1, pot.alpha));
  const rgbaStart = `rgba(${r}, ${g}, ${b}, ${alpha})`;

  if (pot.type === 'solid' || !bounds) {
    return rgbaStart;
  }

  const endHex = pot.gradientEndColor || '#ffffff';
  const endRgb = hexToRgb(endHex);
  const rgbaEnd = `rgba(${endRgb.r}, ${endRgb.g}, ${endRgb.b}, ${alpha})`;
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  const radius = Math.max(10, Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.5);

  if (pot.type === 'radialGradient') {
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.05, cx, cy, radius);
    grad.addColorStop(0, rgbaStart);
    grad.addColorStop(1, rgbaEnd);
    return grad;
  }

  const angleRad = ((pot.gradientAngle ?? 45) * Math.PI) / 180;
  const dx = Math.cos(angleRad) * radius;
  const dy = Math.sin(angleRad) * radius;
  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  grad.addColorStop(0, rgbaStart);
  grad.addColorStop(1, rgbaEnd);
  return grad;
}

/**
 * Deterministic pseudo-random hash for organic brush grain without flickering across frames!
 */
function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Expands a stroke's Bezier handles into a smooth polyline if handles are defined.
 */
export function expandStrokePoints(points: StrokePoint[]): StrokePoint[] {
  if (points.length < 2) return points;
  const hasHandles = points.some((p) => p.inHandle || p.outHandle);
  if (!hasHandles) return points;

  const expanded: StrokePoint[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const c0 = p0.outHandle ?? p0;
    const c1 = p1.inHandle ?? p1;
    const sampled = sampleCubicBezier(p0, c0, c1, p1, 10);
    for (let s = 0; s < sampled.length; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / (sampled.length - 1);
      expanded.push({
        x: sampled[s].x,
        y: sampled[s].y,
        pressure: p0.pressure + (p1.pressure - p0.pressure) * t,
      });
    }
  }
  return expanded;
}

/**
 * Renders textured brush stamps (Pencil Grain, Charcoal, Dry Bristle, Watercolor, Airbrush)
 * along a stroke's interpolated spine with deterministic organic texture.
 */
function renderTexturedBrushDabs(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  stroke: VectorStroke,
  baseHex: string,
  baseAlpha: number
) {
  const { r, g, b } = hexToRgb(baseHex);
  const texture = stroke.texture;
  const strokeSeed = stroke.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  const spacing =
    texture === 'airbrush'
      ? Math.max(2, stroke.size * 0.22)
      : texture === 'watercolor'
        ? Math.max(2.5, stroke.size * 0.2)
        : Math.max(1.2, stroke.size * 0.16);

  let carry = 0;
  let dabIndex = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.001) continue;

    const angle = Math.atan2(dy, dx);
    let stepDist = carry;
    while (stepDist <= dist) {
      const t = stepDist / dist;
      const x = p0.x + dx * t;
      const y = p0.y + dy * t;
      const pressure = p0.pressure + (p1.pressure - p0.pressure) * t;
      const radius = Math.max(
        0.6,
        stroke.size * 0.5 * (stroke.minSizeRatio + (1 - stroke.minSizeRatio) * pressure)
      );

      dabIndex++;
      const seedBase = strokeSeed * 31 + dabIndex * 17;

      if (texture === 'airbrush' || texture === 'softRound') {
        const coreOpacity = texture === 'softRound' ? 0.48 : 0.28;
        const midOpacity = texture === 'softRound' ? 0.22 : 0.1;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, `rgba(${r},${g},${b},${(baseAlpha * coreOpacity * pressure).toFixed(3)})`);
        grad.addColorStop(0.55, `rgba(${r},${g},${b},${(baseAlpha * midOpacity * pressure).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (texture === 'oilImpasto') {
        // Thick directional oil paint impasto with subtle ridge highlight
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.fillStyle = `rgba(${r},${g},${b},${(baseAlpha * 0.82).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 1.05, radius * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(${Math.min(255, r + 32)},${Math.min(255, g + 32)},${Math.min(255, b + 32)},${(baseAlpha * 0.35).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, radius * 0.18);
        ctx.beginPath();
        ctx.moveTo(-radius * 0.6, -radius * 0.22);
        ctx.lineTo(radius * 0.6, -radius * 0.22);
        ctx.stroke();
        ctx.restore();
      } else if (texture === 'stippleSpray') {
        const dots = 12;
        const spread = radius * (1.2 + (stroke.scatter ?? 0.6));
        for (let k = 0; k < dots; k++) {
          const rDist = Math.sqrt(seededRandom(seedBase + k * 7)) * spread;
          const rAng = seededRandom(seedBase + k * 13) * Math.PI * 2;
          const sx = x + Math.cos(rAng) * rDist;
          const sy = y + Math.sin(rAng) * rDist;
          const dSize = Math.max(0.8, radius * (0.09 + seededRandom(seedBase + k * 17) * 0.14));
          ctx.fillStyle = `rgba(${r},${g},${b},${(baseAlpha * (0.4 + seededRandom(seedBase + k * 29) * 0.55)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, dSize, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (texture === 'watercolor') {
        const wobble = (seededRandom(seedBase) - 0.5) * radius * 0.35;
        const grad = ctx.createRadialGradient(x + wobble, y - wobble, radius * 0.2, x, y, radius * 1.15);
        grad.addColorStop(0, `rgba(${r},${g},${b},${(baseAlpha * 0.16).toFixed(3)})`);
        grad.addColorStop(0.75, `rgba(${r},${g},${b},${(baseAlpha * 0.26).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius * 1.15, 0, Math.PI * 2);
        ctx.fill();
      } else if (texture === 'dryBristle') {
        const bristles = 6;
        ctx.fillStyle = `rgba(${r},${g},${b},${(baseAlpha * 0.58).toFixed(3)})`;
        for (let k = 0; k < bristles; k++) {
          const offsetFrac = (k / (bristles - 1) - 0.5) * 1.7;
          const jitter = (seededRandom(seedBase + k * 7) - 0.5) * 0.35;
          const skip = seededRandom(seedBase + k * 13) < 0.22;
          if (skip) continue;
          const perpX = -Math.sin(angle) * radius * (offsetFrac + jitter);
          const perpY = Math.cos(angle) * radius * (offsetFrac + jitter);
          const br = Math.max(0.7, radius * 0.22);
          ctx.beginPath();
          ctx.arc(x + perpX, y + perpY, br, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (texture === 'charcoal') {
        const specks = 9;
        for (let k = 0; k < specks; k++) {
          const rDist = Math.sqrt(seededRandom(seedBase + k * 5)) * radius;
          const rAng = seededRandom(seedBase + k * 11) * Math.PI * 2;
          const sx = x + Math.cos(rAng) * rDist;
          const sy = y + Math.sin(rAng) * rDist;
          const sSize = Math.max(0.8, radius * (0.14 + seededRandom(seedBase + k * 19) * 0.22));
          const sAlpha = baseAlpha * (0.28 + seededRandom(seedBase + k * 23) * 0.48);
          ctx.fillStyle = `rgba(${r},${g},${b},${sAlpha.toFixed(3)})`;
          ctx.fillRect(sx - sSize * 0.5, sy - sSize * 0.5, sSize, sSize);
        }
      } else {
        // pencilGrain
        const grains = 5;
        for (let k = 0; k < grains; k++) {
          const rDist = seededRandom(seedBase + k * 3) * radius * 0.85;
          const rAng = seededRandom(seedBase + k * 9) * Math.PI * 2;
          const sx = x + Math.cos(rAng) * rDist;
          const sy = y + Math.sin(rAng) * rDist;
          const gSize = Math.max(0.8, radius * 0.45);
          ctx.fillStyle = `rgba(${r},${g},${b},${(baseAlpha * 0.42).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, gSize, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      stepDist += spacing;
    }
    carry = stepDist - dist;
  }
}

/**
 * Renders any VectorStroke (Brush, Pencil, Fill, Shape, Text, GapCloser) onto a CanvasRenderingContext2D.
 */
export function renderVectorStroke(
  ctx: CanvasRenderingContext2D,
  stroke: VectorStroke,
  paletteMap: Map<string, ColourPot>,
  options?: {
    overridePoints?: StrokePoint[];
    tintOverride?: string;
    opacityMultiplier?: number;
    showInvisibleStrokes?: boolean;
  }
) {
  const rawPoints = options?.overridePoints ?? stroke.points;
  if (!rawPoints || rawPoints.length === 0) return;

  const pot = paletteMap.get(stroke.colorId);
  const alphaMult = (options?.opacityMultiplier ?? 1) * stroke.opacity;

  // Gap closers only render when Harmony 'Show Strokes (K)' is enabled
  if (stroke.kind === 'gapCloser') {
    if (!options?.showInvisibleStrokes) return;
    ctx.save();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(rawPoints[0].x, rawPoints[0].y);
    for (let i = 1; i < rawPoints.length; i++) ctx.lineTo(rawPoints[i].x, rawPoints[i].y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.globalAlpha *= alphaMult;

  const isOverridden = Boolean(options?.overridePoints);
  const bounds = isOverridden
    ? (() => {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of rawPoints) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : undefined;
      })()
    : getStrokeBoundsFast(stroke);

  if (stroke.kind === 'text') {
    const anchor = rawPoints[0];
    if (Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
      ctx.fillStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
      ctx.font = `${stroke.fontWeight ?? 600} ${stroke.size}px "${stroke.fontFamily ?? 'Plus Jakarta Sans'}", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(stroke.text || 'ToonSe', anchor.x, anchor.y);
    }
    ctx.restore();
    return;
  }

  if (stroke.kind === 'fill') {
    if (!isOverridden && rawPoints.length >= 3) {
      const cached = getOrBuildStrokePath2D(stroke, (st) => {
        const exp = expandStrokePoints(st.points);
        if (exp.length < 3) return { path: null, mode: 'none' };
        const p2d = new Path2D();
        p2d.moveTo(exp[0].x, exp[0].y);
        for (let i = 1; i < exp.length; i++) p2d.lineTo(exp[i].x, exp[i].y);
        p2d.closePath();
        return { path: p2d, mode: 'fill' };
      });
      if (cached.path) {
        ctx.fillStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
        ctx.fill(cached.path);
        ctx.restore();
        return;
      }
    }
    const pts = expandStrokePoints(rawPoints);
    if (pts.length >= 3) {
      ctx.fillStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (stroke.kind === 'shape') {
    if (!isOverridden && rawPoints.length >= 2) {
      const cached = getOrBuildStrokePath2D(stroke, (st) => {
        const exp = expandStrokePoints(st.points);
        if (exp.length < 2) return { path: null, mode: 'none' };
        const p2d = new Path2D();
        p2d.moveTo(exp[0].x, exp[0].y);
        for (let i = 1; i < exp.length; i++) p2d.lineTo(exp[i].x, exp[i].y);
        if (st.closed) p2d.closePath();
        return { path: p2d, mode: 'stroke' };
      });
      if (cached.path) {
        if (stroke.fillColorId && stroke.closed && rawPoints.length >= 3) {
          const fillPot = paletteMap.get(stroke.fillColorId);
          ctx.fillStyle = resolvePotStyle(ctx, fillPot, bounds, options?.tintOverride);
          ctx.fill(cached.path);
        }
        ctx.strokeStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
        ctx.lineWidth = stroke.size;
        ctx.lineCap = stroke.lineCap ?? 'round';
        ctx.lineJoin = stroke.lineJoin ?? 'round';
        ctx.stroke(cached.path);
        ctx.restore();
        return;
      }
    }
    const pts = expandStrokePoints(rawPoints);
    if (stroke.fillColorId && stroke.closed && pts.length >= 3) {
      const fillPot = paletteMap.get(stroke.fillColorId);
      ctx.fillStyle = resolvePotStyle(ctx, fillPot, bounds, options?.tintOverride);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
    ctx.lineWidth = stroke.size;
    ctx.lineCap = stroke.lineCap ?? 'round';
    ctx.lineJoin = stroke.lineJoin ?? 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (stroke.closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pts = expandStrokePoints(rawPoints);

  if (stroke.kind === 'pencil') {
    // Authentic Harmony Centerline Pencil: variable thickness segments along the editable spine
    const style = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
    ctx.strokeStyle = style;
    ctx.fillStyle = style;
    ctx.lineCap = stroke.lineCap ?? 'round';
    ctx.lineJoin = stroke.lineJoin ?? 'round';

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, Math.max(0.5, stroke.size * 0.5), 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const avgP = (p0.pressure + p1.pressure) * 0.5;
        ctx.lineWidth = Math.max(
          0.6,
          stroke.size * (stroke.minSizeRatio + (1 - stroke.minSizeRatio) * avgP)
        );
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  // Vector Brush (Solid Ink / G-Pen / Calligraphy / Technical Pen / Textured Brushes)
  const isTextured: boolean =
    stroke.texture === 'pencilGrain' ||
    stroke.texture === 'charcoal' ||
    stroke.texture === 'dryBristle' ||
    stroke.texture === 'watercolor' ||
    stroke.texture === 'airbrush' ||
    stroke.texture === 'oilImpasto' ||
    stroke.texture === 'stippleSpray' ||
    stroke.texture === 'softRound';

  if (isTextured) {
    const baseHex = options?.tintOverride ?? pot?.color ?? '#18181B';
    const baseAlpha = pot?.alpha ?? 1;
    renderTexturedBrushDabs(ctx, pts, stroke, baseHex, baseAlpha);
  } else if (!isOverridden) {
    const cached = getOrBuildStrokePath2D(stroke, (st) => {
      const exp = expandStrokePoints(st.points);
      const outline: Point2D[] = buildVariableWidthOutline(
        exp,
        st.size,
        st.minSizeRatio,
        st.texture === 'calligraphy' ? (st.calligraphyAngle ?? 35) : undefined
      );
      if (outline.length < 3) return { path: null, mode: 'none' };
      const p2d = new Path2D();
      p2d.moveTo(outline[0].x, outline[0].y);
      for (let i = 1; i < outline.length; i++) p2d.lineTo(outline[i].x, outline[i].y);
      p2d.closePath();
      return { path: p2d, mode: 'fill' };
    });
    if (cached.path) {
      ctx.fillStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
      ctx.fill(cached.path);
    }
  } else {
    const outline: Point2D[] = buildVariableWidthOutline(
      pts,
      stroke.size,
      stroke.minSizeRatio,
      stroke.texture === 'calligraphy' ? (stroke.calligraphyAngle ?? 35) : undefined
    );
    if (outline.length >= 3) {
      ctx.fillStyle = resolvePotStyle(ctx, pot, bounds, options?.tintOverride);
      ctx.beginPath();
      ctx.moveTo(outline[0].x, outline[0].y);
      for (let i = 1; i < outline.length; i++) ctx.lineTo(outline[i].x, outline[i].y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // When Harmony 'Show Strokes' (K) is enabled, draw cyan centerline spine on top
  if (options?.showInvisibleStrokes) {
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Generates a miniature live preview stroke for the Brush Presets picker.
 */
export function renderBrushPreviewCanvas(
  canvas: HTMLCanvasElement,
  texture: BrushTextureId,
  size: number,
  minSizeRatio: number,
  calligraphyAngle: number
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const pts: StrokePoint[] = [];
  const count = 26;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const pressure = Math.sin(t * Math.PI) * 0.85 + 0.15;
    pts.push({
      x: 12 + t * (w - 24),
      y: h * 0.5 + Math.sin(t * Math.PI * 2) * (h * 0.24),
      pressure,
    });
  }

  const fakePot: ColourPot = {
    id: 'preview',
    name: 'Preview',
    type: 'solid',
    color: '#F4F4F5',
    alpha: 1,
  };
  const stroke: VectorStroke = {
    id: `preview_${texture}`,
    kind: 'brush',
    colorId: 'preview',
    points: pts,
    size: Math.min(14, Math.max(4, size * 0.65)),
    minSizeRatio,
    opacity: 1,
    texture,
    hardness: 0.8,
    calligraphyAngle,
  };
  renderVectorStroke(ctx, stroke, new Map([['preview', fakePot]]));
}
