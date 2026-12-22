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
      return 4;
    case 'medium':
      return 9;
    case 'large':
      return 16;
    default:
      return 0;
  }
}

function dilateBinaryMask(barrier: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return barrier;
  const total = w * h;
  // Fast 2-pass separable horizontal + vertical box dilation (O(W*H*R) instead of O(W*H*R^2))
  const horiz = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (barrier[row + x] === 1) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(w - 1, x + radius);
        for (let nx = x0; nx <= x1; nx++) horiz[row + nx] = 1;
      }
    }
  }
  const dilated = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (horiz[row + x] === 1) {
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(h - 1, y + radius);
        for (let ny = y0; ny <= y1; ny++) dilated[ny * w + x] = 1;
      }
    }
  }
  return dilated;
}

/**
 * Pure headless flood-fill + progressive auto-close-gap solver on a binary barrier mask.
 * Automatically escalates gap-closing radius when a hand-drawn shape has a small unclosed gap,
 * enabling reliable ONE-TAP fill without spurious "region is open" failures!
 */
export function floodFillBinaryMaskWithGapClose(
  barrier: Uint8Array,
  w: number,
  h: number,
  startX: number,
  startY: number,
  initialGapRadius: number
): { filled: Uint8Array; usedGapRadius: number; filledCount: number } | null {
  if (startX < 0 || startX >= w || startY < 0 || startY >= h) return null;
  const total = w * h;

  // Build escalating radii: try user's setting first, then progressively seal wider hand-drawn gaps
  const candidateRadii: number[] = [Math.max(0, initialGapRadius)];
  for (const r of [4, 8, 13, 19]) {
    if (r > candidateRadii[candidateRadii.length - 1]) {
      candidateRadii.push(r);
    }
  }

  for (const gapRadius of candidateRadii) {
    const effectiveBarrier = dilateBinaryMask(barrier, w, h, gapRadius);
    if (effectiveBarrier[startY * w + startX] === 1) {
      // If user tapped close to a line and heavy dilation swallowed start point, stop escalating
      if (gapRadius === candidateRadii[0]) return null;
      continue;
    }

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

    // Valid enclosed fill found!
    if (filledCount >= 8 && !(touchesEdge && filledCount > total * 0.55)) {
      return { filled, usedGapRadius: gapRadius, filledCount };
    }
  }

  return null;
}

/**
 * Draws invisible auto-gap-bridging lines between nearby open stroke endpoints
 * (e.g. when the user draws an oval/head by hand and leaves a 15-40px gap between start and end).
 */
function bridgeNearbyStrokeEndpoints(ctx: CanvasRenderingContext2D, strokes: VectorStroke[], maxGapPx = 42) {
  const endpoints: Point2D[] = [];
  for (const s of strokes) {
    if (s.kind === 'fill' || s.kind === 'text' || s.points.length < 2) continue;
    const first = s.points[0];
    const last = s.points[s.points.length - 1];
    // Self-closing near-loop stroke (very common in freehand drawing!)
    const selfDist = Math.hypot(last.x - first.x, last.y - first.y);
    if (selfDist > 1 && selfDist <= maxGapPx * 1.45 && s.points.length >= 6) {
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    endpoints.push(first, last);
  }

  // Bridge endpoints between adjacent strokes that nearly meet
  for (let i = 0; i < endpoints.length; i++) {
    for (let j = i + 1; j < endpoints.length; j++) {
      const d = Math.hypot(endpoints[i].x - endpoints[j].x, endpoints[i].y - endpoints[j].y);
      if (d > 1 && d <= maxGapPx) {
        ctx.beginPath();
        ctx.moveTo(endpoints[i].x, endpoints[i].y);
        ctx.lineTo(endpoints[j].x, endpoints[j].y);
        ctx.stroke();
      }
    }
  }
}

/**
 * Real Harmony One-Tap Paint Bucket algorithm with Auto-Close Gap:
 * 1. Rasterizes boundary strokes from all drawing sub-layers + gap closers + auto-bridged near-gaps.
 * 2. Applies progressive morphological gap closing so 1 tap fills cleanly even on hand-drawn loops.
 * 3. Expands tucked fill cleanly beneath ink boundaries without bleeding past outlines.
 * 4. Traces outer contour via Moore-Neighbor tracing and simplifies into a crisp VectorStroke fill.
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

  // Collect boundary strokes across Line Art, active sublayer, and any other visible outlines/gap closers
  const seenIds = new Set<string>();
  const barrierStrokes: VectorStroke[] = [];
  const pushStrokes = (list: VectorStroke[]) => {
    for (const s of list) {
      if (!seenIds.has(s.id)) {
        seenIds.add(s.id);
        barrierStrokes.push(s);
      }
    }
  };

  if (includeLineArt) pushStrokes(drawing.art.line);
  pushStrokes(drawing.art[activeSubLayer]);
  // Also include outlines/gap closers from overlay/colour/underlay so 1-tap works regardless of which sublayer user drew on
  for (const sub of ['overlay', 'line', 'colour', 'underlay'] as const) {
    for (const s of drawing.art[sub]) {
      if (s.kind !== 'fill' && s.kind !== 'text' && !seenIds.has(s.id)) {
        seenIds.add(s.id);
        barrierStrokes.push(s);
      }
    }
  }

  for (const stroke of barrierStrokes) {
    if (stroke.kind === 'fill' || stroke.kind === 'text') continue;
    if (stroke.kind === 'gapCloser') {
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(4, stroke.size);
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

  // Auto-bridge small hand-drawn gaps when Close Gap is enabled
  if (closeGapLevel !== 'none') {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const maxBridge = closeGapLevel === 'large' ? 56 : closeGapLevel === 'medium' ? 40 : 24;
    bridgeNearbyStrokeEndpoints(ctx, barrierStrokes, maxBridge);
  }
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const total = w * h;
  const barrier = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    barrier[i] = imgData[i * 4 + 3] > 28 ? 1 : 0;
  }

  const initialGapRadius = Math.round(closeGapRadiusPx(closeGapLevel) * scale);
  const res = floodFillBinaryMaskWithGapClose(barrier, w, h, startX, startY, initialGapRadius);
  if (!res) return null;

  // Expand filled region slightly back so fill tucks cleanly beneath ink line without spilling outside
  const expandR = Math.max(1, Math.min(res.usedGapRadius + 1, 6));
  const tucked = dilateBinaryMask(res.filled, w, h, expandR);

  const contour = traceOuterContour(tucked, w, h);
  if (contour.length < 3) return null;

  const stagePts: StrokePoint[] = contour.map((p) => ({
    x: p.x / scale,
    y: p.y / scale,
    pressure: 1,
  }));

  const simplified = simplifyStrokePoints(stagePts, 1.8);
  const smoothed = smoothStrokePoints(simplified, 1, true);

  const resolvedFillHex = paletteMap.get(fillColorId)?.color;

  return {
    id: `fill_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'fill',
    colorId: fillColorId,
    customColor: resolvedFillHex,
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
export function traceOuterContour(mask: Uint8Array, w: number, h: number): Point2D[] {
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
  let dir = 0;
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
