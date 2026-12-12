import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  Grid3X3,
  Layers,
  Maximize2,
  RotateCcw,
  Scan,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  interpolateDeformerKeyframes,
} from '../engine/deformers';
import { applyLiquifyToStrokes } from '../engine/liquify';
import {
  applyMatrix,
  cutStrokesByLasso,
  eraseStrokeWithCircle,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
  hitTestStrokes,
  invertMatrix,
  pointInPolygon,
  simplifyStrokePoints,
  smoothStrokePoints,
  solveBoneChain,
} from '../engine/math';
import { computeVectorPaintFill } from '../engine/paintBucket';
import { renderInteractiveStage, screenToStagePoint } from '../engine/renderer';
import {
  AnimationScene,
  ArtSubLayerId,
  BoneNode,
  ColourPot,
  CurveDeformerPose,
  DrawingCell,
  MasterControllerState,
  OnionSkinConfig,
  Point2D,
  PuppetPin,
  StageViewSettings,
  StrokePoint,
  StudioLayer,
  SymmetryMode,
  ToolConfig,
  Transform2D,
  VectorStroke,
  WorkspaceView,
} from '../engine/types';

interface StageCanvasProps {
  scene: AnimationScene;
  currentFrame: number;
  workspaceView: WorkspaceView;
  activeLayerId: string;
  toolConfig: ToolConfig;
  viewSettings: StageViewSettings;
  onionSkin: OnionSkinConfig;
  selectedStrokeIds: string[];
  selectedBoneId: string | null;
  onSelectStrokes: (ids: string[]) => void;
  onSelectBone: (boneId: string | null) => void;
  onChangeViewSettings: (patch: Partial<StageViewSettings>) => void;
  onChangeToolConfig: (patch: Partial<ToolConfig>) => void;
  onCommitDrawingMutation: (
    layerId: string,
    frame: number,
    mutator: (cell: DrawingCell) => DrawingCell
  ) => void;
  onUpdateLayerKeyframe: (
    layerId: string,
    frame: number,
    updater: (prevTransform: Transform2D, prevBones: Record<string, number>) => {
      transform?: Partial<Transform2D>;
      boneAngles?: Record<string, number>;
    }
  ) => void;
  onAddBoneToLayer: (layerId: string, bone: BoneNode) => void;
  onUpdateDeformerKeyframe: (
    layerId: string,
    frame: number,
    patch: {
      curvePose?: CurveDeformerPose;
      envelopePoints?: Point2D[];
      meshVertices?: Point2D[];
      puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
    }
  ) => void;
  onInitLayerDeformer: (layerId: string, kind: 'curve' | 'envelope' | 'mesh', gridSize?: number) => void;
  onAddPuppetPin: (layerId: string, pin: PuppetPin) => void;
  onUpdateMasterController: (patch: Partial<MasterControllerState>) => void;
  onPickColorFromCanvas: (hex: string) => void;
  onCreateColourArtFromLineArt: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onStatusMessage: (msg: string) => void;
}

const SUBLAYERS: Array<{ id: ArtSubLayerId; short: string; label: string }> = [
  { id: 'overlay', short: 'O', label: 'Overlay Art' },
  { id: 'line', short: 'L', label: 'Line Art' },
  { id: 'colour', short: 'C', label: 'Colour Art' },
  { id: 'underlay', short: 'U', label: 'Underlay Art' },
];

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function buildSymmetryStrokeCopies(
  stroke: VectorStroke,
  symmetry: SymmetryMode,
  cx: number,
  cy: number
): VectorStroke[] {
  if (symmetry === 'off') return [stroke];
  const mirrorPts = (fn: (x: number, y: number) => Point2D): StrokePoint[] =>
    stroke.points.map((p) => {
      const m = fn(p.x, p.y);
      return {
        ...p,
        x: m.x,
        y: m.y,
        inHandle: p.inHandle ? fn(p.inHandle.x, p.inHandle.y) : undefined,
        outHandle: p.outHandle ? fn(p.outHandle.x, p.outHandle.y) : undefined,
      };
    });

  const out: VectorStroke[] = [stroke];
  if (symmetry === 'vertical' || symmetry === 'quad') {
    out.push({
      ...stroke,
      id: `${stroke.id}_symV`,
      points: mirrorPts((x, y) => ({ x: cx * 2 - x, y })),
    });
  }
  if (symmetry === 'horizontal' || symmetry === 'quad') {
    out.push({
      ...stroke,
      id: `${stroke.id}_symH`,
      points: mirrorPts((x, y) => ({ x, y: cy * 2 - y })),
    });
  }
  if (symmetry === 'quad') {
    out.push({
      ...stroke,
      id: `${stroke.id}_symQ`,
      points: mirrorPts((x, y) => ({ x: cx * 2 - x, y: cy * 2 - y })),
    });
  }
  if (symmetry === 'radial6') {
    for (let k = 1; k < 6; k++) {
      const ang = (k * Math.PI * 2) / 6;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      out.push({
        ...stroke,
        id: `${stroke.id}_rad${k}`,
        points: mirrorPts((x, y) => {
          const dx = x - cx;
          const dy = y - cy;
          return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
        }),
      });
    }
  }
  return out;
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  scene,
  currentFrame,
  workspaceView,
  activeLayerId,
  toolConfig,
  viewSettings,
  onionSkin,
  selectedStrokeIds,
  selectedBoneId,
  onSelectStrokes,
  onSelectBone,
  onChangeViewSettings,
  onChangeToolConfig,
  onCommitDrawingMutation,
  onUpdateLayerKeyframe,
  onAddBoneToLayer,
  onUpdateDeformerKeyframe,
  onInitLayerDeformer,
  onAddPuppetPin,
  onUpdateMasterController,
  onPickColorFromCanvas,
  onCreateColourArtFromLineArt,
  onUndo,
  onRedo,
  onStatusMessage,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [liveStroke, setLiveStroke] = useState<VectorStroke | null>(null);
  const [lassoPoints, setLassoPoints] = useState<Point2D[]>([]);
  const [marqueeBox, setMarqueeBox] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [cursorPos, setCursorPos] = useState<Point2D | null>(null);
  const [contourPointIndex, setContourPointIndex] = useState<number | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [boneDraft, setBoneDraft] = useState<{
    x: number;
    y: number;
    endX: number;
    endY: number;
  } | null>(null);

  // Polyline in-progress state
  const polylineRef = useRef<StrokePoint[]>([]);

  // Multi-touch gesture tracking (Android pinch-zoom, two-finger pan/rotate, 2/3-finger tap undo/redo)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureStartRef = useRef<{
    count: number;
    time: number;
    moved: boolean;
    dist: number;
    angle: number;
    midX: number;
    midY: number;
    initZoom: number;
    initPanX: number;
    initPanY: number;
    initRotation: number;
  } | null>(null);

  // Active drag operation state
  const dragOpRef = useRef<
    | null
    | { kind: 'draw'; stroke: VectorStroke; lastPt: Point2D; lastTime: number }
    | { kind: 'shape'; stroke: VectorStroke; start: Point2D }
    | { kind: 'erase'; lastPt: Point2D }
    | { kind: 'liquify'; lastPt: Point2D }
    | { kind: 'cutter'; pts: Point2D[] }
    | { kind: 'pan'; startX: number; startY: number; initPanX: number; initPanY: number }
    | { kind: 'zoom'; startY: number; initZoom: number }
    | { kind: 'rotateView'; startX: number; initRot: number }
    | { kind: 'marquee'; start: Point2D }
    | { kind: 'moveStrokes'; start: Point2D; origMap: Map<string, StrokePoint[]> }
    | { kind: 'contourDrag'; strokeId: string; pointIdx: number }
    | {
        kind: 'transformLayer';
        mode: 'translate' | 'rotate' | 'scale';
        startStage: Point2D;
        initTransform: Transform2D;
        pivotStage: Point2D;
        startAngle: number;
        startDist: number;
      }
    | { kind: 'boneSetup'; start: Point2D }
    | {
        kind: 'bonePose';
        boneId: string;
        rootPos: Point2D;
        startAngle: number;
        initBoneAngle: number;
      }
    | { kind: 'curveDrag'; handle: 'p0' | 'c0' | 'c1' | 'p1'; basePose: CurveDeformerPose }
    | { kind: 'envelopeDrag'; idx: number; basePts: Point2D[] }
    | { kind: 'meshDrag'; idx: number; baseVerts: Point2D[] }
    | {
        kind: 'puppetDrag';
        pinId: string;
        restX: number;
        restY: number;
        baseOffsets: Record<string, { dx: number; dy: number; rot?: number }>;
      }
  >(null);

  // Auto-fit stage on first mount or window resize
  const fitStageToViewport = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const padX = rect.width < 640 ? 28 : 80;
    const padY = rect.width < 640 ? 64 : 84;
    const fitZoom = Math.min(
      (rect.width - padX) / scene.width,
      (rect.height - padY) / scene.height
    );
    onChangeViewSettings({
      zoom: Math.max(0.18, Math.min(1.5, Number(fitZoom.toFixed(3)))),
      panX: 0,
      panY: 0,
      rotation: 0,
    });
  }, [scene.width, scene.height, onChangeViewSettings]);

  useEffect(() => {
    fitStageToViewport();
    const onResize = () => fitStageToViewport();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render canvas whenever state updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cursorRadius =
      toolConfig.activeTool === 'liquify'
        ? toolConfig.liquifyRadius
        : toolConfig.activeTool === 'eraser'
          ? toolConfig.eraserSize * 0.5
          : toolConfig.activeTool === 'pencil'
            ? toolConfig.pencilSize * 0.5
            : toolConfig.brushSize * 0.5;

    renderInteractiveStage(canvas, scene, currentFrame, workspaceView, viewSettings, onionSkin, {
      activeLayerId,
      activeSubLayer: toolConfig.activeSubLayer,
      activeTool: toolConfig.activeTool,
      selectedStrokeIds,
      contourPointIndex,
      liveStroke,
      lassoPoints,
      marqueeBox,
      cursorPos,
      cursorRadius,
      selectedBoneId,
      boneDraft,
      symmetry: toolConfig.symmetry,
      selectedPinId,
    });
  }, [
    scene,
    currentFrame,
    workspaceView,
    viewSettings,
    onionSkin,
    activeLayerId,
    toolConfig,
    selectedStrokeIds,
    contourPointIndex,
    liveStroke,
    lassoPoints,
    marqueeBox,
    cursorPos,
    selectedBoneId,
    selectedPinId,
    boneDraft,
  ]);

  const getActiveLayer = (): StudioLayer | undefined =>
    scene.layers.find((l) => l.id === activeLayerId);

  /** Converts client pointer coordinates to active-layer local coordinates. */
  const clientToLocalStage = (
    clientX: number,
    clientY: number
  ): { screenX: number; screenY: number; stagePt: Point2D; localPt: Point2D } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;
    const stagePt = screenToStagePoint(
      screenX,
      screenY,
      rect.width,
      rect.height,
      scene.width,
      scene.height,
      viewSettings
    );

    const layer = getActiveLayer();
    if (!layer || workspaceView !== 'camera') {
      return { screenX, screenY, stagePt, localPt: stagePt };
    }
    const world = evaluateWorldTransform(layer, scene.layers, currentFrame);
    const inv = invertMatrix(world.matrix);
    const localPt = applyMatrix(inv, stagePt);
    return { screenX, screenY, stagePt, localPt };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Handle multi-touch Android gestures (2 or 3 fingers)
    if (pointersRef.current.size >= 2) {
      dragOpRef.current = null;
      setLiveStroke(null);
      const pts = Array.from(pointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      gestureStartRef.current = {
        count: pointersRef.current.size,
        time: performance.now(),
        moved: false,
        dist: Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1,
        angle: Math.atan2(p1.y - p0.y, p1.x - p0.x),
        midX: (p0.x + p1.x) * 0.5,
        midY: (p0.y + p1.y) * 0.5,
        initZoom: viewSettings.zoom,
        initPanX: viewSettings.panX,
        initPanY: viewSettings.panY,
        initRotation: viewSettings.rotation,
      };
      return;
    }

    const { screenX, screenY, stagePt, localPt } = clientToLocalStage(e.clientX, e.clientY);
    const tool = toolConfig.activeTool;

    // Middle mouse or Space/Hand tool pans immediately
    if (e.button === 1 || tool === 'hand') {
      dragOpRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        initPanX: viewSettings.panX,
        initPanY: viewSettings.panY,
      };
      return;
    }

    if (tool === 'zoom') {
      dragOpRef.current = { kind: 'zoom', startY: e.clientY, initZoom: viewSettings.zoom };
      return;
    }

    if (tool === 'rotateView') {
      dragOpRef.current = {
        kind: 'rotateView',
        startX: e.clientX,
        initRot: viewSettings.rotation,
      };
      return;
    }

    if (tool === 'dropper') {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = window.devicePixelRatio || 1;
        const px = Math.round(screenX * dpr);
        const py = Math.round(screenY * dpr);
        const data = ctx.getImageData(px, py, 1, 1).data;
        const hex = rgbToHex(data[0], data[1], data[2]);
        onPickColorFromCanvas(hex);
        onStatusMessage(`Sampled colour ${hex}`);
      }
      return;
    }

    const activeLayer = getActiveLayer();
    if (!activeLayer) {
      onStatusMessage('Select a layer first');
      return;
    }
    if (activeLayer.locked) {
      onStatusMessage(`Layer "${activeLayer.name}" is locked`);
      return;
    }

    // === TRANSFORM TOOL (works on Drawing, Peg, or Camera layers!) ===
    if (tool === 'transform') {
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : undefined;
      const allStrokes = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];
      const b = getStrokesBounds(allStrokes);
      const pivotStage = applyMatrix(world.matrix, {
        x: scene.width * 0.5 + world.localTransform.pivotX,
        y: scene.height * 0.5 + world.localTransform.pivotY,
      });

      let mode: 'translate' | 'rotate' | 'scale' = 'translate';
      if (b) {
        const rotHandleLocal = { x: b.cx, y: b.minY - 26 / viewSettings.zoom };
        if (Math.hypot(localPt.x - rotHandleLocal.x, localPt.y - rotHandleLocal.y) < 18 / viewSettings.zoom) {
          mode = 'rotate';
        } else {
          const corners = [
            { x: b.minX, y: b.minY },
            { x: b.maxX, y: b.minY },
            { x: b.maxX, y: b.maxY },
            { x: b.minX, y: b.maxY },
          ];
          if (corners.some((c) => Math.hypot(localPt.x - c.x, localPt.y - c.y) < 16 / viewSettings.zoom)) {
            mode = 'scale';
          }
        }
      }

      dragOpRef.current = {
        kind: 'transformLayer',
        mode,
        startStage: stagePt,
        initTransform: { ...world.localTransform },
        pivotStage,
        startAngle: Math.atan2(stagePt.y - pivotStage.y, stagePt.x - pivotStage.x),
        startDist: Math.max(10, Math.hypot(stagePt.x - pivotStage.x, stagePt.y - pivotStage.y)),
      };
      return;
    }

    // Tools below require a Drawing Layer
    if (activeLayer.type !== 'drawing') {
      onStatusMessage('Switch to a Drawing layer to draw or rig artwork');
      return;
    }

    // === BONE DEFORMER TOOL ===
    if (tool === 'bone') {
      if (toolConfig.boneMode === 'setup') {
        setBoneDraft({ x: localPt.x, y: localPt.y, endX: localPt.x, endY: localPt.y });
        dragOpRef.current = { kind: 'boneSetup', start: localPt };
        return;
      }
      // Pose Mode: pick nearest bone tip
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const posed = solveBoneChain(activeLayer.bones, world.boneAngles);
      let nearest: { boneId: string; rootPos: Point2D; dist: number } | null = null;
      for (const pb of posed) {
        const d = Math.hypot(localPt.x - pb.posedEnd.x, localPt.y - pb.posedEnd.y);
        if (d < 28 / viewSettings.zoom && (!nearest || d < nearest.dist)) {
          nearest = { boneId: pb.bone.id, rootPos: pb.posedStart, dist: d };
        }
      }
      if (nearest) {
        onSelectBone(nearest.boneId);
        dragOpRef.current = {
          kind: 'bonePose',
          boneId: nearest.boneId,
          rootPos: nearest.rootPos,
          startAngle: Math.atan2(localPt.y - nearest.rootPos.y, localPt.x - nearest.rootPos.x),
          initBoneAngle: world.boneAngles[nearest.boneId] ?? 0,
        };
      } else {
        onSelectBone(null);
      }
      return;
    }

    // === HARMONY CURVE DEFORMER ===
    if (tool === 'curveDeform') {
      if (!activeLayer.curveDeformer) {
        onInitLayerDeformer(activeLayer.id, 'curve');
        onStatusMessage('Initialized Curve Deformer — drag curve endpoints or Bezier handles');
        return;
      }
      const cd = activeLayer.curveDeformer;
      const kf = activeLayer.keyframes.find((k) => k.frame === currentFrame);
      const basePose: CurveDeformerPose = kf?.curvePose ?? {
        p0: { ...cd.restP0 },
        c0: { ...cd.restC0 },
        c1: { ...cd.restC1 },
        p1: { ...cd.restP1 },
      };
      const handles: Array<{ key: 'p0' | 'c0' | 'c1' | 'p1'; pt: Point2D }> = [
        { key: 'p0', pt: basePose.p0 },
        { key: 'c0', pt: basePose.c0 },
        { key: 'c1', pt: basePose.c1 },
        { key: 'p1', pt: basePose.p1 },
      ];
      let best: 'p0' | 'c0' | 'c1' | 'p1' | null = null;
      let bestDist = 24 / viewSettings.zoom;
      for (const h of handles) {
        const d = Math.hypot(localPt.x - h.pt.x, localPt.y - h.pt.y);
        if (d < bestDist) {
          bestDist = d;
          best = h.key;
        }
      }
      if (best) {
        dragOpRef.current = { kind: 'curveDrag', handle: best, basePose };
      }
      return;
    }

    // === HARMONY ENVELOPE DEFORMER ===
    if (tool === 'envelopeDeform') {
      if (!activeLayer.envelopeDeformer) {
        onInitLayerDeformer(activeLayer.id, 'envelope');
        onStatusMessage('Initialized Envelope Cage — drag pink perimeter handles');
        return;
      }
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const def = interpolateDeformerKeyframes(activeLayer, currentFrame, world.boneAngles);
      const basePts = (def.envelopePosed ?? activeLayer.envelopeDeformer.restPoints).map((p) => ({
        ...p,
      }));
      let bestIdx = -1;
      let bestDist = 24 / viewSettings.zoom;
      basePts.forEach((p, idx) => {
        const d = Math.hypot(localPt.x - p.x, localPt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragOpRef.current = { kind: 'envelopeDrag', idx: bestIdx, basePts };
      }
      return;
    }

    // === FREE FORM / PHOTOSHOP MESH WARP GRID ===
    if (tool === 'meshWarp') {
      if (!activeLayer.meshWarp) {
        onInitLayerDeformer(activeLayer.id, 'mesh', 3);
        onStatusMessage('Initialized 3x3 Mesh Warp Grid — drag any cyan intersection');
        return;
      }
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const def = interpolateDeformerKeyframes(activeLayer, currentFrame, world.boneAngles);
      const baseVerts = (def.meshPosed ?? activeLayer.meshWarp.restVertices).map((p) => ({ ...p }));
      let bestIdx = -1;
      let bestDist = 22 / viewSettings.zoom;
      baseVerts.forEach((p, idx) => {
        const d = Math.hypot(localPt.x - p.x, localPt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragOpRef.current = { kind: 'meshDrag', idx: bestIdx, baseVerts };
      }
      return;
    }

    // === PHOTOSHOP PUPPET WARP / ANIMATE ASSET WARP ===
    if (tool === 'puppetWarp') {
      const pins = activeLayer.puppetPins ?? [];
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const def = interpolateDeformerKeyframes(activeLayer, currentFrame, world.boneAngles);
      // Hit-test existing pins first so user can immediately drag any pin!
      let hitPin: PuppetPin | null = null;
      let bestDist = 22 / viewSettings.zoom;
      for (const pin of pins) {
        const off = def.puppetOffsets[pin.id] ?? { dx: 0, dy: 0 };
        const px = pin.restX + off.dx;
        const py = pin.restY + off.dy;
        const d = Math.hypot(localPt.x - px, localPt.y - py);
        if (d < bestDist) {
          bestDist = d;
          hitPin = pin;
        }
      }
      if (hitPin) {
        setSelectedPinId(hitPin.id);
        dragOpRef.current = {
          kind: 'puppetDrag',
          pinId: hitPin.id,
          restX: hitPin.restX,
          restY: hitPin.restY,
          baseOffsets: { ...def.puppetOffsets },
        };
        return;
      }
      if (toolConfig.puppetMode === 'addPin') {
        const newPin: PuppetPin = {
          id: `pin_${Date.now().toString(36)}`,
          name: `Pin_${pins.length + 1}`,
          restX: localPt.x,
          restY: localPt.y,
          radius: 160,
          stiffness: 1.25,
        };
        onAddPuppetPin(activeLayer.id, newPin);
        setSelectedPinId(newPin.id);
        onStatusMessage(`Placed ${newPin.name} — drag pins to warp organically`);
      }
      return;
    }

    // === PHOTOSHOP VECTOR LIQUIFY BRUSH ===
    if (tool === 'liquify') {
      dragOpRef.current = { kind: 'liquify', lastPt: localPt };
      if (toolConfig.liquifyMode !== 'push') {
        onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
          ...c,
          art: {
            ...c.art,
            line: applyLiquifyToStrokes(
              c.art.line,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode
            ),
            colour: applyLiquifyToStrokes(
              c.art.colour,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode
            ),
          },
        }));
      }
      return;
    }

    const cellId = getExposedDrawingId(activeLayer, currentFrame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;
    const subStrokes = cell ? cell.art[toolConfig.activeSubLayer] : [];

    // === SELECT TOOL ===
    if (tool === 'select') {
      const hit = hitTestStrokes(subStrokes, localPt, 10 / viewSettings.zoom);
      if (hit) {
        const nextIds = e.shiftKey
          ? selectedStrokeIds.includes(hit.id)
            ? selectedStrokeIds.filter((id) => id !== hit.id)
            : [...selectedStrokeIds, hit.id]
          : selectedStrokeIds.includes(hit.id)
            ? selectedStrokeIds
            : [hit.id];
        onSelectStrokes(nextIds);
        const origMap = new Map<string, StrokePoint[]>();
        for (const s of subStrokes) {
          if (nextIds.includes(s.id)) {
            origMap.set(
              s.id,
              s.points.map((p) => ({
                ...p,
                inHandle: p.inHandle ? { ...p.inHandle } : undefined,
                outHandle: p.outHandle ? { ...p.outHandle } : undefined,
              }))
            );
          }
        }
        dragOpRef.current = { kind: 'moveStrokes', start: localPt, origMap };
      } else {
        onSelectStrokes([]);
        setMarqueeBox({ x0: localPt.x, y0: localPt.y, x1: localPt.x, y1: localPt.y });
        dragOpRef.current = { kind: 'marquee', start: localPt };
      }
      return;
    }

    // === CONTOUR / CENTERLINE EDITOR ===
    if (tool === 'contour' || tool === 'centerline') {
      const activeStroke =
        selectedStrokeIds.length > 0
          ? subStrokes.find((s) => s.id === selectedStrokeIds[0])
          : null;
      if (activeStroke) {
        let bestIdx = -1;
        let bestD = 16 / viewSettings.zoom;
        activeStroke.points.forEach((pt, idx) => {
          const d = Math.hypot(localPt.x - pt.x, localPt.y - pt.y);
          if (d < bestD) {
            bestD = d;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0) {
          setContourPointIndex(bestIdx);
          dragOpRef.current = {
            kind: 'contourDrag',
            strokeId: activeStroke.id,
            pointIdx: bestIdx,
          };
          return;
        }
      }
      const hit = hitTestStrokes(subStrokes, localPt, 12 / viewSettings.zoom);
      if (hit) {
        onSelectStrokes([hit.id]);
        setContourPointIndex(null);
      } else {
        onSelectStrokes([]);
        setContourPointIndex(null);
      }
      return;
    }

    // === PAINT BUCKET TOOL ===
    if (tool === 'paint') {
      const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
      const targetSub: ArtSubLayerId =
        toolConfig.paintUsesLineArt && toolConfig.activeSubLayer === 'line'
          ? 'colour'
          : toolConfig.activeSubLayer;

      if (toolConfig.paintMode === 'unpaint' || toolConfig.paintMode === 'repaint') {
        const targetList = cell ? cell.art[targetSub] : [];
        const hitFill = hitTestStrokes(
          targetList.filter((s) => s.kind === 'fill'),
          localPt,
          4
        );
        if (hitFill) {
          onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
            ...c,
            art: {
              ...c.art,
              [targetSub]:
                toolConfig.paintMode === 'unpaint'
                  ? c.art[targetSub].filter((s) => s.id !== hitFill.id)
                  : c.art[targetSub].map((s) =>
                      s.id === hitFill.id ? { ...s, colorId: toolConfig.activeColorId } : s
                    ),
            },
          }));
          onStatusMessage(
            toolConfig.paintMode === 'unpaint' ? 'Removed vector fill' : 'Repainted fill pot'
          );
          return;
        }
        if (toolConfig.paintMode === 'unpaint') return;
      }

      if (!cell) return;

      // Paint Unpainted skips if a fill already sits under click
      if (toolConfig.paintMode === 'paintUnpainted') {
        const existing = cell.art[targetSub].find(
          (s) => s.kind === 'fill' && pointInPolygon(localPt, s.points)
        );
        if (existing) {
          onStatusMessage('Region already painted');
          return;
        }
      }

      const newFill = computeVectorPaintFill({
        sceneWidth: scene.width,
        sceneHeight: scene.height,
        clickPoint: localPt,
        drawing: cell,
        paletteMap,
        fillColorId: toolConfig.activeColorId,
        closeGapLevel: toolConfig.closeGapLevel,
        includeLineArt: toolConfig.paintUsesLineArt,
        activeSubLayer: targetSub,
      });

      if (newFill) {
        onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
          ...c,
          art: {
            ...c.art,
            [targetSub]: [...c.art[targetSub], newFill],
          },
        }));
        onStatusMessage(`Painted vector fill on ${targetSub.toUpperCase()} Art`);
      } else {
        onStatusMessage('Region is open — increase Close Gap or use Close Gap tool (C)');
      }
      return;
    }

    // === TEXT TOOL ===
    if (tool === 'text') {
      const textStroke: VectorStroke = {
        id: `txt_${Date.now().toString(36)}`,
        kind: 'text',
        colorId: toolConfig.activeColorId,
        points: [{ x: localPt.x, y: localPt.y, pressure: 1 }],
        size: toolConfig.textFontSize,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
        text: toolConfig.textContent || 'ToonSe',
        fontFamily: 'Plus Jakarta Sans',
        fontWeight: 700,
      };
      onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
        ...c,
        art: {
          ...c.art,
          [toolConfig.activeSubLayer]: [...c.art[toolConfig.activeSubLayer], textStroke],
        },
      }));
      onSelectStrokes([textStroke.id]);
      onStatusMessage('Placed vector text');
      return;
    }

    // === POLYLINE TOOL ===
    if (tool === 'polyline') {
      const pts = [...polylineRef.current, { x: localPt.x, y: localPt.y, pressure: 1 }];
      polylineRef.current = pts;
      const preview: VectorStroke = {
        id: `poly_${Date.now().toString(36)}`,
        kind: 'pencil',
        colorId: toolConfig.activeColorId,
        points: pts,
        size: toolConfig.pencilSize,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
        lineCap: toolConfig.pencilCap,
        lineJoin: 'round',
      };
      setLiveStroke(preview);
      onStatusMessage('Click to add Polyline vertex — double-click to finish');
      return;
    }

    // === ERASER TOOL ===
    if (tool === 'eraser') {
      dragOpRef.current = { kind: 'erase', lastPt: localPt };
      applyEraserAt(localPt);
      return;
    }

    // === CUTTER (LASSO) TOOL ===
    if (tool === 'cutter') {
      setLassoPoints([localPt]);
      dragOpRef.current = { kind: 'cutter', pts: [localPt] };
      return;
    }

    // === GEOMETRIC SHAPES (Line / Rectangle / Ellipse) ===
    if (tool === 'line' || tool === 'rectangle' || tool === 'ellipse') {
      const stroke: VectorStroke = {
        id: `shp_${Date.now().toString(36)}`,
        kind: 'shape',
        colorId: toolConfig.activeColorId,
        fillColorId: toolConfig.shapeFillEnabled && tool !== 'line' ? toolConfig.activeColorId : undefined,
        points: [
          { x: localPt.x, y: localPt.y, pressure: 1 },
          { x: localPt.x, y: localPt.y, pressure: 1 },
        ],
        closed: tool !== 'line',
        size: toolConfig.pencilSize,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
        lineCap: 'round',
        lineJoin: 'round',
      };
      setLiveStroke(stroke);
      dragOpRef.current = { kind: 'shape', stroke, start: localPt };
      return;
    }

    // === BRUSH / PENCIL / CLOSE GAP TOOLS ===
    const pressure =
      toolConfig.usePressure && e.pointerType === 'pen' && e.pressure > 0
        ? Math.max(0.1, e.pressure)
        : 0.75;

    const newStroke: VectorStroke = {
      id: `str_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      kind: tool === 'closeGap' ? 'gapCloser' : tool === 'pencil' ? 'pencil' : 'brush',
      colorId: toolConfig.activeColorId,
      points: [{ x: localPt.x, y: localPt.y, pressure }],
      size:
        tool === 'closeGap'
          ? 2
          : tool === 'pencil'
            ? toolConfig.pencilSize
            : toolConfig.brushSize,
      minSizeRatio: tool === 'pencil' ? 0.45 : toolConfig.minSizeRatio,
      opacity: tool === 'closeGap' ? 1 : toolConfig.opacity,
      texture: tool === 'brush' ? toolConfig.texture : 'solid',
      hardness: toolConfig.hardness,
      calligraphyAngle: toolConfig.calligraphyAngle,
      scatter: toolConfig.scatter,
      lineCap: toolConfig.pencilCap,
      lineJoin: 'round',
    };

    setLiveStroke(newStroke);
    dragOpRef.current = {
      kind: 'draw',
      stroke: newStroke,
      lastPt: localPt,
      lastTime: performance.now(),
    };
  };

  const applyEraserAt = (pt: Point2D) => {
    const activeLayer = getActiveLayer();
    if (!activeLayer || activeLayer.type !== 'drawing') return;
    const radius = toolConfig.eraserSize * 0.5;
    onCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => {
      const sub = toolConfig.activeSubLayer;
      const updated: VectorStroke[] = [];
      for (const s of cell.art[sub]) {
        updated.push(...eraseStrokeWithCircle(s, pt, radius));
      }
      return {
        ...cell,
        art: { ...cell.art, [sub]: updated },
      };
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { stagePt, localPt } = clientToLocalStage(e.clientX, e.clientY);
    setCursorPos(stagePt);

    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle multi-touch pinch / pan / rotate
    if (pointersRef.current.size >= 2 && gestureStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const midX = (p0.x + p1.x) * 0.5;
      const midY = (p0.y + p1.y) * 0.5;

      const g = gestureStartRef.current;
      const moveDelta = Math.hypot(midX - g.midX, midY - g.midY) + Math.abs(dist - g.dist);
      if (moveDelta > 10) g.moved = true;

      if (g.moved) {
        const nextZoom = Math.max(0.15, Math.min(8, g.initZoom * (dist / g.dist)));
        const angleDiffDeg = ((angle - g.angle) * 180) / Math.PI;
        onChangeViewSettings({
          zoom: Number(nextZoom.toFixed(3)),
          panX: g.initPanX + (midX - g.midX),
          panY: g.initPanY + (midY - g.midY),
          rotation: Math.abs(angleDiffDeg) > 6 ? g.initRotation + angleDiffDeg : g.initRotation,
        });
      }
      return;
    }

    const op = dragOpRef.current;
    if (!op) return;

    if (op.kind === 'pan') {
      onChangeViewSettings({
        panX: op.initPanX + (e.clientX - op.startX),
        panY: op.initPanY + (e.clientY - op.startY),
      });
      return;
    }

    if (op.kind === 'zoom') {
      const factor = Math.pow(1.006, op.startY - e.clientY);
      onChangeViewSettings({ zoom: Math.max(0.15, Math.min(8, op.initZoom * factor)) });
      return;
    }

    if (op.kind === 'rotateView') {
      onChangeViewSettings({ rotation: op.initRot + (e.clientX - op.startX) * 0.4 });
      return;
    }

    if (op.kind === 'draw') {
      // Pull-String Rope Stabilizer (Lazy Nezumi / Adobe Animate Fluid Brush)
      const ropeLen = Math.max(0, toolConfig.stabilizer) * 28;
      const rawDist = Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y);
      if (rawDist < Math.max(1.5, ropeLen)) return;

      let nextX = localPt.x;
      let nextY = localPt.y;
      if (ropeLen > 2) {
        const pull = (rawDist - ropeLen) / rawDist;
        nextX = op.lastPt.x + (localPt.x - op.lastPt.x) * pull;
        nextY = op.lastPt.y + (localPt.y - op.lastPt.y) * pull;
      }

      const dist = Math.hypot(nextX - op.lastPt.x, nextY - op.lastPt.y);
      const now = performance.now();
      const dt = Math.max(1, now - op.lastTime);
      const velocity = dist / dt;

      let pressure = 0.85;
      if (toolConfig.usePressure) {
        if (e.pointerType === 'pen' && e.pressure > 0) {
          pressure = Math.max(0.08, Math.min(1, e.pressure));
        } else {
          pressure = Math.max(0.22, Math.min(1, 1.05 - velocity * 0.35));
        }
      }

      op.stroke.points.push({ x: nextX, y: nextY, pressure });
      op.lastPt = { x: nextX, y: nextY };
      op.lastTime = now;
      setLiveStroke({ ...op.stroke, points: [...op.stroke.points] });
      return;
    }

    if (op.kind === 'liquify') {
      const dx = localPt.x - op.lastPt.x;
      const dy = localPt.y - op.lastPt.y;
      if (Math.hypot(dx, dy) < 2) return;
      op.lastPt = localPt;
      onCommitDrawingMutation(activeLayerId, currentFrame, (c) => ({
        ...c,
        art: {
          ...c.art,
          line: applyLiquifyToStrokes(
            c.art.line,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode
          ),
          colour: applyLiquifyToStrokes(
            c.art.colour,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode
          ),
        },
      }));
      return;
    }

    if (op.kind === 'shape') {
      const tool = toolConfig.activeTool;
      const sx = op.start.x;
      const sy = op.start.y;
      let ex = localPt.x;
      let ey = localPt.y;
      if (e.shiftKey) {
        const d = Math.max(Math.abs(ex - sx), Math.abs(ey - sy));
        ex = sx + Math.sign(ex - sx || 1) * d;
        ey = sy + Math.sign(ey - sy || 1) * d;
      }

      let pts: StrokePoint[] = [];
      if (tool === 'line') {
        pts = [
          { x: sx, y: sy, pressure: 1 },
          { x: ex, y: ey, pressure: 1 },
        ];
      } else if (tool === 'rectangle') {
        pts = [
          { x: sx, y: sy, pressure: 1 },
          { x: ex, y: sy, pressure: 1 },
          { x: ex, y: ey, pressure: 1 },
          { x: sx, y: ey, pressure: 1 },
        ];
      } else {
        const cx = (sx + ex) * 0.5;
        const cy = (sy + ey) * 0.5;
        const rx = Math.abs(ex - sx) * 0.5;
        const ry = Math.abs(ey - sy) * 0.5;
        for (let i = 0; i < 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, pressure: 1 });
        }
      }
      op.stroke.points = pts;
      setLiveStroke({ ...op.stroke, points: [...pts] });
      return;
    }

    if (op.kind === 'erase') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) > 4) {
        op.lastPt = localPt;
        applyEraserAt(localPt);
      }
      return;
    }

    if (op.kind === 'cutter') {
      const last = op.pts[op.pts.length - 1];
      if (Math.hypot(localPt.x - last.x, localPt.y - last.y) > 4) {
        op.pts.push(localPt);
        setLassoPoints([...op.pts]);
      }
      return;
    }

    if (op.kind === 'marquee') {
      setMarqueeBox({
        x0: Math.min(op.start.x, localPt.x),
        y0: Math.min(op.start.y, localPt.y),
        x1: Math.max(op.start.x, localPt.x),
        y1: Math.max(op.start.y, localPt.y),
      });
      return;
    }

    if (op.kind === 'moveStrokes') {
      const dx = localPt.x - op.start.x;
      const dy = localPt.y - op.start.y;
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
        const sub = toolConfig.activeSubLayer;
        return {
          ...cell,
          art: {
            ...cell.art,
            [sub]: cell.art[sub].map((s) => {
              const orig = op.origMap.get(s.id);
              if (!orig) return s;
              return {
                ...s,
                points: orig.map((p) => ({
                  ...p,
                  x: p.x + dx,
                  y: p.y + dy,
                  inHandle: p.inHandle ? { x: p.inHandle.x + dx, y: p.inHandle.y + dy } : undefined,
                  outHandle: p.outHandle ? { x: p.outHandle.x + dx, y: p.outHandle.y + dy } : undefined,
                })),
              };
            }),
          },
        };
      });
      return;
    }

    if (op.kind === 'contourDrag') {
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
        const sub = toolConfig.activeSubLayer;
        return {
          ...cell,
          art: {
            ...cell.art,
            [sub]: cell.art[sub].map((s) => {
              if (s.id !== op.strokeId) return s;
              const nextPts = s.points.map((p, idx) =>
                idx === op.pointIdx ? { ...p, x: localPt.x, y: localPt.y } : p
              );
              return { ...s, points: nextPts };
            }),
          },
        };
      });
      return;
    }

    if (op.kind === 'transformLayer') {
      if (op.mode === 'translate') {
        const dx = stagePt.x - op.startStage.x;
        const dy = stagePt.y - op.startStage.y;
        onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
          transform: {
            x: Number((op.initTransform.x + dx).toFixed(1)),
            y: Number((op.initTransform.y + dy).toFixed(1)),
          },
        }));
      } else if (op.mode === 'rotate') {
        const curAng = Math.atan2(stagePt.y - op.pivotStage.y, stagePt.x - op.pivotStage.x);
        const deltaDeg = ((curAng - op.startAngle) * 180) / Math.PI;
        onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
          transform: {
            rotation: Number((op.initTransform.rotation + deltaDeg).toFixed(1)),
          },
        }));
      } else if (op.mode === 'scale') {
        const curDist = Math.max(5, Math.hypot(stagePt.x - op.pivotStage.x, stagePt.y - op.pivotStage.y));
        const ratio = curDist / op.startDist;
        onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
          transform: {
            scaleX: Number(Math.max(0.05, op.initTransform.scaleX * ratio).toFixed(2)),
            scaleY: Number(Math.max(0.05, op.initTransform.scaleY * ratio).toFixed(2)),
          },
        }));
      }
      return;
    }

    if (op.kind === 'boneSetup') {
      setBoneDraft({ x: op.start.x, y: op.start.y, endX: localPt.x, endY: localPt.y });
      return;
    }

    if (op.kind === 'bonePose') {
      const curAng = Math.atan2(localPt.y - op.rootPos.y, localPt.x - op.rootPos.x);
      const deltaDeg = ((curAng - op.startAngle) * 180) / Math.PI;
      const nextAngle = Number((op.initBoneAngle + deltaDeg).toFixed(1));
      onUpdateLayerKeyframe(activeLayerId, currentFrame, (_t, prevBones) => ({
        boneAngles: { ...prevBones, [op.boneId]: nextAngle },
      }));
      return;
    }

    if (op.kind === 'curveDrag') {
      const nextPose: CurveDeformerPose = {
        ...op.basePose,
        [op.handle]: { x: localPt.x, y: localPt.y },
      };
      op.basePose = nextPose;
      onUpdateDeformerKeyframe(activeLayerId, currentFrame, { curvePose: nextPose });
      return;
    }

    if (op.kind === 'envelopeDrag') {
      const nextPts = op.basePts.map((p, idx) =>
        idx === op.idx ? { x: localPt.x, y: localPt.y } : p
      );
      op.basePts = nextPts;
      onUpdateDeformerKeyframe(activeLayerId, currentFrame, { envelopePoints: nextPts });
      return;
    }

    if (op.kind === 'meshDrag') {
      const nextVerts = op.baseVerts.map((v, idx) =>
        idx === op.idx ? { x: localPt.x, y: localPt.y } : v
      );
      op.baseVerts = nextVerts;
      onUpdateDeformerKeyframe(activeLayerId, currentFrame, { meshVertices: nextVerts });
      return;
    }

    if (op.kind === 'puppetDrag') {
      const nextOffsets = {
        ...op.baseOffsets,
        [op.pinId]: {
          dx: localPt.x - op.restX,
          dy: localPt.y - op.restY,
          rot: op.baseOffsets[op.pinId]?.rot ?? 0,
        },
      };
      op.baseOffsets = nextOffsets;
      onUpdateDeformerKeyframe(activeLayerId, currentFrame, { puppetPinOffsets: nextOffsets });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);

    // Check Android quick 2-finger tap Undo / 3-finger tap Redo
    if (pointersRef.current.size === 0 && gestureStartRef.current) {
      const g = gestureStartRef.current;
      const elapsed = performance.now() - g.time;
      if (!g.moved && elapsed < 280) {
        if (g.count === 2) {
          onUndo();
          onStatusMessage('Undo (2-finger tap)');
        } else if (g.count >= 3) {
          onRedo();
          onStatusMessage('Redo (3-finger tap)');
        }
      }
      gestureStartRef.current = null;
    }

    const op = dragOpRef.current;
    dragOpRef.current = null;
    if (!op) return;

    if (op.kind === 'draw') {
      const raw = op.stroke.points;
      if (raw.length >= 1) {
        const smoothPasses = toolConfig.smoothing > 0.6 ? 2 : toolConfig.smoothing > 0.25 ? 1 : 0;
        const eps = Math.max(0.6, toolConfig.smoothing * 2.2);
        const processed =
          raw.length > 3
            ? smoothStrokePoints(simplifyStrokePoints(raw, eps), smoothPasses, false)
            : raw;
        const finalStroke: VectorStroke = { ...op.stroke, points: processed };
        const strokesToCommit = buildSymmetryStrokeCopies(
          finalStroke,
          toolConfig.symmetry,
          scene.width * 0.5,
          scene.height * 0.5
        );
        onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          return {
            ...cell,
            art: { ...cell.art, [sub]: [...cell.art[sub], ...strokesToCommit] },
          };
        });
      }
      setLiveStroke(null);
      return;
    }

    if (op.kind === 'shape') {
      const finalShape = { ...op.stroke };
      const shapesToCommit = buildSymmetryStrokeCopies(
        finalShape,
        toolConfig.symmetry,
        scene.width * 0.5,
        scene.height * 0.5
      );
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
        const sub = toolConfig.activeSubLayer;
        return {
          ...cell,
          art: { ...cell.art, [sub]: [...cell.art[sub], ...shapesToCommit] },
        };
      });
      setLiveStroke(null);
      return;
    }

    if (op.kind === 'cutter') {
      if (op.pts.length >= 3) {
        let cutIds: string[] = [];
        onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          const { inside, outside } = cutStrokesByLasso(cell.art[sub], op.pts);
          cutIds = inside.map((s) => s.id);
          return {
            ...cell,
            art: { ...cell.art, [sub]: [...outside, ...inside] },
          };
        });
        if (cutIds.length > 0) {
          onSelectStrokes(cutIds);
          onChangeToolConfig({ activeTool: 'select' });
          onStatusMessage(`Cut ${cutIds.length} vector fragment(s) — drag to move or press Delete`);
        }
      }
      setLassoPoints([]);
      return;
    }

    if (op.kind === 'marquee' && marqueeBox) {
      const activeLayer = getActiveLayer();
      const cellId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
      const cell = activeLayer && cellId ? activeLayer.drawings[cellId] : null;
      if (cell) {
        const sub = cell.art[toolConfig.activeSubLayer];
        const hits = sub
          .filter((s) => {
            const b = getStrokesBounds([s]);
            if (!b) return false;
            return (
              b.maxX >= marqueeBox.x0 &&
              b.minX <= marqueeBox.x1 &&
              b.maxY >= marqueeBox.y0 &&
              b.minY <= marqueeBox.y1
            );
          })
          .map((s) => s.id);
        onSelectStrokes(hits);
      }
      setMarqueeBox(null);
      return;
    }

    if (op.kind === 'boneSetup' && boneDraft) {
      const len = Math.hypot(boneDraft.endX - boneDraft.x, boneDraft.endY - boneDraft.y);
      if (len > 15) {
        const activeLayer = getActiveLayer();
        const existingBones = activeLayer?.bones ?? [];
        // Auto-parent to selected bone or nearest existing bone tip
        let parentId: string | null = selectedBoneId;
        if (!parentId && existingBones.length > 0) {
          const near = existingBones.find(
            (b) => Math.hypot(b.endX - boneDraft.x, b.endY - boneDraft.y) < 35
          );
          if (near) parentId = near.id;
        }
        const newBone: BoneNode = {
          id: `bone_${Date.now().toString(36)}`,
          name: `Bone_${existingBones.length + 1}`,
          parentId,
          x: boneDraft.x,
          y: boneDraft.y,
          endX: boneDraft.endX,
          endY: boneDraft.endY,
          radius: Math.max(85, Math.round(len * 1.4)),
          boneKind: toolConfig.boneKind,
        };
        onAddBoneToLayer(activeLayerId, newBone);
        onSelectBone(newBone.id);
        onStatusMessage(`Added ${newBone.name} (${toolConfig.boneKind}) to rig`);
      }
      setBoneDraft(null);
    }
  };

  const handleDoubleClick = () => {
    if (toolConfig.activeTool === 'polyline' && polylineRef.current.length >= 2) {
      const pts = [...polylineRef.current];
      const finalPoly: VectorStroke = {
        id: `poly_${Date.now().toString(36)}`,
        kind: 'pencil',
        colorId: toolConfig.activeColorId,
        points: pts,
        size: toolConfig.pencilSize,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
        lineCap: toolConfig.pencilCap,
        lineJoin: 'round',
      };
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => ({
        ...cell,
        art: {
          ...cell.art,
          [toolConfig.activeSubLayer]: [...cell.art[toolConfig.activeSubLayer], finalPoly],
        },
      }));
      polylineRef.current = [];
      setLiveStroke(null);
      onStatusMessage('Committed Polyline');
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      onChangeViewSettings({
        zoom: Math.max(0.15, Math.min(8, Number((viewSettings.zoom * factor).toFixed(3)))),
      });
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-w-0 min-h-0 bg-[#3C3C42] overflow-hidden flex flex-col"
    >
      <canvas
        ref={canvasRef}
        data-testid="toonse-stage-canvas"
        aria-label="ToonSe Animation Stage Canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setCursorPos(null)}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="toonse-canvas-surface w-full h-full block cursor-crosshair"
      />

      {/* Harmony On-Stage Master Controller 2D XY Pad Widget */}
      {scene.masterController?.enabled && (
        <div
          aria-label="Harmony Master Controller XY Rig Pad"
          className="absolute top-3 left-3 z-20 bg-[#232327]/95 border border-[#42424A] rounded-lg p-2 shadow-xl w-[132px] select-none"
        >
          <div className="flex items-center justify-between text-[10px] text-[#E4E4E7] mb-1.5">
            <span className="font-semibold truncate">{scene.masterController.name}</span>
            <button
              type="button"
              onClick={() => onUpdateMasterController({ x: 0, y: 0 })}
              className="text-[#60A5FA] hover:underline font-mono"
            >
              0,0
            </button>
          </div>
          <div
            role="slider"
            aria-label="Master Controller XY Puck"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(scene.masterController.x * 100)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
              const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
              onUpdateMasterController({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
            }}
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
              const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
              onUpdateMasterController({ x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)) });
            }}
            className="relative w-full h-[96px] rounded bg-[#18181B] border border-[#3F3F46] cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-[#3F3F46]" />
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#3F3F46]" />
            <div
              className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-[#F59E0B] border-2 border-white shadow"
              style={{
                left: `${((scene.masterController.x + 1) * 0.5) * 100}%`,
                top: `${((scene.masterController.y + 1) * 0.5) * 100}%`,
              }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[9px] font-mono text-[#A1A1AA]">
            <span>X: {scene.masterController.x.toFixed(2)}</span>
            <span>Y: {scene.masterController.y.toFixed(2)}</span>
          </div>
        </div>
      )}

      {/* Harmony 4-Sublayer Art Stack (O / L / C / U) pinned on right edge of stage */}
      <div
        className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col gap-1 bg-[#262629]/95 border border-[#424247] rounded-md p-1 shadow-md z-10"
        role="group"
        aria-label="Art Sub-layers"
      >
        {SUBLAYERS.map((sub) => {
          const isActive = toolConfig.activeSubLayer === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => onChangeToolConfig({ activeSubLayer: sub.id })}
              aria-label={`Sub-layer ${sub.label}`}
              title={sub.label}
              className={`w-8 h-8 md:w-7 md:h-7 rounded text-xs font-mono font-semibold transition-colors flex items-center justify-center ${
                isActive
                  ? 'bg-[#3B82F6] text-white'
                  : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
              }`}
            >
              {sub.short}
            </button>
          );
        })}
        <div className="h-px bg-[#3F3F46] my-0.5" />
        <button
          type="button"
          onClick={onCreateColourArtFromLineArt}
          aria-label="Create Colour Art from Line Art"
          title="Create Colour Art from Line Art"
          className="w-8 h-8 md:w-7 md:h-7 rounded text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-[#38BDF8] flex items-center justify-center transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Compact Harmony Stage Status & View Controls Bar */}
      <div className="absolute bottom-2 left-2 right-12 flex items-center justify-between gap-2 pointer-events-none z-10">
        <div className="pointer-events-auto flex items-center gap-1 bg-[#262629]/95 border border-[#424247] rounded-md px-1.5 py-1 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={fitStageToViewport}
            aria-label="Reset Stage View"
            title="Reset View (Fit Stage)"
            className="h-7 px-2 rounded text-[11px] font-mono tabular-nums text-[#E4E4E7] hover:bg-[#3A3A40] flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#A1A1AA]" />
            <span>{Math.round(viewSettings.zoom * 100)}%</span>
          </button>

          {Math.abs(viewSettings.rotation) > 0.5 && (
            <button
              type="button"
              onClick={() => onChangeViewSettings({ rotation: 0 })}
              aria-label="Reset Desk Rotation"
              title="Reset Rotation"
              className="h-7 px-1.5 rounded text-[11px] font-mono tabular-nums text-[#F59E0B] hover:bg-[#3A3A40] flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{Math.round(viewSettings.rotation)}°</span>
            </button>
          )}

          <div className="w-px h-4 bg-[#3F3F46] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => onChangeViewSettings({ lightTable: !viewSettings.lightTable })}
            aria-label="Toggle Light Table"
            aria-pressed={viewSettings.lightTable}
            title="Light Table (Dim other layers)"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.lightTable
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Light Table</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeViewSettings({ showGrid: !viewSettings.showGrid })}
            aria-label="Toggle 12-Field Chart Grid"
            aria-pressed={viewSettings.showGrid}
            title="12-Field Animation Chart"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.showGrid
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeViewSettings({ showSafeAreas: !viewSettings.showSafeAreas })}
            aria-label="Toggle Safe Areas"
            aria-pressed={viewSettings.showSafeAreas}
            title="Action & Title Safe Areas"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.showSafeAreas
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Safe</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeViewSettings({ showStrokes: !viewSettings.showStrokes })}
            aria-label="Show Vector Strokes"
            aria-pressed={viewSettings.showStrokes}
            title="Show Strokes & Gap Closers (K)"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.showStrokes
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Strokes</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeViewSettings({ cameraMask: !viewSettings.cameraMask })}
            aria-label="Toggle Camera Mask"
            aria-pressed={viewSettings.cameraMask}
            title="Camera Frame Mask"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.cameraMask
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A1A1AA] hover:bg-[#3A3A40] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Mask</span>
          </button>
        </div>
      </div>
    </div>
  );
};
