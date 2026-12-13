import {
  applyMatrix,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
  pointInPolygon,
  transformStrokePointsByMatrix,
} from './math';
import {
  AnimationScene,
  ArtSubLayerId,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  Layer3DVfxConfig,
  Point2D,
  StudioLayer,
  VectorStroke,
} from './types';

export const DEFAULT_3D_VFX: Layer3DVfxConfig = {
  enabled: false,
  preset: 'none',
  glowIntensity: 24,
  glowColor: '#38BDF8',
  extrudeDepth: 10,
  lightAngle: -35,
  lightIntensity: 35,
  fogDensity: 0,
  particleCount: 42,
  chromaticAberration: 0,
  shadowDepth: 22,
};

export interface VfxParticle3D {
  x: number;
  y: number;
  z: number;
  size: number;
  alpha: number;
  color: string;
  vx: number;
  vy: number;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Computes deterministic frame-synced 3D VFX particles so 3D Space viewport,
 * Camera view, and exported video frames match identically.
 */
export function computeDeterministic3DParticles(
  vfx: Layer3DVfxConfig,
  frame: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
): VfxParticle3D[] {
  if (!vfx.enabled || vfx.preset === 'none' || vfx.particleCount <= 0) return [];
  const count = Math.max(0, Math.min(120, Math.round(vfx.particleCount)));
  const w = Math.max(80, bounds.maxX - bounds.minX);
  const h = Math.max(80, bounds.maxY - bounds.minY);
  const padX = w * 0.35;
  const padY = h * 0.35;
  const t = (frame - 1) / 24;
  const out: VfxParticle3D[] = [];

  for (let i = 0; i < count; i++) {
    const r1 = seededRand(i * 7 + 1);
    const r2 = seededRand(i * 13 + 3);
    const r3 = seededRand(i * 19 + 5);
    const r4 = seededRand(i * 29 + 11);

    let x = bounds.minX - padX + r1 * (w + padX * 2);
    let y = bounds.minY - padY + r2 * (h + padY * 2);
    let z = (r3 - 0.5) * 260;
    let size = 2 + r4 * 4.5;
    let alpha = 0.45 + r4 * 0.5;
    let color = vfx.glowColor || '#38BDF8';
    let vx = 0;
    let vy = 0;

    if (vfx.preset === 'sparks') {
      const angle = r1 * Math.PI * 2;
      const speed = 45 + r2 * 130;
      const life = (t * (0.7 + r3 * 0.8) + r4) % 1;
      const cx = (bounds.minX + bounds.maxX) * 0.5;
      const cy = (bounds.minY + bounds.maxY) * 0.5;
      x = cx + Math.cos(angle) * speed * life * 1.4;
      y = cy + Math.sin(angle) * speed * life * 1.2 + life * life * 48;
      z = Math.sin(angle * 2 + i) * 110 * life;
      vx = Math.cos(angle) * 14;
      vy = Math.sin(angle) * 14 + life * 16;
      size = 1.8 + (1 - life) * 3.8;
      alpha = (1 - life) * 0.95;
      color = r4 > 0.45 ? '#FBBF24' : '#F97316';
    } else if (vfx.preset === 'snow') {
      const drift = Math.sin(t * 2.2 + i) * 26;
      const fall = ((r2 + t * (0.28 + r3 * 0.35)) % 1);
      x = bounds.minX - padX + r1 * (w + padX * 2) + drift;
      y = bounds.minY - padY + fall * (h + padY * 2);
      size = 2 + r4 * 4;
      alpha = 0.5 + r3 * 0.45;
      color = '#F8FAFC';
    } else if (vfx.preset === 'embers') {
      const rise = ((1 - r2 + t * (0.4 + r3 * 0.5)) % 1);
      x = bounds.minX - padX * 0.5 + r1 * (w + padX) + Math.sin(t * 3.1 + i * 1.7) * 22;
      y = bounds.maxY + padY * 0.4 - rise * (h + padY * 1.4);
      size = 1.8 + (1 - rise) * 4;
      alpha = (1 - rise * 0.85) * 0.95;
      color = r4 > 0.5 ? '#FB7185' : '#F59E0B';
    } else if (vfx.preset === 'rain') {
      const fall = ((r2 + t * (1.5 + r3 * 0.9)) % 1);
      x = bounds.minX - padX + r1 * (w + padX * 2) - fall * 36;
      y = bounds.minY - padY + fall * (h + padY * 2);
      vx = -5;
      vy = 22;
      size = 1.4 + r4 * 1.2;
      alpha = 0.5 + r4 * 0.35;
      color = '#93C5FD';
    } else if (vfx.preset === 'dust') {
      x += Math.sin(t * 0.8 + i) * 18;
      y += Math.cos(t * 0.7 + i * 1.3) * 14;
      size = 1.5 + r4 * 3;
      alpha = 0.25 + 0.35 * Math.abs(Math.sin(t * 1.5 + i));
      color = '#E2E8F0';
    } else if (vfx.preset === 'aura') {
      const orbit = r1 * Math.PI * 2 + t * (1.2 + r3 * 0.8);
      const rx = w * 0.56 + (r2 - 0.5) * 32;
      const ry = h * 0.56 + (r4 - 0.5) * 32;
      x = (bounds.minX + bounds.maxX) * 0.5 + Math.cos(orbit) * rx;
      y = (bounds.minY + bounds.maxY) * 0.5 + Math.sin(orbit) * ry;
      z = Math.sin(orbit) * 90;
      size = 2.4 + r4 * 4.2;
      alpha = 0.55 + 0.35 * Math.cos(orbit);
      color = vfx.glowColor || '#38BDF8';
    }

    out.push({ x, y, z, size, alpha, color, vx, vy });
  }

  return out;
}

const SUB_KEYS: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];

/**
 * Strictly adds ONLY the selected drawing / selected strokes to 3D Space.
 * - If the active drawing layer contains both selected strokes and unselected strokes,
 *   ONLY the selected strokes are extracted into a dedicated 3D drawing layer (`in3DSpace: true`),
 *   leaving the unselected strokes untouched in 2D (`in3DSpace` remains false).
 * - If all strokes on the active layer are selected (or active layer is an image/unified object),
 *   marks ONLY that active layer `in3DSpace: true` and centers its 3D pivot.
 */
export function extractSelectedDrawingFor3DSpace(
  scene: AnimationScene,
  activeLayerId: string,
  currentFrame: number,
  selectedStrokeIds: string[]
): { scene: AnimationScene; targetLayerId: string; extracted: boolean } | null {
  const activeLayer = scene.layers.find((l) => l.id === activeLayerId);
  if (
    !activeLayer ||
    activeLayer.locked ||
    (activeLayer.type !== 'drawing' && activeLayer.type !== 'image')
  ) {
    return null;
  }

  const defaultVfx: Layer3DVfxConfig = activeLayer.vfx3D
    ? { ...activeLayer.vfx3D }
    : { ...DEFAULT_3D_VFX, enabled: true, extrudeDepth: 12, glowIntensity: 18 };

  // Image layer: mark only this image layer as in3DSpace
  if (activeLayer.type === 'image') {
    const nextLayers = scene.layers.map((l) =>
      l.id === activeLayer.id
        ? { ...l, in3DSpace: true, enable3D: true, vfx3D: defaultVfx }
        : l
    );
    return { scene: { ...scene, layers: nextLayers }, targetLayerId: activeLayer.id, extracted: false };
  }

  const cellId = getExposedDrawingId(activeLayer, currentFrame);
  const cell = cellId ? activeLayer.drawings[cellId] : undefined;
  if (!cell) return null;

  const allStrokes: VectorStroke[] = [];
  for (const sub of SUB_KEYS) {
    allStrokes.push(...cell.art[sub]);
  }
  if (allStrokes.length === 0) return null;

  const selSet = new Set(selectedStrokeIds);
  const hasPartialSelection =
    !activeLayer.isUnifiedObject &&
    selSet.size > 0 &&
    allStrokes.some((s) => selSet.has(s.id)) &&
    allStrokes.some((s) => !selSet.has(s.id));

  if (!hasPartialSelection) {
    // Whole active drawing layer is selected -> mark strictly ONLY this layer in3DSpace
    const b = getStrokesBounds(allStrokes);
    const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
    const px = b ? b.cx : world.localTransform.pivotX || scene.width * 0.5;
    const py = b ? b.cy : world.localTransform.pivotY || scene.height * 0.5;

    const nextLayers = scene.layers.map((l) => {
      if (l.id !== activeLayer.id) return l;
      const updatedKeyframes =
        l.keyframes.length > 0
          ? l.keyframes.map((kf) => ({
              ...kf,
              transform: {
                ...kf.transform,
                pivotX: kf.transform.pivotX || px,
                pivotY: kf.transform.pivotY || py,
                scaleZ: kf.transform.scaleZ ?? 1,
              },
            }))
          : [
              {
                frame: 1,
                transform: { ...DEFAULT_TRANSFORM, pivotX: px, pivotY: py, scaleZ: 1 },
                easing: { ...DEFAULT_EASING },
              },
            ];
      return {
        ...l,
        in3DSpace: true,
        enable3D: true,
        vfx3D: defaultVfx,
        keyframes: updatedKeyframes,
      };
    });
    return { scene: { ...scene, layers: nextLayers }, targetLayerId: activeLayer.id, extracted: false };
  }

  // Partial selection on a shared layer: extract ONLY the selected strokes into a dedicated 3D layer!
  const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
  const extractedArt: Record<ArtSubLayerId, VectorStroke[]> = {
    overlay: [],
    line: [],
    colour: [],
    underlay: [],
  };
  const remainingArt: Record<ArtSubLayerId, VectorStroke[]> = {
    overlay: [],
    line: [],
    colour: [],
    underlay: [],
  };
  const extractedFlat: VectorStroke[] = [];

  for (const sub of SUB_KEYS) {
    for (const stroke of cell.art[sub]) {
      if (selSet.has(stroke.id)) {
        const bakedStroke: VectorStroke = {
          ...stroke,
          points: transformStrokePointsByMatrix(stroke.points, world.matrix),
        };
        extractedArt[sub].push(bakedStroke);
        extractedFlat.push(bakedStroke);
      } else {
        remainingArt[sub].push(stroke);
      }
    }
  }

  const b = getStrokesBounds(extractedFlat);
  const pivotX = b ? b.cx : scene.width * 0.5;
  const pivotY = b ? b.cy : scene.height * 0.5;
  const existing3DCount = scene.layers.filter((l) => l.in3DSpace).length;
  const newLayerId = `layer_3d_${Date.now().toString(36)}_${existing3DCount + 1}`;
  const exposures: Record<number, string> = {};
  for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

  const new3DLayer: StudioLayer = {
    id: newLayerId,
    name: `3D_Drawing_${existing3DCount + 1}`,
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    enable3D: true,
    in3DSpace: true,
    isUnifiedObject: true,
    vfx3D: defaultVfx,
    colorTag: '#06B6D4',
    blendMode: 'source-over',
    exposures,
    drawings: {
      '1': {
        id: '1',
        name: `3D_Drawing_${existing3DCount + 1}`,
        art: extractedArt,
      },
    },
    keyframes: [
      {
        frame: 1,
        transform: {
          ...DEFAULT_TRANSFORM,
          pivotX,
          pivotY,
          scaleZ: 1,
        },
        easing: { ...DEFAULT_EASING },
      },
    ],
    bones: [],
    nodePos: { x: 260, y: 120 + existing3DCount * 42 },
  };

  const nextLayers = [
    new3DLayer,
    ...scene.layers.map((l) => {
      if (l.id !== activeLayer.id || !cellId || !l.drawings[cellId]) return l;
      return {
        ...l,
        drawings: {
          ...l.drawings,
          [cellId]: {
            ...l.drawings[cellId],
            art: remainingArt,
          },
        },
      };
    }),
  ];

  return {
    scene: { ...scene, layers: nextLayers },
    targetLayerId: newLayerId,
    extracted: true,
  };
}

/**
 * Checks whether a vector stroke intersects a stage-space lasso polygon
 * (using the layer's world matrix to compare stroke points in stage coordinates).
 */
function strokeIntersectsStagePolygon(
  stroke: VectorStroke,
  layerMatrix: ReturnType<typeof evaluateWorldTransform>['matrix'],
  stagePolygon: Point2D[]
): boolean {
  if (stagePolygon.length < 3 || stroke.points.length === 0) return false;
  let insideCount = 0;
  for (const pt of stroke.points) {
    const sp = applyMatrix(layerMatrix, pt);
    if (pointInPolygon(sp, stagePolygon)) {
      insideCount++;
      if (insideCount >= 1) return true;
    }
  }
  // Also check stroke bounding box center
  const b = getStrokesBounds([stroke]);
  if (b) {
    const centerStage = applyMatrix(layerMatrix, { x: b.cx, y: b.cy });
    if (pointInPolygon(centerStage, stagePolygon)) return true;
  }
  return false;
}

/**
 * Merges multiple lasso-selected drawings/strokes (from one layer OR across multiple visible drawing layers)
 * into ONE single unified Drawing Object (`isUnifiedObject: true`, `isSmartObject: true`)
 * with ONE single bounding box, ready for bone rigging, curve/envelope/mesh/puppet deformers,
 * 3D Space, keyframe recording, and video export.
 */
export function mergeLassoSelectedIntoSingleObject(
  scene: AnimationScene,
  activeLayerId: string,
  currentFrame: number,
  stageLassoPolygon: Point2D[],
  selectedStrokeIds: string[],
  customName?: string
): {
  scene: AnimationScene;
  unifiedLayer: StudioLayer;
  mergedStrokeIds: string[];
  mergedCount: number;
} | null {
  const usePolygon = stageLassoPolygon.length >= 3;
  const selSet = new Set(selectedStrokeIds);

  const mergedArt: Record<ArtSubLayerId, VectorStroke[]> = {
    overlay: [],
    line: [],
    colour: [],
    underlay: [],
  };
  const mergedFlat: VectorStroke[] = [];
  const remainingByLayer = new Map<string, { cellId: string; art: Record<ArtSubLayerId, VectorStroke[]> }>();

  // Traverse drawing layers bottom-to-top so merged strokes preserve visual layering order!
  const drawingLayersBottomUp = [...scene.layers]
    .filter((l) => l.type === 'drawing' && l.visible && !l.locked)
    .reverse();

  for (const layer of drawingLayersBottomUp) {
    const cellId = getExposedDrawingId(layer, currentFrame);
    const cell = cellId ? layer.drawings[cellId] : undefined;
    if (!cell || !cellId) continue;

    const world = evaluateWorldTransform(layer, scene.layers, currentFrame);
    const remArt: Record<ArtSubLayerId, VectorStroke[]> = {
      overlay: [],
      line: [],
      colour: [],
      underlay: [],
    };
    let layerMatchedAny = false;

    for (const sub of SUB_KEYS) {
      for (const stroke of cell.art[sub]) {
        const hitByPoly = usePolygon && strokeIntersectsStagePolygon(stroke, world.matrix, stageLassoPolygon);
        const hitBySel = layer.id === activeLayerId && selSet.has(stroke.id);

        if (hitByPoly || hitBySel) {
          layerMatchedAny = true;
          const bakedStroke: VectorStroke = {
            ...stroke,
            points: transformStrokePointsByMatrix(stroke.points, world.matrix),
          };
          mergedArt[sub].push(bakedStroke);
          mergedFlat.push(bakedStroke);
        } else {
          remArt[sub].push(stroke);
        }
      }
    }

    if (layerMatchedAny) {
      remainingByLayer.set(layer.id, { cellId, art: remArt });
    }
  }

  if (mergedFlat.length === 0) return null;

  const b = getStrokesBounds(mergedFlat);
  const pivotX = b ? b.cx : scene.width * 0.5;
  const pivotY = b ? b.cy : scene.height * 0.5;
  const unifiedCount = scene.layers.filter((l) => l.isUnifiedObject || l.isSmartObject).length + 1;
  const objectName = customName || `Single_Object_${unifiedCount}`;
  const newLayerId = `obj_single_${Date.now().toString(36)}_${unifiedCount}`;

  // Give all merged strokes a shared groupId so they always behave as one unified object
  const groupId = `grp_${newLayerId}`;
  const mergedStrokeIds: string[] = [];
  for (const sub of SUB_KEYS) {
    mergedArt[sub] = mergedArt[sub].map((s) => {
      mergedStrokeIds.push(s.id);
      return { ...s, groupId };
    });
  }

  const exposures: Record<number, string> = {};
  for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

  const unifiedLayer: StudioLayer = {
    id: newLayerId,
    name: objectName,
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    isSmartObject: true,
    isUnifiedObject: true,
    colorTag: '#22C55E',
    blendMode: 'source-over',
    exposures,
    drawings: {
      '1': {
        id: '1',
        name: objectName,
        art: mergedArt,
      },
    },
    keyframes: [
      {
        frame: 1,
        transform: {
          ...DEFAULT_TRANSFORM,
          pivotX,
          pivotY,
          scaleZ: 1,
        },
        easing: { ...DEFAULT_EASING },
      },
    ],
    bones: [],
    nodePos: { x: 240, y: 100 + unifiedCount * 40 },
  };

  const nextLayers = [
    unifiedLayer,
    ...scene.layers.map((l) => {
      const rem = remainingByLayer.get(l.id);
      if (!rem || !l.drawings[rem.cellId]) return l;
      return {
        ...l,
        drawings: {
          ...l.drawings,
          [rem.cellId]: {
            ...l.drawings[rem.cellId],
            art: rem.art,
          },
        },
      };
    }),
  ];

  return {
    scene: { ...scene, layers: nextLayers },
    unifiedLayer,
    mergedStrokeIds,
    mergedCount: mergedFlat.length,
  };
}

/**
 * Cleanly returns a 3D Space drawing back to normal flat 2D on the canvas:
 * disables 3D mode, clears 3D tilt/depth (rotateX, rotateY, z, scaleZ=1),
 * and turns off 3D VFX so the drawing behaves like a normal flat 2D layer again.
 */
export function returnLayerToFlat2D(
  scene: AnimationScene,
  layerId: string
): AnimationScene {
  const target = scene.layers.find((l) => l.id === layerId);
  if (!target || target.locked) return scene;

  return {
    ...scene,
    layers: scene.layers.map((l) => {
      if (l.id !== layerId) return l;
      return {
        ...l,
        in3DSpace: false,
        enable3D: false,
        vfx3D: l.vfx3D ? { ...l.vfx3D, enabled: false } : undefined,
        keyframes: l.keyframes.map((kf) => ({
          ...kf,
          transform: {
            ...kf.transform,
            z: 0,
            rotateX: 0,
            rotateY: 0,
            scaleZ: 1,
          },
        })),
      };
    }),
  };
}

/**
 * Generates solid closed-gap fill strokes for every closed or near-closed outline stroke
 * (bridging small hand-drawn gaps automatically) so 3D coloring fills inner areas
 * completely with zero visible gap or empty box.
 */
export function buildClosedGapFillStrokes(
  outlineStrokes: VectorStroke[],
  fillColorHex: string,
  fillColorId: string,
  maxGapRatio = 0.55
): VectorStroke[] {
  const fills: VectorStroke[] = [];
  for (let idx = 0; idx < outlineStrokes.length; idx++) {
    const s = outlineStrokes[idx];
    if (s.kind === 'fill' || s.kind === 'text' || s.kind === 'gapCloser') continue;
    if (s.points.length < 3) continue;

    const first = s.points[0];
    const last = s.points[s.points.length - 1];
    const b = getStrokesBounds([s]);
    if (!b) continue;
    const diag = Math.hypot(b.width, b.height);
    if (diag < 8) continue;

    const endDist = Math.hypot(last.x - first.x, last.y - first.y);
    const isClosedOrNearClosed = Boolean(s.closed) || endDist <= Math.max(48, diag * maxGapRatio);
    if (!isClosedOrNearClosed) continue;

    fills.push({
      id: `fill3d_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      kind: 'fill',
      colorId: fillColorId,
      customColor: fillColorHex,
      points: s.points.map((pt) => ({ x: pt.x, y: pt.y, pressure: 1 })),
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
      groupId: s.groupId,
    });
  }
  return fills;
}

