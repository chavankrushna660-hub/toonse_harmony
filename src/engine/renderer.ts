import { renderVectorStroke } from './brushEngine';
import {
  applyAllDeformersToStrokePoints,
  EvaluatedDeformerState,
  interpolateDeformerKeyframes,
  morphVectorStrokes,
} from './deformers';
import {
  applyMatrix,
  computePerspectiveQuadFromTilt,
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
  mat4Translate,
  projectStrokePoints3D,
  projectWorldPoint3D,
  transformToMat4,
} from './projection3d';
import { computeDeterministic3DParticles } from './vfxAndObjects';
import {
  applyHomographyToPoint,
  computeHomography3x3,
  getCachedImage,
  Homography3x3,
  renderWarpedRasterImage,
} from './rasterEngine';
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
  // === Strictly Additive Pro Tool Stage Overlays ===
  cloneSource?: Point2D | null;
  cropBox?: { x: number; y: number; width: number; height: number } | null;
  penPoints?: Point2D[];
  selectionPolygon?: Point2D[];
  selectionMaskUrl?: string | null;
  curvePullHover?: Point2D | null;
  gradientDraft?: { start: Point2D; end: Point2D } | null;
  freeTransformPivotVisible?: boolean;
  onImageLoaded?: () => void;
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

let scratchCanvasA: HTMLCanvasElement | null = null;
let scratchCanvasB: HTMLCanvasElement | null = null;

function getScratchCanvas(slot: 'A' | 'B', w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let c = slot === 'A' ? scratchCanvasA : scratchCanvasB;
  if (!c) {
    c = document.createElement('canvas');
    if (slot === 'A') scratchCanvasA = c;
    else scratchCanvasB = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const sctx = c.getContext('2d');
  if (sctx) sctx.clearRect(0, 0, w, h);
  return c;
}

export function evaluatePerspectiveCorners(
  layer: StudioLayer,
  frame: number
): [Point2D, Point2D, Point2D, Point2D] | null {
  if (!layer.perspectiveWarp) return null;
  const rest = layer.perspectiveWarp.restCorners;
  const kfs = layer.keyframes
    .filter((k) => k.perspectiveCorners && k.perspectiveCorners.length === 4)
    .sort((a, b) => a.frame - b.frame);
  if (kfs.length === 0) return rest;
  if (frame <= kfs[0].frame) return kfs[0].perspectiveCorners!;
  if (frame >= kfs[kfs.length - 1].frame) return kfs[kfs.length - 1].perspectiveCorners!;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const t = (frame - a.frame) / Math.max(1, b.frame - a.frame);
      const ca = a.perspectiveCorners!;
      const cb = b.perspectiveCorners!;
      return [0, 1, 2, 3].map((idx) => ({
        x: ca[idx].x + (cb[idx].x - ca[idx].x) * t,
        y: ca[idx].y + (cb[idx].y - ca[idx].y) * t,
      })) as [Point2D, Point2D, Point2D, Point2D];
    }
  }
  return rest;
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
    homography?: Homography3x3 | null;
    project3D?: {
      worldMat: ReturnType<typeof mat4Identity>;
      camera: Transform2D;
      sceneW: number;
      sceneH: number;
      focalLength: number;
    };
  }
) {
  const targetDeformSet =
    layer.deformerTargetStrokeIds && layer.deformerTargetStrokeIds.length > 0
      ? new Set(layer.deformerTargetStrokeIds)
      : null;

  const subLayers = options?.onlySubLayer ? [options.onlySubLayer] : SUBLAYER_ORDER;
  for (const sub of subLayers) {
    const rawStrokes = resolveShapeTweenedStrokes(layer, frame, sub, cell.art[sub] || []);
    if (!rawStrokes || rawStrokes.length === 0) continue;
    for (const stroke of rawStrokes) {
      const shouldDeform = !targetDeformSet || targetDeformSet.has(stroke.id);
      let pts = shouldDeform
        ? applyAllDeformersToStrokePoints(stroke.points, deformState)
        : stroke.points;
      if (options?.homography) {
        const H = options.homography;
        pts = pts.map((p) => {
          const mapped = applyHomographyToPoint(H, p);
          return { ...p, x: mapped.x, y: mapped.y };
        });
      }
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

      // Seam-sealing overdraw for 3D-projected filled shapes so zero hairline gaps show in 3D/export
      if (options?.project3D && adjustedStroke.kind === 'fill' && pts.length >= 3 && !options?.tintOverride) {
        const pot = paletteMap.get(adjustedStroke.colorId);
        const seamHex = adjustedStroke.customColor || pot?.color || '#3B82F6';
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, adjustedStroke.opacity * (options?.opacityMultiplier ?? 1)));
        ctx.strokeStyle = seamHex;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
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

  const anySolo = scene.layers.some(
    (l) => (l.type === 'drawing' || l.type === 'image') && l.solo
  );

  // Build render list with 3D world Z so Harmony Multiplane Depth Sorting works automatically!
  const rawDrawingLayers = [...scene.layers]
    .filter((l) => l.type === 'drawing' || l.type === 'image' || l.type === 'adjustment')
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

  // Helper that draws one drawing or image layer onto a given target Canvas2D context
  const renderSingleVisualLayer = (
    targetCtx: CanvasRenderingContext2D,
    entry: (typeof rawDrawingLayers)[number],
    alphaOverride?: number
  ) => {
    const { layer, mat4, uses3D } = entry;
    const cellId = layer.type === 'drawing' ? getExposedDrawingId(layer, frame) : null;
    const cell = cellId ? layer.drawings[cellId] : undefined;
    const hasLiveHere = options?.liveStroke && options.liveStroke.layerId === layer.id;
    const imgEl = layer.type === 'image' && layer.imageDataUrl ? getCachedImage(layer.imageDataUrl) : null;
    if (!cell && !hasLiveHere && !imgEl) return;

    const world = evaluateWorldTransform(layer, scene.layers, frame);
    const mcOffset = mc && mc.targetLayerId === layer.id ? { x: mc.x, y: mc.y } : undefined;
    const deformState = interpolateDeformerKeyframes(layer, frame, world.boneAngles, mcOffset);
    const usePerspective = workspaceView === 'camera' && (uses3D || camera3DActive);
    const perspCorners = workspaceView === 'drawing' ? null : evaluatePerspectiveCorners(layer, frame);
    let homography =
      workspaceView !== 'drawing' && layer.perspectiveWarp && perspCorners
        ? computeHomography3x3(layer.perspectiveWarp.restCorners, perspCorners)
        : null;

    // Also support real projective Perspective X / Perspective Y transform sliders in Camera/3D view
    const pxTilt = workspaceView === 'drawing' ? 0 : world.localTransform.perspectiveX || 0;
    const pyTilt = workspaceView === 'drawing' ? 0 : world.localTransform.perspectiveY || 0;
    if (!homography && (Math.abs(pxTilt) > 0.5 || Math.abs(pyTilt) > 0.5)) {
      const allCellStrokes = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];
      const tiltBounds =
        layer.type === 'image'
          ? {
              minX: 0,
              minY: 0,
              maxX: layer.imageWidth || scene.width,
              maxY: layer.imageHeight || scene.height,
            }
          : getStrokesBounds(allCellStrokes) ?? {
              minX: 0,
              minY: 0,
              maxX: scene.width,
              maxY: scene.height,
            };
      const quad = computePerspectiveQuadFromTilt(tiltBounds, pxTilt, pyTilt);
      homography = computeHomography3x3(quad.restCorners, quad.posedCorners);
    }

    targetCtx.save();
    if (workspaceView === 'camera' && !usePerspective) {
      if (cameraLayer) {
        const invCam = invertMatrix(cameraState.matrix);
        targetCtx.transform(invCam.a, invCam.b, invCam.c, invCam.d, invCam.e, invCam.f);
      }
      targetCtx.transform(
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

    targetCtx.globalCompositeOperation = layer.blendMode || 'source-over';
    let alpha = alphaOverride ?? world.opacity * (isDimmedByLightTable ? 0.25 : 1);

    // Harmony / Photoshop Layer FX
    if (layer.effect && layer.effect.enabled) {
      const fx = layer.effect;
      if (fx.type === 'blur' && fx.blurRadius > 0) {
        targetCtx.filter = `blur(${fx.blurRadius}px)`;
      } else if (fx.type === 'shadow') {
        targetCtx.shadowColor = fx.shadowColor || 'rgba(0,0,0,0.45)';
        targetCtx.shadowBlur = Math.max(4, fx.blurRadius);
        targetCtx.shadowOffsetX = fx.shadowOffsetX;
        targetCtx.shadowOffsetY = fx.shadowOffsetY;
      } else if (fx.type === 'glow') {
        targetCtx.shadowColor = fx.glowColor || '#F59E0B';
        targetCtx.shadowBlur = Math.max(8, fx.glowStrength * 2);
        targetCtx.shadowOffsetX = 0;
        targetCtx.shadowOffsetY = 0;
      } else if (fx.type === 'transparency') {
        alpha *= fx.alphaScale;
      } else if (fx.type === 'colorScale') {
        targetCtx.filter = `brightness(${fx.redScale}) saturate(${fx.greenScale})`;
      } else if (fx.type === 'hueSat') {
        targetCtx.filter = `hue-rotate(${fx.hueRotate ?? 0}deg) saturate(${fx.saturate ?? 1}) contrast(${fx.contrast ?? 1})`;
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

    // Raster / PNG Image Layer rendering (supports Perspective Warp + Puppet/Mesh/Bone Warps!)
    if (imgEl) {
      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
      const iw = layer.imageWidth || imgEl.naturalWidth || scene.width;
      const ih = layer.imageHeight || imgEl.naturalHeight || scene.height;
      const needsMeshWarp =
        Boolean(homography) ||
        deformState.puppetPins.length > 0 ||
        Boolean(deformState.meshGrid && deformState.meshPosed) ||
        deformState.posedBones.length > 0 ||
        Boolean(deformState.envelopePosed) ||
        Boolean(deformState.curvePosedTable);

      if (needsMeshWarp) {
        renderWarpedRasterImage(
          targetCtx,
          imgEl,
          iw,
          ih,
          (pt) => {
            const deformed = applyAllDeformersToStrokePoints(
              [{ x: pt.x, y: pt.y, pressure: 1 }],
              deformState
            )[0];
            return homography ? applyHomographyToPoint(homography, deformed) : { x: deformed.x, y: deformed.y };
          },
          10
        );
      } else {
        targetCtx.drawImage(imgEl, 0, 0, iw, ih);
      }
      targetCtx.restore();
    }

    // Keep 2D Drawing page pure flat 2D (no 3D VFX extrusion/particles on flat drawing desk)
    const vfx3D = workspaceView === 'drawing' ? null : layer.vfx3D?.enabled ? layer.vfx3D : null;
    const scaleZ = world.localTransform.scaleZ ?? 1;

    // 3D VFX Rim Glow
    if (vfx3D && vfx3D.glowIntensity > 0 && (!layer.effect || !layer.effect.enabled)) {
      targetCtx.shadowColor = vfx3D.glowColor || '#38BDF8';
      targetCtx.shadowBlur = Math.max(4, vfx3D.glowIntensity * 0.45);
      targetCtx.shadowOffsetX = 0;
      targetCtx.shadowOffsetY = 0;
    }

    // 3D VFX Extrude Depth Slices behind vector artwork
    if (vfx3D && vfx3D.extrudeDepth > 0 && cell) {
      const slices = Math.max(1, Math.min(10, Math.round((vfx3D.extrudeDepth * scaleZ) / 4)));
      const totalDepth = vfx3D.extrudeDepth * scaleZ * 1.8;
      for (let s = slices; s >= 1; s--) {
        const zOff = (s / slices) * totalDepth;
        if (project3DConfig) {
          drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
            tintOverride: '#1E293B',
            opacityMultiplier: alpha * (0.18 + (1 - s / slices) * 0.22),
            showInvisibleStrokes: false,
            homography,
            project3D: {
              ...project3DConfig,
              worldMat: mat4Multiply(project3DConfig.worldMat, mat4Translate(0, 0, zOff)),
            },
          });
        } else {
          targetCtx.save();
          targetCtx.translate(s * 1.4, s * 1.4);
          drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
            tintOverride: '#1E293B',
            opacityMultiplier: alpha * 0.22,
            showInvisibleStrokes: false,
            homography,
          });
          targetCtx.restore();
        }
      }
    }

    // 3D VFX Chromatic Aberration Split
    if (vfx3D && vfx3D.chromaticAberration > 0 && cell) {
      const shift = vfx3D.chromaticAberration * 0.7;
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'screen';
      if (project3DConfig) {
        drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
          tintOverride: '#EF4444',
          opacityMultiplier: alpha * 0.4,
          homography,
          project3D: {
            ...project3DConfig,
            worldMat: mat4Multiply(project3DConfig.worldMat, mat4Translate(-shift, 0, -1)),
          },
        });
        drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
          tintOverride: '#06B6D4',
          opacityMultiplier: alpha * 0.4,
          homography,
          project3D: {
            ...project3DConfig,
            worldMat: mat4Multiply(project3DConfig.worldMat, mat4Translate(shift, 0, -1)),
          },
        });
      } else {
        targetCtx.save();
        targetCtx.translate(-shift, 0);
        drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
          tintOverride: '#EF4444',
          opacityMultiplier: alpha * 0.4,
          homography,
        });
        targetCtx.restore();
        targetCtx.save();
        targetCtx.translate(shift, 0);
        drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
          tintOverride: '#06B6D4',
          opacityMultiplier: alpha * 0.4,
          homography,
        });
        targetCtx.restore();
      }
      targetCtx.restore();
    }

    if (cell) {
      drawDrawingCell(targetCtx, layer, frame, cell, paletteMap, deformState, {
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes && layer.id === activeLayerId,
        homography,
        project3D: project3DConfig,
      });
    }

    // 3D VFX Volumetric Light & Animated Particles (renders in Camera & Exported Video!)
    if (vfx3D) {
      const allLayerStrokes = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];
      const b = getStrokesBounds(allLayerStrokes) ?? {
        minX: scene.width * 0.25,
        minY: scene.height * 0.25,
        maxX: scene.width * 0.75,
        maxY: scene.height * 0.75,
        width: scene.width * 0.5,
        height: scene.height * 0.5,
        cx: scene.width * 0.5,
        cy: scene.height * 0.5,
      };

      if (vfx3D.lightIntensity > 2) {
        const centerPt = project3DConfig
          ? projectWorldPoint3D(
              applyMat4ToPoint3D(project3DConfig.worldMat, { x: b.cx, y: b.cy, z: 0 }),
              project3DConfig.camera,
              project3DConfig.sceneW,
              project3DConfig.sceneH,
              project3DConfig.focalLength
            )
          : { x: b.cx, y: b.cy };
        const angRad = ((vfx3D.lightAngle || -35) * Math.PI) / 180;
        const grad = targetCtx.createRadialGradient(
          centerPt.x + Math.cos(angRad) * 180,
          centerPt.y + Math.sin(angRad) * 180,
          10,
          centerPt.x,
          centerPt.y,
          Math.max(160, Math.max(b.width, b.height) * 0.9)
        );
        grad.addColorStop(0, `rgba(255, 250, 225, ${(vfx3D.lightIntensity / 100) * 0.3})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        targetCtx.save();
        targetCtx.shadowBlur = 0;
        targetCtx.globalCompositeOperation = 'screen';
        targetCtx.fillStyle = grad;
        targetCtx.beginPath();
        targetCtx.arc(centerPt.x, centerPt.y, Math.max(160, Math.max(b.width, b.height)), 0, Math.PI * 2);
        targetCtx.fill();
        targetCtx.restore();
      }

      if (vfx3D.preset !== 'none') {
        const particles = computeDeterministic3DParticles(vfx3D, frame, b);
        targetCtx.save();
        targetCtx.shadowBlur = 0;
        targetCtx.globalCompositeOperation =
          vfx3D.preset === 'snow' || vfx3D.preset === 'rain' ? 'source-over' : 'lighter';
        for (const pt of particles) {
          let sx = pt.x;
          let sy = pt.y;
          let sc = 1;
          if (project3DConfig) {
            const p3 = projectWorldPoint3D(
              applyMat4ToPoint3D(project3DConfig.worldMat, { x: pt.x, y: pt.y, z: pt.z }),
              project3DConfig.camera,
              project3DConfig.sceneW,
              project3DConfig.sceneH,
              project3DConfig.focalLength
            );
            sx = p3.x;
            sy = p3.y;
            sc = p3.scale;
          }
          targetCtx.globalAlpha = Math.max(0.05, Math.min(1, pt.alpha * alpha));
          targetCtx.fillStyle = pt.color;
          targetCtx.strokeStyle = pt.color;
          if (vfx3D.preset === 'rain' || vfx3D.preset === 'sparks') {
            targetCtx.lineWidth = Math.max(1, pt.size * 0.7 * sc);
            targetCtx.beginPath();
            targetCtx.moveTo(sx, sy);
            targetCtx.lineTo(sx - pt.vx * sc, sy - pt.vy * sc);
            targetCtx.stroke();
          } else {
            targetCtx.beginPath();
            targetCtx.arc(sx, sy, Math.max(1.2, pt.size * sc), 0, Math.PI * 2);
            targetCtx.fill();
          }
        }
        targetCtx.restore();
      }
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
      renderVectorStroke(targetCtx, options.liveStroke.stroke, paletteMap, {
        overridePoints: livePts,
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes,
      });
    }

    targetCtx.restore();
  };

  // 2. Main visible layers (2D fast path, 3D multiplane, Raster PNG, Clipping Masks, Layer Masks, Adjustment Layers)
  const entryById = new Map(rawDrawingLayers.map((e) => [e.layer.id, e]));

  for (const entry of rawDrawingLayers) {
    const { layer } = entry;
    if (!layer.visible) continue;
    if (anySolo && !layer.solo && layer.type !== 'adjustment') continue;
    if (
      workspaceView === 'drawing' &&
      layer.in3DSpace &&
      layer.id !== activeLayerId
    ) {
      continue;
    }
    if (
      workspaceView === 'drawing' &&
      activeLayerId &&
      layer.id !== activeLayerId &&
      !options?.lightTable &&
      layer.type !== 'adjustment'
    ) {
      continue;
    }

    // Non-Destructive Photoshop Adjustment Layer (Hue/Saturation, Solid Color, Brightness/Contrast)
    if (layer.type === 'adjustment' && layer.adjustment) {
      const adj = layer.adjustment;
      const buf = getScratchCanvas('A', scene.width, scene.height);
      if (buf) {
        const bctx = buf.getContext('2d');
        if (bctx) {
          bctx.save();
          if (adj.kind === 'hueSat') {
            const sat = Math.max(0, 1 + adj.saturation / 100);
            const lit = Math.max(0.1, 1 + adj.lightness / 100);
            bctx.filter = `hue-rotate(${adj.hue}deg) saturate(${sat}) brightness(${lit})`;
            bctx.drawImage(ctx.canvas, 0, 0, scene.width, scene.height);
          } else if (adj.kind === 'brightnessContrast') {
            const br = Math.max(0.1, 1 + adj.brightness / 100);
            const ct = Math.max(0.1, 1 + adj.contrast / 100);
            bctx.filter = `brightness(${br}) contrast(${ct})`;
            bctx.drawImage(ctx.canvas, 0, 0, scene.width, scene.height);
          } else if (adj.kind === 'solidColor') {
            bctx.fillStyle = adj.solidColor || '#3B82F6';
            bctx.fillRect(0, 0, scene.width, scene.height);
          }
          bctx.restore();

          // Restrict strictly to Layer Mask (from Magic Wand / Color Range / Lasso!) if present
          if (layer.maskDataUrl) {
            const maskImg = getCachedImage(layer.maskDataUrl);
            if (maskImg) {
              bctx.save();
              bctx.globalCompositeOperation = layer.maskInverted ? 'destination-out' : 'destination-in';
              bctx.drawImage(maskImg, 0, 0, scene.width, scene.height);
              bctx.restore();
            }
          }

          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, adj.opacity));
          ctx.globalCompositeOperation = adj.kind === 'solidColor' ? 'color' : layer.blendMode || 'source-over';
          ctx.drawImage(buf, 0, 0, scene.width, scene.height);
          ctx.restore();
        }
      }
      continue;
    }

    const needsClipping = Boolean(layer.clippedToLayerId && entryById.has(layer.clippedToLayerId));
    const needsMask = Boolean(layer.maskDataUrl);

    if (!needsClipping && !needsMask) {
      renderSingleVisualLayer(ctx, entry);
    } else {
      const layerBuf = getScratchCanvas('A', scene.width, scene.height);
      const maskBuf = getScratchCanvas('B', scene.width, scene.height);
      if (layerBuf && maskBuf) {
        const lctx = layerBuf.getContext('2d');
        const mctx = maskBuf.getContext('2d');
        if (lctx && mctx) {
          renderSingleVisualLayer(lctx, entry);

          // Apply Photoshop Clipping Mask against base layer (e.g. Iris clipped to Eye White Sclera!)
          if (needsClipping && layer.clippedToLayerId) {
            const baseEntry = entryById.get(layer.clippedToLayerId);
            if (baseEntry) {
              renderSingleVisualLayer(mctx, baseEntry, 1);
              lctx.save();
              lctx.globalCompositeOperation = 'destination-in';
              lctx.drawImage(maskBuf, 0, 0, scene.width, scene.height);
              lctx.restore();
            }
          }

          // Apply Layer Mask PNG (Select & Mask)
          if (needsMask && layer.maskDataUrl) {
            const maskImg = getCachedImage(layer.maskDataUrl);
            if (maskImg) {
              lctx.save();
              lctx.globalCompositeOperation = layer.maskInverted ? 'destination-out' : 'destination-in';
              lctx.drawImage(maskImg, 0, 0, scene.width, scene.height);
              lctx.restore();
            }
          }

          ctx.save();
          ctx.globalCompositeOperation = layer.blendMode || 'source-over';
          ctx.drawImage(layerBuf, 0, 0, scene.width, scene.height);
          ctx.restore();
        }
      }
    }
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
  overlays: StageRenderOverlays,
  theme: 'dark' | 'light' = 'dark'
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

  ctx.fillStyle =
    theme === 'light'
      ? workspaceView === 'drawing'
        ? '#E4E7EE'
        : '#DCE1EA'
      : workspaceView === 'drawing'
        ? '#36363B'
        : '#3C3C42';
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

  // === Interactive Tool & Deformer Overlays (strictly hidden when active layer is locked) ===
  const activeLayer = scene.layers.find((l) => l.id === overlays.activeLayerId);
  if (activeLayer && !activeLayer.locked) {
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
          x: wAtF.localTransform.pivotX || scene.width * 0.5,
          y: wAtF.localTransform.pivotY || scene.height * 0.5,
        });
        if (f === 1) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const kf of activeLayer.keyframes) {
        const wAtKf = evaluateWorldTransform(activeLayer, scene.layers, kf.frame);
        const pt = applyMatrix(wAtKf.matrix, {
          x: wAtKf.localTransform.pivotX || scene.width * 0.5,
          y: wAtKf.localTransform.pivotY || scene.height * 0.5,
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

    // Universal Instant Selection 8-Handle Bounding Box + Top Rotation Handle!
    // Shown automatically whenever drawn strokes are selected (or for unified Single Objects!)
    const showSelectionBox =
      cell &&
      (overlays.selectedStrokeIds.length > 0 || Boolean(activeLayer.isUnifiedObject)) &&
      overlays.activeTool !== 'transform' &&
      overlays.activeTool !== 'freeTransform' &&
      overlays.activeTool !== 'contour' &&
      overlays.activeTool !== 'centerline' &&
      overlays.activeTool !== 'cropTool';

    if (showSelectionBox && cell) {
      const allCellStrokes = [
        ...cell.art.underlay,
        ...cell.art.colour,
        ...cell.art.line,
        ...cell.art.overlay,
      ];
      const selected = activeLayer.isUnifiedObject
        ? allCellStrokes
        : allCellStrokes.filter((s) => overlays.selectedStrokeIds.includes(s.id));
      const b = getStrokesBounds(selected);
      if (b) {
        const pad = 6;
        const x0 = b.minX - pad;
        const y0 = b.minY - pad;
        const x1 = b.maxX + pad;
        const y1 = b.maxY + pad;
        const cx = (x0 + x1) * 0.5;
        const cy = (y0 + y1) * 0.5;

        ctx.save();
        ctx.strokeStyle = activeLayer.isUnifiedObject ? '#22C55E' : '#38BDF8';
        ctx.lineWidth = 1.6 / view.zoom;
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);

        // 8 Resize Handles (NW, N, NE, E, SE, S, SW, W)
        const handles8: Point2D[] = [
          { x: x0, y: y0 },
          { x: cx, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: cy },
          { x: x1, y: y1 },
          { x: cx, y: y1 },
          { x: x0, y: y1 },
          { x: x0, y: cy },
        ];
        const hs = 8 / view.zoom;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = activeLayer.isUnifiedObject ? '#16A34A' : '#0284C7';
        ctx.lineWidth = 1.5 / view.zoom;
        for (const h of handles8) {
          ctx.fillRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
          ctx.strokeRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
        }

        // Top Rotation Stalk + Circular Rotation Handle
        const rotY = y0 - 28 / view.zoom;
        ctx.strokeStyle = activeLayer.isUnifiedObject ? '#22C55E' : '#38BDF8';
        ctx.beginPath();
        ctx.moveTo(cx, y0);
        ctx.lineTo(cx, rotY);
        ctx.stroke();

        ctx.fillStyle = activeLayer.isUnifiedObject ? '#22C55E' : '#38BDF8';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.beginPath();
        ctx.arc(cx, rotY, 6 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Drawing Name Tag at bottom-left of bounding box (pure clean studio text, zero emoji)
        ctx.font = `600 ${Math.max(10, 11 / view.zoom)}px Inter, sans-serif`;
        const badges = [
          activeLayer.isUnifiedObject ? '[1 Object]' : '',
          activeLayer.in3DSpace ? '[3D]' : '',
          activeLayer.rigLocked ? '[Rigged]' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const tagText = badges ? `${activeLayer.name} ${badges}` : activeLayer.name;
        const tw = ctx.measureText(tagText).width + 10 / view.zoom;
        const th = 16 / view.zoom;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fillRect(x0, y1 + 4 / view.zoom, tw, th);
        ctx.fillStyle = activeLayer.isUnifiedObject ? '#86EFAC' : '#7DD3FC';
        ctx.fillText(tagText, x0 + 5 / view.zoom, y1 + 15.5 / view.zoom);
        ctx.restore();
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

    // === STRICTLY ADDITIVE PRO TOOL OVERLAYS ===
    // 1. Free Transform (Ctrl+T) with 8 Handles + Draggable Reference Pivot Crosshair
    if (overlays.activeTool === 'freeTransform') {
      const allStrokes = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];
      const b =
        activeLayer.type === 'image'
          ? {
              minX: 0,
              minY: 0,
              maxX: activeLayer.imageWidth || scene.width,
              maxY: activeLayer.imageHeight || scene.height,
              width: activeLayer.imageWidth || scene.width,
              height: activeLayer.imageHeight || scene.height,
              cx: (activeLayer.imageWidth || scene.width) * 0.5,
              cy: (activeLayer.imageHeight || scene.height) * 0.5,
            }
          : getStrokesBounds(allStrokes) ?? {
              minX: scene.width * 0.3,
              minY: scene.height * 0.3,
              maxX: scene.width * 0.7,
              maxY: scene.height * 0.7,
              width: scene.width * 0.4,
              height: scene.height * 0.4,
              cx: scene.width * 0.5,
              cy: scene.height * 0.5,
            };

      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.6 / view.zoom;
      ctx.strokeRect(b.minX, b.minY, b.width, b.height);
      const handles8: Point2D[] = [
        { x: b.minX, y: b.minY },
        { x: b.cx, y: b.minY },
        { x: b.maxX, y: b.minY },
        { x: b.maxX, y: b.cy },
        { x: b.maxX, y: b.maxY },
        { x: b.cx, y: b.maxY },
        { x: b.minX, y: b.maxY },
        { x: b.minX, y: b.cy },
      ];
      const hs = 7 / view.zoom;
      ctx.fillStyle = '#FFFFFF';
      for (const h of handles8) {
        ctx.fillRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
        ctx.strokeRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
      }
      // Rotation handle above top center
      const rotH = { x: b.cx, y: b.minY - 28 / view.zoom };
      ctx.beginPath();
      ctx.moveTo(b.cx, b.minY);
      ctx.lineTo(rotH.x, rotH.y);
      ctx.stroke();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(rotH.x, rotH.y, 5.5 / view.zoom, 0, Math.PI * 2);
      ctx.fill();

      // Custom Draggable Reference Pivot Crosshair (for joint rotation!)
      if (overlays.freeTransformPivotVisible !== false) {
        const px = world.localTransform.pivotX || b.cx;
        const py = world.localTransform.pivotY || b.cy;
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.2 / view.zoom;
        ctx.beginPath();
        ctx.arc(px, py, 9 / view.zoom, 0, Math.PI * 2);
        ctx.moveTo(px - 14 / view.zoom, py);
        ctx.lineTo(px + 14 / view.zoom, py);
        ctx.moveTo(px, py - 14 / view.zoom);
        ctx.lineTo(px, py + 14 / view.zoom);
        ctx.stroke();
      }
    }

    // 2. Perspective Warp (4-Corner Homography Quad)
    if (overlays.activeTool === 'perspectiveWarp' && activeLayer.perspectiveWarp) {
      const quad = evaluatePerspectiveCorners(activeLayer, frame) ?? activeLayer.perspectiveWarp.restCorners;
      ctx.strokeStyle = '#E879F9';
      ctx.lineWidth = 2 / view.zoom;
      ctx.beginPath();
      quad.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();

      // Perspective inner 3x3 guide lines
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.45)';
      ctx.lineWidth = 1 / view.zoom;
      ctx.setLineDash([4 / view.zoom, 3 / view.zoom]);
      for (let t of [0.33, 0.67]) {
        const top = { x: quad[0].x + (quad[1].x - quad[0].x) * t, y: quad[0].y + (quad[1].y - quad[0].y) * t };
        const bot = { x: quad[3].x + (quad[2].x - quad[3].x) * t, y: quad[3].y + (quad[2].y - quad[3].y) * t };
        const lft = { x: quad[0].x + (quad[3].x - quad[0].x) * t, y: quad[0].y + (quad[3].y - quad[0].y) * t };
        const rgt = { x: quad[1].x + (quad[2].x - quad[1].x) * t, y: quad[1].y + (quad[2].y - quad[1].y) * t };
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(bot.x, bot.y);
        ctx.moveTo(lft.x, lft.y);
        ctx.lineTo(rgt.x, rgt.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const p of quad) {
        ctx.fillStyle = '#E879F9';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8 / view.zoom;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 3. IK Bone Chain Overlay (FABRIK End-Effector Target)
    if (overlays.activeTool === 'ikBone' && deformState.posedBones.length > 0) {
      for (const pb of deformState.posedBones) {
        ctx.strokeStyle = '#FB923C';
        ctx.lineWidth = 2.5 / view.zoom;
        ctx.beginPath();
        ctx.moveTo(pb.posedStart.x, pb.posedStart.y);
        ctx.lineTo(pb.posedEnd.x, pb.posedEnd.y);
        ctx.stroke();
        ctx.fillStyle = '#FB923C';
        ctx.beginPath();
        ctx.arc(pb.posedStart.x, pb.posedStart.y, 5.5 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        // IK target ring at tip
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2 / view.zoom;
        ctx.beginPath();
        ctx.arc(pb.posedEnd.x, pb.posedEnd.y, 8 / view.zoom, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 4. Liquify Freeze Mask red tint overlay
    if (
      (overlays.activeTool === 'freezeMask' || overlays.activeTool === 'liquify') &&
      activeLayer.freezeMaskDataUrl
    ) {
      const fImg = getCachedImage(activeLayer.freezeMaskDataUrl, overlays.onImageLoaded);
      if (fImg) {
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.drawImage(fImg, 0, 0, scene.width, scene.height);
        ctx.restore();
      }
    }

    // 5. Direct Curve Pull Hover Curve Indicator
    if (overlays.activeTool === 'curvePull' && overlays.curvePullHover) {
      const p = overlays.curvePullHover;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2 / view.zoom;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 7 / view.zoom, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3 / view.zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Pen Bezier / Polygonal Lasso Draft Path
    if (overlays.penPoints && overlays.penPoints.length > 0) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.6 / view.zoom;
      ctx.beginPath();
      overlays.penPoints.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
      for (const p of overlays.penPoints) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#0284C7';
        const s = 6 / view.zoom;
        ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
        ctx.strokeRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
      }
    }

    // 7. Active Selection Polygon / Mask Marching Ants
    if (overlays.selectionPolygon && overlays.selectionPolygon.length >= 3) {
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.6 / view.zoom;
      ctx.beginPath();
      overlays.selectionPolygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = '#06B6D4';
      ctx.setLineDash([5 / view.zoom, 4 / view.zoom]);
      ctx.stroke();
      ctx.restore();
    }
    if (overlays.selectionMaskUrl) {
      const sImg = getCachedImage(overlays.selectionMaskUrl, overlays.onImageLoaded);
      if (sImg) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.drawImage(sImg, 0, 0, scene.width, scene.height);
        ctx.restore();
      }
    }

    // 8. Clone Stamp Source Crosshair
    if (overlays.activeTool === 'cloneStamp' && overlays.cloneSource) {
      const cs = overlays.cloneSource;
      ctx.strokeStyle = '#22C55E';
      ctx.lineWidth = 1.8 / view.zoom;
      ctx.beginPath();
      ctx.arc(cs.x, cs.y, 8 / view.zoom, 0, Math.PI * 2);
      ctx.moveTo(cs.x - 12 / view.zoom, cs.y);
      ctx.lineTo(cs.x + 12 / view.zoom, cs.y);
      ctx.moveTo(cs.x, cs.y - 12 / view.zoom);
      ctx.lineTo(cs.x, cs.y + 12 / view.zoom);
      ctx.stroke();
    }

    // 9. Gradient Draft Arrow
    if (overlays.gradientDraft) {
      const { start, end } = overlays.gradientDraft;
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2 / view.zoom;
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(start.x, start.y, 5 / view.zoom, 0, Math.PI * 2);
      ctx.arc(end.x, end.y, 5 / view.zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // === CROSS-DRAWING MULTI-LAYER BONE RIG OVERLAYS (Shows ALL rigged layers + permanent parent-child joint locks!) ===
  if (overlays.activeTool === 'bone' || overlays.activeTool === 'ikBone') {
    const byId = new Map(scene.layers.map((l) => [l.id, l]));
    for (const layer of scene.layers) {
      if (!layer.visible || layer.bones.length === 0) continue;
      const wLayer = evaluateWorldTransform(layer, scene.layers, frame);
      const dLayer = interpolateDeformerKeyframes(layer, frame, wLayer.boneAngles);

      // Draw non-active layers' bones softly so user can see & click the full character skeleton across drawings
      if (layer.id !== overlays.activeLayerId) {
        ctx.save();
        if (workspaceView === 'camera') {
          ctx.transform(
            wLayer.matrix.a,
            wLayer.matrix.b,
            wLayer.matrix.c,
            wLayer.matrix.d,
            wLayer.matrix.e,
            wLayer.matrix.f
          );
        }
        for (const pb of dLayer.posedBones) {
          const dx = pb.posedEnd.x - pb.posedStart.x;
          const dy = pb.posedEnd.y - pb.posedStart.y;
          const len = Math.hypot(dx, dy);
          if (len > 2) {
            const nx = -dy / len;
            const ny = dx / len;
            const halfW = Math.min(8 / view.zoom, len * 0.12);
            const midX = pb.posedStart.x + dx * 0.22;
            const midY = pb.posedStart.y + dy * 0.22;
            ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
            ctx.lineWidth = 1.6 / view.zoom;
            ctx.beginPath();
            ctx.moveTo(pb.posedStart.x, pb.posedStart.y);
            ctx.lineTo(midX + nx * halfW, midY + ny * halfW);
            ctx.lineTo(pb.posedEnd.x, pb.posedEnd.y);
            ctx.lineTo(midX - nx * halfW, midY - ny * halfW);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc(pb.posedStart.x, pb.posedStart.y, 4.5 / view.zoom, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw glowing gold parent-child joint-lock connector between this rigged child and its parent bone!
      if (layer.parentId && layer.rigParentBoneId) {
        const parentLayer = byId.get(layer.parentId);
        if (parentLayer && parentLayer.bones.length > 0) {
          const wParent = evaluateWorldTransform(parentLayer, scene.layers, frame);
          const dParent = interpolateDeformerKeyframes(parentLayer, frame, wParent.boneAngles);
          const pBone =
            dParent.posedBones.find((pb) => pb.bone.id === layer.rigParentBoneId) ??
            dParent.posedBones[dParent.posedBones.length - 1];
          const cBone = dLayer.posedBones[0];
          if (pBone && cBone) {
            const parentTipStage = applyMatrix(wParent.matrix, pBone.posedEnd);
            const childRootStage = applyMatrix(wLayer.matrix, cBone.posedStart);
            ctx.save();
            ctx.strokeStyle = '#FACC15';
            ctx.lineWidth = 2 / view.zoom;
            ctx.setLineDash([4 / view.zoom, 3 / view.zoom]);
            ctx.beginPath();
            ctx.moveTo(parentTipStage.x, parentTipStage.y);
            ctx.lineTo(childRootStage.x, childRootStage.y);
            ctx.stroke();
            ctx.setLineDash([]);
            // Joint Lock Ring at child root
            ctx.strokeStyle = '#FACC15';
            ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
            ctx.beginPath();
            ctx.arc(childRootStage.x, childRootStage.y, 9 / view.zoom, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }
  }

  // 10. Crop & Artboard Frame Overlay (Stage Space)
  if (overlays.activeTool === 'cropTool' && overlays.cropBox) {
    const c = overlays.cropBox;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(0, 0, scene.width, Math.max(0, c.y));
    ctx.fillRect(0, c.y + c.height, scene.width, Math.max(0, scene.height - (c.y + c.height)));
    ctx.fillRect(0, c.y, Math.max(0, c.x), c.height);
    ctx.fillRect(c.x + c.width, c.y, Math.max(0, scene.width - (c.x + c.width)), c.height);

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2 / view.zoom;
    ctx.strokeRect(c.x, c.y, c.width, c.height);
    // Rule of thirds lines inside crop box
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1 / view.zoom;
    ctx.beginPath();
    ctx.moveTo(c.x + c.width / 3, c.y);
    ctx.lineTo(c.x + c.width / 3, c.y + c.height);
    ctx.moveTo(c.x + (c.width * 2) / 3, c.y);
    ctx.lineTo(c.x + (c.width * 2) / 3, c.y + c.height);
    ctx.moveTo(c.x, c.y + c.height / 3);
    ctx.lineTo(c.x + c.width, c.y + c.height / 3);
    ctx.moveTo(c.x, c.y + (c.height * 2) / 3);
    ctx.lineTo(c.x + c.width, c.y + (c.height * 2) / 3);
    ctx.stroke();
    ctx.restore();
  }

  // Brush / Eraser / Liquify / PS Retouch cursor reticle (hidden when active layer is locked)
  if (
    activeLayer &&
    !activeLayer.locked &&
    overlays.cursorPos &&
    (overlays.activeTool === 'brush' ||
      overlays.activeTool === 'pencil' ||
      overlays.activeTool === 'eraser' ||
      overlays.activeTool === 'liquify' ||
      overlays.activeTool === 'smudge' ||
      overlays.activeTool === 'cloneStamp' ||
      overlays.activeTool === 'spotHeal' ||
      overlays.activeTool === 'mixerBrush' ||
      overlays.activeTool === 'freezeMask')
  ) {
    ctx.strokeStyle =
      overlays.activeTool === 'eraser' || overlays.activeTool === 'freezeMask'
        ? '#EF4444'
        : overlays.activeTool === 'liquify'
          ? '#A855F7'
          : overlays.activeTool === 'cloneStamp'
            ? '#22C55E'
            : overlays.activeTool === 'spotHeal'
              ? '#F59E0B'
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
