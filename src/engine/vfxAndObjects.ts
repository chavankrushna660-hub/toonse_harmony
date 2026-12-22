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
  Point2D,
  StudioLayer,
  VectorStroke,
} from './types';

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

  // Image layer: create an independent, unlinked flat-2D-in-3D-Space copy (original 2D layer remains pure 2D)
  if (activeLayer.type === 'image') {
    const existing3DCount = scene.layers.filter((l) => l.in3DSpace).length;
    const newLayerId = `layer_3d_img_${Date.now().toString(36)}_${existing3DCount + 1}`;
    const cloned3DImage: StudioLayer = {
      ...activeLayer,
      id: newLayerId,
      name: `3D_${activeLayer.name}`,
      parentId: null,
      rigParentBoneId: undefined,
      in3DSpace: true,
      enable3D: true,
      keyframes: activeLayer.keyframes.map((kf) => ({
        ...kf,
        transform: { ...kf.transform, scaleZ: 1 },
        easing: { ...kf.easing },
      })),
    };
    return {
      scene: { ...scene, layers: [cloned3DImage, ...scene.layers] },
      targetLayerId: newLayerId,
      extracted: true,
    };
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
  // Expand selection by groupId so an outline and its linked fill ALWAYS travel together into 3D Space
  const selectedGroupIds = new Set<string>();
  for (const s of allStrokes) {
    if (selSet.has(s.id) && s.groupId) selectedGroupIds.add(s.groupId);
  }
  if (selectedGroupIds.size > 0) {
    for (const s of allStrokes) {
      if (s.groupId && selectedGroupIds.has(s.groupId)) selSet.add(s.id);
    }
  }
  const hasPartialSelection =
    !activeLayer.isUnifiedObject &&
    selSet.size > 0 &&
    allStrokes.some((s) => selSet.has(s.id)) &&
    allStrokes.some((s) => !selSet.has(s.id));

  if (!hasPartialSelection) {
    // Whole active drawing layer selected -> create an independent, unlinked 3D Space copy
    // so 2D canvas and 3D Space are NEVER linked or mixed!
    const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
    const clonedArt: Record<ArtSubLayerId, VectorStroke[]> = {
      overlay: [],
      line: [],
      colour: [],
      underlay: [],
    };
    const clonedFlat: VectorStroke[] = [];
    for (const sub of SUB_KEYS) {
      for (const stroke of cell.art[sub]) {
        const bakedStroke: VectorStroke = {
          ...stroke,
          id: `${stroke.id}_3d`,
          points: transformStrokePointsByMatrix(stroke.points, world.matrix),
        };
        clonedArt[sub].push(bakedStroke);
        clonedFlat.push(bakedStroke);
      }
    }

    const b = getStrokesBounds(clonedFlat);
    const pivotX = b ? b.cx : world.localTransform.pivotX || scene.width * 0.5;
    const pivotY = b ? b.cy : world.localTransform.pivotY || scene.height * 0.5;
    const existing3DCount = scene.layers.filter((l) => l.in3DSpace).length;
    const newLayerId = `layer_3d_${Date.now().toString(36)}_${existing3DCount + 1}`;
    const exposures: Record<number, string> = {};
    for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

    const new3DLayer: StudioLayer = {
      id: newLayerId,
      name: `3D_${activeLayer.name}`,
      type: 'drawing',
      parentId: null,
      visible: true,
      locked: false,
      solo: false,
      enable3D: true,
      in3DSpace: true,
      isUnifiedObject: true,
      colorTag: '#06B6D4',
      blendMode: activeLayer.blendMode || 'source-over',
      exposures,
      drawings: {
        '1': {
          id: '1',
          name: `3D_${activeLayer.name}`,
          art: clonedArt,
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

    return {
      scene: { ...scene, layers: [new3DLayer, ...scene.layers] },
      targetLayerId: newLayerId,
      extracted: true,
    };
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

