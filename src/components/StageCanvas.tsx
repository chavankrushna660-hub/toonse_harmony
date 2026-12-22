import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  Grid3X3,
  Layers,
  Maximize2,
  RotateCcw,
  Scan,
  Sun,
} from 'lucide-react';
import {
  interpolateDeformerKeyframes,
} from '../engine/deformers';
import { solveBoneChainIK } from '../engine/ikSolver';
import { shouldDragAnimateLayerTransform } from '../engine/keyframeEngine';
import { sliceStrokesWithLine } from '../engine/knifeEngine';
import { applyLiquifyToStrokes } from '../engine/liquify';
import { MWPTransformPoint } from '../engine/animstudio/meshPuppetWrapEngine';
import { buildAnimStudioShapePoints } from '../engine/animstudio/strokePullEngine';
import {
  applyMatrix,
  cutStrokesByLasso,
  eraseStrokeWithCircle,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
  hitTestStrokes,
  invertMatrix,
  Matrix2D,
  multiplyMatrix,
  pointInPolygon,
  simplifyStrokePoints,
  smoothStrokePoints,
  solveBoneChain,
  transformStrokePointsByMatrix,
} from '../engine/math';
import { computeVectorPaintFill } from '../engine/paintBucket';
import {
  applyGroupToDrawingStrokes,
  expandSelectionWithGroups,
  fastHitTestStrokes,
  getAllCellStrokesBackToFront,
  linkFillWithNearbyOutlines,
} from '../engine/selectionCohesion';
import {
  createSelectionMaskFromPolygonUrl,
  paintFreezeMaskStroke,
  paintGradientOnRasterLayer,
  runMagicWandOnCanvas,
  runObjectSelectOnRaster,
  runRasterBrushOp,
} from '../engine/proCanvasActions';
import {
  applyDirectCurvePull,
  findNearestStrokeSegment,
  selectConnectedVectorObject,
} from '../engine/proToolsEngine';
import { renderVectorStroke } from '../engine/brushEngine';
import {
  clampPointToCanvas,
  clampStageToLocal,
  clampStrokeToCanvas,
  isPointInsideCanvas,
} from '../engine/canvasBounds';
import { PixelSelectionMask } from '../engine/rasterEngine';
import {
  computeViewportTransform,
  renderInteractiveStage,
  screenToStagePoint,
} from '../engine/renderer';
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
  theme?: 'dark' | 'light';
  selectedStrokeIds: string[];
  selectedBoneId: string | null;
  onSelectStrokes: (ids: string[]) => void;
  onSelectBone: (boneId: string | null) => void;
  onSelectLayer?: (layerId: string) => void;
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
  onPlaceRigBone?: (layerId: string, bone: BoneNode, selectedStrokeIds: string[]) => void;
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
  // === Strictly Additive Pro Studio Props ===
  activeSelectionMask?: PixelSelectionMask | null;
  onAddSelectedTo3DSpace?: () => void;
  onConvertLassoToSingleObject?: () => void;
  activeSelectionMaskUrl?: string | null;
  activeSelectionPolygon?: Point2D[];
  cropBox?: { x: number; y: number; width: number; height: number } | null;
  onUpdateSelection?: (
    mask: PixelSelectionMask | null,
    maskUrl: string | null,
    polygon: Point2D[]
  ) => void;
  onUpdateCropBox?: (
    box: { x: number; y: number; width: number; height: number } | null
  ) => void;
  onUpdateLayerImage?: (layerId: string, imageDataUrl: string) => void;
  onUpdateLayerFreezeMask?: (layerId: string, freezeUrl: string | null) => void;
  onInitPerspectiveWarp?: (layerId: string) => void;
  onUpdatePerspectiveCorners?: (
    layerId: string,
    frame: number,
    corners: [Point2D, Point2D, Point2D, Point2D]
  ) => void;
  onAddGradientFillStroke?: (start: Point2D, end: Point2D) => void;
  // === Rebuilt Pro Studio & AnimStudio Tool Props ===
  mwpPoints?: MWPTransformPoint[];
  onAddMwpPoint?: (pt: Point2D) => void;
  onDeleteMwpPointAt?: (pt: Point2D) => void;
  onSetLayerPivot?: (x: number, y: number) => void;
  autoRecordMode?: boolean;
}

const SUBLAYERS: Array<{ id: ArtSubLayerId; short: string; label: string }> = [
  { id: 'overlay', short: 'O', label: 'Overlay Art' },
  { id: 'line', short: 'L', label: 'Line Art' },
  { id: 'colour', short: 'C', label: 'Colour Art' },
  { id: 'underlay', short: 'U', label: 'Underlay Art' },
];

// Tools that strictly require drawing/painting/editing INSIDE the canvas paper [0..scene.width, 0..scene.height]
const CANVAS_BOUNDED_TOOLS = new Set<string>([
  'brush',
  'pencil',
  'closeGap',
  'line',
  'rectangle',
  'ellipse',
  'polyline',
  'penBezier',
  'text',
  'paint',
  'mixerBrush',
  'gradientTool',
  'eraser',
  'liquify',
  'smudge',
  'cloneStamp',
  'spotHeal',
  'freezeMask',
  'knife',
  'shapeStar',
]);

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
  theme = 'dark',
  selectedStrokeIds,
  selectedBoneId,
  onSelectStrokes,
  onSelectBone,
  onSelectLayer,
  onChangeViewSettings,
  onChangeToolConfig,
  onCommitDrawingMutation,
  onUpdateLayerKeyframe,
  onAddBoneToLayer,
  onPlaceRigBone,
  onUpdateDeformerKeyframe,
  onInitLayerDeformer,
  onAddPuppetPin,
  onUpdateMasterController,
  onPickColorFromCanvas,
  onCreateColourArtFromLineArt,
  onUndo,
  onRedo,
  onStatusMessage,
  activeSelectionMask = null,
  activeSelectionMaskUrl = null,
  activeSelectionPolygon = [],
  cropBox = null,
  onUpdateSelection,
  onUpdateCropBox,
  onUpdateLayerImage,
  onUpdateLayerFreezeMask,
  onInitPerspectiveWarp,
  onUpdatePerspectiveCorners,
  onAddGradientFillStroke,
  onAddSelectedTo3DSpace,
  onConvertLassoToSingleObject,
  mwpPoints = [],
  onAddMwpPoint,
  onDeleteMwpPointAt,
  onSetLayerPivot,
  autoRecordMode = false,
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
  // Additive Pro Tool UI states
  const [penPoints, setPenPoints] = useState<Point2D[]>([]);
  const [curvePullHover, setCurvePullHover] = useState<Point2D | null>(null);
  const [gradientDraft, setGradientDraft] = useState<{ start: Point2D; end: Point2D } | null>(null);
  const [knifeDraft, setKnifeDraft] = useState<{ start: Point2D; end: Point2D } | null>(null);
  const [imgLoadTick, setImgLoadTick] = useState(0);

  // Polyline in-progress state
  const polylineRef = useRef<StrokePoint[]>([]);

  // High-performance live-stroke compositor refs (zero React re-renders during brush/shape drags!)
  const liveStrokeRef = useRef<VectorStroke | null>(null);
  const bgSnapshotRef = useRef<HTMLCanvasElement | null>(null);
  const rafPaintRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafPaintRef.current !== null) {
        cancelAnimationFrame(rafPaintRef.current);
        rafPaintRef.current = null;
      }
    };
  }, []);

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
    | { kind: 'draw'; targetLayerId: string; stroke: VectorStroke; lastPt: Point2D; lastTime: number }
    | { kind: 'shape'; targetLayerId: string; stroke: VectorStroke; start: Point2D }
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
        kind: 'transformSelectedStrokes';
        handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';
        center: Point2D;
        bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
        startPt: Point2D;
        startAngle: number;
        origStrokes: Map<string, { sub: ArtSubLayerId; points: StrokePoint[] }>;
      }
    | {
        kind: 'transformLayer';
        mode: 'translate' | 'rotate' | 'scale';
        handle?: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'move';
        startStage: Point2D;
        initTransform: Transform2D;
        pivotStage: Point2D;
        startAngle: number;
        startDist: number;
      }
    | { kind: 'boneSetup'; start: Point2D }
    | {
        kind: 'bonePose';
        targetLayerId: string;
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
    // === Additive Pro Tool Drag Operations ===
    | { kind: 'freeTransformPivot'; startLocal: Point2D }
    | { kind: 'perspectiveCorner'; idx: number; corners: [Point2D, Point2D, Point2D, Point2D] }
    | { kind: 'ikDrag'; tipBoneId: string; initAngles: Record<string, number> }
    | {
        kind: 'curvePull';
        strokeId: string;
        subLayer: ArtSubLayerId;
        anchorRatio: number;
        startPt: Point2D;
        origStroke: VectorStroke;
      }
    | { kind: 'freehandPolyLasso'; pts: Point2D[] }
    | { kind: 'rasterLiquify'; lastPt: Point2D }
    | { kind: 'smudge'; lastPt: Point2D }
    | { kind: 'cloneStamp'; offsetX: number; offsetY: number; lastPt: Point2D }
    | { kind: 'spotHeal'; lastPt: Point2D }
    | { kind: 'contentAwareMove'; startPt: Point2D; origMap?: Map<string, StrokePoint[]> }
    | { kind: 'mixerBrush'; lastPt: Point2D; stroke?: VectorStroke }
    | { kind: 'gradientDrag'; start: Point2D; end: Point2D }
    | { kind: 'cropDrag'; start: Point2D }
    | { kind: 'freezePaint'; lastPt: Point2D }
    | { kind: 'knifeSlice'; startStage: Point2D; startLocal: Point2D; endStage: Point2D; endLocal: Point2D }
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
          : toolConfig.activeTool === 'smudge'
            ? (toolConfig.smudgeSize ?? 26) * 0.5
            : toolConfig.activeTool === 'cloneStamp'
              ? (toolConfig.cloneSize ?? 26) * 0.5
              : toolConfig.activeTool === 'spotHeal'
                ? (toolConfig.healSize ?? 28) * 0.5
                : toolConfig.activeTool === 'mixerBrush'
                  ? (toolConfig.mixerSize ?? 26) * 0.5
                  : toolConfig.activeTool === 'freezeMask'
                    ? (toolConfig.freezeBrushSize ?? 32) * 0.5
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
      cloneSource: toolConfig.cloneSource ?? null,
      cropBox,
      penPoints,
      selectionPolygon: activeSelectionPolygon,
      selectionMaskUrl: activeSelectionMaskUrl,
      curvePullHover,
      gradientDraft,
      freeTransformPivotVisible: toolConfig.freeTransformPivotVisible !== false,
      knifeDraft,
      mwpPoints,
      onImageLoaded: () => setImgLoadTick((t) => t + 1),
    }, theme);
  }, [
    scene,
    currentFrame,
    workspaceView,
    viewSettings,
    onionSkin,
    theme,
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
    cropBox,
    penPoints,
    activeSelectionPolygon,
    activeSelectionMaskUrl,
    curvePullHover,
    gradientDraft,
    knifeDraft,
    mwpPoints,
    imgLoadTick,
  ]);

  const getActiveLayer = (): StudioLayer | undefined =>
    scene.layers.find((l) => l.id === activeLayerId);

  const getLayerMatrixPair = (layer: StudioLayer | undefined): { mat?: Matrix2D; inv?: Matrix2D } => {
    if (!layer || workspaceView !== 'camera') return {};
    const world = evaluateWorldTransform(layer, scene.layers, currentFrame);
    return { mat: world.matrix, inv: invertMatrix(world.matrix) };
  };

  /** Clamps any stage point strictly inside [0..scene.width, 0..scene.height], then maps to layer local space. */
  const clampStagePtToLayerLocal = (stagePt: Point2D, layer: StudioLayer | undefined): Point2D => {
    const { inv } = getLayerMatrixPair(layer);
    if (!inv) return clampPointToCanvas(stagePt, scene.width, scene.height);
    return clampStageToLocal(stagePt, inv, scene.width, scene.height);
  };

  /** Captures the current static stage canvas into an offscreen buffer for locked 60-120fps live drawing. */
  const captureStageSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    let snap = bgSnapshotRef.current;
    if (!snap) {
      snap = document.createElement('canvas');
      bgSnapshotRef.current = snap;
    }
    if (snap.width !== canvas.width || snap.height !== canvas.height) {
      snap.width = canvas.width;
      snap.height = canvas.height;
    }
    const sctx = snap.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, snap.width, snap.height);
      sctx.drawImage(canvas, 0, 0);
    }
  };

  /** Paints the cached stage snapshot + ONLY the active live stroke clipped strictly to the canvas paper. */
  const flushLiveStrokePaint = () => {
    rafPaintRef.current = null;
    const canvas = canvasRef.current;
    const snap = bgSnapshotRef.current;
    const stroke = liveStrokeRef.current;
    if (!canvas || !snap || !stroke) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 800;
    const cssH = canvas.clientHeight || 500;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(snap, 0, 0);
    ctx.scale(dpr, dpr);

    const vpMatrix = computeViewportTransform(cssW, cssH, scene.width, scene.height, viewSettings);
    ctx.transform(vpMatrix.a, vpMatrix.b, vpMatrix.c, vpMatrix.d, vpMatrix.e, vpMatrix.f);

    // Strictly clip live stroke to canvas paper [0..scene.width, 0..scene.height]
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.clip();

    const activeLayer = getActiveLayer();
    if (activeLayer && workspaceView === 'camera') {
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      ctx.transform(
        world.matrix.a,
        world.matrix.b,
        world.matrix.c,
        world.matrix.d,
        world.matrix.e,
        world.matrix.f
      );
    }

    const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
    renderVectorStroke(ctx, stroke, paletteMap, {
      opacityMultiplier: 1,
      showInvisibleStrokes: viewSettings.showStrokes,
    });
    ctx.restore();
  };

  const scheduleLiveStrokePaint = () => {
    if (rafPaintRef.current !== null) return;
    rafPaintRef.current = requestAnimationFrame(flushLiveStrokePaint);
  };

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
        const px = Math.max(0, Math.min(canvas.width - 1, Math.round(screenX * dpr)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.round(screenY * dpr)));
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
    if (activeLayer.in3DSpace) {
      onStatusMessage('3D Space objects are separate from 2D canvas — select a 2D drawing layer');
      return;
    }
    if (activeLayer.locked) {
      onStatusMessage(`Layer "${activeLayer.name}" is locked`);
      return;
    }

    // === AnimStudio Pivot Anchor Tool (Y) ===
    if (tool === 'pivot') {
      if (activeLayer.rigLocked) {
        onStatusMessage('Rigged child joint is locked to parent bone');
        return;
      }
      onSetLayerPivot?.(Number(localPt.x.toFixed(1)), Number(localPt.y.toFixed(1)));
      onStatusMessage(`Placed pivot anchor at (${Math.round(localPt.x)}, ${Math.round(localPt.y)})`);
      return;
    }

    // === AnimStudio Mesh Warp Puppet Wrap Tool (Shift+M) ===
    if (tool === 'mwpWarp') {
      if (e.altKey) {
        onDeleteMwpPointAt?.(localPt);
      } else {
        onAddMwpPoint?.(localPt);
      }
      return;
    }

    // === AnimStudio 360° Multi-Angle Studio Tool ===
    if (tool === 'studio360') {
      onStatusMessage('Use the 360° Turnaround Dial in the right Inspector to bind & preview views');
      return;
    }

    // STRICT CANVAS BOUNDARY ENFORCEMENT: Reject starting any drawing/painting/shape/retouch stroke outside canvas!
    if (CANVAS_BOUNDED_TOOLS.has(tool) && !isPointInsideCanvas(stagePt, scene.width, scene.height)) {
      onStatusMessage('Draw strictly inside the canvas');
      return;
    }

    // === Vector Knife Slice Tool ===
    if (tool === 'knife') {
      const clampedStage = clampPointToCanvas(stagePt, scene.width, scene.height);
      const clampedLocal = clampStagePtToLayerLocal(stagePt, activeLayer);
      dragOpRef.current = {
        kind: 'knifeSlice',
        startStage: clampedStage,
        startLocal: clampedLocal,
        endStage: clampedStage,
        endLocal: clampedLocal,
      };
      setKnifeDraft({ start: clampedStage, end: clampedStage });
      return;
    }

    // === UNIVERSAL 8-HANDLE BOUNDING BOX + TOP ROTATION HANDLE INTERACTION ===
    const showUniversalHandles =
      activeLayer.type === 'drawing' &&
      selectedStrokeIds.length > 0 &&
      tool !== 'transform' &&
      tool !== 'freeTransform' &&
      tool !== 'contour' &&
      tool !== 'centerline' &&
      tool !== 'cropTool' &&
      tool !== 'bone' &&
      tool !== 'ikBone' &&
      tool !== 'curveDeform' &&
      tool !== 'envelopeDeform' &&
      tool !== 'meshWarp' &&
      tool !== 'puppetWarp';

    if (showUniversalHandles) {
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : undefined;
      if (cell) {
        const selSet = new Set(selectedStrokeIds);
        const subKeys: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];
        const selStrokes: VectorStroke[] = [];
        for (const sub of subKeys) {
          for (const s of cell.art[sub]) {
            if (selSet.has(s.id)) selStrokes.push(s);
          }
        }
        const b = getStrokesBounds(selStrokes);
        if (b) {
          const pad = 6;
          const x0 = b.minX - pad;
          const y0 = b.minY - pad;
          const x1 = b.maxX + pad;
          const y1 = b.maxY + pad;
          const cx = (x0 + x1) * 0.5;
          const cy = (y0 + y1) * 0.5;
          const rotHandle = { x: cx, y: y0 - 28 / viewSettings.zoom };
          const handleDefs: Array<{
            id: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
            x: number;
            y: number;
          }> = [
            { id: 'nw', x: x0, y: y0 },
            { id: 'n', x: cx, y: y0 },
            { id: 'ne', x: x1, y: y0 },
            { id: 'e', x: x1, y: cy },
            { id: 'se', x: x1, y: y1 },
            { id: 's', x: cx, y: y1 },
            { id: 'sw', x: x0, y: y1 },
            { id: 'w', x: x0, y: cy },
          ];

          let hitHandle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | null = null;
          if (Math.hypot(localPt.x - rotHandle.x, localPt.y - rotHandle.y) < 18 / viewSettings.zoom) {
            hitHandle = 'rotate';
          } else {
            for (const h of handleDefs) {
              if (Math.hypot(localPt.x - h.x, localPt.y - h.y) < 15 / viewSettings.zoom) {
                hitHandle = h.id;
                break;
              }
            }
          }

          if (hitHandle) {
            if (shouldDragAnimateLayerTransform(activeLayer, currentFrame, autoRecordMode)) {
              const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
              const pivotLocal = {
                x: world.localTransform.pivotX || cx,
                y: world.localTransform.pivotY || cy,
              };
              const pivotStage = applyMatrix(world.matrix, pivotLocal);
              dragOpRef.current = {
                kind: 'transformLayer',
                mode: hitHandle === 'rotate' ? 'rotate' : 'scale',
                handle: hitHandle,
                startStage: stagePt,
                initTransform: {
                  ...world.localTransform,
                  pivotX: pivotLocal.x,
                  pivotY: pivotLocal.y,
                },
                pivotStage,
                startAngle: Math.atan2(stagePt.y - pivotStage.y, stagePt.x - pivotStage.x),
                startDist: Math.max(10, Math.hypot(stagePt.x - pivotStage.x, stagePt.y - pivotStage.y)),
              };
              return;
            }
            const origStrokes = new Map<string, { sub: ArtSubLayerId; points: StrokePoint[] }>();
            for (const sub of subKeys) {
              for (const s of cell.art[sub]) {
                if (selSet.has(s.id)) {
                  origStrokes.set(s.id, {
                    sub,
                    points: s.points.map((p) => ({
                      ...p,
                      inHandle: p.inHandle ? { ...p.inHandle } : undefined,
                      outHandle: p.outHandle ? { ...p.outHandle } : undefined,
                    })),
                  });
                }
              }
            }
            dragOpRef.current = {
              kind: 'transformSelectedStrokes',
              handle: hitHandle,
              center: { x: cx, y: cy },
              bounds: {
                minX: x0,
                minY: y0,
                maxX: x1,
                maxY: y1,
                width: Math.max(8, x1 - x0),
                height: Math.max(8, y1 - y0),
              },
              startPt: localPt,
              startAngle: Math.atan2(localPt.y - cy, localPt.x - cx),
              origStrokes,
            };
            return;
          }
        }
      }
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
      const pivotLocal = {
        x: world.localTransform.pivotX || b?.cx || scene.width * 0.5,
        y: world.localTransform.pivotY || b?.cy || scene.height * 0.5,
      };
      const pivotStage = applyMatrix(world.matrix, pivotLocal);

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

      if (activeLayer.rigLocked && mode === 'translate') {
        mode = 'rotate';
        onStatusMessage('Rigged child is permanently attached to parent joint — rotating around joint');
      }

      dragOpRef.current = {
        kind: 'transformLayer',
        mode,
        startStage: stagePt,
        initTransform: { ...world.localTransform, pivotX: pivotLocal.x, pivotY: pivotLocal.y },
        pivotStage,
        startAngle: Math.atan2(stagePt.y - pivotStage.y, stagePt.x - pivotStage.x),
        startDist: Math.max(10, Math.hypot(stagePt.x - pivotStage.x, stagePt.y - pivotStage.y)),
      };
      return;
    }

    // === PRO TOOL 1: FREE TRANSFORM (Ctrl+T) with Draggable Pivot Crosshair ===
    if (tool === 'freeTransform') {
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : undefined;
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

      const pivotLocal = {
        x: world.localTransform.pivotX || b.cx,
        y: world.localTransform.pivotY || b.cy,
      };
      const pivotStage = applyMatrix(world.matrix, pivotLocal);

      if (
        !activeLayer.rigLocked &&
        toolConfig.freeTransformPivotVisible !== false &&
        Math.hypot(localPt.x - pivotLocal.x, localPt.y - pivotLocal.y) < 18 / viewSettings.zoom
      ) {
        dragOpRef.current = { kind: 'freeTransformPivot', startLocal: localPt };
        onStatusMessage('Dragging Free Transform joint pivot crosshair');
        return;
      }

      let mode: 'translate' | 'rotate' | 'scale' = 'translate';
      let handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'move' = 'move';
      const rotHandleLocal = { x: b.cx, y: b.minY - 28 / viewSettings.zoom };
      if (Math.hypot(localPt.x - rotHandleLocal.x, localPt.y - rotHandleLocal.y) < 18 / viewSettings.zoom) {
        mode = 'rotate';
        handle = 'rotate';
      } else {
        const handles8: Array<{ id: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'; x: number; y: number }> = [
          { id: 'nw', x: b.minX, y: b.minY },
          { id: 'n', x: b.cx, y: b.minY },
          { id: 'ne', x: b.maxX, y: b.minY },
          { id: 'e', x: b.maxX, y: b.cy },
          { id: 'se', x: b.maxX, y: b.maxY },
          { id: 's', x: b.cx, y: b.maxY },
          { id: 'sw', x: b.minX, y: b.maxY },
          { id: 'w', x: b.minX, y: b.cy },
        ];
        const hitH = handles8.find((h) => Math.hypot(localPt.x - h.x, localPt.y - h.y) < 16 / viewSettings.zoom);
        if (hitH) {
          mode = 'scale';
          handle = hitH.id;
        }
      }

      if (activeLayer.rigLocked && mode === 'translate') {
        mode = 'rotate';
        handle = 'rotate';
        onStatusMessage('Rigged child is permanently attached to parent joint — rotating around joint');
      }

      dragOpRef.current = {
        kind: 'transformLayer',
        mode,
        handle,
        startStage: stagePt,
        initTransform: { ...world.localTransform, pivotX: pivotLocal.x, pivotY: pivotLocal.y },
        pivotStage,
        startAngle: Math.atan2(stagePt.y - pivotStage.y, stagePt.x - pivotStage.x),
        startDist: Math.max(10, Math.hypot(stagePt.x - pivotStage.x, stagePt.y - pivotStage.y)),
      };
      return;
    }

    // === PRO TOOL 2: PERSPECTIVE WARP (4-Corner 3x3 Homography) ===
    if (tool === 'perspectiveWarp') {
      if (!activeLayer.perspectiveWarp) {
        onInitPerspectiveWarp?.(activeLayer.id);
        onStatusMessage('Initialized 4-corner Perspective Warp — drag any magenta corner');
        return;
      }
      const kf = activeLayer.keyframes.find((k) => k.frame === currentFrame);
      const corners: [Point2D, Point2D, Point2D, Point2D] = (
        kf?.perspectiveCorners ?? activeLayer.perspectiveWarp.restCorners
      ).map((p) => ({ ...p })) as [Point2D, Point2D, Point2D, Point2D];

      let bestIdx = -1;
      let bestDist = 26 / viewSettings.zoom;
      corners.forEach((p, idx) => {
        const d = Math.hypot(localPt.x - p.x, localPt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragOpRef.current = { kind: 'perspectiveCorner', idx: bestIdx, corners };
      }
      return;
    }

    // === PRO TOOL 3: CROP & ARTBOARD TOOL ===
    if (tool === 'cropTool') {
      dragOpRef.current = { kind: 'cropDrag', start: stagePt };
      onUpdateCropBox?.({ x: stagePt.x, y: stagePt.y, width: 10, height: 10 });
      return;
    }

    // === PRO TOOL 4: MAGIC WAND & COLOR RANGE ===
    if (tool === 'magicWand') {
      const res = runMagicWandOnCanvas(
        activeLayer.type === 'image' ? activeLayer : undefined,
        scene,
        currentFrame,
        activeLayer.type === 'image' ? localPt : stagePt,
        toolConfig.wandTolerance ?? 12,
        toolConfig.wandContiguous !== false,
        toolConfig.selectFeather ?? 0,
        toolConfig.selectShiftEdge ?? 0
      );
      if (res && res.mask.bounds) {
        onUpdateSelection?.(res.mask, res.maskUrl, []);
        const bw = res.mask.bounds.maxX - res.mask.bounds.minX + 1;
        const bh = res.mask.bounds.maxY - res.mask.bounds.minY + 1;
        onStatusMessage(
          `Magic Wand selected ${bw}×${bh}px (${
            toolConfig.wandContiguous !== false ? 'Contiguous' : 'Color Range'
          })`
        );
      } else {
        onStatusMessage('No matching pixels found — try raising Tolerance');
      }
      return;
    }

    // === PRO TOOL 5: OBJECT SELECTION TOOL (Vector Cluster OR Raster Opaque Island) ===
    if (tool === 'objectSelect') {
      if (activeLayer.type === 'image') {
        const res = runObjectSelectOnRaster(activeLayer, scene, currentFrame, localPt);
        if (res) {
          onUpdateSelection?.(res.mask, res.maskUrl, []);
          onStatusMessage('Selected PNG subject island — press Ctrl+J or Convert to Object');
        } else {
          onStatusMessage('Tap directly on a non-transparent object');
        }
        return;
      }
      if (activeLayer.type === 'drawing') {
        const cellId = getExposedDrawingId(activeLayer, currentFrame);
        const cell = cellId ? activeLayer.drawings[cellId] : undefined;
        const subStrokes = cell ? cell.art[toolConfig.activeSubLayer] : [];
        const ids = selectConnectedVectorObject(subStrokes, localPt, 22);
        onSelectStrokes(ids);
        if (ids.length > 0) {
          const hitStrokes = subStrokes.filter((s) => ids.includes(s.id));
          const b = getStrokesBounds(hitStrokes);
          if (b) {
            const poly: Point2D[] = [
              { x: b.minX - 4, y: b.minY - 4 },
              { x: b.maxX + 4, y: b.minY - 4 },
              { x: b.maxX + 4, y: b.maxY + 4 },
              { x: b.minX - 4, y: b.maxY + 4 },
            ];
            const res = createSelectionMaskFromPolygonUrl(
              poly,
              scene.width,
              scene.height,
              toolConfig.selectFeather ?? 0,
              toolConfig.selectShiftEdge ?? 0
            );
            onUpdateSelection?.(res.mask, res.maskUrl, poly);
          }
          onStatusMessage(`Object Selected (${ids.length} strokes) — ready to Convert to Object`);
        } else {
          onStatusMessage('Tap on a drawn object to select its connected parts');
        }
      }
      return;
    }

    // === PRO TOOL 6: POLYGONAL & FREEHAND LASSO SELECTION ===
    if (tool === 'polyLasso') {
      if (toolConfig.polyLassoMode === 'freehand') {
        setLassoPoints([localPt]);
        dragOpRef.current = { kind: 'freehandPolyLasso', pts: [localPt] };
        return;
      }
      // Polygonal click-to-click; clicking near start closes loop
      if (penPoints.length >= 3 && Math.hypot(localPt.x - penPoints[0].x, localPt.y - penPoints[0].y) < 16 / viewSettings.zoom) {
        const res = createSelectionMaskFromPolygonUrl(
          penPoints,
          scene.width,
          scene.height,
          toolConfig.selectFeather ?? 0,
          toolConfig.selectShiftEdge ?? 0
        );
        onUpdateSelection?.(res.mask, res.maskUrl, penPoints);
        setPenPoints([]);
        onStatusMessage('Closed Polygonal Lasso selection — Ctrl+J to Separate or Save Mask');
        return;
      }
      setPenPoints((prev) => [...prev, localPt]);
      onStatusMessage('Click vertices to trace — click start point or double-click to close');
      return;
    }

    // === PRO TOOL 7: PRECISION BEZIER PEN TOOL ===
    if (tool === 'penBezier') {
      if (penPoints.length >= 3 && Math.hypot(localPt.x - penPoints[0].x, localPt.y - penPoints[0].y) < 16 / viewSettings.zoom) {
        const closedPoly = [...penPoints];
        const res = createSelectionMaskFromPolygonUrl(
          closedPoly,
          scene.width,
          scene.height,
          toolConfig.selectFeather ?? 0,
          toolConfig.selectShiftEdge ?? 0
        );
        onUpdateSelection?.(res.mask, res.maskUrl, closedPoly);
        if (activeLayer.type === 'drawing') {
          const penStroke: VectorStroke = {
            id: `pen_${Date.now().toString(36)}`,
            kind: 'pencil',
            colorId: toolConfig.activeColorId,
            points: closedPoly.map((p) => ({ x: p.x, y: p.y, pressure: 1 })),
            closed: true,
            size: toolConfig.pencilSize,
            minSizeRatio: 1,
            opacity: toolConfig.opacity,
            texture: 'solid',
            hardness: 1,
            lineCap: 'round',
            lineJoin: 'round',
          };
          onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
            ...c,
            art: { ...c.art, [toolConfig.activeSubLayer]: [...c.art[toolConfig.activeSubLayer], penStroke] },
          }));
          if (toolConfig.autoSelectOnDraw !== false) {
            onSelectStrokes([penStroke.id]);
          }
        }
        setPenPoints([]);
        onStatusMessage('Closed Bezier Pen path & created cutout selection');
        return;
      }
      setPenPoints((prev) => [...prev, localPt]);
      onStatusMessage('Pen Tool: click anchor points, close loop or double-click to commit');
      return;
    }

    // === PRO TOOL 8: LIQUIFY FREEZE MASK BRUSH ===
    if (tool === 'freezeMask') {
      dragOpRef.current = { kind: 'freezePaint', lastPt: localPt };
      const nextUrl = paintFreezeMaskStroke(
        activeLayer.freezeMaskDataUrl,
        scene.width,
        scene.height,
        localPt,
        localPt,
        (toolConfig.freezeBrushSize ?? 32) * 0.5,
        Boolean(toolConfig.freezeEraseMode)
      );
      if (nextUrl) onUpdateLayerFreezeMask?.(activeLayer.id, nextUrl);
      return;
    }

    // === PRO TOOL 9: GRADIENT FILL TOOL ===
    if (tool === 'gradientTool') {
      dragOpRef.current = { kind: 'gradientDrag', start: localPt, end: localPt };
      setGradientDraft({ start: localPt, end: localPt });
      return;
    }

    // === PRO TOOL 10: CLONE STAMP TOOL ===
    if (tool === 'cloneStamp') {
      if (e.altKey || !toolConfig.cloneSource) {
        onChangeToolConfig({ cloneSource: localPt });
        onStatusMessage('Clone Stamp source sampled — drag anywhere to paint cloned pixels');
        return;
      }
      const offsetX = toolConfig.cloneSource.x - localPt.x;
      const offsetY = toolConfig.cloneSource.y - localPt.y;
      dragOpRef.current = { kind: 'cloneStamp', offsetX, offsetY, lastPt: localPt };
      if (activeLayer.type === 'image') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'clone',
          dst: localPt,
          offsetX,
          offsetY,
          radius: (toolConfig.cloneSize ?? 26) * 0.5,
          opacity: toolConfig.opacity,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      }
      return;
    }

    // === PRO TOOL 11: REMOVE / SPOT HEALING / PATCH TOOL ===
    if (tool === 'spotHeal') {
      dragOpRef.current = { kind: 'spotHeal', lastPt: localPt };
      if (activeLayer.type === 'image') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'healCircle',
          center: localPt,
          radius: (toolConfig.healSize ?? 28) * 0.5,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
        onStatusMessage(`Applied ${toolConfig.healMode ?? 'remove'} inpainting`);
      } else if (activeLayer.type === 'drawing') {
        const r = (toolConfig.healSize ?? 28) * 0.5;
        onCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          const updated: VectorStroke[] = [];
          for (const s of cell.art[sub]) updated.push(...eraseStrokeWithCircle(s, localPt, r));
          return { ...cell, art: { ...cell.art, [sub]: updated } };
        });
      }
      return;
    }

    // === PRO TOOL 12: CONTENT-AWARE MOVE TOOL ===
    if (tool === 'contentAwareMove') {
      if (activeLayer.type === 'image') {
        if (!activeSelectionMask) {
          onStatusMessage('Select an area first with Object Select, Lasso, or Magic Wand');
          return;
        }
        dragOpRef.current = { kind: 'contentAwareMove', startPt: localPt };
        return;
      }
      if (activeLayer.type === 'drawing') {
        const cellId = getExposedDrawingId(activeLayer, currentFrame);
        const cell = cellId ? activeLayer.drawings[cellId] : undefined;
        const subStrokes = cell ? cell.art[toolConfig.activeSubLayer] : [];
        let ids = selectedStrokeIds;
        if (ids.length === 0) {
          ids = selectConnectedVectorObject(subStrokes, localPt, 20);
          onSelectStrokes(ids);
        }
        if (ids.length === 0) {
          onStatusMessage('Tap an object or make a selection to Content-Aware Move');
          return;
        }
        const origMap = new Map<string, StrokePoint[]>();
        for (const s of subStrokes) {
          if (ids.includes(s.id)) origMap.set(s.id, s.points.map((p) => ({ ...p })));
        }
        dragOpRef.current = { kind: 'contentAwareMove', startPt: localPt, origMap };
      }
      return;
    }

    // === PRO TOOL 13: SMUDGE TOOL ===
    if (tool === 'smudge') {
      dragOpRef.current = { kind: 'smudge', lastPt: localPt };
      return;
    }

    // === PRO TOOL 14: MIXER WET-PAINT BRUSH ===
    if (tool === 'mixerBrush') {
      if (activeLayer.type === 'image') {
        dragOpRef.current = { kind: 'mixerBrush', lastPt: localPt };
        return;
      }
      if (activeLayer.type === 'drawing') {
        const mixStroke: VectorStroke = {
          id: `mix_${Date.now().toString(36)}`,
          kind: 'brush',
          colorId: toolConfig.activeColorId,
          points: [{ x: localPt.x, y: localPt.y, pressure: 0.85 }],
          size: toolConfig.mixerSize ?? 26,
          minSizeRatio: 0.5,
          opacity: Math.max(0.25, (toolConfig.mixerMix ?? 0.5) * toolConfig.opacity),
          texture: 'watercolor',
          hardness: 0.25,
          lineCap: 'round',
          lineJoin: 'round',
        };
        setLiveStroke(mixStroke);
        dragOpRef.current = { kind: 'mixerBrush', lastPt: localPt, stroke: mixStroke };
      }
      return;
    }

    // === PRO TOOL 15: IK BONE CHAIN TOOL (FABRIK 2D IK) ===
    if (tool === 'ikBone') {
      if (activeLayer.bones.length === 0) {
        onStatusMessage('Add bones first (D) or switch to Fox_Tail_Rig to drag IK chain');
        return;
      }
      const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
      const posed = solveBoneChain(activeLayer.bones, world.boneAngles);
      let nearest: { boneId: string; dist: number } | null = null;
      for (const pb of posed) {
        const d = Math.hypot(localPt.x - pb.posedEnd.x, localPt.y - pb.posedEnd.y);
        if (d < 34 / viewSettings.zoom && (!nearest || d < nearest.dist)) {
          nearest = { boneId: pb.bone.id, dist: d };
        }
      }
      if (nearest) {
        onSelectBone(nearest.boneId);
        dragOpRef.current = {
          kind: 'ikDrag',
          tipBoneId: nearest.boneId,
          initAngles: { ...world.boneAngles },
        };
      }
      return;
    }

    // === PRO TOOL 16: ADOBE ANIMATE DIRECT CURVE PULL (Rubber-Band Bending) ===
    if (tool === 'curvePull') {
      if (activeLayer.type !== 'drawing') return;
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : undefined;
      if (!cell) return;
      const sub = toolConfig.activeSubLayer;
      const hit = findNearestStrokeSegment(cell.art[sub], localPt, 24 / viewSettings.zoom);
      if (hit) {
        const orig = cell.art[sub].find((s) => s.id === hit.strokeId);
        if (orig) {
          onSelectStrokes([orig.id]);
          dragOpRef.current = {
            kind: 'curvePull',
            strokeId: orig.id,
            subLayer: sub,
            anchorRatio: hit.anchorRatio,
            startPt: localPt,
            origStroke: JSON.parse(JSON.stringify(orig)),
          };
        }
      } else {
        onStatusMessage('Hover directly over a vector stroke edge and drag to bend it');
      }
      return;
    }

    // Allow Puppet Warp & Liquify on imported PNG Image layers too!
    if (activeLayer.type === 'image' && tool === 'liquify') {
      dragOpRef.current = { kind: 'rasterLiquify', lastPt: localPt };
      const rasterMode =
        toolConfig.liquifyMode === 'freeze' || toolConfig.liquifyMode === 'thaw'
          ? 'push'
          : toolConfig.liquifyMode;
      if (rasterMode !== 'push') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'liquify',
          p0: localPt,
          p1: localPt,
          mode: rasterMode,
          radius: toolConfig.liquifyRadius,
          strength: toolConfig.liquifyStrength,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      }
      return;
    }

    // Tools below require a Drawing Layer (or Image layer for Puppet/Mesh/Envelope/Bone warps!)
    if (
      activeLayer.type !== 'drawing' &&
      !(
        activeLayer.type === 'image' &&
        (tool === 'puppetWarp' || tool === 'meshWarp' || tool === 'envelopeDeform' || tool === 'curveDeform' || tool === 'bone')
      )
    ) {
      onStatusMessage('Switch to a Drawing or PNG layer to draw or rig artwork');
      return;
    }

    // === BONE DEFORMER & CROSS-DRAWING PERMANENT RIG TOOL ===
    if (tool === 'bone') {
      // In Pose mode, check active layer first, then all visible rigged layers for bone tip hits
      if (toolConfig.boneMode === 'pose') {
        const candidates = [
          activeLayer,
          ...scene.layers.filter((l) => l.id !== activeLayer.id && l.visible && !l.locked && l.bones.length > 0),
        ];
        let bestHit: {
          layerId: string;
          boneId: string;
          rootPos: Point2D;
          localClick: Point2D;
          initBoneAngle: number;
          dist: number;
        } | null = null;

        for (const cand of candidates) {
          if (cand.bones.length === 0) continue;
          const w = evaluateWorldTransform(cand, scene.layers, currentFrame);
          const candLocal = workspaceView === 'camera' ? applyMatrix(invertMatrix(w.matrix), stagePt) : stagePt;
          const posed = solveBoneChain(cand.bones, w.boneAngles);
          for (const pb of posed) {
            const d = Math.hypot(candLocal.x - pb.posedEnd.x, candLocal.y - pb.posedEnd.y);
            if (d < 30 / viewSettings.zoom && (!bestHit || d < bestHit.dist)) {
              bestHit = {
                layerId: cand.id,
                boneId: pb.bone.id,
                rootPos: pb.posedStart,
                localClick: candLocal,
                initBoneAngle: w.boneAngles[pb.bone.id] ?? 0,
                dist: d,
              };
            }
          }
        }

        if (bestHit) {
          if (bestHit.layerId !== activeLayer.id) {
            onSelectLayer?.(bestHit.layerId);
          }
          onSelectBone(bestHit.boneId);
          dragOpRef.current = {
            kind: 'bonePose',
            targetLayerId: bestHit.layerId,
            boneId: bestHit.boneId,
            rootPos: bestHit.rootPos,
            startAngle: Math.atan2(
              bestHit.localClick.y - bestHit.rootPos.y,
              bestHit.localClick.x - bestHit.rootPos.x
            ),
            initBoneAngle: bestHit.initBoneAngle,
          };
          return;
        }
      }

      // Setup mode OR active layer has 0 bones OR tapping a newly drawn selected part -> place bone immediately!
      if (toolConfig.boneMode === 'setup' || activeLayer.bones.length === 0 || selectedStrokeIds.length > 0) {
        setBoneDraft({ x: localPt.x, y: localPt.y, endX: localPt.x, endY: localPt.y });
        dragOpRef.current = { kind: 'boneSetup', start: localPt };
        return;
      }

      onSelectBone(null);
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

    // === PHOTOSHOP VECTOR LIQUIFY BRUSH (Strictly Scoped to Selected Strokes When Selected) ===
    if (tool === 'liquify') {
      dragOpRef.current = { kind: 'liquify', lastPt: localPt };
      const scopedIds = selectedStrokeIds.length > 0 ? selectedStrokeIds : undefined;
      if (toolConfig.liquifyMode !== 'push') {
        onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
          ...c,
          art: {
            overlay: applyLiquifyToStrokes(
              c.art.overlay,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode,
              undefined,
              scopedIds
            ),
            line: applyLiquifyToStrokes(
              c.art.line,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode,
              undefined,
              scopedIds
            ),
            colour: applyLiquifyToStrokes(
              c.art.colour,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode,
              undefined,
              scopedIds
            ),
            underlay: applyLiquifyToStrokes(
              c.art.underlay,
              localPt,
              { x: 0, y: 0 },
              toolConfig.liquifyRadius,
              toolConfig.liquifyStrength,
              toolConfig.liquifyMode,
              undefined,
              scopedIds
            ),
          },
        }));
      }
      return;
    }

    const cellId = getExposedDrawingId(activeLayer, currentFrame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;
    const subStrokes = cell ? cell.art[toolConfig.activeSubLayer] : [];

    // === SELECT TOOL (Instant single-click selection across all sublayers + locked group cohesion) ===
    if (tool === 'select') {
      const allLayerStrokes = getAllCellStrokesBackToFront(cell);
      const hitTolerance = Math.max(14, 16 / Math.max(0.2, viewSettings.zoom));
      const hit = fastHitTestStrokes(allLayerStrokes, localPt, hitTolerance);
      if (hit) {
        // Always select the full linked group (outline + fill) or unified object immediately on 1 click!
        let nextIds: string[];
        if (activeLayer.isUnifiedObject) {
          nextIds = allLayerStrokes.map((s) => s.id);
        } else if (e.shiftKey) {
          const hitGroup = expandSelectionWithGroups(allLayerStrokes, [hit.id], false);
          const hitGroupSet = new Set(hitGroup);
          const alreadyAllSelected = hitGroup.every((id) => selectedStrokeIds.includes(id));
          nextIds = alreadyAllSelected
            ? selectedStrokeIds.filter((id) => !hitGroupSet.has(id))
            : Array.from(new Set([...selectedStrokeIds, ...hitGroup]));
        } else {
          const hitGroup = expandSelectionWithGroups(allLayerStrokes, [hit.id], false);
          nextIds = hitGroup.every((id) => selectedStrokeIds.includes(id))
            ? expandSelectionWithGroups(allLayerStrokes, selectedStrokeIds, false)
            : hitGroup;
        }
        onSelectStrokes(nextIds);
        if (shouldDragAnimateLayerTransform(activeLayer, currentFrame, autoRecordMode)) {
          const world = evaluateWorldTransform(activeLayer, scene.layers, currentFrame);
          const b = getStrokesBounds(allLayerStrokes);
          const pivotLocal = {
            x: world.localTransform.pivotX || b?.cx || scene.width * 0.5,
            y: world.localTransform.pivotY || b?.cy || scene.height * 0.5,
          };
          const pivotStage = applyMatrix(world.matrix, pivotLocal);
          dragOpRef.current = {
            kind: 'transformLayer',
            mode: activeLayer.rigLocked ? 'rotate' : 'translate',
            startStage: stagePt,
            initTransform: {
              ...world.localTransform,
              pivotX: pivotLocal.x,
              pivotY: pivotLocal.y,
            },
            pivotStage,
            startAngle: Math.atan2(stagePt.y - pivotStage.y, stagePt.x - pivotStage.x),
            startDist: Math.max(10, Math.hypot(stagePt.x - pivotStage.x, stagePt.y - pivotStage.y)),
          };
          return;
        }
        const origMap = new Map<string, StrokePoint[]>();
        const nextSet = new Set(nextIds);
        for (const s of allLayerStrokes) {
          if (nextSet.has(s.id)) {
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
          const lockedHex = paletteMap.get(toolConfig.activeColorId)?.color;
          onCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
            ...c,
            art: {
              ...c.art,
              [targetSub]:
                toolConfig.paintMode === 'unpaint'
                  ? c.art[targetSub].filter((s) => s.id !== hitFill.id)
                  : c.art[targetSub].map((s) =>
                      s.id === hitFill.id
                        ? { ...s, colorId: toolConfig.activeColorId, customColor: lockedHex }
                        : s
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
        const lockedHex = paletteMap.get(toolConfig.activeColorId)?.color;
        const lockedFill: VectorStroke = {
          ...newFill,
          customColor: lockedHex ?? newFill.customColor,
        };
        // Permanently link this fill to its enclosing outline stroke(s) with one shared groupId
        const { groupId, linkedStrokeIds } = linkFillWithNearbyOutlines(cell, lockedFill);
        onCommitDrawingMutation(activeLayer.id, currentFrame, (c) =>
          applyGroupToDrawingStrokes(c, linkedStrokeIds, groupId, {
            sub: targetSub,
            fill: lockedFill,
          })
        );
        onSelectStrokes([...linkedStrokeIds, lockedFill.id]);
        onStatusMessage('Filled & linked color with drawing as one unit');
      } else {
        onStatusMessage('Region is open — increase Close Gap or use Close Gap tool (C)');
      }
      return;
    }

    // === TEXT TOOL ===
    if (tool === 'text') {
      const lockedHex = scene.palette.find((p) => p.id === toolConfig.activeColorId)?.color;
      const textStroke: VectorStroke = {
        id: `txt_${Date.now().toString(36)}`,
        kind: 'text',
        colorId: toolConfig.activeColorId,
        customColor: lockedHex,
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

    // === GEOMETRIC SHAPES (Line / Rectangle / Ellipse / AnimStudio Multi-Shape) ===
    if (tool === 'line' || tool === 'rectangle' || tool === 'ellipse' || tool === 'shapeStar') {
      const safeStart = clampStagePtToLayerLocal(stagePt, activeLayer);
      const isLineShape = tool === 'line' || (tool === 'shapeStar' && toolConfig.animShapeType === 'line');
      const lockedHex = scene.palette.find((p) => p.id === toolConfig.activeColorId)?.color;
      const stroke: VectorStroke = {
        id: `shp_${Date.now().toString(36)}`,
        kind: 'shape',
        colorId: toolConfig.activeColorId,
        customColor: lockedHex,
        fillColorId: toolConfig.shapeFillEnabled && !isLineShape ? toolConfig.activeColorId : undefined,
        points: [
          { x: safeStart.x, y: safeStart.y, pressure: 1 },
          { x: safeStart.x, y: safeStart.y, pressure: 1 },
        ],
        closed: !isLineShape,
        size: toolConfig.pencilSize,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
        lineCap: 'round',
        lineJoin: 'round',
      };
      captureStageSnapshot();
      liveStrokeRef.current = stroke;
      scheduleLiveStrokePaint();
      dragOpRef.current = { kind: 'shape', targetLayerId: activeLayer.id, stroke, start: safeStart };
      return;
    }

    // === BRUSH / PENCIL / CLOSE GAP TOOLS ===
    const safeStart = clampStagePtToLayerLocal(stagePt, activeLayer);
    const lockedStrokeHex = scene.palette.find((p) => p.id === toolConfig.activeColorId)?.color;
    const pressure =
      toolConfig.usePressure && e.pointerType === 'pen' && e.pressure > 0
        ? Math.max(0.1, e.pressure)
        : 0.75;

    const newStroke: VectorStroke = {
      id: `str_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      kind: tool === 'closeGap' ? 'gapCloser' : tool === 'pencil' ? 'pencil' : 'brush',
      colorId: toolConfig.activeColorId,
      customColor: tool === 'closeGap' ? undefined : lockedStrokeHex,
      points: [{ x: safeStart.x, y: safeStart.y, pressure }],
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

    captureStageSnapshot();
    liveStrokeRef.current = newStroke;
    scheduleLiveStrokePaint();
    dragOpRef.current = {
      kind: 'draw',
      targetLayerId: activeLayer.id,
      stroke: newStroke,
      lastPt: safeStart,
      lastTime: performance.now(),
    };
  };

  const applyEraserAt = (pt: Point2D) => {
    const activeLayer = getActiveLayer();
    if (!activeLayer || activeLayer.locked || activeLayer.type !== 'drawing') return;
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
    const activeOpKind = dragOpRef.current?.kind;
    // Skip React setCursorPos re-renders during fast brush/shape strokes for locked 60-120fps drawing
    if (activeOpKind !== 'draw' && activeOpKind !== 'shape') {
      setCursorPos(stagePt);
    }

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
    if (!op) {
      // Hover feedback for Adobe Animate Direct Curve Pull tool
      if (toolConfig.activeTool === 'curvePull') {
        const activeLayer = getActiveLayer();
        const cellId = activeLayer?.type === 'drawing' ? getExposedDrawingId(activeLayer, currentFrame) : null;
        const cell = activeLayer && cellId ? activeLayer.drawings[cellId] : undefined;
        if (cell) {
          const hit = findNearestStrokeSegment(cell.art[toolConfig.activeSubLayer], localPt, 22 / viewSettings.zoom);
          setCurvePullHover(hit ? hit.closestPt : null);
        } else {
          setCurvePullHover(null);
        }
      } else if (curvePullHover) {
        setCurvePullHover(null);
      }
      return;
    }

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

    if (op.kind === 'knifeSlice') {
      const clampedStage = clampPointToCanvas(stagePt, scene.width, scene.height);
      const clampedLocal = clampStagePtToLayerLocal(stagePt, getActiveLayer());
      op.endStage = clampedStage;
      op.endLocal = clampedLocal;
      setKnifeDraft({ start: op.startStage, end: clampedStage });
      return;
    }

    if (op.kind === 'draw') {
      // STRICT CANVAS CLAMPING: stroke points can NEVER leave [0..scene.width, 0..scene.height]
      const safeLocal = clampStagePtToLayerLocal(stagePt, getActiveLayer());
      // Pull-String Rope Stabilizer (Lazy Nezumi / Adobe Animate Fluid Brush)
      const ropeLen = Math.max(0, toolConfig.stabilizer) * 28;
      const rawDist = Math.hypot(safeLocal.x - op.lastPt.x, safeLocal.y - op.lastPt.y);
      if (rawDist < Math.max(1.5, ropeLen)) return;

      let nextX = safeLocal.x;
      let nextY = safeLocal.y;
      if (ropeLen > 2) {
        const pull = (rawDist - ropeLen) / rawDist;
        nextX = op.lastPt.x + (safeLocal.x - op.lastPt.x) * pull;
        nextY = op.lastPt.y + (safeLocal.y - op.lastPt.y) * pull;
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
      liveStrokeRef.current = op.stroke;
      scheduleLiveStrokePaint();
      return;
    }

    if (op.kind === 'liquify') {
      const dx = localPt.x - op.lastPt.x;
      const dy = localPt.y - op.lastPt.y;
      if (Math.hypot(dx, dy) < 2) return;
      op.lastPt = localPt;
      const scopedIds = selectedStrokeIds.length > 0 ? selectedStrokeIds : undefined;
      onCommitDrawingMutation(activeLayerId, currentFrame, (c) => ({
        ...c,
        art: {
          overlay: applyLiquifyToStrokes(
            c.art.overlay,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode,
            undefined,
            scopedIds
          ),
          line: applyLiquifyToStrokes(
            c.art.line,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode,
            undefined,
            scopedIds
          ),
          colour: applyLiquifyToStrokes(
            c.art.colour,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode,
            undefined,
            scopedIds
          ),
          underlay: applyLiquifyToStrokes(
            c.art.underlay,
            localPt,
            { x: dx, y: dy },
            toolConfig.liquifyRadius,
            toolConfig.liquifyStrength,
            toolConfig.liquifyMode,
            undefined,
            scopedIds
          ),
        },
      }));
      return;
    }

    if (op.kind === 'transformSelectedStrokes') {
      const cx = op.center.x;
      const cy = op.center.y;
      let matrix: Matrix2D;
      if (op.handle === 'rotate') {
        const curAng = Math.atan2(localPt.y - cy, localPt.x - cx);
        const delta = curAng - op.startAngle;
        const cos = Math.cos(delta);
        const sin = Math.sin(delta);
        const toOrigin: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: -cx, f: -cy };
        const rotM: Matrix2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
        const back: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: cx, f: cy };
        matrix = multiplyMatrix(back, multiplyMatrix(rotM, toOrigin));
      } else {
        const halfW = Math.max(6, op.bounds.width * 0.5);
        const halfH = Math.max(6, op.bounds.height * 0.5);
        let sx = 1;
        let sy = 1;
        if (op.handle === 'e' || op.handle === 'w') {
          sx = Math.max(0.12, Math.min(8, Math.abs(localPt.x - cx) / halfW));
        } else if (op.handle === 'n' || op.handle === 's') {
          sy = Math.max(0.12, Math.min(8, Math.abs(localPt.y - cy) / halfH));
        } else {
          sx = Math.max(0.12, Math.min(8, Math.abs(localPt.x - cx) / halfW));
          sy = Math.max(0.12, Math.min(8, Math.abs(localPt.y - cy) / halfH));
          if (e.shiftKey) {
            const uni = (sx + sy) * 0.5;
            sx = uni;
            sy = uni;
          }
        }
        const toOrigin: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: -cx, f: -cy };
        const sclM: Matrix2D = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
        const back: Matrix2D = { a: 1, b: 0, c: 0, d: 1, e: cx, f: cy };
        matrix = multiplyMatrix(back, multiplyMatrix(sclM, toOrigin));
      }

      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
        const updateList = (list: VectorStroke[]) =>
          list.map((s) => {
            const orig = op.origStrokes.get(s.id);
            if (!orig) return s;
            return { ...s, points: transformStrokePointsByMatrix(orig.points, matrix) };
          });
        return {
          ...cell,
          art: {
            overlay: updateList(cell.art.overlay),
            line: updateList(cell.art.line),
            colour: updateList(cell.art.colour),
            underlay: updateList(cell.art.underlay),
          },
        };
      });
      return;
    }

    if (op.kind === 'shape') {
      const tool = toolConfig.activeTool;
      const safeLocal = clampStagePtToLayerLocal(stagePt, getActiveLayer());
      const sx = op.start.x;
      const sy = op.start.y;
      let ex = safeLocal.x;
      let ey = safeLocal.y;
      if (e.shiftKey) {
        const d = Math.max(Math.abs(ex - sx), Math.abs(ey - sy));
        ex = sx + Math.sign(ex - sx || 1) * d;
        ey = sy + Math.sign(ey - sy || 1) * d;
      }

      let pts: StrokePoint[] = [];
      if (tool === 'shapeStar') {
        const shapeKind = toolConfig.animShapeType ?? 'star';
        pts = buildAnimStudioShapePoints(shapeKind, sx, sy, ex, ey).points;
      } else if (tool === 'line') {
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
      const { mat, inv } = getLayerMatrixPair(getActiveLayer());
      op.stroke.points = clampStrokeToCanvas(
        { ...op.stroke, points: pts },
        scene.width,
        scene.height,
        mat,
        inv
      ).points;
      liveStrokeRef.current = op.stroke;
      scheduleLiveStrokePaint();
      return;
    }

    if (op.kind === 'erase') {
      const safeLocal = clampStagePtToLayerLocal(stagePt, getActiveLayer());
      if (Math.hypot(safeLocal.x - op.lastPt.x, safeLocal.y - op.lastPt.y) > 4) {
        op.lastPt = safeLocal;
        applyEraserAt(safeLocal);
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
        const shiftList = (list: VectorStroke[]) =>
          list.map((s) => {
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
          });
        return {
          ...cell,
          art: {
            overlay: shiftList(cell.art.overlay),
            line: shiftList(cell.art.line),
            colour: shiftList(cell.art.colour),
            underlay: shiftList(cell.art.underlay),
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
            pivotX: op.initTransform.pivotX,
            pivotY: op.initTransform.pivotY,
          },
        }));
      } else if (op.mode === 'scale') {
        const h = op.handle;
        if (h === 'e' || h === 'w') {
          const startDx = Math.max(8, Math.abs(op.startStage.x - op.pivotStage.x));
          const curDx = Math.max(4, Math.abs(stagePt.x - op.pivotStage.x));
          const ratioX = curDx / startDx;
          onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
            transform: {
              scaleX: Number(Math.max(0.05, op.initTransform.scaleX * ratioX).toFixed(2)),
              pivotX: op.initTransform.pivotX,
              pivotY: op.initTransform.pivotY,
            },
          }));
        } else if (h === 'n' || h === 's') {
          const startDy = Math.max(8, Math.abs(op.startStage.y - op.pivotStage.y));
          const curDy = Math.max(4, Math.abs(stagePt.y - op.pivotStage.y));
          const ratioY = curDy / startDy;
          onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
            transform: {
              scaleY: Number(Math.max(0.05, op.initTransform.scaleY * ratioY).toFixed(2)),
              pivotX: op.initTransform.pivotX,
              pivotY: op.initTransform.pivotY,
            },
          }));
        } else {
          const curDist = Math.max(5, Math.hypot(stagePt.x - op.pivotStage.x, stagePt.y - op.pivotStage.y));
          const ratio = curDist / op.startDist;
          onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
            transform: {
              scaleX: Number(Math.max(0.05, op.initTransform.scaleX * ratio).toFixed(2)),
              scaleY: Number(Math.max(0.05, op.initTransform.scaleY * ratio).toFixed(2)),
              pivotX: op.initTransform.pivotX,
              pivotY: op.initTransform.pivotY,
            },
          }));
        }
      }
      return;
    }

    if (op.kind === 'boneSetup') {
      setBoneDraft({ x: op.start.x, y: op.start.y, endX: localPt.x, endY: localPt.y });
      return;
    }

    if (op.kind === 'bonePose') {
      const targetLayer = scene.layers.find((l) => l.id === op.targetLayerId);
      let poseLocal = localPt;
      if (targetLayer && workspaceView === 'camera') {
        const w = evaluateWorldTransform(targetLayer, scene.layers, currentFrame);
        poseLocal = applyMatrix(invertMatrix(w.matrix), stagePt);
      }
      const curAng = Math.atan2(poseLocal.y - op.rootPos.y, poseLocal.x - op.rootPos.x);
      const deltaDeg = ((curAng - op.startAngle) * 180) / Math.PI;
      const nextAngle = Number((op.initBoneAngle + deltaDeg).toFixed(1));
      onUpdateLayerKeyframe(op.targetLayerId, currentFrame, (_t, prevBones) => ({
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
      return;
    }

    // === ADDITIVE PRO TOOL DRAG MOVES ===
    if (op.kind === 'freeTransformPivot') {
      onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
        transform: {
          pivotX: Number(localPt.x.toFixed(1)),
          pivotY: Number(localPt.y.toFixed(1)),
        },
      }));
      return;
    }

    if (op.kind === 'perspectiveCorner') {
      const next = op.corners.map((p, idx) =>
        idx === op.idx ? { x: Number(localPt.x.toFixed(1)), y: Number(localPt.y.toFixed(1)) } : p
      ) as [Point2D, Point2D, Point2D, Point2D];
      op.corners = next;
      onUpdatePerspectiveCorners?.(activeLayerId, currentFrame, next);
      return;
    }

    if (op.kind === 'ikDrag') {
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      const solved = solveBoneChainIK(activeLayer.bones, op.tipBoneId, localPt, op.initAngles);
      op.initAngles = solved.boneAngles;
      onUpdateLayerKeyframe(activeLayerId, currentFrame, () => ({
        boneAngles: solved.boneAngles,
      }));
      return;
    }

    if (op.kind === 'curvePull') {
      const dx = localPt.x - op.startPt.x;
      const dy = localPt.y - op.startPt.y;
      const bent = applyDirectCurvePull(op.origStroke, op.anchorRatio, dx, dy, 0.42);
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => ({
        ...cell,
        art: {
          ...cell.art,
          [op.subLayer]: cell.art[op.subLayer].map((s) => (s.id === op.strokeId ? bent : s)),
        },
      }));
      return;
    }

    if (op.kind === 'freehandPolyLasso') {
      const last = op.pts[op.pts.length - 1];
      if (Math.hypot(localPt.x - last.x, localPt.y - last.y) > 4) {
        op.pts.push(localPt);
        setLassoPoints([...op.pts]);
      }
      return;
    }

    if (op.kind === 'cropDrag') {
      const x = Math.min(op.start.x, stagePt.x);
      const y = Math.min(op.start.y, stagePt.y);
      const width = Math.max(32, Math.abs(stagePt.x - op.start.x));
      const height = Math.max(32, Math.abs(stagePt.y - op.start.y));
      onUpdateCropBox?.({ x, y, width, height });
      return;
    }

    if (op.kind === 'gradientDrag') {
      op.end = localPt;
      setGradientDraft({ start: op.start, end: localPt });
      return;
    }

    if (op.kind === 'freezePaint') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 3) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      const nextUrl = paintFreezeMaskStroke(
        activeLayer.freezeMaskDataUrl,
        scene.width,
        scene.height,
        op.lastPt,
        localPt,
        (toolConfig.freezeBrushSize ?? 32) * 0.5,
        Boolean(toolConfig.freezeEraseMode)
      );
      op.lastPt = localPt;
      if (nextUrl) onUpdateLayerFreezeMask?.(activeLayer.id, nextUrl);
      return;
    }

    if (op.kind === 'rasterLiquify') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 3) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer || activeLayer.type !== 'image') return;
      const rasterMode =
        toolConfig.liquifyMode === 'freeze' || toolConfig.liquifyMode === 'thaw'
          ? 'push'
          : toolConfig.liquifyMode;
      const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
        kind: 'liquify',
        p0: op.lastPt,
        p1: localPt,
        mode: rasterMode,
        radius: toolConfig.liquifyRadius,
        strength: toolConfig.liquifyStrength,
      });
      op.lastPt = localPt;
      if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      return;
    }

    if (op.kind === 'smudge') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 3) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      const dx = localPt.x - op.lastPt.x;
      const dy = localPt.y - op.lastPt.y;
      if (activeLayer.type === 'image') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'smudge',
          p0: op.lastPt,
          p1: localPt,
          radius: (toolConfig.smudgeSize ?? 26) * 0.5,
          strength: toolConfig.smudgeStrength ?? 0.65,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      } else if (activeLayer.type === 'drawing') {
        const scopedIds = selectedStrokeIds.length > 0 ? selectedStrokeIds : undefined;
        onCommitDrawingMutation(activeLayerId, currentFrame, (c) => ({
          ...c,
          art: {
            overlay: applyLiquifyToStrokes(
              c.art.overlay,
              localPt,
              { x: dx, y: dy },
              toolConfig.smudgeSize ?? 26,
              toolConfig.smudgeStrength ?? 0.65,
              'push',
              undefined,
              scopedIds
            ),
            line: applyLiquifyToStrokes(
              c.art.line,
              localPt,
              { x: dx, y: dy },
              toolConfig.smudgeSize ?? 26,
              toolConfig.smudgeStrength ?? 0.65,
              'push',
              undefined,
              scopedIds
            ),
            colour: applyLiquifyToStrokes(
              c.art.colour,
              localPt,
              { x: dx, y: dy },
              toolConfig.smudgeSize ?? 26,
              toolConfig.smudgeStrength ?? 0.65,
              'push',
              undefined,
              scopedIds
            ),
            underlay: applyLiquifyToStrokes(
              c.art.underlay,
              localPt,
              { x: dx, y: dy },
              toolConfig.smudgeSize ?? 26,
              toolConfig.smudgeStrength ?? 0.65,
              'push',
              undefined,
              scopedIds
            ),
          },
        }));
      }
      op.lastPt = localPt;
      return;
    }

    if (op.kind === 'cloneStamp') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 5) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      op.lastPt = localPt;
      if (activeLayer.type === 'image') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'clone',
          dst: localPt,
          offsetX: op.offsetX,
          offsetY: op.offsetY,
          radius: (toolConfig.cloneSize ?? 26) * 0.5,
          opacity: toolConfig.opacity,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      } else if (activeLayer.type === 'drawing') {
        const srcPt = { x: localPt.x + op.offsetX, y: localPt.y + op.offsetY };
        const cellId = getExposedDrawingId(activeLayer, currentFrame);
        const cell = cellId ? activeLayer.drawings[cellId] : undefined;
        const hit = cell ? hitTestStrokes(cell.art[toolConfig.activeSubLayer], srcPt, (toolConfig.cloneSize ?? 26) * 0.6) : null;
        if (hit) {
          const cloneStroke: VectorStroke = {
            ...JSON.parse(JSON.stringify(hit)),
            id: `cln_${Date.now().toString(36)}`,
            points: hit.points.map((p) => ({ ...p, x: p.x - op.offsetX, y: p.y - op.offsetY })),
          };
          onCommitDrawingMutation(activeLayerId, currentFrame, (c) => ({
            ...c,
            art: { ...c.art, [toolConfig.activeSubLayer]: [...c.art[toolConfig.activeSubLayer], cloneStroke] },
          }));
        }
      }
      return;
    }

    if (op.kind === 'spotHeal') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 8) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      op.lastPt = localPt;
      if (activeLayer.type === 'image') {
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'healCircle',
          center: localPt,
          radius: (toolConfig.healSize ?? 28) * 0.5,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      } else if (activeLayer.type === 'drawing') {
        const r = (toolConfig.healSize ?? 28) * 0.5;
        onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          const updated: VectorStroke[] = [];
          for (const s of cell.art[sub]) updated.push(...eraseStrokeWithCircle(s, localPt, r));
          return { ...cell, art: { ...cell.art, [sub]: updated } };
        });
      }
      return;
    }

    if (op.kind === 'contentAwareMove' && op.origMap) {
      const dx = localPt.x - op.startPt.x;
      const dy = localPt.y - op.startPt.y;
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
        const sub = toolConfig.activeSubLayer;
        return {
          ...cell,
          art: {
            ...cell.art,
            [sub]: cell.art[sub].map((s) => {
              const orig = op.origMap?.get(s.id);
              if (!orig) return s;
              return { ...s, points: orig.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) };
            }),
          },
        };
      });
      return;
    }

    if (op.kind === 'mixerBrush') {
      if (Math.hypot(localPt.x - op.lastPt.x, localPt.y - op.lastPt.y) < 3) return;
      const activeLayer = getActiveLayer();
      if (!activeLayer) return;
      if (activeLayer.type === 'image') {
        const activePot = scene.palette.find((p) => p.id === toolConfig.activeColorId);
        const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
          kind: 'mixer',
          p0: op.lastPt,
          p1: localPt,
          colorHex: activePot?.color ?? '#3B82F6',
          radius: (toolConfig.mixerSize ?? 26) * 0.5,
          wetness: toolConfig.mixerWetness ?? 0.65,
          mix: toolConfig.mixerMix ?? 0.5,
        });
        if (nextUrl) onUpdateLayerImage?.(activeLayer.id, nextUrl);
      } else if (op.stroke) {
        op.stroke.points.push({ x: localPt.x, y: localPt.y, pressure: 0.85 });
        setLiveStroke({ ...op.stroke, points: [...op.stroke.points] });
      }
      op.lastPt = localPt;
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

    if (op.kind === 'knifeSlice') {
      setKnifeDraft(null);
      const cutDist = Math.hypot(op.endLocal.x - op.startLocal.x, op.endLocal.y - op.startLocal.y);
      if (cutDist >= 6) {
        let cutSummary = 0;
        let createdIds: string[] = [];
        onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          const res = sliceStrokesWithLine(
            cell.art[sub],
            selectedStrokeIds.length > 0 ? selectedStrokeIds : null,
            op.startLocal,
            op.endLocal,
            {
              keepSide: toolConfig.knifeKeepSide ?? 'both',
              separateDistance: toolConfig.knifeSeparatePx ?? 12,
              sceneW: scene.width,
              sceneH: scene.height,
            }
          );
          cutSummary = res.cutCount;
          createdIds = res.createdIds;
          if (res.cutCount === 0) return cell;
          return {
            ...cell,
            art: { ...cell.art, [sub]: res.nextStrokes },
          };
        });
        if (cutSummary > 0) {
          if (createdIds.length > 0) onSelectStrokes(createdIds);
          onStatusMessage(`Knife sliced ${cutSummary} stroke${cutSummary > 1 ? 's' : ''} cleanly`);
        } else {
          onStatusMessage('Knife line did not cross any stroke on active sub-layer');
        }
      }
      return;
    }

    if (op.kind === 'draw') {
      if (rafPaintRef.current !== null) {
        cancelAnimationFrame(rafPaintRef.current);
        rafPaintRef.current = null;
      }
      liveStrokeRef.current = null;
      const raw = op.stroke.points;
      if (raw.length >= 1) {
        const smoothPasses = toolConfig.smoothing > 0.6 ? 2 : toolConfig.smoothing > 0.25 ? 1 : 0;
        const eps = Math.max(0.6, toolConfig.smoothing * 2.2);
        const processed =
          raw.length > 3
            ? smoothStrokePoints(simplifyStrokePoints(raw, eps), smoothPasses, false)
            : raw;
        const targetLayer = scene.layers.find((l) => l.id === op.targetLayerId);
        const { mat, inv } = getLayerMatrixPair(targetLayer);
        const finalStroke = clampStrokeToCanvas(
          { ...op.stroke, points: processed },
          scene.width,
          scene.height,
          mat,
          inv
        );
        const strokesToCommit = buildSymmetryStrokeCopies(
          finalStroke,
          toolConfig.symmetry,
          scene.width * 0.5,
          scene.height * 0.5
        ).map((st) => clampStrokeToCanvas(st, scene.width, scene.height, mat, inv));
        onCommitDrawingMutation(op.targetLayerId, currentFrame, (cell) => {
          const sub = toolConfig.activeSubLayer;
          return {
            ...cell,
            art: { ...cell.art, [sub]: [...cell.art[sub], ...strokesToCommit] },
          };
        });
        // Instant Auto-Select on Draw (shows 8-handle bounding box + top rotation handle!)
        if (op.stroke.kind !== 'gapCloser' && toolConfig.autoSelectOnDraw !== false) {
          onSelectStrokes(strokesToCommit.map((s) => s.id));
        }
      }
      setLiveStroke(null);
      return;
    }

    if (op.kind === 'shape') {
      if (rafPaintRef.current !== null) {
        cancelAnimationFrame(rafPaintRef.current);
        rafPaintRef.current = null;
      }
      liveStrokeRef.current = null;
      const targetLayer = scene.layers.find((l) => l.id === op.targetLayerId);
      const { mat, inv } = getLayerMatrixPair(targetLayer);
      const finalShape = clampStrokeToCanvas({ ...op.stroke }, scene.width, scene.height, mat, inv);
      const shapesToCommit = buildSymmetryStrokeCopies(
        finalShape,
        toolConfig.symmetry,
        scene.width * 0.5,
        scene.height * 0.5
      ).map((st) => clampStrokeToCanvas(st, scene.width, scene.height, mat, inv));
      onCommitDrawingMutation(op.targetLayerId, currentFrame, (cell) => {
        const sub = toolConfig.activeSubLayer;
        return {
          ...cell,
          art: { ...cell.art, [sub]: [...cell.art[sub], ...shapesToCommit] },
        };
      });
      if (toolConfig.autoSelectOnDraw !== false) {
        onSelectStrokes(shapesToCommit.map((s) => s.id));
      }
      setLiveStroke(null);
      return;
    }

    if (op.kind === 'cutter') {
      if (op.pts.length >= 3) {
        const activeLayer = getActiveLayer();
        const world = activeLayer
          ? evaluateWorldTransform(activeLayer, scene.layers, currentFrame)
          : null;
        const stagePoly =
          workspaceView === 'camera' && world
            ? op.pts.map((p) => applyMatrix(world.matrix, p))
            : op.pts;

        // Store lasso selection mask + stage polygon so user can 1-click "Convert to 1 Single Object"!
        const maskRes = createSelectionMaskFromPolygonUrl(
          stagePoly,
          scene.width,
          scene.height,
          0,
          0
        );
        onUpdateSelection?.(maskRes.mask, maskRes.maskUrl, stagePoly);

        // Select any whole strokes on active layer intersecting the lasso (without destructive chopping unless needed)
        const cellId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
        const cell = activeLayer && cellId ? activeLayer.drawings[cellId] : null;
        let matchedIds: string[] = [];
        if (cell) {
          const allCellStrokes = [
            ...cell.art.underlay,
            ...cell.art.colour,
            ...cell.art.line,
            ...cell.art.overlay,
          ];
          matchedIds = allCellStrokes
            .filter((s) => s.points.some((pt) => pointInPolygon(pt, op.pts)))
            .map((s) => s.id);
        }

        // Count how many strokes across ALL visible drawing layers fall inside the lasso!
        let totalCrossLayerMatches = 0;
        for (const l of scene.layers) {
          if (l.type !== 'drawing' || !l.visible) continue;
          const cid = getExposedDrawingId(l, currentFrame);
          const c = cid ? l.drawings[cid] : undefined;
          if (!c) continue;
          const lw = evaluateWorldTransform(l, scene.layers, currentFrame);
          const flat = [...c.art.underlay, ...c.art.colour, ...c.art.line, ...c.art.overlay];
          for (const s of flat) {
            if (s.points.some((pt) => pointInPolygon(applyMatrix(lw.matrix, pt), stagePoly))) {
              totalCrossLayerMatches++;
            }
          }
        }

        if (matchedIds.length > 0) {
          onSelectStrokes(matchedIds);
        }
        if (totalCrossLayerMatches > 0) {
          onStatusMessage(
            `Lasso selected ${totalCrossLayerMatches} drawing stroke(s) — click "Convert to 1 Object" to unify`
          );
        } else {
          onStatusMessage('Lasso drawn — draw around drawings then click "Convert to 1 Object"');
        }
      }
      setLassoPoints([]);
      return;
    }

    if (op.kind === 'marquee' && marqueeBox) {
      const activeLayer = getActiveLayer();
      const cellId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
      const cell = activeLayer && cellId ? activeLayer.drawings[cellId] : null;
      if (cell && activeLayer) {
        const all = getAllCellStrokesBackToFront(cell);
        const rawHits = all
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
        onSelectStrokes(expandSelectionWithGroups(all, rawHits, activeLayer.isUnifiedObject));
      }
      setMarqueeBox(null);
      return;
    }

    if (op.kind === 'boneSetup' && boneDraft) {
      const rawLen = Math.hypot(boneDraft.endX - boneDraft.x, boneDraft.endY - boneDraft.y);
      // Support BOTH click-drag AND single-tap bone placement!
      const endX = rawLen > 15 ? boneDraft.endX : boneDraft.x;
      const endY = rawLen > 15 ? boneDraft.endY : boneDraft.y - 85;
      const len = Math.max(85, rawLen);

      const activeLayer = getActiveLayer();
      const existingBones = activeLayer?.bones ?? [];
      let parentId: string | null = selectedBoneId;
      if (!parentId && existingBones.length > 0) {
        const near = existingBones.find(
          (b) => Math.hypot(b.endX - boneDraft.x, b.endY - boneDraft.y) < 42
        );
        if (near) parentId = near.id;
      }
      const newBone: BoneNode = {
        id: `bone_${Date.now().toString(36)}`,
        name: `Bone_${existingBones.length + 1}`,
        parentId,
        x: boneDraft.x,
        y: boneDraft.y,
        endX,
        endY,
        radius: Math.max(95, Math.round(len * 1.5)),
        boneKind: toolConfig.boneKind,
      };
      if (onPlaceRigBone) {
        onPlaceRigBone(activeLayerId, newBone, selectedStrokeIds);
      } else {
        onAddBoneToLayer(activeLayerId, newBone);
        onStatusMessage(`Added ${newBone.name} (${toolConfig.boneKind}) to rig`);
      }
      onSelectBone(newBone.id);
      setBoneDraft(null);
      return;
    }

    // === ADDITIVE PRO TOOL POINTER-UP COMMITS ===
    if (op.kind === 'freehandPolyLasso') {
      if (op.pts.length >= 3) {
        const activeLayer = getActiveLayer();
        const world = activeLayer
          ? evaluateWorldTransform(activeLayer, scene.layers, currentFrame)
          : null;
        const stagePoly =
          workspaceView === 'camera' && world
            ? op.pts.map((p) => applyMatrix(world.matrix, p))
            : op.pts;
        const res = createSelectionMaskFromPolygonUrl(
          stagePoly,
          scene.width,
          scene.height,
          toolConfig.selectFeather ?? 0,
          toolConfig.selectShiftEdge ?? 0
        );
        onUpdateSelection?.(res.mask, res.maskUrl, stagePoly);
        onStatusMessage('Lasso selection ready — click "Convert to 1 Object" or Separate (Ctrl+J)');
      }
      setLassoPoints([]);
      return;
    }

    if (op.kind === 'contentAwareMove' && !op.origMap) {
      const activeLayer = getActiveLayer();
      if (activeLayer?.type === 'image' && activeSelectionMask) {
        const { localPt } = clientToLocalStage(e.clientX, e.clientY);
        const dx = localPt.x - op.startPt.x;
        const dy = localPt.y - op.startPt.y;
        if (Math.hypot(dx, dy) > 3) {
          const nextUrl = runRasterBrushOp(activeLayer, scene, currentFrame, {
            kind: 'contentAwareMove',
            mask: activeSelectionMask,
            dx,
            dy,
          });
          if (nextUrl) {
            onUpdateLayerImage?.(activeLayer.id, nextUrl);
            onStatusMessage('Content-Aware Moved object & reconstructed background');
          }
        }
      }
      return;
    }

    if (op.kind === 'mixerBrush' && op.stroke) {
      const finalMix = op.stroke;
      onCommitDrawingMutation(activeLayerId, currentFrame, (cell) => ({
        ...cell,
        art: { ...cell.art, [toolConfig.activeSubLayer]: [...cell.art[toolConfig.activeSubLayer], finalMix] },
      }));
      if (toolConfig.autoSelectOnDraw !== false) {
        onSelectStrokes([finalMix.id]);
      }
      setLiveStroke(null);
      return;
    }

    if (op.kind === 'gradientDrag') {
      const activeLayer = getActiveLayer();
      if (activeLayer?.type === 'image') {
        const startPot = scene.palette.find((p) => p.id === toolConfig.activeColorId);
        const nextUrl = paintGradientOnRasterLayer(
          activeLayer,
          activeLayer.imageWidth || scene.width,
          activeLayer.imageHeight || scene.height,
          op.start,
          op.end,
          startPot?.color ?? '#3B82F6',
          toolConfig.gradientEndColor ?? '#38BDF8',
          toolConfig.gradientType ?? 'linear',
          activeSelectionMaskUrl
        );
        if (nextUrl) {
          onUpdateLayerImage?.(activeLayer.id, nextUrl);
          onStatusMessage('Applied smooth gradient fill to PNG layer');
        }
      } else if (activeLayer?.type === 'drawing') {
        onAddGradientFillStroke?.(op.start, op.end);
      }
      setGradientDraft(null);
    }
  };

  const handleDoubleClick = () => {
    const activeLayerForDbl = getActiveLayer();
    if (activeLayerForDbl?.locked) return;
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
      if (toolConfig.autoSelectOnDraw !== false) {
        onSelectStrokes([finalPoly.id]);
      }
      polylineRef.current = [];
      setLiveStroke(null);
      onStatusMessage('Committed Polyline');
      return;
    }

    // Double-click closes Polygonal Lasso or commits Bezier Pen Path
    if ((toolConfig.activeTool === 'polyLasso' || toolConfig.activeTool === 'penBezier') && penPoints.length >= 2) {
      if (penPoints.length >= 3) {
        const res = createSelectionMaskFromPolygonUrl(
          penPoints,
          scene.width,
          scene.height,
          toolConfig.selectFeather ?? 0,
          toolConfig.selectShiftEdge ?? 0
        );
        onUpdateSelection?.(res.mask, res.maskUrl, penPoints);
      }
      const activeLayer = getActiveLayer();
      if (toolConfig.activeTool === 'penBezier' && activeLayer?.type === 'drawing') {
        const penStroke: VectorStroke = {
          id: `pen_${Date.now().toString(36)}`,
          kind: 'pencil',
          colorId: toolConfig.activeColorId,
          points: penPoints.map((p) => ({ x: p.x, y: p.y, pressure: 1 })),
          closed: penPoints.length >= 3,
          size: toolConfig.pencilSize,
          minSizeRatio: 1,
          opacity: toolConfig.opacity,
          texture: 'solid',
          hardness: 1,
          lineCap: 'round',
          lineJoin: 'round',
        };
        onCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => ({
          ...cell,
          art: { ...cell.art, [toolConfig.activeSubLayer]: [...cell.art[toolConfig.activeSubLayer], penStroke] },
        }));
        if (toolConfig.autoSelectOnDraw !== false) {
          onSelectStrokes([penStroke.id]);
        }
      }
      setPenPoints([]);
      onStatusMessage(
        toolConfig.activeTool === 'penBezier' ? 'Committed Bezier Pen path' : 'Closed Polygonal Lasso selection'
      );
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

  const currentActiveLayer = getActiveLayer();
  const isActiveLayerLocked = Boolean(currentActiveLayer?.locked);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-w-0 min-h-0 bg-[var(--stage-backdrop)] overflow-hidden flex flex-col"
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
        className={`toonse-canvas-surface w-full h-full block ${
          isActiveLayerLocked ? 'cursor-not-allowed' : 'cursor-crosshair'
        }`}
      />

      {/* Locked Layer Notice */}
      {isActiveLayerLocked && currentActiveLayer && (
        <div
          data-testid="stage-locked-layer-banner"
          className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-lg bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] shadow-md pointer-events-none"
        >
          Layer &quot;{currentActiveLayer.name}&quot; is locked — unlock to select or edit
        </div>
      )}

      {/* Harmony On-Stage Master Controller 2D XY Pad Widget */}
      {scene.masterController?.enabled && (
        <div
          aria-label="Harmony Master Controller XY Rig Pad"
          className="absolute top-3 left-3 z-20 bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-lg p-2 shadow-xl w-[132px] select-none"
        >
          <div className="flex items-center justify-between text-[10px] text-[var(--text-primary)] mb-1.5">
            <span className="font-semibold truncate">{scene.masterController.name}</span>
            <button
              type="button"
              onClick={() => onUpdateMasterController({ x: 0, y: 0 })}
              className="text-[var(--accent)] hover:underline font-mono"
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
            className="relative w-full h-[96px] rounded bg-[var(--bg-input)] border border-[var(--border-strong)] cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-[var(--border-strong)]" />
            <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]" />
            <div
              className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-[var(--accent)] border-2 border-[var(--bg-surface)] shadow"
              style={{
                left: `${((scene.masterController.x + 1) * 0.5) * 100}%`,
                top: `${((scene.masterController.y + 1) * 0.5) * 100}%`,
              }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[9px] font-mono text-[var(--text-muted)]">
            <span>X: {scene.masterController.x.toFixed(2)}</span>
            <span>Y: {scene.masterController.y.toFixed(2)}</span>
          </div>
        </div>
      )}

      {/* Floating Quick Action Bar when Drawing / Lasso Selection is active (hidden when layer is locked) */}
      {!isActiveLayerLocked &&
        (selectedStrokeIds.length > 0 || (activeSelectionPolygon && activeSelectionPolygon.length >= 3)) && (
          <div
            data-testid="stage-selection-action-bar"
            className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-lg px-2 py-1 shadow-xl max-w-[calc(100%-24px)] overflow-x-auto"
          >
            {((activeSelectionPolygon && activeSelectionPolygon.length >= 3) ||
              (!currentActiveLayer?.isUnifiedObject && selectedStrokeIds.length >= 2)) &&
              onConvertLassoToSingleObject && (
                <button
                  type="button"
                  data-testid="stage-convert-single-object-btn"
                  onClick={onConvertLassoToSingleObject}
                  className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  Convert to 1 Single Object
                </button>
              )}
            {onAddSelectedTo3DSpace && (
              <button
                type="button"
                data-testid="stage-add-3d-btn"
                onClick={onAddSelectedTo3DSpace}
                className="h-7 px-2.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11px] font-semibold whitespace-nowrap shrink-0"
              >
                Add to 3D Space
              </button>
            )}
          </div>
        )}

      {/* Harmony 4-Sublayer Art Stack (O / L / C / U) pinned on right edge of stage */}
      <div
        className="absolute right-2 top-1/2 -translate-y-1/2 flex flex-col gap-1 bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-md p-1 shadow-md z-10"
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
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {sub.short}
            </button>
          );
        })}
        <div className="h-px bg-[var(--border-subtle)] my-0.5" />
        <button
          type="button"
          onClick={onCreateColourArtFromLineArt}
          aria-label="Create Colour Art from Line Art"
          title="Create Colour Art from Line Art"
          className="w-8 h-8 md:w-7 md:h-7 rounded text-[10px] font-mono font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] flex items-center justify-center transition-colors"
        >
          L→C
        </button>
      </div>

      {/* Bottom Compact Harmony Stage Status & View Controls Bar */}
      <div className="absolute bottom-2 left-2 right-12 flex items-center justify-between gap-2 pointer-events-none z-10">
        <div className="pointer-events-auto flex items-center gap-1 bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-md px-1.5 py-1 overflow-x-auto max-w-full shadow-sm">
          <button
            type="button"
            onClick={fitStageToViewport}
            aria-label="Reset Stage View"
            title="Reset View (Fit Stage)"
            className="h-7 px-2 rounded text-[11px] font-mono tabular-nums text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>{Math.round(viewSettings.zoom * 100)}%</span>
          </button>

          {Math.abs(viewSettings.rotation) > 0.5 && (
            <button
              type="button"
              onClick={() => onChangeViewSettings({ rotation: 0 })}
              aria-label="Reset Desk Rotation"
              title="Reset Rotation"
              className="h-7 px-1.5 rounded text-[11px] font-mono tabular-nums text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{Math.round(viewSettings.rotation)}°</span>
            </button>
          )}

          <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => onChangeViewSettings({ lightTable: !viewSettings.lightTable })}
            aria-label="Toggle Light Table"
            aria-pressed={viewSettings.lightTable}
            title="Light Table (Dim other layers)"
            className={`h-7 px-2 rounded text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              viewSettings.lightTable
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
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
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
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
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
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
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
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
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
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
