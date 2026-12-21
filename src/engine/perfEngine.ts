import {
  AnimationScene,
  ArtSubLayerId,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  DrawingCell,
  Keyframe,
  StrokePoint,
  StudioLayer,
  VectorStroke,
} from './types';

export interface Bounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CachedStrokeGeometry {
  bounds: Bounds2D;
  pointCount: number;
  size: number;
  path2D: Path2D | null;
  pathMode: 'fill' | 'stroke' | 'none';
}

// WeakMap automatically releases cached GPU Path2D & AABB data when strokes are deleted or replaced.
const strokeGeometryCache = new WeakMap<VectorStroke, CachedStrokeGeometry>();

// WeakMap cache for sorted keyframes per layer so O(log K) binary search runs without re-sorting every frame.
const sortedKeyframeCache = new WeakMap<Keyframe[], Keyframe[]>();

// WeakMap cache for layer drawing-cell count (O(1) lookup even with 100,000+ drawings).
const drawingCountCache = new WeakMap<Record<string, DrawingCell>, number>();

/**
 * Fast O(P) bounding box computation with WeakMap memoization.
 * Subsequent calls on unchanged strokes are O(1) (~0.0001ms).
 */
export function getStrokeBoundsFast(stroke: VectorStroke): Bounds2D {
  const cached = strokeGeometryCache.get(stroke);
  if (
    cached &&
    cached.pointCount === stroke.points.length &&
    cached.size === stroke.size
  ) {
    return cached.bounds;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pts = stroke.points;
  const pad = Math.max(2, (Number.isFinite(stroke.size) ? stroke.size : 4) * 0.75);

  for (let i = 0; i < pts.length; i++) {
    const x = pts[i].x;
    const y = pts[i].y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (minX === Infinity) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  } else {
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;
  }

  const bounds: Bounds2D = { minX, minY, maxX, maxY };
  strokeGeometryCache.set(stroke, {
    bounds,
    pointCount: pts.length,
    size: stroke.size,
    path2D: cached?.path2D ?? null,
    pathMode: cached?.pathMode ?? 'none',
  });
  return bounds;
}

/**
 * Stores or retrieves a compiled GPU Path2D for an immutable VectorStroke.
 * Gracefully returns null in headless Node environments where Path2D is unavailable.
 */
export function getOrBuildStrokePath2D(
  stroke: VectorStroke,
  builder: (stroke: VectorStroke) => { path: Path2D | null; mode: 'fill' | 'stroke' | 'none' },
): { path: Path2D | null; mode: 'fill' | 'stroke' | 'none' } {
  if (typeof Path2D === 'undefined') {
    return { path: null, mode: 'none' };
  }
  const existing = strokeGeometryCache.get(stroke);
  if (
    existing &&
    existing.pointCount === stroke.points.length &&
    existing.size === stroke.size &&
    existing.pathMode !== 'none'
  ) {
    return { path: existing.path2D, mode: existing.pathMode };
  }

  const bounds = getStrokeBoundsFast(stroke);
  const built = builder(stroke);
  strokeGeometryCache.set(stroke, {
    bounds,
    pointCount: stroke.points.length,
    size: stroke.size,
    path2D: built.path,
    pathMode: built.mode,
  });
  return built;
}

/**
 * Fast AABB intersection check for frustum/viewport culling.
 */
export function isBoundsVisibleInRect(
  bounds: Bounds2D,
  viewMinX: number,
  viewMinY: number,
  viewMaxX: number,
  viewMaxY: number,
): boolean {
  return (
    bounds.maxX >= viewMinX &&
    bounds.minX <= viewMaxX &&
    bounds.maxY >= viewMinY &&
    bounds.minY <= viewMaxY
  );
}

/**
 * Returns sorted keyframes for a layer, cached by array identity so playback never re-sorts.
 */
export function getSortedKeyframesCached(keyframes: Keyframe[]): Keyframe[] {
  const existing = sortedKeyframeCache.get(keyframes);
  if (existing) return existing;
  if (keyframes.length <= 1) {
    sortedKeyframeCache.set(keyframes, keyframes);
    return keyframes;
  }
  let alreadySorted = true;
  for (let i = 1; i < keyframes.length; i++) {
    if (keyframes[i].frame < keyframes[i - 1].frame) {
      alreadySorted = false;
      break;
    }
  }
  const sorted = alreadySorted
    ? keyframes
    : [...keyframes].sort((a, b) => a.frame - b.frame);
  sortedKeyframeCache.set(keyframes, sorted);
  return sorted;
}

/**
 * O(log K) binary search for surrounding keyframes around a given frame.
 */
export function findKeyframeSpan(
  keyframes: Keyframe[],
  frame: number,
): { prev: Keyframe | null; next: Keyframe | null } {
  const sorted = getSortedKeyframesCached(keyframes);
  const len = sorted.length;
  if (len === 0) return { prev: null, next: null };
  if (frame < sorted[0].frame) return { prev: null, next: sorted[0] };
  if (frame >= sorted[len - 1].frame) return { prev: sorted[len - 1], next: null };

  let lo = 0;
  let hi = len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const f = sorted[mid].frame;
    if (f === frame) {
      return {
        prev: sorted[mid],
        next: mid + 1 < len ? sorted[mid + 1] : null,
      };
    }
    if (f < frame) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return {
    prev: lo > 0 ? sorted[lo - 1] : null,
    next: lo < len ? sorted[lo] : null,
  };
}

/**
 * Fast O(1) drawing cell lookup by ID with safe null handling.
 */
export function getDrawingCellFast(
  layer: StudioLayer,
  drawingId: string | null | undefined,
): DrawingCell | null {
  if (!drawingId) return null;
  return layer.drawings[drawingId] ?? null;
}

/**
 * Counts total drawing cells across all layers in O(L) via WeakMap memoization.
 */
export function countSceneDrawings(scene: AnimationScene): number {
  let total = 0;
  for (let i = 0; i < scene.layers.length; i++) {
    const drawings = scene.layers[i].drawings;
    if (!drawings) continue;
    const cached = drawingCountCache.get(drawings);
    if (cached !== undefined) {
      total += cached;
    } else {
      const size = Object.keys(drawings).length;
      drawingCountCache.set(drawings, size);
      total += size;
    }
  }
  return total;
}

/**
 * Counts total strokes in the currently exposed cells at a given frame (2D canvas layers only).
 */
export function countActiveFrameStrokes(scene: AnimationScene, frame: number): number {
  let total = 0;
  for (let i = 0; i < scene.layers.length; i++) {
    const layer = scene.layers[i];
    if (!layer.visible || layer.in3DSpace) continue;
    const id = layer.exposures[frame];
    if (!id) continue;
    const cell = layer.drawings[id];
    if (!cell) continue;
    total +=
      cell.art.line.length +
      cell.art.colour.length +
      cell.art.overlay.length +
      cell.art.underlay.length;
  }
  return total;
}

/**
 * Generates a realistic large-scale AnimationScene with `totalDrawings` drawing cells
 * (e.g., 100,000 drawings across layers) for stress-testing engine speed, memory
 * structural sharing, and O(1) lookup scalability.
 */
export function createStressTestScene(
  baseScene: AnimationScene,
  totalDrawings = 100_000,
  layerCount = 4,
): AnimationScene {
  const drawingsPerLayer = Math.ceil(totalDrawings / layerCount);
  const templateLayer =
    baseScene.layers.find((l) => l.type === 'drawing') ?? baseScene.layers[0];
  const layers: StudioLayer[] = [];

  let created = 0;
  for (let li = 0; li < layerCount; li++) {
    const drawings: Record<string, DrawingCell> = {};
    const exposures: Record<number, string> = {};
    const countForThisLayer = Math.min(drawingsPerLayer, totalDrawings - created);

    for (let di = 0; di < countForThisLayer; di++) {
      const cellId = `d_${li}_${di + 1}`;
      const x0 = 120 + ((di * 37) % Math.max(200, baseScene.width - 240));
      const y0 = 120 + ((di * 53) % Math.max(200, baseScene.height - 240));
      const pts: StrokePoint[] = [
        { x: x0, y: y0, pressure: 0.7 },
        { x: x0 + 48, y: y0 + 24, pressure: 0.8 },
      ];
      const stroke: VectorStroke = {
        id: `s_${li}_${di}`,
        kind: 'brush',
        colorId: 'pot-ink',
        size: 5,
        minSizeRatio: 0.4,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: pts,
      };
      drawings[cellId] = {
        id: cellId,
        name: `${di + 1}`,
        art: {
          overlay: [],
          line: [stroke],
          colour: [],
          underlay: [],
        },
      };
      exposures[di + 1] = cellId;
      created++;
    }

    layers.push({
      ...templateLayer,
      id: `stress-layer-${li + 1}`,
      name: `Stress_Layer_${li + 1}`,
      in3DSpace: false,
      enable3D: false,
      drawings,
      exposures,
      keyframes: [
        {
          frame: 1,
          transform: { ...DEFAULT_TRANSFORM },
          easing: { ...DEFAULT_EASING },
        },
        {
          frame: Math.max(2, countForThisLayer),
          transform: { ...DEFAULT_TRANSFORM, x: 40, rotation: 10 },
          easing: { ...DEFAULT_EASING, type: 'easeInOut' },
        },
      ],
    });
  }

  return {
    ...baseScene,
    totalFrames: drawingsPerLayer,
    layers,
  };
}

/**
 * Helper to collect all sub-drawings cleanly from a cell.
 */
export function getAllCellStrokesFlat(cell: DrawingCell): VectorStroke[] {
  const out: VectorStroke[] = [];
  const subs: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];
  for (let i = 0; i < subs.length; i++) {
    const arr = cell.art[subs[i]];
    for (let j = 0; j < arr.length; j++) {
      out.push(arr[j]);
    }
  }
  return out;
}
