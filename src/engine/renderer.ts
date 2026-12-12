import { renderVectorStroke } from './brushEngine';
import {
  applyMatrix,
  deformStrokePoints,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
  invertMatrix,
  Matrix2D,
  PosedBone,
  solveBoneChain,
} from './math';
import {
  AnimationScene,
  ArtSubLayerId,
  ColourPot,
  DrawingCell,
  OnionSkinConfig,
  Point2D,
  StageViewSettings,
  StudioLayer,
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
  // Translate to center -> rotate+scale -> translate(-sceneW/2, -sceneH/2)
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

function drawDrawingCell(
  ctx: CanvasRenderingContext2D,
  cell: DrawingCell,
  paletteMap: Map<string, ColourPot>,
  posedBones: PosedBone[],
  options?: {
    tintOverride?: string;
    opacityMultiplier?: number;
    showInvisibleStrokes?: boolean;
    onlySubLayer?: ArtSubLayerId;
  }
) {
  const subLayers = options?.onlySubLayer ? [options.onlySubLayer] : SUBLAYER_ORDER;
  for (const sub of subLayers) {
    const strokes = cell.art[sub];
    if (!strokes || strokes.length === 0) continue;
    for (const stroke of strokes) {
      const deformed = posedBones.length > 0 ? deformStrokePoints(stroke.points, posedBones) : stroke.points;
      renderVectorStroke(ctx, stroke, paletteMap, {
        overridePoints: deformed,
        tintOverride: options?.tintOverride,
        opacityMultiplier: options?.opacityMultiplier,
        showInvisibleStrokes: options?.showInvisibleStrokes,
      });
    }
  }
}

function drawHarmonyFieldChart(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
) {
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
  // Center crosshair (Harmony Field Chart 0,0)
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

function drawSafeAreas(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  // Action Safe (90%)
  ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
  // Title Safe (80%)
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
 * Renders the composited scene frame directly onto a target canvas context (used for both live stage & PNG/WebM export).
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
    liveStroke?: { layerId: string; subLayer: ArtSubLayerId; stroke: VectorStroke } | null;
  }
) {
  const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
  const workspaceView = options?.workspaceView ?? 'camera';
  const activeLayerId = options?.activeLayerId;

  // Stage background
  if (options?.transparentBg) {
    drawCheckerboard(ctx, scene.width, scene.height);
  } else {
    ctx.fillStyle = scene.backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, scene.width, scene.height);
  }

  // Camera transform (only in Camera View)
  const cameraLayer = scene.layers.find((l) => l.type === 'camera' && l.visible);
  ctx.save();
  if (workspaceView === 'camera' && cameraLayer) {
    const camWorld = evaluateWorldTransform(cameraLayer, scene.layers, frame);
    const invCam = invertMatrix(camWorld.matrix);
    ctx.transform(invCam.a, invCam.b, invCam.c, invCam.d, invCam.e, invCam.f);
  }

  const anySolo = scene.layers.some((l) => l.type === 'drawing' && l.solo);

  // Render drawing layers from bottom to top (Harmony Timeline top = foreground, bottom = background)
  const drawingLayers = [...scene.layers]
    .filter((l) => l.type === 'drawing')
    .reverse();

  // 1. Onion Skin pass (behind active layer)
  if (options?.onionSkin?.enabled && activeLayerId) {
    const activeLayer = scene.layers.find((l) => l.id === activeLayerId && l.type === 'drawing');
    if (activeLayer) {
      const os = options.onionSkin;
      const offsets: Array<{ f: number; tint?: string; dist: number }> = [];
      for (let d = os.prevFrames; d >= 1; d--) {
        const pf = frame - d;
        if (pf >= 1) {
          offsets.push({
            f: pf,
            tint: os.tintMode === 'redGreen' ? '#DC2626' : undefined,
            dist: d,
          });
        }
      }
      for (let d = 1; d <= os.nextFrames; d++) {
        const nf = frame + d;
        if (nf <= scene.totalFrames) {
          offsets.push({
            f: nf,
            tint: os.tintMode === 'redGreen' ? '#16A34A' : undefined,
            dist: d,
          });
        }
      }

      for (const item of offsets) {
        const cellId = getExposedDrawingId(activeLayer, item.f);
        if (!cellId) continue;
        const cell = activeLayer.drawings[cellId];
        if (!cell) continue;

        const world = evaluateWorldTransform(activeLayer, scene.layers, item.f);
        const posedBones = solveBoneChain(activeLayer.bones, world.boneAngles);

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
        drawDrawingCell(ctx, cell, paletteMap, posedBones, {
          tintOverride: item.tint,
          opacityMultiplier: Math.max(0.08, fade),
          showInvisibleStrokes: false,
        });
        ctx.restore();
      }
    }
  }

  // 2. Main visible drawing layers
  for (const layer of drawingLayers) {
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
    const posedBones = solveBoneChain(layer.bones, world.boneAngles);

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

    const isDimmedByLightTable =
      Boolean(options?.lightTable) && Boolean(activeLayerId) && layer.id !== activeLayerId;

    ctx.globalCompositeOperation = layer.blendMode || 'source-over';
    let alpha = world.opacity * (isDimmedByLightTable ? 0.25 : 1);

    // Apply attached Harmony Layer FX (Blur / Shadow / Glow / Transparency)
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
      }
    }

    if (cell) {
      drawDrawingCell(ctx, cell, paletteMap, posedBones, {
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes && layer.id === activeLayerId,
      });
    }

    if (hasLiveHere && options?.liveStroke) {
      renderVectorStroke(ctx, options.liveStroke.stroke, paletteMap, {
        opacityMultiplier: alpha,
        showInvisibleStrokes: options?.showInvisibleStrokes,
      });
    }

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Full interactive Stage Renderer (Viewport background + Camera Stage + Interactive Tool Gizmos).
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

  // Harmony dark studio surround around stage paper
  ctx.fillStyle = workspaceView === 'drawing' ? '#36363B' : '#3C3C42';
  ctx.fillRect(0, 0, cssW, cssH);

  const vpMatrix = computeViewportTransform(cssW, cssH, scene.width, scene.height, view);

  ctx.save();
  ctx.transform(vpMatrix.a, vpMatrix.b, vpMatrix.c, vpMatrix.d, vpMatrix.e, vpMatrix.f);

  // Subtle stage drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = scene.backgroundColor || '#FFFFFF';
  ctx.fillRect(0, 0, scene.width, scene.height);
  ctx.restore();

  // Clip stage contents when Camera Mask is on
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
    liveStroke: overlays.liveStroke
      ? {
          layerId: overlays.activeLayerId,
          subLayer: overlays.activeSubLayer,
          stroke: overlays.liveStroke,
        }
      : null,
  });

  if (view.showGrid) {
    drawHarmonyFieldChart(ctx, scene.width, scene.height);
  }
  if (view.showSafeAreas) {
    drawSafeAreas(ctx, scene.width, scene.height);
  }
  ctx.restore();

  // Stage Camera Frame Border
  ctx.strokeStyle = workspaceView === 'camera' ? '#18181B' : '#52525B';
  ctx.lineWidth = 1.5 / Math.max(0.2, view.zoom);
  ctx.strokeRect(0, 0, scene.width, scene.height);

  // === Interactive Overlays in Active Layer Space ===
  const activeLayer = scene.layers.find((l) => l.id === overlays.activeLayerId);
  if (activeLayer) {
    const world = evaluateWorldTransform(activeLayer, scene.layers, frame);

    // 1. Motion Path preview when Transform tool is active and layer has >= 2 keyframes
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

    // 2. Transform Tool Peg Bounding Gizmo & Pivot Point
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

      // Corner scale handles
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

      // Rotation handle above top center
      const rotHandle = { x: b.cx, y: b.minY - 26 / view.zoom };
      ctx.beginPath();
      ctx.moveTo(b.cx, b.minY);
      ctx.lineTo(rotHandle.x, rotHandle.y);
      ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(rotHandle.x, rotHandle.y, 5 / view.zoom, 0, Math.PI * 2);
      ctx.fill();

      // Pivot crosshair (classic Harmony blue/yellow pivot)
      const pivX = scene.width * 0.5 + world.localTransform.pivotX;
      const pivY = scene.height * 0.5 + world.localTransform.pivotY;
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

    // 3. Select Tool Bounding Box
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

    // 4. Contour Editor & Centerline Editor Control Points / Bezier Handles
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

          if (pt.inHandle) {
            ctx.strokeStyle = '#94A3B8';
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(pt.inHandle.x, pt.inHandle.y);
            ctx.stroke();
            ctx.fillStyle = '#F59E0B';
            ctx.beginPath();
            ctx.arc(pt.inHandle.x, pt.inHandle.y, 3.5 / view.zoom, 0, Math.PI * 2);
            ctx.fill();
          }
          if (pt.outHandle) {
            ctx.strokeStyle = '#94A3B8';
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(pt.outHandle.x, pt.outHandle.y);
            ctx.stroke();
            ctx.fillStyle = '#F59E0B';
            ctx.beginPath();
            ctx.arc(pt.outHandle.x, pt.outHandle.y, 3.5 / view.zoom, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = isSelectedPt ? '#EF4444' : '#FFFFFF';
          ctx.strokeStyle = '#0284C7';
          const sz = (isSelectedPt ? 7 : 5) / view.zoom;
          ctx.fillRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
          ctx.strokeRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
        }
      }
    }

    // 5. Bone Deformer Rig Skeleton Overlay (Harmony Green/Yellow Bones)
    if (overlays.activeTool === 'bone' || (activeLayer.bones.length > 0 && overlays.activeTool === 'transform')) {
      const posedBones = solveBoneChain(activeLayer.bones, world.boneAngles);
      for (const pb of posedBones) {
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

          ctx.fillStyle = isSel ? 'rgba(245, 158, 11, 0.35)' : 'rgba(34, 197, 94, 0.28)';
          ctx.strokeStyle = isSel ? '#F59E0B' : '#22C55E';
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
        // Root articulation circle
        ctx.fillStyle = isSel ? '#F59E0B' : '#22C55E';
        ctx.beginPath();
        ctx.arc(pb.posedStart.x, pb.posedStart.y, 6 / view.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#18181B';
        ctx.lineWidth = 1.5 / view.zoom;
        ctx.stroke();

        // Tip control handle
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

    // 6. Lasso Cutter path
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

    // 7. Marquee selection box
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

  // Brush/Eraser cursor reticle in stage space
  if (
    overlays.cursorPos &&
    (overlays.activeTool === 'brush' ||
      overlays.activeTool === 'pencil' ||
      overlays.activeTool === 'eraser')
  ) {
    ctx.strokeStyle = overlays.activeTool === 'eraser' ? '#EF4444' : '#3B82F6';
    ctx.lineWidth = 1.25 / view.zoom;
    ctx.beginPath();
    ctx.arc(overlays.cursorPos.x, overlays.cursorPos.y, Math.max(2, overlays.cursorRadius), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
  ctx.restore();
}
