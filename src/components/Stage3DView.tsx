import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyMWPToVectorStrokes,
  initialMWPState,
  MeshWarpPuppetState,
  MWPTransformPoint,
} from '../engine/animstudio/meshPuppetWrapEngine';
import {
  AnimShapeType,
  applyDirectStrokePullToStrokes,
  buildAnimStudioShapePoints,
  OrbitCameraParams,
  projectPoint3DOrbit,
  unprojectScreenToLayerPlane3D,
} from '../engine/animstudio/strokePullEngine';
import { hexToHsv, normalizeHex } from '../engine/colorUtils';
import {
  applyAllDeformersToStrokePoints,
  createCurveDeformerFromBounds,
  createEnvelopeFromBounds,
  createMeshWarpGrid,
  interpolateDeformerKeyframes,
} from '../engine/deformers';
import { sliceStrokesWithLine } from '../engine/knifeEngine';
import {
  evaluateLayerStateAtFrame,
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
} from '../engine/math';
import { applyMat4ToPoint3D, transformToMat4 } from '../engine/projection3d';
import { getCachedImage } from '../engine/rasterEngine';
import { selectSupportedVideoMimeType, triggerDownload } from '../engine/storage';
import {
  createArcDeformFromBounds,
  DEFAULT_ARC_DEFORM,
} from '../engine/arcDeform';
import {
  clampScaleZ,
  pointInProjectedQuad,
} from '../engine/selectionCohesion';
import {
  AnimationScene,
  ArcDeformConfig,
  ArtSubLayerId,
  BooleanOpType,
  BoneNode,
  ColourPot,
  CurveDeformerPose,
  Point2D,
  Point3D,
  PuppetPin,
  StrokePoint,
  StudioLayer,
  Transform2D,
  VectorStroke,
} from '../engine/types';
import { MWPTransformHud } from './MWPTransformHud';
import {
  StudioColorWheel,
  StudioSelect,
  StudioSlider,
} from './StudioControls';

export type Stage3DToolId =
  | 'hand'
  | 'orbit'
  | 'select'
  | 'brush'
  | 'shape'
  | 'fill'
  | 'eraser'
  | 'knife'
  | 'pivot'
  | 'liquify'
  | 'pull'
  | 'mwp'
  | 'bone'
  | 'curve'
  | 'envelope'
  | 'mesh'
  | 'puppet'
  | 'arcDeform';

export type Stage3DWorldStyle = 'white' | 'darkWired';

interface Stage3DViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  activeColorId: string;
  theme: 'dark' | 'light';
  activeColorHex: string;
  autoRecordMode?: boolean;
  onToggleAutoRecordMode?: () => void;
  onRecordKeyframeAndStep?: () => void;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayer3DTransform: (layerId: string, patch: Partial<Transform2D>) => void;
  onUpdateLayer3DDirect: (layerId: string, updater: (layer: StudioLayer) => StudioLayer) => void;
  onUpdateLayerKeyframe3D: (
    layerId: string,
    updater: (layer: StudioLayer) => {
      transform?: Partial<Transform2D>;
      boneAngles?: Record<string, number>;
      curvePose?: CurveDeformerPose;
      envelopePoints?: Point2D[];
      meshVertices?: Point2D[];
      puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
      arcDeformPose?: ArcDeformConfig;
    }
  ) => void;
  onRecord3DKeyframe: (layerId: string) => void;
  onColorFill3DLayer: (layerId: string, hexColor: string, recolorExistingFills: boolean) => void;
  onRunBooleanOp3D?: (layerId: string, op: BooleanOpType) => void;
  onAddActiveTo3DSpace?: () => void;
  onDelete3DLayer?: (layerId: string) => void;
  onBackToCamera?: () => void;
  onStatusMessage?: (msg: string) => void;
}

type CameraViewAngle = 'perspective' | 'isometric' | 'front' | 'back' | 'top' | 'side';

const TOOL_BUTTONS: Array<{ id: Stage3DToolId; label: string }> = [
  { id: 'hand', label: 'Hand' },
  { id: 'orbit', label: 'Orbit' },
  { id: 'select', label: 'Select' },
  { id: 'brush', label: 'Brush' },
  { id: 'shape', label: 'Shape' },
  { id: 'fill', label: 'Fill' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'knife', label: 'Knife' },
  { id: 'pivot', label: 'Pivot' },
  { id: 'liquify', label: 'Liquify' },
  { id: 'pull', label: 'Pull' },
  { id: 'mwp', label: 'MWP Warp' },
  { id: 'bone', label: 'Bones' },
  { id: 'curve', label: 'Curve' },
  { id: 'envelope', label: 'Envelope' },
  { id: 'mesh', label: 'Mesh' },
  { id: 'puppet', label: 'Puppet' },
  { id: 'arcDeform', label: 'Bend/Wave' },
];

const SUB_KEYS: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];

interface Render3DLayerItem {
  layer: StudioLayer;
  evalW: ReturnType<typeof evaluateWorldTransform>;
  mat4: ReturnType<typeof transformToMat4>;
  deformState: ReturnType<typeof interpolateDeformerKeyframes>;
  strokes: VectorStroke[];
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
    cx: number;
    cy: number;
  };
  projCorners: Array<{ x: number; y: number; depth: number; scale: number }>;
  centerProj: { x: number; y: number; depth: number; scale: number };
}

/**
 * 3D Space renderer shared by both live viewport AND 3D video export.
 * Supports toggling cleanly between:
 *  - 'white' (default): solid #FFFFFF white world with zero wires and zero axis guides
 *  - 'darkWired': dark studio space with projected 3D floor wire grid and X/Y/Z axis indicators
 */
export function render3DStageFrameToContext(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: AnimationScene,
  frame: number,
  layersIn3D: StudioLayer[],
  cam: OrbitCameraParams,
  options?: {
    forExport?: boolean;
    worldStyle?: Stage3DWorldStyle;
    selectedLayerId?: string;
    active3DTool?: Stage3DToolId;
    mwpState?: MeshWarpPuppetState;
    showBoundsFrame?: boolean;
  }
): Render3DLayerItem[] {
  const projectView = (p: Point3D) => projectPoint3DOrbit(p, cam);
  const camDist = cam.camDist ?? 1450;
  const worldStyle: Stage3DWorldStyle = options?.worldStyle ?? 'white';
  const isExport = Boolean(options?.forExport);

  if (worldStyle === 'darkWired') {
    if (isExport) {
      // Strictly clean solid background during recording: zero wires, grid, axes, or labels!
      ctx.fillStyle = '#141416';
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#13151B');
      grad.addColorStop(1, '#1C1F28');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Projected 3D floor wire grid (live viewport ONLY — strictly excluded from export/recording)
      const floorY = scene.height * 0.85;
      const originX = scene.width * 0.5;
      const gridHalf = 700;
      const gridStep = 140;
      const minDepth = -camDist + 80;

      ctx.save();
      for (let gx = -gridHalf; gx <= gridHalf; gx += gridStep) {
        const a = projectView({ x: originX + gx, y: floorY, z: -gridHalf });
        const b = projectView({ x: originX + gx, y: floorY, z: gridHalf });
        if (a.depth <= minDepth || b.depth <= minDepth) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = gx === 0 ? 'rgba(148, 163, 184, 0.48)' : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = gx === 0 ? 1.5 : 1;
        ctx.stroke();
      }
      for (let gz = -gridHalf; gz <= gridHalf; gz += gridStep) {
        const a = projectView({ x: originX - gridHalf, y: floorY, z: gz });
        const b = projectView({ x: originX + gridHalf, y: floorY, z: gz });
        if (a.depth <= minDepth || b.depth <= minDepth) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = gz === 0 ? 'rgba(148, 163, 184, 0.48)' : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = gz === 0 ? 1.5 : 1;
        ctx.stroke();
      }

      // World Origin X / Y / Z direction axis indicators (live viewport ONLY)
      const originP = projectView({ x: originX, y: floorY, z: 0 });
      if (originP.depth > minDepth) {
        const axisLen = 190;
        const axes: Array<{ to: Point3D; color: string; label: string }> = [
          { to: { x: originX + axisLen, y: floorY, z: 0 }, color: '#F4F4F5', label: 'X' },
          { to: { x: originX, y: floorY - axisLen, z: 0 }, color: '#A1A1AA', label: 'Y' },
          { to: { x: originX, y: floorY, z: axisLen }, color: '#71717A', label: 'Z' },
        ];
        ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
        for (const ax of axes) {
          const endP = projectView(ax.to);
          if (endP.depth <= minDepth) continue;
          ctx.beginPath();
          ctx.moveTo(originP.x, originP.y);
          ctx.lineTo(endP.x, endP.y);
          ctx.strokeStyle = ax.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.fillStyle = ax.color;
          ctx.beginPath();
          ctx.arc(endP.x, endP.y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(ax.label, endP.x + 6, endP.y + 4);
        }
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(originP.x, originP.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else {
    // 100% Pure White 3D World (matches 2D canvas paper — clean for both live work and video recording)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  }

  const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
  const resolveStrokeColor = (stroke: VectorStroke): string => {
    if (stroke.customColor) return stroke.customColor;
    return paletteMap.get(stroke.colorId)?.color || '#18181B';
  };
  const resolveFillColor = (stroke: VectorStroke): string | null => {
    if (stroke.kind === 'fill') {
      return stroke.customColor || paletteMap.get(stroke.colorId)?.color || '#3B82F6';
    }
    if (stroke.fillColorId) return paletteMap.get(stroke.fillColorId)?.color || null;
    return null;
  };

  const mwpState = options?.mwpState;
  const mwpNetVal = mwpState ? mwpState.hudIncrementValue - mwpState.hudDecrementValue : 0;

  const renderItems: Render3DLayerItem[] = layersIn3D
    .filter((l) => l.visible)
    .map((layer) => {
      const evalW = evaluateWorldTransform(layer, scene.layers, frame);
      const mat4 = transformToMat4(evalW.localTransform, scene.width, scene.height);
      const deformState = interpolateDeformerKeyframes(layer, frame, evalW.boneAngles);
      const cellId = layer.type === 'drawing' ? getExposedDrawingId(layer, frame) : null;
      const cell = cellId ? layer.drawings[cellId] : undefined;
      let strokes: VectorStroke[] = cell
        ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
        : [];

      if (
        !options?.forExport &&
        options?.selectedLayerId === layer.id &&
        options?.active3DTool === 'mwp' &&
        mwpState &&
        mwpState.transformPoints.length > 0 &&
        mwpNetVal !== 0
      ) {
        strokes = applyMWPToVectorStrokes(
          strokes,
          mwpState.transformPoints,
          mwpState.hudTransformProperty,
          mwpNetVal,
          mwpState.hudAxis
        );
      }

      const b = getStrokesBounds(strokes) ?? {
        minX: scene.width * 0.25,
        minY: scene.height * 0.2,
        maxX: scene.width * 0.75,
        maxY: scene.height * 0.8,
        width: scene.width * 0.5,
        height: scene.height * 0.6,
        cx: scene.width * 0.5,
        cy: scene.height * 0.5,
      };
      const pad = 10;
      const corners3D = [
        { x: b.minX - pad, y: b.minY - pad, z: 0 },
        { x: b.maxX + pad, y: b.minY - pad, z: 0 },
        { x: b.maxX + pad, y: b.maxY + pad, z: 0 },
        { x: b.minX - pad, y: b.maxY + pad, z: 0 },
      ];
      const projCorners = corners3D.map((c) => projectView(applyMat4ToPoint3D(mat4, c)));
      const centerWorld = applyMat4ToPoint3D(mat4, { x: b.cx, y: b.cy, z: 0 });
      const centerProj = projectView(centerWorld);
      return { layer, evalW, mat4, deformState, strokes, bounds: b, projCorners, centerProj };
    })
    .filter((item) => item.centerProj.depth > -camDist + 75)
    .sort((a, b) => b.centerProj.depth - a.centerProj.depth);

  for (const item of renderItems) {
    const { layer, mat4, deformState, strokes, projCorners } = item;
    const isSelected = !options?.forExport && options?.selectedLayerId === layer.id;

    const scaleZVal = clampScaleZ(item.evalW.localTransform.scaleZ);
    // Z-axis relief extrusion: 0 = flat 2D card, 1..30 = genuine stacked 3D depth behind the exact-color front face
    const depthPx = scaleZVal * 2.6;
    const extrudeSteps = depthPx >= 1.5 ? Math.min(12, Math.max(1, Math.round(scaleZVal * 0.42))) : 0;

    const shadeHex = (hex: string, factor: number): string => {
      const clean = hex.replace('#', '').trim();
      const full =
        clean.length === 3
          ? clean.split('').map((ch) => ch + ch).join('')
          : clean.padEnd(6, '0');
      const num = parseInt(full.slice(0, 6), 16);
      if (Number.isNaN(num)) return hex;
      const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
      const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
      const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
      return `rgb(${r},${g},${b})`;
    };

    if (layer.type === 'image' && layer.imageDataUrl) {
      const img = getCachedImage(layer.imageDataUrl);
      if (img) {
        const iw = layer.imageWidth || scene.width;
        const ih = layer.imageHeight || scene.height;
        const drawImageAtZ = (zOffset: number, alpha: number) => {
          const c3 = [
            { x: item.bounds.minX - 10, y: item.bounds.minY - 10, z: zOffset },
            { x: item.bounds.maxX + 10, y: item.bounds.minY - 10, z: zOffset },
            { x: item.bounds.maxX + 10, y: item.bounds.maxY + 10, z: zOffset },
            { x: item.bounds.minX - 10, y: item.bounds.maxY + 10, z: zOffset },
          ];
          const pc = c3.map((c) => projectView(applyMat4ToPoint3D(mat4, c)));
          const p0 = pc[0];
          const p1 = pc[1];
          const p3 = pc[3];
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.transform(
            (p1.x - p0.x) / iw,
            (p1.y - p0.y) / iw,
            (p3.x - p0.x) / ih,
            (p3.y - p0.y) / ih,
            p0.x,
            p0.y
          );
          ctx.drawImage(img, 0, 0, iw, ih);
          ctx.restore();
        };
        for (let s = extrudeSteps; s >= 1; s--) {
          drawImageAtZ(-(depthPx * s) / extrudeSteps, 0.25 + 0.45 * (1 - s / (extrudeSteps + 1)));
        }
        drawImageAtZ(0, Math.max(0.05, Math.min(1, item.evalW.localTransform.opacity)));
      }
    } else {
      const deformedList = strokes
        .filter((st) => st.points.length > 0)
        .map((st) => ({
          stroke: st,
          deformedPts: applyAllDeformersToStrokePoints(st.points, deformState),
          strokeHex: resolveStrokeColor(st),
          fillHex: resolveFillColor(st),
        }));

      const renderStrokeSlice = (zOffset: number, shadeFactor: number) => {
        for (const entry of deformedList) {
          const { stroke, deformedPts, strokeHex, fillHex } = entry;
          const projPts = deformedPts.map((pt) =>
            projectView(applyMat4ToPoint3D(mat4, { x: pt.x, y: pt.y, z: zOffset }))
          );
          const avgScale =
            projPts.reduce((acc, p) => acc + p.scale, 0) / Math.max(1, projPts.length);

          ctx.save();
          ctx.globalAlpha = Math.max(
            0.05,
            Math.min(1, stroke.opacity * item.evalW.localTransform.opacity)
          );
          ctx.beginPath();
          ctx.moveTo(projPts[0].x, projPts[0].y);
          for (let i = 1; i < projPts.length; i++) {
            ctx.lineTo(projPts[i].x, projPts[i].y);
          }
          if (stroke.closed || stroke.kind === 'fill') ctx.closePath();

          if (fillHex && (stroke.kind === 'fill' || stroke.fillColorId)) {
            ctx.fillStyle = shadeFactor < 0.99 ? shadeHex(fillHex, shadeFactor) : fillHex;
            ctx.fill();
          }
          if (stroke.kind !== 'fill') {
            ctx.strokeStyle = shadeFactor < 0.99 ? shadeHex(strokeHex, shadeFactor) : strokeHex;
            ctx.lineWidth = Math.max(1.2, stroke.size * avgScale);
            ctx.lineCap = stroke.lineCap || 'round';
            ctx.lineJoin = stroke.lineJoin || 'round';
            ctx.stroke();
          }
          ctx.restore();
        }
      };

      // Extruded back-to-front depth slices (gives genuine visible Z-axis thickness when rotated X/Y)
      for (let s = extrudeSteps; s >= 1; s--) {
        const zSlice = -(depthPx * s) / extrudeSteps;
        const shade = 0.56 + 0.24 * (1 - s / Math.max(1, extrudeSteps));
        renderStrokeSlice(zSlice, shade);
      }
      // Front face always uses 100% exact unaltered colors
      renderStrokeSlice(0, 1);
    }

    // Optional clean selection/bounds outline (never rendered during 3D video recording)
    if (
      !options?.forExport &&
      (options?.showBoundsFrame || (isSelected && options?.active3DTool === 'select'))
    ) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      projCorners.forEach((p, idx) =>
        idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)
      );
      ctx.closePath();
      ctx.strokeStyle =
        worldStyle === 'darkWired'
          ? isSelected
            ? '#F4F4F5'
            : 'rgba(212, 212, 216, 0.3)'
          : isSelected
            ? '#18181B'
            : 'rgba(113, 113, 122, 0.38)';
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  return renderItems;
}

export const Stage3DView: React.FC<Stage3DViewProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  activeColorId,
  activeColorHex,
  autoRecordMode = true,
  onToggleAutoRecordMode,
  onRecordKeyframeAndStep,
  onSelectLayer,
  onUpdateLayer3DTransform,
  onUpdateLayer3DDirect,
  onUpdateLayerKeyframe3D,
  onRecord3DKeyframe,
  onColorFill3DLayer,
  onRunBooleanOp3D,
  onAddActiveTo3DSpace,
  onDelete3DLayer,
  onBackToCamera,
  onStatusMessage,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [worldStyle, setWorldStyle] = useState<Stage3DWorldStyle>('white');
  const [viewAngle, setViewAngle] = useState<CameraViewAngle>('perspective');
  const [orbitYaw, setOrbitYaw] = useState(-24);
  const [orbitPitch, setOrbitPitch] = useState(14);
  const [orbitZoom, setOrbitZoom] = useState(1.0);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [panZ, setPanZ] = useState(0);
  const [turntableOn, setTurntableOn] = useState(false);
  const [showBoundsFrame, setShowBoundsFrame] = useState(false);
  const [panelTab, setPanelTab] = useState<'transform' | 'tools' | 'color'>('transform');
  const [active3DTool, setActive3DTool] = useState<Stage3DToolId>('hand');
  const [isRecording3D, setIsRecording3D] = useState(false);
  const [record3DProgress, setRecord3DProgress] = useState(0);

  // Tool settings inside 3D Space
  const [brushSize3D, setBrushSize3D] = useState(7);
  const [liquifyMode3D, setLiquifyMode3D] = useState<'push' | 'bloat' | 'pinch' | 'twirl' | 'smooth'>('push');
  const [liquifyRadius3D, setLiquifyRadius3D] = useState(75);
  const [liquifyStrength3D, setLiquifyStrength3D] = useState(0.55);
  const [shapeType3D, setShapeType3D] = useState<AnimShapeType>('star');
  const [boneMode3D, setBoneMode3D] = useState<'setup' | 'pose'>('setup');
  const [mwpState, setMwpState] = useState<MeshWarpPuppetState>(initialMWPState);

  // Multi-touch gesture tracking (2-finger pinch zoom deep inside / out + 2-finger hand pan)
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startMidX: number;
    startMidY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  // Interactive draft overlays in 3D Space
  const [liveBrushPts, setLiveBrushPts] = useState<StrokePoint[] | null>(null);
  const [liveShapeDraft, setLiveShapeDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [liveKnifeDraft, setLiveKnifeDraft] = useState<{ start: Point2D; end: Point2D } | null>(null);
  const [liveBoneDraft, setLiveBoneDraft] = useState<{ x: number; y: number; endX: number; endY: number } | null>(null);

  const pickInitial3DColor = (hex: string): string => {
    const clean = normalizeHex(hex || '#3B82F6');
    const hsv = hexToHsv(clean);
    return hsv.v < 24 ? '#F97316' : clean;
  };
  const [fillColor3D, setFillColor3D] = useState<string>(() => pickInitial3DColor(activeColorHex));

  type DragState3D =
    | { kind: 'pan'; x: number; y: number; panX: number; panY: number }
    | { kind: 'orbit'; x: number; y: number; yaw: number; pitch: number }
    | { kind: 'moveLayer'; layerId: string; startLocal: Point2D; startX: number; startY: number }
    | { kind: 'brush'; layerId: string; pts: StrokePoint[] }
    | { kind: 'shape'; layerId: string; x0: number; y0: number }
    | { kind: 'eraser'; layerId: string }
    | { kind: 'knife'; layerId: string; start: Point2D }
    | { kind: 'liquify'; layerId: string; lastLocal: Point2D }
    | { kind: 'boneAdd'; layerId: string; start: Point2D }
    | { kind: 'bonePose'; layerId: string; boneId: string; origin: Point2D; baseAngle: number }
    | { kind: 'curveHandle'; layerId: string; handle: 'p0' | 'c0' | 'c1' | 'p1' }
    | { kind: 'envelopePt'; layerId: string; index: number }
    | { kind: 'meshPt'; layerId: string; index: number }
    | { kind: 'puppetPin'; layerId: string; pinId: string; restX: number; restY: number };

  const dragRef = useRef<DragState3D | null>(null);

  useEffect(() => {
    const clean = normalizeHex(activeColorHex || '#3B82F6');
    if (hexToHsv(clean).v >= 24) {
      setFillColor3D(clean);
    }
  }, [activeColorHex]);

  // Smooth 360-degree studio turntable spin when toggled
  useEffect(() => {
    if (!turntableOn) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      setViewAngle('perspective');
      setOrbitYaw((y) => (y + dt * 38) % 360);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [turntableOn]);

  // STRICT 3D SPACE ISOLATION: ONLY flat 2D drawings explicitly added to 3D Space exist here.
  const layersIn3D = useMemo(
    () => scene.layers.filter((l) => (l.type === 'drawing' || l.type === 'image') && l.in3DSpace),
    [scene.layers]
  );

  const selected3DLayer: StudioLayer | undefined = useMemo(() => {
    const exact = layersIn3D.find((l) => l.id === activeLayerId);
    if (exact) return exact;
    return layersIn3D[0];
  }, [activeLayerId, layersIn3D]);

  const activeEval = selected3DLayer
    ? evaluateWorldTransform(selected3DLayer, scene.layers, currentFrame)
    : null;

  const getOrbitCameraParams = (
    viewportW: number,
    viewportH: number,
    scalePanFromW?: number,
    scalePanFromH?: number
  ): OrbitCameraParams => {
    const effYaw =
      viewAngle === 'top'
        ? 0
        : viewAngle === 'side'
          ? -90
          : viewAngle === 'front'
            ? 0
            : viewAngle === 'back'
              ? 180
              : viewAngle === 'isometric'
                ? -38
                : orbitYaw;
    const effPitch =
      viewAngle === 'top'
        ? 86
        : viewAngle === 'side'
          ? 0
          : viewAngle === 'front' || viewAngle === 'back'
            ? 0
            : viewAngle === 'isometric'
              ? 28
              : orbitPitch;

    const sx = scalePanFromW && scalePanFromW > 0 ? viewportW / scalePanFromW : 1;
    const sy = scalePanFromH && scalePanFromH > 0 ? viewportH / scalePanFromH : 1;

    return {
      viewportW,
      viewportH,
      sceneW: scene.width,
      sceneH: scene.height,
      yawDeg: effYaw,
      pitchDeg: effPitch,
      zoom: orbitZoom,
      panX: panX * sx,
      panY: panY * sy,
      panZ,
      camDist: 1450,
    };
  };

  const handleReset3DView = () => {
    setTurntableOn(false);
    setViewAngle('perspective');
    setOrbitYaw(-24);
    setOrbitPitch(14);
    setOrbitZoom(1.0);
    setPanX(0);
    setPanY(0);
    setPanZ(0);
  };

  const handleRecord3DVideo = async () => {
    if (isRecording3D) return;
    if (typeof MediaRecorder === 'undefined') {
      onStatusMessage?.('Video recording is not supported in this browser.');
      return;
    }

    setIsRecording3D(true);
    setRecord3DProgress(2);

    const exportW = Math.max(2, scene.width & ~1);
    const exportH = Math.max(2, scene.height & ~1);
    const liveW = canvasRef.current?.clientWidth || exportW;
    const liveH = canvasRef.current?.clientHeight || exportH;
    const exportCam = getOrbitCameraParams(exportW, exportH, liveW, liveH);

    const offCanvas = document.createElement('canvas');
    offCanvas.width = exportW;
    offCanvas.height = exportH;
    offCanvas.style.position = 'fixed';
    offCanvas.style.left = '-10000px';
    offCanvas.style.top = '-10000px';
    offCanvas.style.width = `${exportW}px`;
    offCanvas.style.height = `${exportH}px`;
    offCanvas.style.pointerEvents = 'none';
    offCanvas.style.opacity = '0.001';
    document.body.appendChild(offCanvas);

    let stream: MediaStream | null = null;
    try {
      const ctx = offCanvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Could not initialize 3D video export canvas.');

      // Draw frame 1 immediately using active world style before starting stream
      render3DStageFrameToContext(ctx, exportW, exportH, scene, 1, layersIn3D, exportCam, {
        forExport: true,
        worldStyle,
      });

      const targetFps = Math.max(6, Math.min(60, scene.fps || 24));
      const capFn = (
        offCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
      ).captureStream;
      if (typeof capFn !== 'function') {
        throw new Error('Canvas captureStream() is not available in this browser.');
      }

      stream = capFn.call(offCanvas, targetFps);
      const videoTrack = stream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const chosen = selectSupportedVideoMimeType(true);
      let recorder: MediaRecorder;
      try {
        recorder = chosen.mimeType
          ? new MediaRecorder(stream, {
              mimeType: chosen.mimeType,
              videoBitsPerSecond: 5_000_000,
            })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      const actualMime = recorder.mimeType || chosen.mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const baseName = scene.name.replace(/\.[^.]+$/, '') || 'ToonSe_3D';
      const filename = `${baseName}_3D.${ext}`;

      const chunks: Blob[] = [];
      const stopped = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = (ev) => {
          reject(new Error(`3D recording failed: ${String((ev as { error?: unknown }).error ?? 'unknown')}`));
        };
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: actualMime }));
        };
      });

      recorder.start(100);
      const frameMs = Math.max(16, Math.round(1000 / targetFps));
      const totalFrames = Math.max(1, scene.totalFrames);

      for (let f = 1; f <= totalFrames; f++) {
        render3DStageFrameToContext(ctx, exportW, exportH, scene, f, layersIn3D, exportCam, {
          forExport: true,
          worldStyle,
        });
        if (videoTrack && typeof videoTrack.requestFrame === 'function') {
          try {
            videoTrack.requestFrame();
          } catch {
            // Ignore
          }
        }
        setRecord3DProgress(Math.min(95, Math.round((f / totalFrames) * 95)));
        await new Promise<void>((res) => {
          requestAnimationFrame(() => window.setTimeout(res, frameMs));
        });
      }

      await new Promise<void>((res) => window.setTimeout(res, Math.max(120, frameMs * 2)));
      if (recorder.state === 'recording') {
        try {
          recorder.requestData();
        } catch {
          // Ignore
        }
        await new Promise<void>((res) => window.setTimeout(res, 60));
        recorder.stop();
      }

      const blob = await stopped;
      setRecord3DProgress(100);
      if (blob.size > 0) {
        triggerDownload(blob, filename);
        onStatusMessage?.(
          `Saved ${worldStyle === 'white' ? 'White 3D World' : 'Dark Wired 3D'} video: ${filename} (${(blob.size / 1024).toFixed(0)} KB)`
        );
      } else {
        onStatusMessage?.('3D video recording produced an empty file.');
      }
    } catch (err) {
      onStatusMessage?.(
        err instanceof Error ? err.message : 'Could not record 3D Space video.'
      );
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (offCanvas.parentNode) offCanvas.parentNode.removeChild(offCanvas);
      setIsRecording3D(false);
      setRecord3DProgress(0);
    }
  };

  // Helper: Bake live MWP deformation permanently into the selected flat 2D drawing in 3D Space
  const handleBakeMwp3D = () => {
    if (!selected3DLayer || selected3DLayer.type !== 'drawing' || selected3DLayer.locked) return;
    const netVal = mwpState.hudIncrementValue - mwpState.hudDecrementValue;
    if (mwpState.transformPoints.length === 0 || netVal === 0) {
      onStatusMessage?.('Place MWP points and adjust +/- sliders before baking');
      return;
    }
    const cellId = getExposedDrawingId(selected3DLayer, currentFrame);
    if (!cellId) return;
    onUpdateLayer3DDirect(selected3DLayer.id, (layer) => {
      const cell = layer.drawings[cellId];
      if (!cell) return layer;
      return {
        ...layer,
        drawings: {
          ...layer.drawings,
          [cellId]: {
            ...cell,
            art: {
              underlay: applyMWPToVectorStrokes(
                cell.art.underlay,
                mwpState.transformPoints,
                mwpState.hudTransformProperty,
                netVal,
                mwpState.hudAxis,
                scene.width,
                scene.height
              ),
              colour: applyMWPToVectorStrokes(
                cell.art.colour,
                mwpState.transformPoints,
                mwpState.hudTransformProperty,
                netVal,
                mwpState.hudAxis,
                scene.width,
                scene.height
              ),
              line: applyMWPToVectorStrokes(
                cell.art.line,
                mwpState.transformPoints,
                mwpState.hudTransformProperty,
                netVal,
                mwpState.hudAxis,
                scene.width,
                scene.height
              ),
              overlay: applyMWPToVectorStrokes(
                cell.art.overlay,
                mwpState.transformPoints,
                mwpState.hudTransformProperty,
                netVal,
                mwpState.hudAxis,
                scene.width,
                scene.height
              ),
            },
          },
        },
      };
    });
    setMwpState((prev) => ({ ...prev, hudIncrementValue: 0, hudDecrementValue: 0 }));
    onStatusMessage?.('Baked Mesh Warp (MWP) deformation onto 3D-space flat drawing');
  };

  const handleInitDeformer3D = (kind: 'curve' | 'envelope' | 'mesh') => {
    if (!selected3DLayer || selected3DLayer.type !== 'drawing' || selected3DLayer.locked) return;
    const cellId = getExposedDrawingId(selected3DLayer, currentFrame);
    const cell = cellId ? selected3DLayer.drawings[cellId] : undefined;
    const allStrokes = cell
      ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
      : [];
    const bounds = getStrokesBounds(allStrokes) ?? {
      minX: scene.width * 0.3,
      minY: scene.height * 0.25,
      maxX: scene.width * 0.7,
      maxY: scene.height * 0.75,
      width: scene.width * 0.4,
      height: scene.height * 0.5,
      cx: scene.width * 0.5,
      cy: scene.height * 0.5,
    };

    onUpdateLayer3DDirect(selected3DLayer.id, (layer) => {
      if (kind === 'curve') {
        return {
          ...layer,
          deformerMode: 'curve',
          curveDeformer: createCurveDeformerFromBounds(bounds),
        };
      }
      if (kind === 'envelope') {
        return {
          ...layer,
          deformerMode: 'envelope',
          envelopeDeformer: createEnvelopeFromBounds(bounds),
        };
      }
      return {
        ...layer,
        deformerMode: 'meshWarp',
        meshWarp: createMeshWarpGrid(bounds, 3, 3),
      };
    });
    onStatusMessage?.(`Initialized ${kind} deformer on "${selected3DLayer.name}"`);
  };

  // === MAIN 3D STAGE CANVAS RENDERER (PURE WHITE WORLD + FLAT 2D DRAWINGS IN 3D SPACE) ===
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 720;
    const h = canvas.clientHeight || 480;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const cam = getOrbitCameraParams(w, h);
    const projectView = (p: Point3D) => projectPoint3DOrbit(p, cam);

    ctx.save();
    try {
      ctx.scale(dpr, dpr);

      const renderItems = render3DStageFrameToContext(
        ctx,
        w,
        h,
        scene,
        currentFrame,
        layersIn3D,
        cam,
        {
          forExport: false,
          worldStyle,
          selectedLayerId: selected3DLayer?.id,
          active3DTool,
          mwpState,
          showBoundsFrame,
        }
      );

      for (const item of renderItems) {
        const { layer, mat4, deformState, bounds } = item;
        const isSelected = selected3DLayer?.id === layer.id;

        // === INTERACTIVE TOOL & DEFORMER OVERLAYS ON SELECTED FLAT 2D DRAWING IN 3D SPACE ===
        if (isSelected) {
          const projLocal = (pt: Point2D) =>
            projectView(applyMat4ToPoint3D(mat4, { x: pt.x, y: pt.y, z: 0 }));

          // Live brush draft
          if (liveBrushPts && liveBrushPts.length >= 2) {
            const pts2 = liveBrushPts.map((pt) => projLocal(pt));
            ctx.save();
            ctx.strokeStyle = fillColor3D;
            ctx.lineWidth = Math.max(1.5, brushSize3D * pts2[0].scale);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(pts2[0].x, pts2[0].y);
            for (let i = 1; i < pts2.length; i++) ctx.lineTo(pts2[i].x, pts2[i].y);
            ctx.stroke();
            ctx.restore();
          }

          // Live shape draft
          if (liveShapeDraft) {
            const built = buildAnimStudioShapePoints(
              shapeType3D,
              liveShapeDraft.x0,
              liveShapeDraft.y0,
              liveShapeDraft.x1,
              liveShapeDraft.y1
            );
            const pts2 = built.points.map((pt) => projLocal(pt));
            ctx.save();
            ctx.strokeStyle = fillColor3D;
            ctx.lineWidth = 2;
            ctx.beginPath();
            pts2.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            if (built.closed) ctx.closePath();
            ctx.stroke();
            ctx.restore();
          }

          // Live knife cut line
          if (liveKnifeDraft) {
            const a = projLocal(liveKnifeDraft.start);
            const b = projLocal(liveKnifeDraft.end);
            ctx.save();
            ctx.strokeStyle = worldStyle === 'darkWired' ? '#F4F4F5' : '#18181B';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();
          }

          // Pivot crosshair
          if (active3DTool === 'pivot') {
            const piv = projLocal({
              x: item.evalW.localTransform.pivotX || bounds.cx,
              y: item.evalW.localTransform.pivotY || bounds.cy,
            });
            ctx.save();
            ctx.strokeStyle = worldStyle === 'darkWired' ? '#E4E4E7' : '#27272A';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(piv.x, piv.y, 8, 0, Math.PI * 2);
            ctx.moveTo(piv.x - 13, piv.y);
            ctx.lineTo(piv.x + 13, piv.y);
            ctx.moveTo(piv.x, piv.y - 13);
            ctx.lineTo(piv.x, piv.y + 13);
            ctx.stroke();
            ctx.restore();
          }

          // MWP Control Points
          if (active3DTool === 'mwp' && mwpState.transformPoints.length > 0) {
            for (const mp of mwpState.transformPoints) {
              const p = projLocal({ x: mp.x, y: mp.y });
              ctx.save();
              ctx.strokeStyle = worldStyle === 'darkWired' ? 'rgba(228, 228, 231, 0.45)' : 'rgba(24, 24, 27, 0.45)';
              ctx.setLineDash([4, 4]);
              ctx.beginPath();
              ctx.arc(p.x, p.y, (mp.radius || 140) * p.scale, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = worldStyle === 'darkWired' ? '#F4F4F5' : '#18181B';
              ctx.beginPath();
              ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = worldStyle === 'darkWired' ? '#18181B' : '#FFFFFF';
              ctx.lineWidth = 1.6;
              ctx.stroke();
              ctx.restore();
            }
          }

          // Bones overlay
          if (active3DTool === 'bone' || layer.bones.length > 0) {
            const drawBone = (ax: number, ay: number, bx: number, by: number, color: string) => {
              const a = projLocal({ x: ax, y: ay });
              const b = projLocal({ x: bx, y: by });
              ctx.save();
              ctx.strokeStyle = color;
              ctx.lineWidth = 2.4;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
              ctx.fillStyle = worldStyle === 'darkWired' ? '#E4E4E7' : '#27272A';
              ctx.beginPath();
              ctx.arc(a.x, a.y, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = worldStyle === 'darkWired' ? '#18181B' : '#FFFFFF';
              ctx.strokeStyle = worldStyle === 'darkWired' ? '#E4E4E7' : '#18181B';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            };
            if (active3DTool === 'bone') {
              for (const bn of layer.bones) {
                const angDeg = deformState.boneAngles[bn.id] ?? 0;
                const rad = (angDeg * Math.PI) / 180;
                const dx = bn.endX - bn.x;
                const dy = bn.endY - bn.y;
                const ex = bn.x + dx * Math.cos(rad) - dy * Math.sin(rad);
                const ey = bn.y + dx * Math.sin(rad) + dy * Math.cos(rad);
                drawBone(bn.x, bn.y, ex, ey, worldStyle === 'darkWired' ? '#E4E4E7' : '#27272A');
              }
              if (liveBoneDraft) {
                drawBone(liveBoneDraft.x, liveBoneDraft.y, liveBoneDraft.endX, liveBoneDraft.endY, worldStyle === 'darkWired' ? '#A1A1AA' : '#52525B');
              }
            }
          }

          // Curve Deformer overlay
          if (active3DTool === 'curve' && layer.curveDeformer) {
            const pose = deformState.curvePosed ?? {
              p0: layer.curveDeformer.restP0,
              c0: layer.curveDeformer.restC0,
              c1: layer.curveDeformer.restC1,
              p1: layer.curveDeformer.restP1,
            };
            const p0 = projLocal(pose.p0);
            const c0 = projLocal(pose.c0);
            const c1 = projLocal(pose.c1);
            const p1 = projLocal(pose.p1);
            ctx.save();
            ctx.strokeStyle = worldStyle === 'darkWired' ? '#F4F4F5' : '#18181B';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.bezierCurveTo(c0.x, c0.y, c1.x, c1.y, p1.x, p1.y);
            ctx.stroke();
            ctx.strokeStyle = worldStyle === 'darkWired' ? 'rgba(228,228,231,0.5)' : 'rgba(24,24,27,0.45)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(c0.x, c0.y);
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(c1.x, c1.y);
            ctx.stroke();
            for (const pt of [p0, c0, c1, p1]) {
              ctx.fillStyle = worldStyle === 'darkWired' ? '#F4F4F5' : '#18181B';
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = worldStyle === 'darkWired' ? '#18181B' : '#FFFFFF';
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
            ctx.restore();
          }

          // Envelope Deformer overlay
          if (active3DTool === 'envelope' && layer.envelopeDeformer) {
            const pts = (deformState.envelopePosed ?? layer.envelopeDeformer.restPoints).map(projLocal);
            ctx.save();
            ctx.strokeStyle = worldStyle === 'darkWired' ? '#D4D4D8' : '#3F3F46';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            if (layer.envelopeDeformer.closed) ctx.closePath();
            ctx.stroke();
            for (const p of pts) {
              ctx.fillStyle = worldStyle === 'darkWired' ? '#E4E4E7' : '#27272A';
              ctx.beginPath();
              ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = worldStyle === 'darkWired' ? '#18181B' : '#FFFFFF';
              ctx.stroke();
            }
            ctx.restore();
          }

          // Mesh Warp Grid overlay
          if (active3DTool === 'mesh' && layer.meshWarp) {
            const verts = (deformState.meshPosed ?? layer.meshWarp.restVertices).map(projLocal);
            const cols = layer.meshWarp.cols;
            const rows = layer.meshWarp.rows;
            ctx.save();
            ctx.strokeStyle = worldStyle === 'darkWired' ? 'rgba(212, 212, 216, 0.7)' : 'rgba(63, 63, 70, 0.65)';
            ctx.lineWidth = 1.3;
            for (let r = 0; r <= rows; r++) {
              ctx.beginPath();
              for (let c = 0; c <= cols; c++) {
                const p = verts[r * (cols + 1) + c];
                if (c === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
              }
              ctx.stroke();
            }
            for (let c = 0; c <= cols; c++) {
              ctx.beginPath();
              for (let r = 0; r <= rows; r++) {
                const p = verts[r * (cols + 1) + c];
                if (r === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
              }
              ctx.stroke();
            }
            for (const p of verts) {
              ctx.fillStyle = worldStyle === 'darkWired' ? '#E4E4E7' : '#27272A';
              ctx.beginPath();
              ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          // Puppet Pins overlay
          if (active3DTool === 'puppet' && layer.puppetPins && layer.puppetPins.length > 0) {
            for (const pin of layer.puppetPins) {
              const off = deformState.puppetOffsets[pin.id] ?? { dx: 0, dy: 0 };
              const p = projLocal({ x: pin.restX + off.dx, y: pin.restY + off.dy });
              ctx.save();
              ctx.fillStyle = worldStyle === 'darkWired' ? '#F4F4F5' : '#18181B';
              ctx.beginPath();
              ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = worldStyle === 'darkWired' ? '#18181B' : '#FFFFFF';
              ctx.lineWidth = 1.8;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }
    } catch (err) {
      console.error('[ToonSe 3D Render Guard] Recovered:', err);
    } finally {
      ctx.restore();
    }
  }, [
    scene,
    currentFrame,
    layersIn3D,
    selected3DLayer,
    viewAngle,
    orbitYaw,
    orbitPitch,
    orbitZoom,
    panX,
    panY,
    panZ,
    showBoundsFrame,
    active3DTool,
    mwpState,
    liveBrushPts,
    liveShapeDraft,
    liveKnifeDraft,
    liveBoneDraft,
    worldStyle,
    fillColor3D,
    brushSize3D,
    shapeType3D,
  ]);

  // === POINTER INTERACTION IN 3D SPACE (HAND PAN, 2-FINGER PINCH ZOOM, ORBIT & RAY-PLANE EDITING) ===
  const getPointerLocalOnLayer = (
    e: React.PointerEvent<HTMLCanvasElement>,
    layer: StudioLayer
  ): Point2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = getOrbitCameraParams(rect.width || 720, rect.height || 480);
    const evalW = evaluateWorldTransform(layer, scene.layers, currentFrame);
    const mat4 = transformToMat4(evalW.localTransform, scene.width, scene.height);
    return unprojectScreenToLayerPlane3D(sx, sy, mat4, cam);
  };

  const handlePointerDown3D = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setTurntableOn(false);

    // Track multi-touch pointers for native 2-finger pinch-zoom + 2-finger pan in 3D Space
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      pinchRef.current = {
        startDist: dist,
        startZoom: orbitZoom,
        startMidX: (pts[0].x + pts[1].x) * 0.5,
        startMidY: (pts[0].y + pts[1].y) * 0.5,
        startPanX: panX,
        startPanY: panY,
      };
      dragRef.current = null;
      return;
    }

    // Hand tool, Right-drag, Middle-drag, or Shift+drag -> pan smoothly left/right/up/down
    if (
      active3DTool === 'hand' ||
      e.button === 2 ||
      e.button === 1 ||
      (e.shiftKey && e.button === 0)
    ) {
      dragRef.current = {
        kind: 'pan',
        x: e.clientX,
        y: e.clientY,
        panX,
        panY,
      };
      return;
    }

    // Alt+drag, Orbit tool, or empty scene -> orbit 3D camera
    if (e.altKey || active3DTool === 'orbit' || !selected3DLayer) {
      if (viewAngle !== 'perspective') setViewAngle('perspective');
      dragRef.current = {
        kind: 'orbit',
        x: e.clientX,
        y: e.clientY,
        yaw: orbitYaw,
        pitch: orbitPitch,
      };
      return;
    }

    if (selected3DLayer.locked) {
      onStatusMessage?.('3D layer is locked — unlock in Timeline to edit');
      return;
    }

    const localPt = getPointerLocalOnLayer(e, selected3DLayer);
    if (!localPt) {
      dragRef.current = {
        kind: 'pan',
        x: e.clientX,
        y: e.clientY,
        panX,
        panY,
      };
      return;
    }

    if (active3DTool === 'select') {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : 0;
      const sy = rect ? e.clientY - rect.top : 0;
      const cam = getOrbitCameraParams(rect?.width || 720, rect?.height || 480);

      // Instant front-to-back projected quad hit-testing (supports drawings & images at any rotation/tilt!)
      const sortedFrontFirst = [...layersIn3D]
        .filter((l) => l.visible)
        .map((l) => {
          const ev = evaluateWorldTransform(l, scene.layers, currentFrame);
          const m = transformToMat4(ev.localTransform, scene.width, scene.height);
          const cid = l.type === 'drawing' ? getExposedDrawingId(l, currentFrame) : null;
          const cell = cid ? l.drawings[cid] : undefined;
          const allS = cell
            ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
            : [];
          const b = getStrokesBounds(allS) ?? {
            minX: scene.width * 0.25,
            minY: scene.height * 0.2,
            maxX: scene.width * 0.75,
            maxY: scene.height * 0.8,
            width: scene.width * 0.5,
            height: scene.height * 0.6,
            cx: scene.width * 0.5,
            cy: scene.height * 0.5,
          };
          const pad = 16;
          const quad = [
            { x: b.minX - pad, y: b.minY - pad, z: 0 },
            { x: b.maxX + pad, y: b.minY - pad, z: 0 },
            { x: b.maxX + pad, y: b.maxY + pad, z: 0 },
            { x: b.minX - pad, y: b.maxY + pad, z: 0 },
          ].map((pt3) => projectPoint3DOrbit(applyMat4ToPoint3D(m, pt3), cam));
          const c = projectPoint3DOrbit(
            applyMat4ToPoint3D(m, { x: b.cx, y: b.cy, z: 0 }),
            cam
          );
          return { l, ev, b, quad, depth: c.depth };
        })
        .sort((a, b) => a.depth - b.depth);

      for (const item of sortedFrontFirst) {
        if (pointInProjectedQuad({ x: sx, y: sy }, item.quad, 12)) {
          onSelectLayer(item.l.id);
          const hitPt = getPointerLocalOnLayer(e, item.l) ?? { x: item.b.cx, y: item.b.cy };
          dragRef.current = {
            kind: 'moveLayer',
            layerId: item.l.id,
            startLocal: hitPt,
            startX: item.ev.localTransform.x,
            startY: item.ev.localTransform.y,
          };
          return;
        }
      }
      // Clicked empty white space -> hand pan smoothly
      dragRef.current = {
        kind: 'pan',
        x: e.clientX,
        y: e.clientY,
        panX,
        panY,
      };
      return;
    }

    if (active3DTool === 'pivot') {
      onUpdateLayer3DTransform(selected3DLayer.id, {
        pivotX: Math.round(localPt.x),
        pivotY: Math.round(localPt.y),
      });
      onStatusMessage?.(
        `Set 3D pivot to (${Math.round(localPt.x)}, ${Math.round(localPt.y)})`
      );
      return;
    }

    if (active3DTool === 'fill') {
      onColorFill3DLayer(selected3DLayer.id, fillColor3D, true);
      return;
    }

    if (active3DTool === 'brush') {
      const pt: StrokePoint = {
        x: Math.max(0, Math.min(scene.width, localPt.x)),
        y: Math.max(0, Math.min(scene.height, localPt.y)),
        pressure: e.pressure || 0.75,
      };
      setLiveBrushPts([pt]);
      dragRef.current = { kind: 'brush', layerId: selected3DLayer.id, pts: [pt] };
      return;
    }

    if (active3DTool === 'shape') {
      const sx = Math.max(0, Math.min(scene.width, localPt.x));
      const sy = Math.max(0, Math.min(scene.height, localPt.y));
      setLiveShapeDraft({ x0: sx, y0: sy, x1: sx + 1, y1: sy + 1 });
      dragRef.current = { kind: 'shape', layerId: selected3DLayer.id, x0: sx, y0: sy };
      return;
    }

    if (active3DTool === 'eraser') {
      dragRef.current = { kind: 'eraser', layerId: selected3DLayer.id };
      return;
    }

    if (active3DTool === 'knife') {
      const sPt = {
        x: Math.max(0, Math.min(scene.width, localPt.x)),
        y: Math.max(0, Math.min(scene.height, localPt.y)),
      };
      setLiveKnifeDraft({ start: sPt, end: sPt });
      dragRef.current = { kind: 'knife', layerId: selected3DLayer.id, start: sPt };
      return;
    }

    if (active3DTool === 'liquify' || active3DTool === 'pull') {
      dragRef.current = { kind: 'liquify', layerId: selected3DLayer.id, lastLocal: localPt };
      return;
    }

    if (active3DTool === 'mwp') {
      if (mwpState.isDeleteMode) {
        setMwpState((prev) => ({
          ...prev,
          transformPoints: prev.transformPoints.filter(
            (p) => Math.hypot(p.x - localPt.x, p.y - localPt.y) > 24
          ),
        }));
        return;
      }
      const nextPt: MWPTransformPoint = {
        id: `mwp3d_${Date.now().toString(36)}_${mwpState.transformPoints.length}`,
        x: localPt.x,
        y: localPt.y,
        radius: mwpState.influenceRadius,
      };
      setMwpState((prev) => ({
        ...prev,
        activeMode: 'transform',
        transformPoints: [...prev.transformPoints, nextPt],
      }));
      onStatusMessage?.(`Placed MWP control point #${mwpState.transformPoints.length + 1} in 3D Space`);
      return;
    }

    if (active3DTool === 'bone') {
      if (boneMode3D === 'pose' && selected3DLayer.bones.length > 0) {
        const boneState = evaluateLayerStateAtFrame(selected3DLayer.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(selected3DLayer, currentFrame, boneState.boneAngles);
        let bestBone: BoneNode | null = null;
        let bestDist = 42;
        for (const bn of selected3DLayer.bones) {
          const ang = ((deformState.boneAngles[bn.id] ?? 0) * Math.PI) / 180;
          const dx = bn.endX - bn.x;
          const dy = bn.endY - bn.y;
          const ex = bn.x + dx * Math.cos(ang) - dy * Math.sin(ang);
          const ey = bn.y + dx * Math.sin(ang) + dy * Math.cos(ang);
          const d = Math.hypot(localPt.x - ex, localPt.y - ey);
          if (d < bestDist) {
            bestDist = d;
            bestBone = bn;
          }
        }
        if (bestBone) {
          const baseAngle = Math.atan2(bestBone.endY - bestBone.y, bestBone.endX - bestBone.x);
          dragRef.current = {
            kind: 'bonePose',
            layerId: selected3DLayer.id,
            boneId: bestBone.id,
            origin: { x: bestBone.x, y: bestBone.y },
            baseAngle,
          };
          return;
        }
      }
      setLiveBoneDraft({ x: localPt.x, y: localPt.y, endX: localPt.x, endY: localPt.y });
      dragRef.current = { kind: 'boneAdd', layerId: selected3DLayer.id, start: localPt };
      return;
    }

    if (active3DTool === 'curve') {
      if (!selected3DLayer.curveDeformer) {
        handleInitDeformer3D('curve');
        return;
      }
      const evalSt = evaluateLayerStateAtFrame(selected3DLayer.keyframes, currentFrame);
      const deformState = interpolateDeformerKeyframes(selected3DLayer, currentFrame, evalSt.boneAngles);
      const pose = deformState.curvePosed ?? {
        p0: selected3DLayer.curveDeformer.restP0,
        c0: selected3DLayer.curveDeformer.restC0,
        c1: selected3DLayer.curveDeformer.restC1,
        p1: selected3DLayer.curveDeformer.restP1,
      };
      const entries: Array<['p0' | 'c0' | 'c1' | 'p1', Point2D]> = [
        ['p0', pose.p0],
        ['c0', pose.c0],
        ['c1', pose.c1],
        ['p1', pose.p1],
      ];
      let bestH: 'p0' | 'c0' | 'c1' | 'p1' | null = null;
      let bestD = 36;
      for (const [k, pt] of entries) {
        const d = Math.hypot(pt.x - localPt.x, pt.y - localPt.y);
        if (d < bestD) {
          bestD = d;
          bestH = k;
        }
      }
      if (bestH) {
        dragRef.current = { kind: 'curveHandle', layerId: selected3DLayer.id, handle: bestH };
      }
      return;
    }

    if (active3DTool === 'envelope') {
      if (!selected3DLayer.envelopeDeformer) {
        handleInitDeformer3D('envelope');
        return;
      }
      const evalSt = evaluateLayerStateAtFrame(selected3DLayer.keyframes, currentFrame);
      const deformState = interpolateDeformerKeyframes(selected3DLayer, currentFrame, evalSt.boneAngles);
      const pts = deformState.envelopePosed ?? selected3DLayer.envelopeDeformer.restPoints;
      let bestIdx = -1;
      let bestD = 34;
      pts.forEach((pt, idx) => {
        const d = Math.hypot(pt.x - localPt.x, pt.y - localPt.y);
        if (d < bestD) {
          bestD = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragRef.current = { kind: 'envelopePt', layerId: selected3DLayer.id, index: bestIdx };
      }
      return;
    }

    if (active3DTool === 'mesh') {
      if (!selected3DLayer.meshWarp) {
        handleInitDeformer3D('mesh');
        return;
      }
      const evalSt = evaluateLayerStateAtFrame(selected3DLayer.keyframes, currentFrame);
      const deformState = interpolateDeformerKeyframes(selected3DLayer, currentFrame, evalSt.boneAngles);
      const verts = deformState.meshPosed ?? selected3DLayer.meshWarp.restVertices;
      let bestIdx = -1;
      let bestD = 34;
      verts.forEach((pt, idx) => {
        const d = Math.hypot(pt.x - localPt.x, pt.y - localPt.y);
        if (d < bestD) {
          bestD = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragRef.current = { kind: 'meshPt', layerId: selected3DLayer.id, index: bestIdx };
      }
      return;
    }

    if (active3DTool === 'puppet') {
      const pins = selected3DLayer.puppetPins ?? [];
      const evalSt = evaluateLayerStateAtFrame(selected3DLayer.keyframes, currentFrame);
      const deformState = interpolateDeformerKeyframes(selected3DLayer, currentFrame, evalSt.boneAngles);
      for (const pin of pins) {
        const off = deformState.puppetOffsets[pin.id] ?? { dx: 0, dy: 0 };
        if (Math.hypot(pin.restX + off.dx - localPt.x, pin.restY + off.dy - localPt.y) < 30) {
          dragRef.current = {
            kind: 'puppetPin',
            layerId: selected3DLayer.id,
            pinId: pin.id,
            restX: pin.restX,
            restY: pin.restY,
          };
          return;
        }
      }
      // Click empty spot -> drop a new puppet pin!
      const newPin: PuppetPin = {
        id: `pin3d_${Date.now().toString(36)}`,
        name: `Pin ${pins.length + 1}`,
        restX: localPt.x,
        restY: localPt.y,
        radius: 150,
        stiffness: 1.4,
      };
      onUpdateLayer3DDirect(selected3DLayer.id, (layer) => ({
        ...layer,
        deformerMode: 'puppetWarp',
        puppetPins: [...(layer.puppetPins ?? []), newPin],
      }));
      onStatusMessage?.(`Placed Puppet Pin "${newPin.name}" on 3D flat drawing`);
    }
  };

  const handlePointerMove3D = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const ratio = dist / Math.max(10, pinchRef.current.startDist);
      const nextZoom = Math.max(
        0.15,
        Math.min(8.0, Number((pinchRef.current.startZoom * ratio).toFixed(3)))
      );
      setOrbitZoom(nextZoom);
      setPanX(pinchRef.current.startPanX + (midX - pinchRef.current.startMidX));
      setPanY(pinchRef.current.startPanY + (midY - pinchRef.current.startMidY));
      return;
    }

    const d = dragRef.current;
    if (!d) return;

    if (d.kind === 'pan') {
      setPanX(d.panX + (e.clientX - d.x));
      setPanY(d.panY + (e.clientY - d.y));
      return;
    }

    if (d.kind === 'orbit') {
      setOrbitYaw(d.yaw + (e.clientX - d.x) * 0.45);
      setOrbitPitch(Math.max(-85, Math.min(85, d.pitch + (e.clientY - d.y) * 0.45)));
      return;
    }

    const layer = scene.layers.find((l) => l.id === d.layerId);
    if (!layer) return;
    const localPt = getPointerLocalOnLayer(e, layer);
    if (!localPt) return;

    if (d.kind === 'moveLayer') {
      const dx = localPt.x - d.startLocal.x;
      const dy = localPt.y - d.startLocal.y;
      onUpdateLayer3DTransform(layer.id, {
        x: Math.round(d.startX + dx),
        y: Math.round(d.startY + dy),
      });
      return;
    }

    if (d.kind === 'brush') {
      const last = d.pts[d.pts.length - 1];
      const clampedX = Math.max(0, Math.min(scene.width, localPt.x));
      const clampedY = Math.max(0, Math.min(scene.height, localPt.y));
      if (!last || Math.hypot(clampedX - last.x, clampedY - last.y) >= 2.5) {
        d.pts.push({ x: clampedX, y: clampedY, pressure: e.pressure || 0.75 });
        setLiveBrushPts([...d.pts]);
      }
      return;
    }

    if (d.kind === 'shape') {
      setLiveShapeDraft({
        x0: d.x0,
        y0: d.y0,
        x1: Math.max(0, Math.min(scene.width, localPt.x)),
        y1: Math.max(0, Math.min(scene.height, localPt.y)),
      });
      return;
    }

    if (d.kind === 'knife') {
      setLiveKnifeDraft({
        start: d.start,
        end: {
          x: Math.max(0, Math.min(scene.width, localPt.x)),
          y: Math.max(0, Math.min(scene.height, localPt.y)),
        },
      });
      return;
    }

    if (d.kind === 'eraser') {
      const cellId = getExposedDrawingId(layer, currentFrame);
      if (!cellId) return;
      const rad = Math.max(12, brushSize3D * 2.2);
      onUpdateLayer3DDirect(layer.id, (cur) => {
        const cell = cur.drawings[cellId];
        if (!cell) return cur;
        const filterArr = (arr: VectorStroke[]) =>
          arr
            .map((s) => ({
              ...s,
              points: s.points.filter((p) => Math.hypot(p.x - localPt.x, p.y - localPt.y) > rad),
            }))
            .filter((s) => s.points.length >= 2);
        return {
          ...cur,
          drawings: {
            ...cur.drawings,
            [cellId]: {
              ...cell,
              art: {
                underlay: filterArr(cell.art.underlay),
                colour: filterArr(cell.art.colour),
                line: filterArr(cell.art.line),
                overlay: filterArr(cell.art.overlay),
              },
            },
          },
        };
      });
      return;
    }

    if (d.kind === 'liquify') {
      const cellId = getExposedDrawingId(layer, currentFrame);
      if (!cellId) return;
      const delta = { x: localPt.x - d.lastLocal.x, y: localPt.y - d.lastLocal.y };
      d.lastLocal = localPt;
      const mode = active3DTool === 'pull' ? 'push' : liquifyMode3D;
      onUpdateLayer3DDirect(layer.id, (cur) => {
        const cell = cur.drawings[cellId];
        if (!cell) return cur;
        const applyArr = (arr: VectorStroke[]) =>
          applyDirectStrokePullToStrokes(
            arr,
            localPt,
            delta,
            liquifyRadius3D,
            liquifyStrength3D,
            mode,
            scene.width,
            scene.height
          );
        return {
          ...cur,
          drawings: {
            ...cur.drawings,
            [cellId]: {
              ...cell,
              art: {
                underlay: applyArr(cell.art.underlay),
                colour: applyArr(cell.art.colour),
                line: applyArr(cell.art.line),
                overlay: applyArr(cell.art.overlay),
              },
            },
          },
        };
      });
      return;
    }

    if (d.kind === 'boneAdd') {
      setLiveBoneDraft({ x: d.start.x, y: d.start.y, endX: localPt.x, endY: localPt.y });
      return;
    }

    if (d.kind === 'bonePose') {
      const curAngle = Math.atan2(localPt.y - d.origin.y, localPt.x - d.origin.x);
      const deg = ((curAngle - d.baseAngle) * 180) / Math.PI;
      onUpdateLayerKeyframe3D(layer.id, (cur) => {
        const evalSt = evaluateLayerStateAtFrame(cur.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(cur, currentFrame, evalSt.boneAngles);
        return {
          boneAngles: { ...deformState.boneAngles, [d.boneId]: deg },
        };
      });
      return;
    }

    if (d.kind === 'curveHandle' && layer.curveDeformer) {
      onUpdateLayerKeyframe3D(layer.id, (cur) => {
        const evalSt = evaluateLayerStateAtFrame(cur.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(cur, currentFrame, evalSt.boneAngles);
        const base = deformState.curvePosed ?? {
          p0: cur.curveDeformer!.restP0,
          c0: cur.curveDeformer!.restC0,
          c1: cur.curveDeformer!.restC1,
          p1: cur.curveDeformer!.restP1,
        };
        return {
          curvePose: { ...base, [d.handle]: { x: localPt.x, y: localPt.y } },
        };
      });
      return;
    }

    if (d.kind === 'envelopePt' && layer.envelopeDeformer) {
      onUpdateLayerKeyframe3D(layer.id, (cur) => {
        const evalSt = evaluateLayerStateAtFrame(cur.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(cur, currentFrame, evalSt.boneAngles);
        const pts = [...(deformState.envelopePosed ?? cur.envelopeDeformer!.restPoints)];
        pts[d.index] = { x: localPt.x, y: localPt.y };
        return { envelopePoints: pts };
      });
      return;
    }

    if (d.kind === 'meshPt' && layer.meshWarp) {
      onUpdateLayerKeyframe3D(layer.id, (cur) => {
        const evalSt = evaluateLayerStateAtFrame(cur.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(cur, currentFrame, evalSt.boneAngles);
        const verts = [...(deformState.meshPosed ?? cur.meshWarp!.restVertices)];
        verts[d.index] = { x: localPt.x, y: localPt.y };
        return { meshVertices: verts };
      });
      return;
    }

    if (d.kind === 'puppetPin') {
      onUpdateLayerKeyframe3D(layer.id, (cur) => {
        const evalSt = evaluateLayerStateAtFrame(cur.keyframes, currentFrame);
        const deformState = interpolateDeformerKeyframes(cur, currentFrame, evalSt.boneAngles);
        return {
          puppetPinOffsets: {
            ...deformState.puppetOffsets,
            [d.pinId]: { dx: localPt.x - d.restX, dy: localPt.y - d.restY },
          },
        };
      });
    }
  };

  const handlePointerUp3D = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
    } else {
      activePointersRef.current.clear();
      pinchRef.current = null;
    }
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;

    if (d.kind === 'brush' && d.pts.length >= 2) {
      const layer = scene.layers.find((l) => l.id === d.layerId);
      const cellId = layer ? getExposedDrawingId(layer, currentFrame) : null;
      if (layer && cellId) {
        const newStroke: VectorStroke = {
          id: `st3d_${Date.now().toString(36)}`,
          kind: 'brush',
          colorId: activeColorId,
          customColor: fillColor3D,
          points: d.pts,
          closed: false,
          size: brushSize3D,
          minSizeRatio: 0.35,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
          lineCap: 'round',
          lineJoin: 'round',
        };
        onUpdateLayer3DDirect(layer.id, (cur) => {
          const cell = cur.drawings[cellId];
          if (!cell) return cur;
          return {
            ...cur,
            drawings: {
              ...cur.drawings,
              [cellId]: {
                ...cell,
                art: { ...cell.art, line: [...cell.art.line, newStroke] },
              },
            },
          };
        });
      }
      setLiveBrushPts(null);
      return;
    }

    if (d.kind === 'shape' && liveShapeDraft) {
      const layer = scene.layers.find((l) => l.id === d.layerId);
      const cellId = layer ? getExposedDrawingId(layer, currentFrame) : null;
      if (layer && cellId) {
        const built = buildAnimStudioShapePoints(
          shapeType3D,
          liveShapeDraft.x0,
          liveShapeDraft.y0,
          liveShapeDraft.x1,
          liveShapeDraft.y1
        );
        const newStroke: VectorStroke = {
          id: `shp3d_${Date.now().toString(36)}`,
          kind: 'shape',
          colorId: activeColorId,
          customColor: fillColor3D,
          fillColorId: built.closed ? activeColorId : undefined,
          points: built.points,
          closed: built.closed,
          size: brushSize3D,
          minSizeRatio: 1,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
          lineCap: 'round',
          lineJoin: 'round',
        };
        onUpdateLayer3DDirect(layer.id, (cur) => {
          const cell = cur.drawings[cellId];
          if (!cell) return cur;
          return {
            ...cur,
            drawings: {
              ...cur.drawings,
              [cellId]: {
                ...cell,
                art: { ...cell.art, line: [...cell.art.line, newStroke] },
              },
            },
          };
        });
      }
      setLiveShapeDraft(null);
      return;
    }

    if (d.kind === 'knife' && liveKnifeDraft) {
      const layer = scene.layers.find((l) => l.id === d.layerId);
      const cellId = layer ? getExposedDrawingId(layer, currentFrame) : null;
      if (layer && cellId) {
        let totalSliced = 0;
        onUpdateLayer3DDirect(layer.id, (cur) => {
          const cell = cur.drawings[cellId];
          if (!cell) return cur;
          const nextArt = { ...cell.art };
          for (const sub of SUB_KEYS) {
            const res = sliceStrokesWithLine(
              cell.art[sub],
              null,
              liveKnifeDraft.start,
              liveKnifeDraft.end,
              {
                keepSide: 'both',
                separateDistance: 12,
                sceneW: scene.width,
                sceneH: scene.height,
              }
            );
            totalSliced += res.cutCount;
            nextArt[sub] = res.nextStrokes;
          }
          return {
            ...cur,
            drawings: { ...cur.drawings, [cellId]: { ...cell, art: nextArt } },
          };
        });
        onStatusMessage?.(
          totalSliced > 0
            ? `Knife sliced ${totalSliced} stroke${totalSliced > 1 ? 's' : ''} in 3D Space`
            : 'Drag cut line across a stroke to slice'
        );
      }
      setLiveKnifeDraft(null);
      return;
    }

    if (d.kind === 'boneAdd' && liveBoneDraft) {
      const dist = Math.hypot(
        liveBoneDraft.endX - liveBoneDraft.x,
        liveBoneDraft.endY - liveBoneDraft.y
      );
      if (dist >= 12) {
        onUpdateLayer3DDirect(d.layerId, (cur) => {
          const parentId = cur.bones.length > 0 ? cur.bones[cur.bones.length - 1].id : null;
          const newBone: BoneNode = {
            id: `bone3d_${Date.now().toString(36)}`,
            name: `Bone_${cur.bones.length + 1}`,
            parentId,
            x: liveBoneDraft.x,
            y: liveBoneDraft.y,
            endX: liveBoneDraft.endX,
            endY: liveBoneDraft.endY,
            radius: 160,
            boneKind: 'bone',
          };
          return { ...cur, deformerMode: 'bone', bones: [...cur.bones, newBone] };
        });
        onStatusMessage?.('Added bone to flat drawing in 3D Space');
      }
      setLiveBoneDraft(null);
    }
  };

  const activeT = activeEval?.localTransform;
  const isLocked = Boolean(selected3DLayer?.locked);

  return (
    <div
      data-testid="toonse-3d-stage"
      className="flex-1 min-w-0 min-h-0 bg-[var(--bg-app)] flex flex-col lg:flex-row overflow-hidden select-none"
    >
      {/* Left/Main 3D Viewport Area */}
      <div className="flex-1 min-w-0 min-h-[260px] flex flex-col relative">
        {/* Top 3D Camera Controls Bar — compact so White/Dark toggle, Record 3D Video & Hand Zoom never clip */}
        <div className="h-10 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] px-2 flex items-center justify-between gap-1 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[11px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
              3D Space
            </span>
            <StudioSelect
              ariaLabel="3D View Angle"
              value={viewAngle}
              onChange={(v) => {
                setTurntableOn(false);
                setViewAngle(v as CameraViewAngle);
              }}
              options={[
                { value: 'perspective', label: 'Perspective' },
                { value: 'isometric', label: 'Isometric' },
                { value: 'front', label: 'Front' },
                { value: 'back', label: 'Back' },
                { value: 'top', label: 'Top' },
                { value: 'side', label: 'Side' },
              ]}
              className="w-[108px]"
            />
            <button
              type="button"
              data-testid="3d-world-mode-toggle"
              aria-label="Toggle 3D World Style: White World or Dark Wired"
              onClick={() => {
                const next: Stage3DWorldStyle = worldStyle === 'white' ? 'darkWired' : 'white';
                setWorldStyle(next);
                onStatusMessage?.(
                  next === 'white'
                    ? '3D Space: White 3D World (clean white canvas, no wires)'
                    : '3D Space: Dark Wired 3D (dark studio with floor wire grid & X/Y/Z axes)'
                );
              }}
              title="Switch between clean White 3D World and Dark Wired 3D grid"
              className={`h-6 px-2 rounded text-[10px] font-semibold border transition-colors whitespace-nowrap ${
                worldStyle === 'darkWired'
                  ? 'bg-[#18181B] border-[#52525B] text-[#F4F4F5]'
                  : 'bg-white border-zinc-300 text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              {worldStyle === 'white' ? 'White World' : 'Dark Wired'}
            </button>
            <button
              type="button"
              data-testid="3d-turntable-btn"
              onClick={() => setTurntableOn((v) => !v)}
              className={`h-6 px-1.5 rounded text-[10px] transition-colors border whitespace-nowrap ${
                turntableOn
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              360°
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="3d-zoom-in-btn"
              onClick={() =>
                setOrbitZoom((z) => Math.min(8.0, Number((z * 1.25).toFixed(2))))
              }
              title="Zoom deep inside 3D Space"
              className="h-6 px-1.5 rounded text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-mono whitespace-nowrap"
            >
              In+
            </button>
            <button
              type="button"
              data-testid="3d-zoom-out-btn"
              onClick={() =>
                setOrbitZoom((z) => Math.max(0.15, Number((z * 0.8).toFixed(2))))
              }
              title="Zoom out of 3D Space"
              className="h-6 px-1.5 rounded text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-mono whitespace-nowrap"
            >
              Out-
            </button>
            <button
              type="button"
              data-testid="3d-reset-view-btn"
              onClick={handleReset3DView}
              className="h-6 px-1.5 rounded text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              Reset
            </button>
            <button
              type="button"
              data-testid="record-3d-video-btn"
              disabled={isRecording3D}
              onClick={handleRecord3DVideo}
              className="h-6 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-semibold disabled:opacity-60 whitespace-nowrap"
            >
              {isRecording3D ? `Rec ${record3DProgress}%` : 'Rec 3D Video'}
            </button>
            <button
              type="button"
              onClick={() => setShowBoundsFrame((v) => !v)}
              className={`h-6 px-1.5 rounded text-[10px] border transition-colors whitespace-nowrap ${
                showBoundsFrame
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--text-primary)] font-medium'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              Bounds
            </button>
            {onBackToCamera && (
              <button
                type="button"
                onClick={onBackToCamera}
                className="h-6 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[10px] text-[var(--text-primary)] whitespace-nowrap"
              >
                2D
              </button>
            )}
          </div>
        </div>

        {/* Interactive 3D Space Tool Bar */}
        <div
          data-testid="3d-tools-strip"
          className="bg-[var(--bg-input)] border-b border-[var(--border-subtle)] px-2 py-1.5 flex items-center gap-1 overflow-x-auto shrink-0"
        >
          {TOOL_BUTTONS.map((tb) => {
            const isActive = active3DTool === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                data-testid={`3d-tool-${tb.id}`}
                onClick={() => {
                  setActive3DTool(tb.id);
                  if (tb.id !== 'hand' && tb.id !== 'orbit' && tb.id !== 'select') {
                    setPanelTab('tools');
                  }
                }}
                className={`h-6 px-2 rounded text-[10px] font-medium whitespace-nowrap border transition-colors shrink-0 ${
                  isActive
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tb.label}
              </button>
            );
          })}
        </div>

        {/* 3D World Canvas (White World or Dark Wired + Hand Pan, Pinch/Wheel Zoom, Orbit & Editing) */}
        <div
          className={`flex-1 min-h-0 relative ${
            worldStyle === 'darkWired' ? 'bg-[#13151B]' : 'bg-white'
          }`}
        >
          <canvas
            ref={canvasRef}
            data-testid="toonse-3d-canvas"
            data-world-style={worldStyle}
            aria-label={worldStyle === 'darkWired' ? '3D Dark Wired Viewport' : '3D Pure White Viewport'}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown3D}
            onPointerMove={handlePointerMove3D}
            onPointerUp={handlePointerUp3D}
            onPointerCancel={handlePointerUp3D}
            onWheel={(e) => {
              e.preventDefault();
              if (e.shiftKey) {
                // Dolly camera forward/backward through Z depth
                setPanZ((pz) => Math.max(-1200, Math.min(1150, pz + (e.deltaY < 0 ? 75 : -75))));
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const curX = e.clientX - rect.left;
              const curY = e.clientY - rect.top;
              const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
              const nextZoom = Math.max(0.15, Math.min(8.0, Number((orbitZoom * factor).toFixed(3))));
              const ratio = nextZoom / Math.max(0.05, orbitZoom);
              const originX = rect.width * 0.5;
              const originY = rect.height * 0.52;
              setPanX((px) => curX - originX - (curX - originX - px) * ratio);
              setPanY((py) => curY - originY - (curY - originY - py) * ratio);
              setOrbitZoom(nextZoom);
            }}
            className={`w-full h-full block touch-none ${
              worldStyle === 'darkWired' ? 'bg-[#13151B]' : 'bg-white'
            } ${
              active3DTool === 'hand' || active3DTool === 'orbit'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair'
            }`}
          />

          {/* AnimStudio Floating MWP Transform HUD inside 3D Space */}
          {active3DTool === 'mwp' && mwpState.transformPoints.length > 0 && (
            <MWPTransformHud
              property={mwpState.hudTransformProperty}
              onPropertyChange={(p) =>
                setMwpState((prev) => ({ ...prev, hudTransformProperty: p }))
              }
              incrementValue={mwpState.hudIncrementValue}
              onIncrementChange={(v) =>
                setMwpState((prev) => ({ ...prev, hudIncrementValue: v }))
              }
              decrementValue={mwpState.hudDecrementValue}
              onDecrementChange={(v) =>
                setMwpState((prev) => ({ ...prev, hudDecrementValue: v }))
              }
              axis={mwpState.hudAxis}
              onAxisChange={(ax) => setMwpState((prev) => ({ ...prev, hudAxis: ax }))}
              pointCount={mwpState.transformPoints.length}
              influenceRadius={mwpState.influenceRadius}
              onInfluenceRadiusChange={(r) =>
                setMwpState((prev) => ({
                  ...prev,
                  influenceRadius: r,
                  transformPoints: prev.transformPoints.map((pt) => ({ ...pt, radius: r })),
                }))
              }
              isDeleteMode={mwpState.isDeleteMode}
              onToggleDeleteMode={() =>
                setMwpState((prev) => ({ ...prev, isDeleteMode: !prev.isDeleteMode }))
              }
              onApplyAndCommit={handleBakeMwp3D}
              onClearAllPoints={() =>
                setMwpState((prev) => ({
                  ...prev,
                  transformPoints: [],
                  hudIncrementValue: 0,
                  hudDecrementValue: 0,
                }))
              }
              onReset={() =>
                setMwpState((prev) => ({
                  ...prev,
                  hudIncrementValue: 0,
                  hudDecrementValue: 0,
                }))
              }
              onClose={() =>
                setMwpState((prev) => ({
                  ...prev,
                  transformPoints: [],
                  hudIncrementValue: 0,
                  hudDecrementValue: 0,
                }))
              }
            />
          )}

          {/* Empty 3D Space Guidance Overlay */}
          {layersIn3D.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
              <div className="pointer-events-auto max-w-sm rounded-xl bg-[var(--bg-elevated)]/95 border border-[var(--border-strong)] p-4 text-center space-y-2.5 shadow-2xl">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  No 2D Drawing in 3D Space Yet
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Draw and color your character on the 2D canvas, select it, and click{' '}
                  <strong className="text-[var(--accent)]">Add to 3D Space</strong> to bring it here
                  strictly as a flat 2D drawing with its exact colors—ready for X/Y/Z positioning and all deformers.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {onAddActiveTo3DSpace && (
                    <button
                      type="button"
                      data-testid="empty-add-active-3d-btn"
                      onClick={onAddActiveTo3DSpace}
                      className="h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium"
                    >
                      Add Selected Drawing to 3D
                    </button>
                  )}
                  {onBackToCamera && (
                    <button
                      type="button"
                      onClick={onBackToCamera}
                      className="h-8 px-3 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs"
                    >
                      Back to 2D Canvas
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Subtle Bottom-Left Navigation Info (DOM only, never recorded into 3D video) */}
          <div
            className={`pointer-events-none absolute bottom-2 left-2 px-2.5 py-1 rounded border text-[10px] font-mono shadow-sm ${
              worldStyle === 'darkWired'
                ? 'bg-[#13151B]/90 border-slate-700 text-slate-300'
                : 'bg-white/90 border-slate-300 text-slate-700'
            }`}
          >
            {worldStyle === 'darkWired' ? 'Dark Wired' : 'White World'} · Tool:{' '}
            <strong className={worldStyle === 'darkWired' ? 'text-white uppercase' : 'text-slate-900 uppercase'}>
              {active3DTool}
            </strong>{' '}
            · Zoom {Math.round(orbitZoom * 100)}% · Frame {currentFrame}
          </div>
        </div>
      </div>

      {/* Right / Bottom 3D Transform, Deformer Tools & Coloring Panel */}
      <aside
        aria-label="3D Transform, Deformer Tools and Coloring Controls"
        className="w-full lg:w-[310px] max-h-[46vh] lg:max-h-none bg-[var(--bg-panel)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] flex flex-col shrink-0 overflow-hidden"
      >
        {/* 3D Object Selector & Keyframe Auto-Record Strip */}
        <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)]">
              2D Drawing in 3D Space
            </span>
            <div className="flex items-center gap-1">
              {selected3DLayer && (
                <span
                  data-testid="3d-layer-kf-count"
                  className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)]"
                >
                  {selected3DLayer.keyframes.length} KF{selected3DLayer.keyframes.length === 1 ? '' : 's'}
                </span>
              )}
              {onToggleAutoRecordMode && (
                <button
                  type="button"
                  data-testid="3d-auto-rec-toggle"
                  onClick={onToggleAutoRecordMode}
                  title="Auto-Record Mode: automatically records animated keyframes whenever you move or rotate on any frame"
                  className={`h-6 px-1.5 rounded text-[10px] font-semibold border transition-colors ${
                    autoRecordMode
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {autoRecordMode ? '● Auto-Rec' : 'Auto-Rec'}
                </button>
              )}
            </div>
          </div>
          {selected3DLayer && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isLocked}
                data-testid="3d-record-keyframe-btn"
                onClick={() => onRecord3DKeyframe(selected3DLayer.id)}
                className="h-6 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-semibold disabled:opacity-40"
              >
                Record 3D KF (F{currentFrame})
              </button>
              {onRecordKeyframeAndStep && (
                <button
                  type="button"
                  disabled={isLocked}
                  data-testid="3d-record-kf-next-btn"
                  onClick={onRecordKeyframeAndStep}
                  className="h-6 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-semibold disabled:opacity-40"
                >
                  Record + Next (+6f)
                </button>
              )}
            </div>
          )}
          {layersIn3D.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <StudioSelect
                ariaLabel="Select 3D Drawing"
                testId="3d-layer-select"
                value={selected3DLayer?.id || ''}
                options={layersIn3D.map((l) => ({
                  value: l.id,
                  label: l.locked ? `${l.name} (Locked)` : l.name,
                }))}
                onChange={(val) => onSelectLayer(val)}
                className="flex-1 min-w-0"
              />
              {selected3DLayer?.in3DSpace && onDelete3DLayer && (
                <button
                  type="button"
                  disabled={isLocked}
                  data-testid="3d-remove-object-btn"
                  onClick={() => onDelete3DLayer(selected3DLayer.id)}
                  title="Remove this drawing from 3D Space"
                  className="h-7 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[10px] text-[var(--text-primary)] shrink-0 disabled:opacity-40"
                >
                  Remove
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-[var(--text-muted)]">No active 2D card in 3D Space</div>
          )}

          {isLocked && (
            <div className="text-[10px] text-[var(--text-primary)] font-medium">
              Layer is locked — unlock in Timeline to modify.
            </div>
          )}
        </div>

        {/* 3 Clean Sub-Tabs: X / Y / Z | Tools | Color */}
        <div className="grid grid-cols-3 bg-[var(--bg-input)] border-b border-[var(--border-subtle)] shrink-0">
          {(
            [
              { id: 'transform', label: 'X / Y / Z' },
              { id: 'tools', label: 'Tools' },
              { id: 'color', label: 'Color' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`3d-tab-${t.id}`}
              onClick={() => setPanelTab(t.id)}
              className={`h-8 text-[11px] font-medium border-b-2 transition-colors ${
                panelTab === t.id
                  ? 'border-[var(--accent)] text-[var(--text-primary)] bg-[var(--bg-panel)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {!selected3DLayer || !activeT ? (
            <div className="text-center text-[11px] text-[var(--text-muted)] py-6">
              Add a selected 2D drawing to 3D Space to position it in X/Y/Z and apply all tools &amp; deformers.
            </div>
          ) : panelTab === 'transform' ? (
            <>
              {/* MOVE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wide text-[var(--accent)]">
                    Move (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, { x: 0, y: 0, z: 0 })
                    }
                    className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Reset Pos
                  </button>
                </div>

                <StudioSlider
                  testId="3d-move-x"
                  label="Move X"
                  ariaLabel="3D Move X"
                  min={-600}
                  max={600}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.x)}
                  formatValue={(v) => `${Math.round(v)} px`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { x: v })}
                />
                <StudioSlider
                  testId="3d-move-y"
                  label="Move Y"
                  ariaLabel="3D Move Y"
                  min={-400}
                  max={400}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.y)}
                  formatValue={(v) => `${Math.round(v)} px`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { y: v })}
                />
                <StudioSlider
                  testId="3d-move-z"
                  label="Move Z (Depth)"
                  ariaLabel="3D Move Z"
                  min={-500}
                  max={700}
                  step={2}
                  disabled={isLocked}
                  value={Math.round(activeT.z || 0)}
                  formatValue={(v) => `${Math.round(v)}`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { z: v })}
                />
              </div>

              {/* ROTATE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wide text-[var(--text-primary)]">
                    Rotate (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        rotateX: 0,
                        rotateY: 0,
                        rotation: 0,
                      })
                    }
                    className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Reset Rot
                  </button>
                </div>

                <StudioSlider
                  testId="3d-rot-x"
                  label="Rotate X (Pitch)"
                  ariaLabel="3D Rotate X"
                  min={-180}
                  max={180}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.rotateX || 0)}
                  formatValue={(v) => `${Math.round(v)}°`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotateX: v })}
                />
                <StudioSlider
                  testId="3d-rot-y"
                  label="Rotate Y (Yaw)"
                  ariaLabel="3D Rotate Y"
                  min={-180}
                  max={180}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.rotateY || 0)}
                  formatValue={(v) => `${Math.round(v)}°`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotateY: v })}
                />
                <StudioSlider
                  testId="3d-rot-z"
                  label="Rotate Z (Roll)"
                  ariaLabel="3D Rotate Z"
                  min={-180}
                  max={180}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.rotation || 0)}
                  formatValue={(v) => `${Math.round(v)}°`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotation: v })}
                />
              </div>

              {/* SCALE X / Y / Z (0..30 Depth Thickness) */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wide text-[var(--text-primary)]">
                    Scale (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleX: 1,
                        scaleY: 1,
                        scaleZ: 0,
                      })
                    }
                    className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Reset Scale
                  </button>
                </div>

                <StudioSlider
                  testId="3d-scale-x"
                  label="Scale X"
                  ariaLabel="3D Scale X"
                  min={10}
                  max={300}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.scaleX * 100)}
                  formatValue={(v) => `${(v / 100).toFixed(2)}x`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleX: v / 100 })}
                />
                <StudioSlider
                  testId="3d-scale-y"
                  label="Scale Y"
                  ariaLabel="3D Scale Y"
                  min={10}
                  max={300}
                  step={1}
                  disabled={isLocked}
                  value={Math.round(activeT.scaleY * 100)}
                  formatValue={(v) => `${(v / 100).toFixed(2)}x`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleY: v / 100 })}
                />
                <StudioSlider
                  testId="3d-scale-z"
                  label="Scale Z (Depth)"
                  ariaLabel="3D Scale Z"
                  min={0}
                  max={30}
                  step={0.5}
                  disabled={isLocked}
                  value={clampScaleZ(activeT.scaleZ)}
                  formatValue={(v) => `${v.toFixed(1)}`}
                  onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleZ: clampScaleZ(v) })}
                />
              </div>
            </>
          ) : panelTab === 'tools' ? (
            /* === ACTIVE 3D-SPACE TOOL & ANIMSTUDIO DEFORMER CONTROLS === */
            <div className="space-y-3">
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="text-[11px] font-semibold text-[var(--text-primary)] capitalize">
                  Active Tool: {active3DTool}
                </div>

                {(active3DTool === 'brush' || active3DTool === 'eraser' || active3DTool === 'shape') && (
                  <StudioSlider
                    label={active3DTool === 'eraser' ? 'Eraser Size' : 'Stroke Size'}
                    min={1}
                    max={48}
                    step={1}
                    value={brushSize3D}
                    formatValue={(v) => `${Math.round(v)}px`}
                    onChange={setBrushSize3D}
                  />
                )}

                {active3DTool === 'shape' && (
                  <div className="grid grid-cols-3 gap-1">
                    {(['star', 'triangle', 'polygon', 'circle', 'rect', 'line'] as AnimShapeType[]).map(
                      (s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setShapeType3D(s)}
                          className={`h-6 rounded capitalize text-[10px] font-medium border ${
                            shapeType3D === s
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {s}
                        </button>
                      )
                    )}
                  </div>
                )}

                {(active3DTool === 'liquify' || active3DTool === 'pull') && (
                  <div className="space-y-2">
                    {active3DTool === 'liquify' && (
                      <div className="grid grid-cols-3 gap-1">
                        {(['push', 'bloat', 'pinch', 'twirl', 'smooth'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setLiquifyMode3D(m)}
                            className={`h-6 rounded capitalize text-[10px] font-medium border ${
                              liquifyMode3D === m
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                    <StudioSlider
                      label="Brush Radius"
                      min={20}
                      max={220}
                      step={5}
                      value={liquifyRadius3D}
                      formatValue={(v) => `${Math.round(v)}px`}
                      onChange={setLiquifyRadius3D}
                    />
                    <StudioSlider
                      label="Strength"
                      min={0.1}
                      max={1.2}
                      step={0.05}
                      value={liquifyStrength3D}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={setLiquifyStrength3D}
                    />
                  </div>
                )}

                {active3DTool === 'bone' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBoneMode3D('setup')}
                      className={`h-7 rounded text-[10px] font-semibold border ${
                        boneMode3D === 'setup'
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Place Bones ({selected3DLayer.bones.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoneMode3D('pose')}
                      className={`h-7 rounded text-[10px] font-semibold border ${
                        boneMode3D === 'pose'
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Pose Joints
                    </button>
                  </div>
                )}

                {active3DTool === 'arcDeform' && selected3DLayer && (() => {
                  const cid = getExposedDrawingId(selected3DLayer, currentFrame);
                  const cell = cid ? selected3DLayer.drawings[cid] : undefined;
                  const allS = cell ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay] : [];
                  const curBounds = getStrokesBounds(allS) ?? DEFAULT_ARC_DEFORM.bounds;
                  const activeArc =
                    selected3DLayer.keyframes.find((k) => k.frame === currentFrame)?.arcDeformPose ??
                    selected3DLayer.arcDeform ??
                    createArcDeformFromBounds(curBounds);
                  const updateArc = (patch: Partial<ArcDeformConfig>) => {
                    const next: ArcDeformConfig = {
                      ...activeArc,
                      ...patch,
                      enabled: true,
                      bounds: activeArc.bounds ?? createArcDeformFromBounds(curBounds).bounds,
                    };
                    onUpdateLayer3DDirect(selected3DLayer.id, (cur) => ({
                      ...cur,
                      arcDeform: cur.arcDeform ?? next,
                      deformerMode: 'arcDeform',
                    }));
                    onUpdateLayerKeyframe3D(selected3DLayer.id, () => ({
                      arcDeformPose: next,
                    }));
                  };
                  return (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-1">
                        {(['vertical', 'horizontal'] as const).map((ax) => (
                          <button
                            key={ax}
                            type="button"
                            onClick={() => updateArc({ axis: ax })}
                            className={`h-6 rounded capitalize text-[10px] font-medium border ${
                              activeArc.axis === ax
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {ax} Spine
                          </button>
                        ))}
                      </div>
                      <StudioSlider
                        testId="3d-arc-bend"
                        label="Arc Bend"
                        min={-180}
                        max={180}
                        step={1}
                        value={Math.round(activeArc.bendDeg)}
                        formatValue={(v) => `${Math.round(v)}°`}
                        onChange={(v) => updateArc({ bendDeg: v })}
                      />
                      <StudioSlider
                        testId="3d-arc-twist"
                        label="Twist Swirl"
                        min={-180}
                        max={180}
                        step={1}
                        value={Math.round(activeArc.twistDeg)}
                        formatValue={(v) => `${Math.round(v)}°`}
                        onChange={(v) => updateArc({ twistDeg: v })}
                      />
                      <StudioSlider
                        testId="3d-arc-wave-amp"
                        label="Wave Ripple"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(activeArc.waveAmp)}
                        formatValue={(v) => `${Math.round(v)}px`}
                        onChange={(v) => updateArc({ waveAmp: v })}
                      />
                      <StudioSlider
                        label="Wave Cycles"
                        min={1}
                        max={8}
                        step={0.5}
                        value={activeArc.waveFreq}
                        formatValue={(v) => `${v.toFixed(1)}x`}
                        onChange={(v) => updateArc({ waveFreq: v })}
                      />
                      <StudioSlider
                        label="Wave Phase"
                        min={0}
                        max={360}
                        step={5}
                        value={Math.round(activeArc.wavePhase)}
                        formatValue={(v) => `${Math.round(v)}°`}
                        onChange={(v) => updateArc({ wavePhase: v })}
                      />
                      <StudioSlider
                        label="Taper"
                        min={-80}
                        max={80}
                        step={1}
                        value={Math.round(activeArc.taper * 100)}
                        formatValue={(v) => `${Math.round(v)}%`}
                        onChange={(v) => updateArc({ taper: v / 100 })}
                      />
                      <StudioSlider
                        label="Mid Bulge"
                        min={-80}
                        max={80}
                        step={1}
                        value={Math.round(activeArc.bulge * 100)}
                        formatValue={(v) => `${Math.round(v)}%`}
                        onChange={(v) => updateArc({ bulge: v / 100 })}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateArc({
                            bendDeg: 0,
                            twistDeg: 0,
                            waveAmp: 0,
                            wavePhase: 0,
                            taper: 0,
                            bulge: 0,
                          })
                        }
                        className="w-full h-6 rounded text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        Reset Bend & Wave
                      </button>
                    </div>
                  );
                })()}
              </div>

              {/* Quick Deformer Setup on Selected Flat 2D Drawing in 3D Space */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Deformers on Selected 3D Drawing
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="3d-init-curve-btn"
                    onClick={() => {
                      setActive3DTool('curve');
                      handleInitDeformer3D('curve');
                    }}
                    className="h-7 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] font-medium"
                  >
                    + Curve Deform
                  </button>
                  <button
                    type="button"
                    data-testid="3d-init-envelope-btn"
                    onClick={() => {
                      setActive3DTool('envelope');
                      handleInitDeformer3D('envelope');
                    }}
                    className="h-7 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] font-medium"
                  >
                    + Envelope Cage
                  </button>
                  <button
                    type="button"
                    data-testid="3d-init-mesh-btn"
                    onClick={() => {
                      setActive3DTool('mesh');
                      handleInitDeformer3D('mesh');
                    }}
                    className="h-7 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] font-medium"
                  >
                    + Mesh Grid
                  </button>
                  <button
                    type="button"
                    data-testid="3d-activate-mwp-btn"
                    onClick={() => setActive3DTool('mwp')}
                    className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-semibold"
                  >
                    MWP Mesh Warp
                  </button>
                </div>

                {onRunBooleanOp3D && selected3DLayer.type === 'drawing' && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
                    <div className="text-[10px] text-[var(--text-muted)] font-medium">
                      Vector Booleans (2+ Strokes)
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: 'union', label: 'Union' },
                          { id: 'subtract', label: 'Sub' },
                          { id: 'intersect', label: 'Inter' },
                          { id: 'exclude', label: 'XOR' },
                        ] as const
                      ).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onRunBooleanOp3D(selected3DLayer.id, b.id)}
                          className="h-6 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10px] font-medium"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* === COLOR & CLOSED-GAP FILL TAB === */
            <div className="space-y-3">
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    2D Drawing Color &amp; Closed-Gap Fill
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Drawings keep their exact original 2D colors in 3D Space. Pick a color below to paint or fill closed gaps directly.
                  </p>
                </div>

                <StudioColorWheel
                  testId="3d-color-wheel"
                  value={fillColor3D}
                  onChange={setFillColor3D}
                  size={164}
                />

                <div className="grid grid-cols-1 gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={isLocked || selected3DLayer.type !== 'drawing'}
                    data-testid="3d-fill-closed-gaps-btn"
                    onClick={() => onColorFill3DLayer(selected3DLayer.id, fillColor3D, true)}
                    className="h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40"
                  >
                    Fill Closed Gaps &amp; Recolor
                  </button>
                  <button
                    type="button"
                    disabled={isLocked || selected3DLayer.type !== 'drawing'}
                    onClick={() => onColorFill3DLayer(selected3DLayer.id, fillColor3D, false)}
                    className="h-7 px-3 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11px] font-medium disabled:opacity-40"
                  >
                    Add New Interior Color Layer
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
