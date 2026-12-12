import { renderVectorStroke } from './brushEngine';
import {
  applyAllDeformersToStrokePoints,
  EvaluatedDeformerState,
  interpolateDeformerKeyframes,
  morphVectorStrokes,
} from './deformers';
import {
  applyMatrix,
  evaluateLayerStateAtFrame,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
  invertMatrix,
  Matrix2D,
} from './math';
import {
  applyMat4ToPoint3D,
  hasActive3DTransform,
  mat4Identity,
  mat4Multiply,
  projectStrokePoints3D,
  projectWorldPoint3D,
  transformToMat4,
} from './projection3d';
import {
  AnimationScene,
  ArtSubLayerId,
  ColourPot,
  DEFAULT_TRANSFORM,
  DrawingCell,
  OnionSkinConfig,
  Point2D,
  StageViewSettings,
  StudioLayer,
  SymmetryMode,
  Transform2D,
  VectorStroke,
  WorkspaceView,
} from './types';

export interface StageRenderOverlays {
  activeLayerId: string;
  activeSubLayer: ArtSubLayerId;
  activeTool: string;
  selectedStrokeIds: string[];
  contourPointIndex: number | null;
  liveStroke: VectorStroke | null;
  lassoPoints: Point2D[];
  marqueeBox: { x0: number; y0: number; x1: number; y1: number } | null;
  cursorPos: Point2D | null;
  cursorRadius: number;
  selectedBoneId: string | null;
  boneDraft: { x: number; y: number; endX: number; endY: number } | null;
  symmetry?: SymmetryMode;
  selectedPinId?: string | null;
}

const SUBLAYER_ORDER: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];

export function computeViewportTransform(
  canvasW: number,
  canvasH: number,
  sceneW: number,
  sceneH: number,
  view: StageViewSettings
): Matrix2D {
  const cx = canvasW * 0.5 + view.panX;
  const cy = canvasH * 0.5 + view.panY;
  const rad = (view.rotation * Math.PI) / 180;
  const cos = Math.cos(rad) * view.zoom;
  const sin = Math.sin(rad) * view.zoom;
  const sx = -sceneW * 0.5;
  const sy = -sceneH * 0.5;
  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: cx + cos * sx - sin * sy,
    f: cy + sin * sx + cos * sy,
  };
}

export function screenToStagePoint(
  screenX: number,
  screenY: number,
  canvasW: number,
  canvasH: number,
  sceneW: number,
  sceneH: number,
  view: StageViewSettings
): Point2D {
  const m = computeViewportTransform(canvasW, canvasH, sceneW, sceneH, view);
  const inv = invertMatrix(m);
  return applyMatrix(inv, { x: screenX, y: screenY });
}

function evaluateWorldMat4(
  layer: StudioLayer,
  allLayers: StudioLayer[],
  frame: number,
  sceneW: number,
  sceneH: number
) {
  const byId = new Map(allLayers.map((l) => [l.id, l]));
  const chain: StudioLayer[] = [];
  let cursor: StudioLayer | undefined = layer;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }

  let mat4 = mat4Identity();
  let uses3D = false;
  for (const item of chain) {
    const state = evaluateLayerStateAtFrame(item.keyframes, frame);
    if (item.enable3D || hasActive3DTransform(state.transform)) uses3D = true;
    mat4 = mat4Multiply(mat4, transformToMat4(state.transform, sceneW, sceneH));
  }
  const centerWorld = applyMat4ToPoint3D(mat4, { x: sceneW * 0.5, y: sceneH * 0.5, z: 0 });
  return { mat4, uses3D, worldZ: centerWorld.z };
}

function resolveShapeTweenedStrokes(
  layer: StudioLayer,
  frame: number,
  sub: ArtSubLayerId,
  baseStrokes: VectorStroke[]
): VectorStroke[] {
  const sortedKfs = [...layer.keyframes].sort((a, b) => a.frame - b.frame);
  for (let i = 0; i < sortedKfs.length - 1; i++) {
    const k1 = sortedKfs[i];
    const k2 = sortedKfs[i + 1];
    if (k1.shapeTween && frame > k1.frame && frame < k2.frame) {
      const id1 = getExposedDrawingId(layer, k1.frame);
      const id2 = getExposedDrawingId(layer, k2.frame);
      if (id1 && id2 && id1 !== id2) {
        const c1 = layer.drawings[id1];
        const c2 = layer.drawings[id2];
        if (c1 && c2) {
          const t = (frame - k1.frame) / Math.max(1, k2.frame - k1.frame);
          return morphVectorStrokes(c1.art[sub], c2.art[sub], t);
        }
      }
    }
  }
  return baseStrokes;
}

function drawDrawingCell(
  ctx: CanvasRenderingContext2D,
  layer: StudioLayer,
  frame: number,
  cell: DrawingCell,
  paletteMap: Map<string, ColourPot>,
  deformState: EvaluatedDeformerState,
  options?: {
    tintOverride?: string;
    opacityMultiplier?: number;
    showInvisibleStrokes?: boolean;
    onlySubLayer?: ArtSubLayerId;
    project3D?: {
      worldMat: ReturnType<typeof mat4Identity>;
      camera: Transform2D;
      sceneW: number;
      sceneH: number;
      focalLength: number;
    };
  }
) {
  const subLayers = options?.onlySubLayer ? [options.onlySubLayer] : SUBLAYER_ORDER;
  for (const sub of subLayers) {
    const rawStrokes = resolveShapeTweenedStrokes(layer, frame, sub, cell.art[sub] || []);
    if (!rawStrokes || rawStrokes.length === 0) continue;
    for (const stroke of rawStrokes) {
      let pts = applyAllDeformersToStrokePoints(stroke.points, deformState);
      let adjustedStroke = stroke;

      if (options?.project3D) {
        const p3 = projectStrokePoints3D(
          pts,
          options.project3D.worldMat,
          options.project3D.camera,
          options.project3D.sceneW,
          options.project3D.sceneH,
          options.project3D.focalLength
        );
        pts = p3.points;
        adjustedStroke = { ...stroke, size: Math.max(0.8, stroke.size * p3.avgScale) };
      }

      renderVectorStroke(ctx, adjustedStroke, paletteMap, {
        overridePoints: pts,
        tintOverride: options?.tintOverride,
        opacityMultiplier: options?.opacityMultiplier,
        showInvisibleStrokes: options?.showInvisibleStrokes,
      });
    }
  }
}

function drawHarmonyFieldChart(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  const cols = 12;
  const rows = 12;
  ctx.strokeStyle = 'rgba(59, 130, 246, 0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= cols; i++) {
    const x = (i / cols) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let j = 0; j <= rows; j++) {
    const y = (j / rows) * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.lineTo(w * 0.5, h);
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();
  ctx.restore();
}

function drawSymmetryGuides(ctx: CanvasRenderingContext2D, w: number, h: number, mode: SymmetryMode) {
  if (mode === 'off') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([7, 5]);
  const cx = w * 0.5;
  const cy = h * 0.5;

  if (mode === 'vertical' || mode === 'quad') {
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();
  }
  if (mode === 'horizontal' || mode === 'quad') {
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
  }
  if (mode === 'radial6') {
    const r = Math.hypot(w, h) * 0.5;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r);
      ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSafeAreas(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
  ctx.restore();
}

function drawCheckerboard(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const size = 24;
  ctx.fillStyle = '#E4E4E7';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#D4D4D8';
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      if (((x / size + y / size) & 1) === 1) {
        ctx.fillRect(x, y, Math.min(size, w - x), Math.min(size, h - y));
      }
    }
  }
}

/**
 * Renders the composited scene frame onto a Canvas2D context (Stage + PNG/GIF/WebM/ZIP exports).
 */
export function renderSceneFrameToContext(
  ctx: CanvasRenderingContext2D,
  scene: AnimationScene,
  frame: number,
  options?: {
    workspaceView?: WorkspaceView;
    activeLayerId?: string;
    onionSkin?: OnionSkinConfig;
    lightTable?: boolean;
    showInvisibleStrokes?: boolean;
    transparentBg?: boolean;
    clearTransparentOnly?: boolean;
    focalLength?: number;
    liveStroke?: { layerId: string; subLayer: ArtSubLayerId; stroke: VectorStroke } | null;
  }
) {
  const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
  const workspaceView = options?.workspaceView ?? 'camera';
  const activeLayerId = options?.activeLayerId;
  const focalLength = options?.focalLength ?? 900;

  if (options?.clearTransparentOnly) {
    ctx.clearRect(0, 0, scene.width, scene.height);
  } else if (options?.transparentBg) {
    drawCheckerboard(ctx, scene.width, scene.height);
  } else {
    ctx.fillStyle = scene.backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, scene.width, scene.height);
  }

  const cameraLayer = scene.layers.find((l) => l.type === 'camera' && l.visible);
  const cameraState =
    workspaceView === 'camera' && cameraLayer
      ? evaluateWorldTransform(cameraLayer, scene.layers, frame)
      : { localTransform: { ...DEFAULT_TRANSFORM }, matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } };
  const camera3DActive = workspaceView === 'camera' && hasActive3DTransform(cameraState.localTransform);

  const anySolo = scene.layers.some((l) => l.type === 'drawing' && l.solo);

  // Build render list with 3D world Z so Harmony Multiplane Depth Sorting works automatically!
  const rawDrawingLayers = [...scene.layers]
    .filter((l) => l.type === 'drawing')
    .reverse()
    .map((layer, stackIdx) => {
      const m3 = evaluateWorldMat4(layer, scene.layers, frame, scene.width, scene.height);
      return { layer, stackIdx, ...m3 };
    });

  // Sort back-to-front by Z when in Camera view (higher Z = farther background drawn first)
  if (workspaceView === 'camera') {
    rawDrawingLayers.sort((a, b) => {
      if (Math.abs(b.worldZ - a.worldZ) > 0.5) return b.worldZ - a.worldZ;
      return a.stackIdx - b.stackIdx;
    });
  }

  const mc = scene.masterController?.enabled ? scene.masterController : null;

  // 1. Onion Skin pass
  if (options?.onionSkin?.enabled && activeLayerId) {
    const activeLayer = scene.layers.find((l) => l.id === activeLayerId && l.type === 'drawing');
    if (activeLayer) {
      const os = options.onionSkin;
      const offsets: Array<{ f: number; tint?: string; dist: number }> = [];
      for (let d = os.prevFrames; d >= 1; d--) {
        const pf = frame - d;
        if (pf >= 1) {
          offsets.push({ f: pf, tint: os.tintMode === 'redGreen' ? '#DC2626' : undefined, dist: d });
        }
      }
      for (let d = 1; d <= os.nextFrames; d++) {
        const nf = frame + d;
        if (nf <= scene.totalFrames) {
          offsets.push({ f: nf, tint: os.tintMode === 'redGreen' ? '#16A34A' : undefined, dist: d });
        }
      }

      for (const item of offsets) {
        const cellId = getExposedDrawingId(activeLayer, item.f);
        if (!cellId) continue;
        const cell = activeLayer.drawings[cellId];
        if (!cell) continue;

        const world = evaluateWorldTransform(activeLayer, scene.layers, item.f);
        const deformState = interpolateDeformerKeyframes(activeLayer, item.f, world.boneAngles);

        ctx.save();
        if (os.shiftAndTraceEnabled) {
          ctx.translate(scene.width * 0.5 + os.shiftOffsetX, scene.height * 0.5 + os.shiftOffsetY);
          ctx.rotate((os.shiftRotation * Math.PI) / 180);
          ctx.translate(-scene.width * 0.5, -scene.height * 0.5);
        }
        if (workspaceView === 'camera') {
          ctx.transform(
            world.matrix.a,
            world.matrix.b,
            world.matrix.c,
            world.matrix.d,
            world.matrix.e,
            world.matrix.f
          );
        }
        const fade = os.opacity * (1 - (item.dist - 1) * 0.18);
        drawDrawingCell(ctx, activeLayer, item.f, cell, paletteMap, deformState, {
          tintOverride: item.tint,
          opacityMultiplier: Math.max(0.08, fade),
          showInvisibleStrokes: false,
        });
        ctx.restore();
      }
    }
  }

  // 2. Main visible layers (2D fast path or 3D multiplane perspective path)
  for (const entry of rawDrawingLayers) {
    const { layer, mat4, uses3D } = entry;
    if (!layer.visible) continue;
    if (anySolo && !layer.solo) continue;
    if (workspaceView === 'drawing' && activeLayerId && layer.id !== activeLayerId && !options?.lightTable) {
      continue;
    }

    const cellId = getExposedDrawingId(layer, frame);
    const cell = cellId ? layer.drawings[cellId] : undefined;
    const hasLiveHere = options?.liveStroke && options.liveStroke.layerId === layer.id;
    if (!cell && !hasLiveHere) continue;

    const world = evaluateWorldTransform(layer, scene.layers, frame);
    const mcOffset = mc && mc.targetLayerId === layer.id ? { x: mc.x, y: mc.y } : undefined;
    const deformState = interpolateDeformerKeyframes(layer, frame, world.boneAngles, mcOffset);
    const usePerspective = workspaceView === 'camera' && (uses3D || camera3DActive);

    ctx.save();
    if (workspaceView === 'camera' && !usePerspective) {
      if (cameraLayer) {
        const invCam = invertMatrix(cameraState.matrix);
        ctx.transform(invCam.a, invCam.b, invCam.c, invCam.d, invCam.e, invCam.f);
      }
      ctx.transform(
        world.matrix.a,
        world.matrix.b,
        world.matrix.c,
        world.matrix.d,
        world.matrix.e,
        world.matrix.f
      );
    }

    const isDimmedByLightTable =
      Boolean(options?.lightTable) && Boolean(activeLayerId) && layer.id !== activeLayerId;

    ctx.globalCompositeOperation = layer.blendMode || 'source-over';
    let alpha = world.opacity * (isDimmedByLightTable ? 0.25 : 1);

    // Harmony / Photoshop Layer FX
    if (layer.effect && layer.effect.enabled) {
      const fx = layer.effect;
      if (fx.type === 'blur' && fx.blurRadius > 0) {
        ctx.filter = `blur(${fx.blurRadius}px)`;
      } else if (fx.type === 'shadow') {
        ctx.shadowColor = fx.shadowColor || 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = Math.max(4, fx.blurRadius);
        ctx.shadowOffsetX = fx.shadowOffsetX;
        ctx.shadowOffsetY = fx.shadowOffsetY;
      } else if (fx.type === 'glow') {
        ctx.shadowColor = fx.glowColor || '#F59E0B';
        ctx.shadowBlur = Math.max(8, fx.glowStrength * 2);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      } else if (fx.type === 'transparency') {
        alpha *= fx.alphaScale;
      } else if (fx.type === 'colorScale') {
        ctx.filter = `brightness(${fx.redScale}) saturate(${fx.greenScale})`;
      } else if (fx.type === 'hueSat') {
        ctx.filter = `hue-rotate(${fx.hueRotate ?? 0}deg) saturate(${fx.saturate ?? 1}) contrast(${fx.contrast ?? 1})`;
      }
    }

    const project3DConfig = usePerspective
      ? {
          worldMat: mat4,
          camera: cameraState.localTransform,
          sceneW: scene.width,
          sceneH: scene.height,
          focalLength,
        }
      : undefined;

    if (cell) {
      drawDrawingCell(ctx, layer, frame, cell, paletteMap, deformState, {
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes && layer.id === activeLayerId,
        project3D: project3DConfig,
      });
    }

    if (hasLiveHere && options?.liveStroke) {
      const livePts = project3DConfig
        ? projectStrokePoints3D(
            options.liveStroke.stroke.points,
            project3DConfig.worldMat,
            project3DConfig.camera,
            project3DConfig.sceneW,
            project3DConfig.sceneH,
            project3DConfig.focalLength
          ).points
        : options.liveStroke.stroke.points;
      renderVectorStroke(ctx, options.liveStroke.stroke, paletteMap, {
        overridePoints: livePts,
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes,
      });
    }

    ctx.restore();
  }
}

/**
 * Full Interactive Stage Renderer (Stage + All Deformer Gizmos + Symmetry + Liquify Reticle).
 */
export function renderInteractiveStage(
  canvas: HTMLCanvasElement,
  scene: AnimationScene,
  frame: number,
  workspaceView: WorkspaceView,
  view: StageViewSettings,
  onionSkin: OnionSkinConfig,
  overlays: StageRenderOverlays
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = canvas.clientWidth || 800;
  const cssH = canvas.clientHeight || 500;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = workspaceView === 'drawing' ? '#36363B' : '#3C3C42';
  ctx.fillRect(0, 0, cssW, cssH);

  const vpMatrix = computeViewportTransform(cssW, cssH, scene.width, scene.height, view);

  ctx.save();
  ctx.transform(vpMatrix.a, vpMatrix.b, vpMatrix.c, vpMatrix.d, vpMatrix.e, vpMatrix.f);

  // Stage paper shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = scene.backgroundColor || '#FFFFFF';
  ctx.fillRect(0, 0, scene.width, scene.height);
  ctx.restore();

  ctx.save();
  if (view.cameraMask && workspaceView === 'camera') {
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.clip();
  }

  renderSceneFrameToContext(ctx, scene, frame, {
    workspaceView,
    activeLayerId: overlays.activeLayerId,
    onionSkin,
    lightTable: view.lightTable,
    showInvisibleStrokes: view.showStrokes,
    transparentBg: view.checkerboardBg,
    focalLength: view.focalLength,
    liveStroke: overlays.liveStroke
      ? {
          layerId: overlays.activeLayerId,
          subLayer: overlays.activeSubLayer,
          stroke: overlays.liveStroke,
        }
      : null,
  });

  if (view.showGrid) drawHarmonyFieldChart(ctx, scene.width, scene.height);
  if (view.showSafeAreas) drawSafeAreas(ctx, scene.width, scene.height);
  if (overlays.symmetry && overlays.symmetry !== 'off') {
    drawSymmetryGuides(ctx, scene.width, scene.height, overlays.symmetry);
  }
  ctx.restore();

  // Stage Camera Border
  ctx.strokeStyle = workspaceView === 'camera' ? '#18181B' : '#52525B';
  ctx.lineWidth = 1.5 / Math.max(0.2, view.zoom);
  ctx.strokeRect(0, 0, scene.width, scene.height);

  // === Interactive Tool & Deformer Overlays ===
  const activeLayer = scene.layers.find((l) => l.id === overlays.activeLayerId);
  if (activeLayer) {
    const world = evaluateWorldTransform(activeLayer, scene.layers, frame);
    const mc = scene.masterController?.enabled && scene.masterController.targetLayerId === activeLayer.id
      ? { x: scene.masterController.x, y: scene.masterController.y }
      : undefined;
    const deformState = interpolateDeformerKeyframes(activeLayer, frame, world.boneAngles, mc);

    // Motion Path preview for Transform tool
    if (overlays.activeTool === 'transform' && activeLayer.keyframes.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5 / view.zoom;
      ctx.setLineDash([5 / view.zoom, 4 / view.zoom]);
      ctx.beginPath();
      for (let f = 1; f <= scene.totalFrames; f++) {
        const wAtF = evaluateWorldTransform(activeLayer, scene.layers, f);
        const pt = applyMatrix(wAtF.matrix, {
          x: scene.width * 0.5 + wAtF.localTransform.pivotX,
          y: scene.height * 0.5 + wAtF.localTransform.pivotY,
        });
        if (f === 1) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const kf of activeLayer.keyframes) {
        const wAtKf = evaluateWorldTransform(activeLayer, scene.layers, kf.frame);
        const pt = applyMatrix(wAtKf.matrix, {
          x: scene.width * 0.5 + wAtKf.localTransform.pivotX,
          y: scene.height * 0.5 + wAtKf.localTransform.pivotY,
        });
        ctx.fillStyle = kf.frame === frame ? '#3B82F6' : '#F59E0B';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    if (workspaceView === 'camera') {
      ctx.transform(
        world.matrix.a,
        world.matrix.b,
        world.matrix.c,
        world.matrix.d,
        world.matrix.e,
        world.matrix.f
      );
    }

    const cellId = getExposedDrawingId(activeLayer, frame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;

    // Transform Gizmo
    if (overlays.activeTool === 'transform') {
      const allStrokes = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];
      const b = getStrokesBounds(allStrokes) ?? {
        minX: scene.width * 0.35,
        minY: scene.height * 0.35,
        maxX: scene.width * 0.65,
        maxY: scene.height * 0.65,
        width: scene.width * 0.3,
        height: scene.height * 0.3,
        cx: scene.width * 0.5,
        cy: scene.height * 0.5,
      };
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5 / view.zoom;
      ctx.strokeRect(b.minX, b.minY, b.width, b.height);

      const corners: Point2D[] = [
        { x: b.minX, y: b.minY },
        { x: b.maxX, y: b.minY },
        { x: b.maxX, y: b.maxY },
        { x: b.minX, y: b.maxY },
      ];
      const hs = 6 / view.zoom;
      ctx.fillStyle = '#FFFFFF';
      for (const c of corners) {
        ctx.fillRect(c.x - hs * 0.5, c.y - hs * 0.5, hs, hs);
        ctx.strokeRect(c.x - hs * 0.5, c.y - hs * 0.5, hs, hs);
      }
      const rotHandle = { x: b.cx, y: b.minY - 26 / view.zoom };
      ctx.beginPath();
      ctx.moveTo(b.cx, b.minY);
      ctx.lineTo(rotHandle.x, rotHandle.y);
      ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(rotHandle.x, rotHandle.y, 5 / view.zoom, 0, Math.PI * 2);
      ctx.fill();

      const pivX = world.localTransform.pivotX || scene.width * 0.5;
      const pivY = world.localTransform.pivotY || scene.height * 0.5;
      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 2 / view.zoom;
      ctx.beginPath();
      ctx.arc(pivX, pivY, 7 / view.zoom, 0, Math.PI * 2);
      ctx.moveTo(pivX - 11 / view.zoom, pivY);
      ctx.lineTo(pivX + 11 / view.zoom, pivY);
      ctx.moveTo(pivX, pivY - 11 / view.zoom);
      ctx.lineTo(pivX, pivY + 11 / view.zoom);
      ctx.stroke();
    }

    // Select Bounding Box
    if (overlays.activeTool === 'select' && cell && overlays.selectedStrokeIds.length > 0) {
      const subStrokes = cell.art[overlays.activeSubLayer];
      const selected = subStrokes.filter((s) => overlays.selectedStrokeIds.includes(s.id));
      const b = getStrokesBounds(selected);
      if (b) {
        ctx.strokeStyle = '#3B82F6';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.strokeRect(b.minX - 4, b.minY - 4, b.width + 8, b.height + 8);
        const hs = 7 / view.zoom;
        const handles = [
          { x: b.minX - 4, y: b.minY - 4 },
          { x: b.maxX + 4, y: b.minY - 4 },
          { x: b.maxX + 4, y: b.maxY + 4 },
          { x: b.minX - 4, y: b.maxY + 4 },
        ];
        ctx.fillStyle = '#FFFFFF';
        for (const h of handles) {
          ctx.fillRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
          ctx.strokeRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
        }
      }
    }

    // Contour / Centerline Editor
    if (
      (overlays.activeTool === 'contour' || overlays.activeTool === 'centerline') &&
      cell &&
      overlays.selectedStrokeIds.length > 0
    ) {
      const subStrokes = cell.art[overlays.activeSubLayer];
      const target = subStrokes.find((s) => s.id === overlays.selectedStrokeIds[0]);
      if (target) {
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.2 / view.zoom;
        ctx.beginPath();
        target.points.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        if (target.closed) ctx.closePath();
        ctx.stroke();

        const step = Math.max(1, Math.floor(target.points.length / 40));
        for (let i = 0; i < target.points.length; i += step) {
          const pt = target.points[i];
          const isSelectedPt = overlays.contourPointIndex === i;
          ctx.fillStyle = isSelectedPt ? '#EF4444' : '#FFFFFF';
          ctx.strokeStyle = '#0284C7';
          const sz = (isSelectedPt ? 7 : 5) / view.zoom;
          ctx.fillRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
          ctx.strokeRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
        }
      }
    }

    // === BONE / GAME BONE / SHAPE-AWARE DEFORMER OVERLAY ===
    if (overlays.activeTool === 'bone' || (activeLayer.bones.length > 0 && overlays.activeTool === 'transform')) {
      const colorMain =
        deformState.boneMode === 'shapeAware'
          ? '#06B6D4'
          : deformState.boneMode === 'gameBone'
            ? '#EAB308'
            : '#22C55E';

      for (const pb of deformState.posedBones) {
        const isSel = pb.bone.id === overlays.selectedBoneId;
        const dx = pb.posedEnd.x - pb.posedStart.x;
        const dy = pb.posedEnd.y - pb.posedStart.y;
        const len = Math.hypot(dx, dy);
        if (len > 2) {
          const nx = -dy / len;
          const ny = dx / len;
          const halfW = Math.min(10 / view.zoom, len * 0.14);
          const midX = pb.posedStart.x + dx * 0.22;
          const midY = pb.posedStart.y + dy * 0.22;

          ctx.fillStyle = isSel ? 'rgba(245, 158, 11, 0.35)' : `${colorMain}44`;
          ctx.strokeStyle = isSel ? '#F59E0B' : colorMain;
          ctx.lineWidth = 2 / view.zoom;
          ctx.beginPath();
          ctx.moveTo(pb.posedStart.x, pb.posedStart.y);
          ctx.lineTo(midX + nx * halfW, midY + ny * halfW);
          ctx.lineTo(pb.posedEnd.x, pb.posedEnd.y);
          ctx.lineTo(midX - nx * halfW, midY - ny * halfW);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.fillStyle = isSel ? '#F59E0B' : colorMain;
        ctx.beginPath();
        ctx.arc(pb.posedStart.x, pb.posedStart.y, 6 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(pb.posedEnd.x, pb.posedEnd.y, 4.5 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (overlays.boneDraft) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2 / view.zoom;
        ctx.setLineDash([4 / view.zoom, 3 / view.zoom]);
        ctx.beginPath();
        ctx.moveTo(overlays.boneDraft.x, overlays.boneDraft.y);
        ctx.lineTo(overlays.boneDraft.endX, overlays.boneDraft.endY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // === CURVE DEFORMER OVERLAY ===
    if (overlays.activeTool === 'curveDeform' && activeLayer.curveDeformer && deformState.curvePosedTable) {
      const pts = deformState.curvePosedTable.map((s) => s.pt);
      const kf = activeLayer.keyframes.find((k) => k.frame === frame);
      const pose = kf?.curvePose ?? {
        p0: activeLayer.curveDeformer.restP0,
        c0: activeLayer.curveDeformer.restC0,
        c1: activeLayer.curveDeformer.restC1,
        p1: activeLayer.curveDeformer.restP1,
      };
      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 2.5 / view.zoom;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      // Bezier tangent arms
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      ctx.lineWidth = 1.4 / view.zoom;
      ctx.beginPath();
      ctx.moveTo(pose.p0.x, pose.p0.y);
      ctx.lineTo(pose.c0.x, pose.c0.y);
      ctx.moveTo(pose.p1.x, pose.p1.y);
      ctx.lineTo(pose.c1.x, pose.c1.y);
      ctx.stroke();

      const drawHandle = (p: Point2D, color: string, r: number) => {
        ctx.fillStyle = color;
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      drawHandle(pose.p0, '#06B6D4', 6.5);
      drawHandle(pose.p1, '#06B6D4', 6.5);
      drawHandle(pose.c0, '#F59E0B', 5.5);
      drawHandle(pose.c1, '#F59E0B', 5.5);
    }

    // === ENVELOPE DEFORMER OVERLAY ===
    if (overlays.activeTool === 'envelopeDeform' && deformState.envelopePosed) {
      const cage = deformState.envelopePosed;
      ctx.strokeStyle = '#EC4899';
      ctx.lineWidth = 1.8 / view.zoom;
      ctx.setLineDash([5 / view.zoom, 3 / view.zoom]);
      ctx.beginPath();
      cage.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      for (const pt of cage) {
        ctx.fillStyle = '#EC4899';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // === FREE FORM / MESH WARP GRID OVERLAY ===
    if (overlays.activeTool === 'meshWarp' && deformState.meshGrid && deformState.meshPosed) {
      const { cols, rows } = deformState.meshGrid;
      const verts = deformState.meshPosed;
      const stride = cols + 1;

      ctx.strokeStyle = 'rgba(20, 184, 166, 0.85)';
      ctx.lineWidth = 1.4 / view.zoom;
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const p = verts[r * stride + c];
          if (c === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      for (let c = 0; c <= cols; c++) {
        ctx.beginPath();
        for (let r = 0; r <= rows; r++) {
          const p = verts[r * stride + c];
          if (r === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }

      for (const p of verts) {
        ctx.fillStyle = '#14B8A6';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5 / view.zoom;
        const s = 9 / view.zoom;
        ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
        ctx.strokeRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
      }
    }

    // === PUPPET WARP / ASSET WARP PINS OVERLAY ===
    if (overlays.activeTool === 'puppetWarp' && deformState.puppetPins.length > 0) {
      // Draw subtle mesh connections between pins
      if (deformState.puppetPins.length >= 2) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
        ctx.lineWidth = 1.2 / view.zoom;
        ctx.beginPath();
        deformState.puppetPins.forEach((pin, idx) => {
          const off = deformState.puppetOffsets[pin.id] ?? { dx: 0, dy: 0 };
          const px = pin.restX + off.dx;
          const py = pin.restY + off.dy;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }

      for (const pin of deformState.puppetPins) {
        const off = deformState.puppetOffsets[pin.id] ?? { dx: 0, dy: 0 };
        const px = pin.restX + off.dx;
        const py = pin.restY + off.dy;
        const isSel = overlays.selectedPinId === pin.id;

        ctx.fillStyle = isSel ? '#F97316' : '#FACC15';
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 2 / view.zoom;
        ctx.beginPath();
        ctx.arc(px, py, 7 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#18181B';
        ctx.beginPath();
        ctx.arc(px, py, 2.2 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Lasso Cutter
    if (overlays.lassoPoints.length > 1) {
      ctx.strokeStyle = '#F97316';
      ctx.fillStyle = 'rgba(249, 115, 22, 0.12)';
      ctx.lineWidth = 1.5 / view.zoom;
      ctx.setLineDash([5 / view.zoom, 4 / view.zoom]);
      ctx.beginPath();
      ctx.moveTo(overlays.lassoPoints[0].x, overlays.lassoPoints[0].y);
      for (let i = 1; i < overlays.lassoPoints.length; i++) {
        ctx.lineTo(overlays.lassoPoints[i].x, overlays.lassoPoints[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Marquee selection
    if (overlays.marqueeBox) {
      const m = overlays.marqueeBox;
      ctx.strokeStyle = '#3B82F6';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.setLineDash([4 / view.zoom, 3 / view.zoom]);
      ctx.fillRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
      ctx.strokeRect(m.x0, m.y0, m.x1 - m.x0, m.y1 - m.y0);
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // Brush / Eraser / Liquify cursor reticle
  if (
    overlays.cursorPos &&
    (overlays.activeTool === 'brush' ||
      overlays.activeTool === 'pencil' ||
      overlays.activeTool === 'eraser' ||
      overlays.activeTool === 'liquify')
  ) {
    ctx.strokeStyle =
      overlays.activeTool === 'eraser'
        ? '#EF4444'
        : overlays.activeTool === 'liquify'
          ? '#A855F7'
          : '#3B82F6';
    ctx.lineWidth = 1.4 / view.zoom;
    ctx.beginPath();
    ctx.arc(overlays.cursorPos.x, overlays.cursorPos.y, Math.max(2, overlays.cursorRadius), 0, Math.PI * 2);
    ctx.stroke();

    if (overlays.activeTool === 'liquify') {
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.45)';
      ctx.setLineDash([3 / view.zoom, 3 / view.zoom]);
      ctx.beginPath();
      ctx.arc(
        overlays.cursorPos.x,
        overlays.cursorPos.y,
        Math.max(2, overlays.cursorRadius * 0.45),
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  ctx.restore();
  ctx.restore();
}

export { projectWorldPoint3D };
