import { renderVectorStroke } from './brushEngine';
import { simplifyStrokePoints, smoothStrokePoints } from './math';
import {
  CloseGapLevel,
  ColourPot,
  DrawingCell,
  Point2D,
  StrokePoint,
  VectorStroke,
} from './types';

function closeGapRadiusPx(level: CloseGapLevel): number {
  switch (level) {
    case 'small':
      return 3;
    case 'medium':
      return 7;
    case 'large':
      return 13;
    default:
      return 0;
  }
}

/**
 * Real Harmony Paint Bucket algorithm:
 * 1. Rasterizes boundary strokes (Line Art + active sub-layer strokes + invisible Gap Closers)
 *    onto an offscreen binary barrier buffer.
 * 2. Applies morphological dilation (Auto-Close Gap) if CloseGapLevel != 'none'.
 * 3. Performs fast scanline flood fill from click point (sx, sy).
 * 4. Extracts the outer contour of the filled region via Moore-Neighbor boundary tracing.
 * 5. Simplifies and smooths the contour into a clean, resolution-independent VectorStroke fill!
 */
export function computeVectorPaintFill(params: {
  sceneWidth: number;
  sceneHeight: number;
  clickPoint: Point2D;
  drawing: DrawingCell;
  paletteMap: Map<string, ColourPot>;
  fillColorId: string;
  closeGapLevel: CloseGapLevel;
  includeLineArt: boolean;
  activeSubLayer: 'overlay' | 'line' | 'colour' | 'underlay';
}): VectorStroke | null {
  const {
    sceneWidth,
    sceneHeight,
    clickPoint,
    drawing,
    paletteMap,
    fillColorId,
    closeGapLevel,
    includeLineArt,
    activeSubLayer,
  } = params;

  // Use 0.5x scale mask for crisp speed on Android browsers while maintaining high accuracy
  const scale = sceneWidth > 900 ? 0.5 : 0.75;
  const w = Math.max(64, Math.round(sceneWidth * scale));
  const h = Math.max(64, Math.round(sceneHeight * scale));

  const startX = Math.floor(clickPoint.x * scale);
  const startY = Math.floor(clickPoint.y * scale);
  if (startX < 0 || startX >= w || startY < 0 || startY >= h) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.scale(scale, scale);

  const barrierStrokes: VectorStroke[] = [];
  if (includeLineArt) {
    barrierStrokes.push(...drawing.art.line);
  }
  if (activeSubLayer !== 'line') {
    barrierStrokes.push(...drawing.art[activeSubLayer]);
  }
  // Always include gap-closer strokes from all layers
  for (const sub of ['overlay', 'line', 'colour', 'underlay'] as const) {
    for (const s of drawing.art[sub]) {
      if (s.kind === 'gapCloser') barrierStrokes.push(s);
    }
  }

  // Render barrier strokes opaque black
  for (const stroke of barrierStrokes) {
    if (stroke.kind === 'fill' || stroke.kind === 'text') continue;
    if (stroke.kind === 'gapCloser') {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(3, stroke.size);
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (stroke.points.length > 0) {
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        ctx.stroke();
      }
      continue;
    }
    renderVectorStroke(ctx, stroke, paletteMap, {
      tintOverride: '#000000',
      opacityMultiplier: 1,
    });
  }
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const total = w * h;
  const barrier = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    barrier[i] = imgData[i * 4 + 3] > 35 ? 1 : 0;
  }

  // Morphological dilation to close small/medium/large line gaps (Harmony Auto-Close Gap)
  const gapRadius = Math.round(closeGapRadiusPx(closeGapLevel) * scale);
  let effectiveBarrier = barrier;
  if (gapRadius > 0) {
    const dilated = new Uint8Array(total);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (barrier[y * w + x] === 1) {
          const y0 = Math.max(0, y - gapRadius);
          const y1 = Math.min(h - 1, y + gapRadius);
          const x0 = Math.max(0, x - gapRadius);
          const x1 = Math.min(w - 1, x + gapRadius);
          for (let ny = y0; ny <= y1; ny++) {
            const rowOff = ny * w;
            for (let nx = x0; nx <= x1; nx++) {
              dilated[rowOff + nx] = 1;
            }
          }
        }
      }
    }
    effectiveBarrier = dilated;
  }

  if (effectiveBarrier[startY * w + startX] === 1) {
    // Clicked directly on a line barrier
    return null;
  }

  // Fast scanline flood fill
  const filled = new Uint8Array(total);
  const stack: number[] = [startX, startY];
  let filledCount = 0;
  let touchesEdge = false;

  while (stack.length > 0) {
    const cy = stack.pop()!;
    let cx = stack.pop()!;

    while (cx >= 0 && !effectiveBarrier[cy * w + cx] && !filled[cy * w + cx]) {
      cx--;
    }
    cx++;

    let spanAbove = false;
    let spanBelow = false;

    while (cx < w && !effectiveBarrier[cy * w + cx] && !filled[cy * w + cx]) {
      filled[cy * w + cx] = 1;
      filledCount++;
      if (cx === 0 || cx === w - 1 || cy === 0 || cy === h - 1) touchesEdge = true;

      if (cy > 0) {
        const upOpen = !effectiveBarrier[(cy - 1) * w + cx] && !filled[(cy - 1) * w + cx];
        if (!spanAbove && upOpen) {
          stack.push(cx, cy - 1);
          spanAbove = true;
        } else if (spanAbove && !upOpen) {
          spanAbove = false;
        }
      }
      if (cy < h - 1) {
        const downOpen = !effectiveBarrier[(cy + 1) * w + cx] && !filled[(cy + 1) * w + cx];
        if (!spanBelow && downOpen) {
          stack.push(cx, cy + 1);
          spanBelow = true;
        } else if (spanBelow && !downOpen) {
          spanBelow = false;
        }
      }
      cx++;
    }
  }

  // Reject unclosed infinite canvas leaks (like Harmony refuses to flood unclosed regions)
  if (filledCount < 10 || (touchesEdge && filledCount > total * 0.72)) {
    return null;
  }

  // Expand filled region slightly back by (gapRadius + 1) so fill tucks cleanly underneath Line Art
  const expandR = Math.max(1, gapRadius + 1);
  const tucked = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled[y * w + x] === 1) {
        const y0 = Math.max(0, y - expandR);
        const y1 = Math.min(h - 1, y + expandR);
        const x0 = Math.max(0, x - expandR);
        const x1 = Math.min(w - 1, x + expandR);
        for (let ny = y0; ny <= y1; ny++) {
          const rowOff = ny * w;
          for (let nx = x0; nx <= x1; nx++) {
            tucked[rowOff + nx] = 1;
          }
        }
      }
    }
  }

  // Moore-Neighbor contour extraction
  const contour = traceOuterContour(tucked, w, h);
  if (contour.length < 3) return null;

  // Map back to full stage coordinates & simplify/smooth into clean vector fill
  const stagePts: StrokePoint[] = contour.map((p) => ({
    x: p.x / scale,
    y: p.y / scale,
    pressure: 1,
  }));

  const simplified = simplifyStrokePoints(stagePts, 2.0);
  const smoothed = smoothStrokePoints(simplified, 1, true);

  return {
    id: `fill_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'fill',
    colorId: fillColorId,
    points: smoothed,
    closed: true,
    size: 1,
    minSizeRatio: 1,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
}

/**
 * Moore-Neighbor outer boundary tracer on a binary 2D mask.
 */
function traceOuterContour(mask: Uint8Array, w: number, h: number): Point2D[] {
  let startX = -1;
  let startY = -1;

  outer: for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x] === 1) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }

  if (startX === -1) return [];

  // Clockwise 8-neighbor offsets starting from West
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];

  const boundary: Point2D[] = [{ x: startX, y: startY }];
  let cx = startX;
  let cy = startY;
  let dir = 0; // entered from west
  const maxSteps = w * h * 2;

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    for (let i = 0; i < 8; i++) {
      const idx = (dir + i) % 8;
      const nx = cx + dirs[idx][0];
      const ny = cy + dirs[idx][1];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny * w + nx] === 1) {
        cx = nx;
        cy = ny;
        boundary.push({ x: cx, y: cy });
        // Backtrack direction for next Moore step
        dir = (idx + 5) % 8;
        found = true;
        break;
      }
    }
    if (!found || (cx === startX && cy === startY && step > 2)) {
      break;
    }
  }

  return boundary;
}
