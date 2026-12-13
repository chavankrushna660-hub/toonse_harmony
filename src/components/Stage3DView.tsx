import React, { useEffect, useMemo, useRef, useState } from 'react';
import { hexToHsv, normalizeHex, shadeHexColor } from '../engine/colorUtils';
import {
  evaluateWorldTransform,
  getExposedDrawingId,
  getStrokesBounds,
} from '../engine/math';
import {
  applyMat4ToPoint3D,
  mat4Multiply,
  mat4Translate,
  transformToMat4,
} from '../engine/projection3d';
import { getCachedImage } from '../engine/rasterEngine';
import {
  AnimationScene,
  ColourPot,
  Layer3DVfxConfig,
  Point3D,
  StudioLayer,
  Transform2D,
  VectorStroke,
  Vfx3DPreset,
} from '../engine/types';
import {
  computeDeterministic3DParticles,
  DEFAULT_3D_VFX,
} from '../engine/vfxAndObjects';
import {
  StudioColorButton,
  StudioColorWheel,
  StudioSelect,
  StudioSlider,
  StudioToggle,
} from './StudioControls';

interface Stage3DViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  theme: 'dark' | 'light';
  activeColorHex: string;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayer3DTransform: (layerId: string, patch: Partial<Transform2D>) => void;
  onUpdateLayer3DVfx: (layerId: string, patch: Partial<Layer3DVfxConfig>) => void;
  onRecord3DKeyframe: (layerId: string) => void;
  onColorFill3DLayer: (layerId: string, hexColor: string, recolorExistingFills: boolean) => void;
  onAddActiveTo3DSpace?: () => void;
  onReturnToFlat2D?: (layerId: string) => void;
  onBackToCamera?: () => void;
}

type CameraPreset = 'perspective' | 'isometric' | 'front' | 'back' | 'top' | 'side';

const VFX_PRESETS: Array<{ id: Vfx3DPreset; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'sparks', label: 'Sparks' },
  { id: 'embers', label: 'Embers' },
  { id: 'snow', label: 'Snow' },
  { id: 'rain', label: 'Rain' },
  { id: 'dust', label: 'Dust' },
  { id: 'aura', label: 'Aura' },
];

export const Stage3DView: React.FC<Stage3DViewProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  theme,
  activeColorHex,
  onSelectLayer,
  onUpdateLayer3DTransform,
  onUpdateLayer3DVfx,
  onRecord3DKeyframe,
  onColorFill3DLayer,
  onAddActiveTo3DSpace,
  onReturnToFlat2D,
  onBackToCamera,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>('perspective');
  const [orbitYaw, setOrbitYaw] = useState(-26);
  const [orbitPitch, setOrbitPitch] = useState(18);
  const [orbitZoom, setOrbitZoom] = useState(1.0);
  const [turntableOn, setTurntableOn] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showBoundsFrame, setShowBoundsFrame] = useState(false);
  const [showAllSceneLayers, setShowAllSceneLayers] = useState(false);
  const [panelTab, setPanelTab] = useState<'transform' | 'color' | 'vfx'>('transform');
  const pickInitial3DColor = (hex: string): string => {
    const clean = normalizeHex(hex || '#3B82F6');
    const hsv = hexToHsv(clean);
    return hsv.v < 24 ? '#F97316' : clean;
  };
  const [fillColor3D, setFillColor3D] = useState<string>(() => pickInitial3DColor(activeColorHex));
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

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
      setPreset('perspective');
      setOrbitYaw((y) => (y + dt * 38) % 360);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [turntableOn]);

  const layersIn3D = useMemo(
    () => scene.layers.filter((l) => (l.type === 'drawing' || l.type === 'image') && l.in3DSpace),
    [scene.layers]
  );

  const visible3DLayers = useMemo(() => {
    if (showAllSceneLayers) {
      return scene.layers.filter((l) => l.type === 'drawing' || l.type === 'image');
    }
    return layersIn3D;
  }, [layersIn3D, scene.layers, showAllSceneLayers]);

  const selected3DLayer: StudioLayer | undefined = useMemo(() => {
    const exact = visible3DLayers.find((l) => l.id === activeLayerId);
    if (exact) return exact;
    return visible3DLayers[0];
  }, [activeLayerId, visible3DLayers]);

  const activeEval = selected3DLayer
    ? evaluateWorldTransform(selected3DLayer, scene.layers, currentFrame)
    : null;

  const activeVfx: Layer3DVfxConfig = selected3DLayer?.vfx3D
    ? { ...DEFAULT_3D_VFX, ...selected3DLayer.vfx3D }
    : { ...DEFAULT_3D_VFX };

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

    ctx.save();
    ctx.scale(dpr, dpr);

    // Theme-aware architectural 3D studio backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (theme === 'light') {
      bgGrad.addColorStop(0, '#E8ECF2');
      bgGrad.addColorStop(1, '#D7DEE8');
    } else {
      bgGrad.addColorStop(0, '#13151B');
      bgGrad.addColorStop(1, '#1C1F28');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const effYaw =
      preset === 'top'
        ? 0
        : preset === 'side'
          ? -90
          : preset === 'front'
            ? 0
            : preset === 'back'
              ? 180
              : preset === 'isometric'
                ? -38
                : orbitYaw;
    const effPitch =
      preset === 'top'
        ? 86
        : preset === 'side'
          ? 0
          : preset === 'front' || preset === 'back'
            ? 0
            : preset === 'isometric'
              ? 28
              : orbitPitch;

    const yawRad = (effYaw * Math.PI) / 180;
    const pitchRad = (effPitch * Math.PI) / 180;
    const cy = Math.cos(yawRad);
    const sy = Math.sin(yawRad);
    const cp = Math.cos(pitchRad);
    const sp = Math.sin(pitchRad);

    const cx = w * 0.5;
    const cyScr = h * 0.52;
    const worldScale =
      Math.min(w / Math.max(640, scene.width * 1.25), h / Math.max(420, scene.height * 1.25)) *
      orbitZoom;

    const projectView = (p: Point3D): { x: number; y: number; depth: number; scale: number } => {
      const lx = p.x - scene.width * 0.5;
      const ly = p.y - scene.height * 0.5;
      const lz = p.z;

      const x1 = lx * cy + lz * sy;
      const z1 = -lx * sy + lz * cy;
      const y2 = ly * cp - z1 * sp;
      const z2 = ly * sp + z1 * cp;

      const camDist = 1450;
      const persp = camDist / Math.max(180, camDist + z2);
      return {
        x: cx + x1 * worldScale * persp,
        y: cyScr + y2 * worldScale * persp,
        depth: z2,
        scale: worldScale * persp,
      };
    };

    // 1. Optional 3D Floor Reference Grid at Y = scene.height * 0.85
    const floorY = scene.height * 0.85;
    if (showGrid) {
      ctx.strokeStyle =
        theme === 'light' ? 'rgba(51, 65, 85, 0.14)' : 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      const gridHalf = 700;
      const gridStep = 140;
      for (let gx = -gridHalf; gx <= gridHalf; gx += gridStep) {
        const a = projectView({ x: scene.width * 0.5 + gx, y: floorY, z: -gridHalf });
        const b = projectView({ x: scene.width * 0.5 + gx, y: floorY, z: gridHalf });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gz = -gridHalf; gz <= gridHalf; gz += gridStep) {
        const a = projectView({ x: scene.width * 0.5 - gridHalf, y: floorY, z: gz });
        const b = projectView({ x: scene.width * 0.5 + gridHalf, y: floorY, z: gz });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 2. World Origin XYZ Axes
      const origin = projectView({ x: scene.width * 0.5, y: floorY, z: 0 });
      const axisX = projectView({ x: scene.width * 0.5 + 140, y: floorY, z: 0 });
      const axisY = projectView({ x: scene.width * 0.5, y: floorY - 140, z: 0 });
      const axisZ = projectView({ x: scene.width * 0.5, y: floorY, z: 140 });
      const drawAxis = (to: { x: number; y: number }, col: string, label: string) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.fillText(label, to.x + 4, to.y + 3);
      };
      drawAxis(axisX, '#EF4444', 'X');
      drawAxis(axisY, '#16A34A', 'Y');
      drawAxis(axisZ, '#0284C7', 'Z');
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

    // 3. Prepare and depth-sort 3D drawings (back to front)
    const renderItems = visible3DLayers
      .filter((l) => l.visible)
      .map((layer) => {
        const evalW = evaluateWorldTransform(layer, scene.layers, currentFrame);
        const mat4 = transformToMat4(evalW.localTransform, scene.width, scene.height);
        const cellId = layer.type === 'drawing' ? getExposedDrawingId(layer, currentFrame) : null;
        const cell = cellId ? layer.drawings[cellId] : undefined;
        // Order fills cleanly under outlines: underlay -> colour -> line -> overlay
        const strokes: VectorStroke[] = cell
          ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
          : [];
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
        const centerWorld = applyMat4ToPoint3D(mat4, { x: b.cx, y: b.cy, z: 0 });
        const centerProj = projectView(centerWorld);
        return { layer, evalW, mat4, strokes, bounds: b, centerWorld, centerProj };
      })
      .sort((a, b) => b.centerProj.depth - a.centerProj.depth);

    const drawVectorLayerAtOffsetZ = (
      strokes: VectorStroke[],
      mat4: ReturnType<typeof transformToMat4>,
      zOffset: number,
      shadeFactor: number,
      tintOverride?: string,
      alphaMul = 1
    ) => {
      const offsetMat = zOffset !== 0 ? mat4Multiply(mat4, mat4Translate(0, 0, zOffset)) : mat4;
      for (const stroke of strokes) {
        if (stroke.points.length === 0) continue;
        const projPts = stroke.points.map((pt) => {
          const w3 = applyMat4ToPoint3D(offsetMat, { x: pt.x, y: pt.y, z: 0 });
          return projectView(w3);
        });
        const avgScale =
          projPts.reduce((acc, p) => acc + p.scale, 0) / Math.max(1, projPts.length);

        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, stroke.opacity * alphaMul));
        ctx.beginPath();
        ctx.moveTo(projPts[0].x, projPts[0].y);
        for (let i = 1; i < projPts.length; i++) {
          ctx.lineTo(projPts[i].x, projPts[i].y);
        }
        if (stroke.closed || stroke.kind === 'fill') ctx.closePath();

        const rawFill = resolveFillColor(stroke);
        const fillCol = tintOverride || (rawFill ? shadeHexColor(rawFill, shadeFactor) : null);
        if (fillCol && (stroke.kind === 'fill' || stroke.fillColorId)) {
          ctx.fillStyle = fillCol;
          ctx.fill();
          // Seam-sealing overdraw around filled areas so ZERO hairline gap ever shows in 3D!
          ctx.strokeStyle = fillCol;
          ctx.lineWidth = Math.max(1.8, 2.4 * avgScale);
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
        if (stroke.kind !== 'fill') {
          const rawStroke = resolveStrokeColor(stroke);
          ctx.strokeStyle = tintOverride || shadeHexColor(rawStroke, shadeFactor);
          ctx.lineWidth = Math.max(1.2, stroke.size * avgScale);
          ctx.lineCap = stroke.lineCap || 'round';
          ctx.lineJoin = stroke.lineJoin || 'round';
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    for (const item of renderItems) {
      const { layer, evalW, mat4, strokes, bounds, centerProj } = item;
      const isSelected = selected3DLayer?.id === layer.id;
      const vfx: Layer3DVfxConfig = layer.vfx3D
        ? { ...DEFAULT_3D_VFX, ...layer.vfx3D }
        : { ...DEFAULT_3D_VFX };
      const scaleZ = evalW.localTransform.scaleZ ?? 1;

      // 3D Floor Shadow projection (soft silhouette shadow on floor)
      if (vfx.enabled && vfx.shadowDepth > 0 && strokes.length > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.42, vfx.shadowDepth / 120);
        for (const stroke of strokes) {
          if (stroke.points.length < 2) continue;
          const sPts = stroke.points.map((pt) => {
            const w3 = applyMat4ToPoint3D(mat4, { x: pt.x, y: pt.y, z: 0 });
            return projectView({ x: w3.x, y: floorY - 2, z: w3.z });
          });
          ctx.beginPath();
          ctx.moveTo(sPts[0].x, sPts[0].y);
          for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
          if (stroke.closed || stroke.kind === 'fill') {
            ctx.closePath();
            ctx.fillStyle = '#090A0F';
            ctx.fill();
          } else {
            ctx.strokeStyle = '#090A0F';
            ctx.lineWidth = Math.max(2, stroke.size * 0.7);
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Volumetric 3D Light Beam VFX (smooth radial falloff, zero clipping edge)
      if (vfx.enabled && vfx.lightIntensity > 2) {
        const angRad = ((vfx.lightAngle || -35) * Math.PI) / 180;
        const outerR = Math.max(170, Math.max(bounds.width, bounds.height) * centerProj.scale * 1.15);
        const srcX = centerProj.x + Math.cos(angRad) * (outerR * 0.35);
        const srcY = centerProj.y + Math.sin(angRad) * (outerR * 0.35);
        const grad = ctx.createRadialGradient(srcX, srcY, 4, centerProj.x, centerProj.y, outerR);
        grad.addColorStop(0, `rgba(255, 250, 220, ${(vfx.lightIntensity / 100) * 0.28})`);
        grad.addColorStop(0.5, `rgba(56, 189, 248, ${(vfx.lightIntensity / 100) * 0.12})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(centerProj.x, centerProj.y, outerR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const pad = 12;
      const corners3D = [
        { x: bounds.minX - pad, y: bounds.minY - pad, z: 0 },
        { x: bounds.maxX + pad, y: bounds.minY - pad, z: 0 },
        { x: bounds.maxX + pad, y: bounds.maxY + pad, z: 0 },
        { x: bounds.minX - pad, y: bounds.maxY + pad, z: 0 },
      ];
      const projCorners = corners3D.map((c) => projectView(applyMat4ToPoint3D(mat4, c)));

      // NEVER draw an empty translucent box behind colored artwork unless user explicitly toggles Bounds Frame!
      if (showBoundsFrame) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        projCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.strokeStyle = isSelected ? '#38BDF8' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.stroke();
        ctx.restore();
      }

      // True Solid Shaded 3D Extrusion Depth (back-to-front painter's slices with per-color shading)
      const extrudeVal = vfx.enabled ? vfx.extrudeDepth : 8;
      const extrudeSteps = Math.max(0, Math.min(22, Math.round((extrudeVal * scaleZ) / 1.6)));
      if (extrudeSteps > 0 && strokes.length > 0) {
        const totalDepth = extrudeVal * scaleZ * 2.2;
        const lightBias = 0.58 + (Math.cos(((vfx.lightAngle || -35) * Math.PI) / 180) * 0.12);
        // Determine whether back or front is farther from current orbit camera so painter's order is always true 3D!
        const frontD = projectView(applyMat4ToPoint3D(mat4, { x: bounds.cx, y: bounds.cy, z: 0 })).depth;
        const backD = projectView(
          applyMat4ToPoint3D(mat4, { x: bounds.cx, y: bounds.cy, z: totalDepth })
        ).depth;
        const drawBackToFront = backD >= frontD;

        for (let step = 0; step < extrudeSteps; step++) {
          const s = drawBackToFront ? extrudeSteps - step : step + 1;
          const t = s / extrudeSteps;
          const zOff = t * totalDepth;
          // Smooth shaded side-wall gradient from deeper rear to brighter bevel near front
          const shade = Math.max(0.36, Math.min(0.92, lightBias * (0.72 + (1 - t) * 0.35)));
          drawVectorLayerAtOffsetZ(strokes, mat4, zOff, shade, undefined, 0.98);
        }
      }

      // Chromatic Aberration VFX split
      if (vfx.enabled && vfx.chromaticAberration > 0 && strokes.length > 0) {
        const shift = vfx.chromaticAberration * 0.85;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        drawVectorLayerAtOffsetZ(
          strokes,
          mat4Multiply(mat4, mat4Translate(-shift, 0, -2)),
          0,
          1,
          '#EF4444',
          0.42
        );
        drawVectorLayerAtOffsetZ(
          strokes,
          mat4Multiply(mat4, mat4Translate(shift, 0, -2)),
          0,
          1,
          '#06B6D4',
          0.42
        );
        ctx.restore();
      }

      // Main front 3D artwork surface (with optional 3D Rim Glow!)
      ctx.save();
      if (vfx.enabled && vfx.glowIntensity > 0) {
        ctx.shadowColor = vfx.glowColor || '#38BDF8';
        ctx.shadowBlur = Math.max(4, vfx.glowIntensity * 0.45);
      }

      if (layer.type === 'image' && layer.imageDataUrl) {
        const img = getCachedImage(layer.imageDataUrl);
        if (img) {
          const p0 = projCorners[0];
          const p1 = projCorners[1];
          const p3 = projCorners[3];
          ctx.save();
          ctx.transform(
            (p1.x - p0.x) / (layer.imageWidth || scene.width),
            (p1.y - p0.y) / (layer.imageWidth || scene.width),
            (p3.x - p0.x) / (layer.imageHeight || scene.height),
            (p3.y - p0.y) / (layer.imageHeight || scene.height),
            p0.x,
            p0.y
          );
          ctx.drawImage(img, 0, 0, layer.imageWidth || scene.width, layer.imageHeight || scene.height);
          ctx.restore();
        }
      } else {
        // Front face gets clean studio key-light brightness
        const frontShade = vfx.enabled ? 1 + (vfx.lightIntensity / 100) * 0.08 : 1;
        drawVectorLayerAtOffsetZ(strokes, mat4, 0, frontShade, undefined, 1);
      }
      ctx.restore();

      // Animated 3D VFX Particles around this 3D drawing
      if (vfx.enabled && vfx.preset !== 'none') {
        const particles = computeDeterministic3DParticles(vfx, currentFrame, bounds);
        ctx.save();
        ctx.globalCompositeOperation =
          vfx.preset === 'snow' || vfx.preset === 'rain' ? 'source-over' : 'lighter';
        for (const pt of particles) {
          const w3 = applyMat4ToPoint3D(mat4, { x: pt.x, y: pt.y, z: pt.z });
          const p2 = projectView(w3);
          ctx.globalAlpha = Math.max(0.05, Math.min(1, pt.alpha));
          ctx.fillStyle = pt.color;
          ctx.strokeStyle = pt.color;
          if (vfx.preset === 'rain' || vfx.preset === 'sparks') {
            ctx.lineWidth = Math.max(1, pt.size * 0.65);
            ctx.beginPath();
            ctx.moveTo(p2.x, p2.y);
            ctx.lineTo(p2.x - pt.vx * p2.scale, p2.y - pt.vy * p2.scale);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(p2.x, p2.y, Math.max(1.2, pt.size * Math.max(0.6, p2.scale * 1.4)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    scene,
    currentFrame,
    visible3DLayers,
    selected3DLayer,
    preset,
    orbitYaw,
    orbitPitch,
    orbitZoom,
    showGrid,
    showBoundsFrame,
    theme,
  ]);

  const activeT = activeEval?.localTransform;
  const isLocked = Boolean(selected3DLayer?.locked);

  return (
    <div
      data-testid="toonse-3d-stage"
      className="flex-1 min-w-0 min-h-0 bg-[var(--bg-app)] flex flex-col lg:flex-row overflow-hidden select-none"
    >
      {/* Left/Main 3D Viewport Area */}
      <div className="flex-1 min-w-0 min-h-[260px] flex flex-col relative">
        {/* Top 3D Camera Controls Bar */}
        <div className="h-10 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-xs font-semibold text-[var(--text-primary)] mr-1">3D Space</span>
            {(['perspective', 'isometric', 'front', 'back', 'top', 'side'] as CameraPreset[]).map(
              (p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setTurntableOn(false);
                    setPreset(p);
                  }}
                  className={`h-6 px-2 rounded text-[11px] capitalize transition-colors ${
                    preset === p && !turntableOn
                      ? 'bg-[var(--accent)] text-white font-medium'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {p === 'isometric' ? 'Iso' : p}
                </button>
              )
            )}
            <button
              type="button"
              data-testid="3d-turntable-btn"
              onClick={() => setTurntableOn((v) => !v)}
              className={`h-6 px-2 rounded text-[11px] transition-colors border ${
                turntableOn
                  ? 'bg-[#D97706] border-[#F59E0B] text-white font-semibold'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              360° Spin
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowGrid((v) => !v)}
              className={`h-6 px-2 rounded text-[10px] border transition-colors ${
                showGrid
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              Grid
            </button>
            <button
              type="button"
              onClick={() => setShowBoundsFrame((v) => !v)}
              className={`h-6 px-2 rounded text-[10px] border transition-colors ${
                showBoundsFrame
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              Bounds
            </button>
            <button
              type="button"
              onClick={() => setShowAllSceneLayers((v) => !v)}
              className={`h-6 px-2 rounded text-[10px] border transition-colors ${
                showAllSceneLayers
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)] font-medium'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              {showAllSceneLayers ? 'All Layers' : `3D Added (${layersIn3D.length})`}
            </button>
            {onBackToCamera && (
              <button
                type="button"
                onClick={onBackToCamera}
                className="h-6 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[10px] text-[var(--text-primary)]"
              >
                2D Stage
              </button>
            )}
          </div>
        </div>

        {/* Interactive Orbit 3D Canvas */}
        <div className="flex-1 min-h-0 relative">
          <canvas
            ref={canvasRef}
            data-testid="toonse-3d-canvas"
            aria-label="3D Multiplane Viewport"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setTurntableOn(false);
              if (preset !== 'perspective') setPreset('perspective');
              dragRef.current = { x: e.clientX, y: e.clientY, yaw: orbitYaw, pitch: orbitPitch };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              setOrbitYaw(d.yaw + (e.clientX - d.x) * 0.45);
              setOrbitPitch(Math.max(-85, Math.min(85, d.pitch + (e.clientY - d.y) * 0.45)));
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onWheel={(e) => {
              e.preventDefault();
              setOrbitZoom((z) =>
                Math.max(0.4, Math.min(2.6, Number((z * (e.deltaY < 0 ? 1.08 : 0.92)).toFixed(2))))
              );
            }}
            className="w-full h-full block cursor-grab active:cursor-grabbing touch-none"
          />

          {/* Empty 3D Space Guidance Overlay */}
          {visible3DLayers.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
              <div className="pointer-events-auto max-w-sm rounded-xl bg-[var(--bg-elevated)]/95 border border-[var(--border-strong)] p-4 text-center space-y-2.5 shadow-2xl">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  No Drawing in 3D Space Yet
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Draw and color on the 2D canvas, select your drawing, and click{' '}
                  <strong className="text-[var(--accent)]">Add to 3D Space</strong> to bring strictly
                  that drawing here with solid 3D shading, closed-gap fill, X/Y/Z sliders, and VFX.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {onAddActiveTo3DSpace && (
                    <button
                      type="button"
                      data-testid="empty-add-active-3d-btn"
                      onClick={onAddActiveTo3DSpace}
                      className="h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium"
                    >
                      Add Selected Drawing to 3D
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAllSceneLayers(true)}
                    className="h-8 px-3 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs"
                  >
                    Show All Layers
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtle Bottom-Left Orbit Help */}
          <div className="pointer-events-none absolute bottom-2 left-2 px-2.5 py-1 rounded bg-[var(--bg-panel)]/85 border border-[var(--border-strong)] text-[10px] font-mono text-[var(--text-secondary)]">
            Drag to orbit 3D · Scroll to zoom · Frame {currentFrame}
          </div>
        </div>
      </div>

      {/* Right / Bottom 3D Transform, 3D Coloring & 3D VFX Panel */}
      <aside
        aria-label="3D Transform, Coloring and VFX Controls"
        className="w-full lg:w-[310px] max-h-[46vh] lg:max-h-none bg-[var(--bg-panel)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] flex flex-col shrink-0 overflow-hidden"
      >
        {/* 3D Object Selector Strip */}
        <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)]">
              3D Drawing Object
            </span>
            {selected3DLayer && (
              <button
                type="button"
                disabled={isLocked}
                data-testid="3d-record-keyframe-btn"
                onClick={() => onRecord3DKeyframe(selected3DLayer.id)}
                className="h-6 px-2 rounded bg-[#D97706] hover:bg-[#F59E0B] text-white text-[10px] font-semibold disabled:opacity-40"
              >
                Record 3D KF
              </button>
            )}
          </div>
          {visible3DLayers.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <StudioSelect
                ariaLabel="Select 3D Drawing"
                testId="3d-layer-select"
                value={selected3DLayer?.id || ''}
                options={visible3DLayers.map((l) => ({
                  value: l.id,
                  label: l.locked ? `${l.name} (Locked)` : l.name,
                }))}
                onChange={(val) => onSelectLayer(val)}
                className="flex-1 min-w-0"
              />
              {selected3DLayer?.in3DSpace && onReturnToFlat2D && (
                <button
                  type="button"
                  disabled={isLocked}
                  data-testid="3d-return-flat-2d-btn"
                  onClick={() => onReturnToFlat2D(selected3DLayer.id)}
                  title="Return this drawing to normal flat 2D canvas"
                  className="h-7 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[10px] text-[var(--text-primary)] shrink-0 disabled:opacity-40"
                >
                  To 2D Flat
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-[var(--text-muted)]">No active 3D drawing selected</div>
          )}

          {isLocked && (
            <div className="text-[10px] text-[#F59E0B] font-medium">
              Layer is locked — unlock in Timeline to modify.
            </div>
          )}
        </div>

        {/* 3 Clean Sub-Tabs: Transform (X/Y/Z) | 3D Color & Fill | 3D Effects & VFX */}
        <div className="grid grid-cols-3 bg-[var(--bg-input)] border-b border-[var(--border-subtle)] shrink-0">
          {(
            [
              { id: 'transform', label: 'X / Y / Z' },
              { id: 'color', label: '3D Color' },
              { id: 'vfx', label: '3D VFX' },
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
              Add a selected drawing to 3D Space to adjust X, Y, Z sliders, 3D color fill, and VFX.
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

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#EF4444] font-medium">Move X</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.x)} px
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-move-x"
                    ariaLabel="3D Move X"
                    min={-600}
                    max={600}
                    step={1}
                    disabled={isLocked}
                    accentColor="#EF4444"
                    value={Math.round(activeT.x)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { x: v })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#16A34A] font-medium">Move Y</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.y)} px
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-move-y"
                    ariaLabel="3D Move Y"
                    min={-400}
                    max={400}
                    step={1}
                    disabled={isLocked}
                    accentColor="#16A34A"
                    value={Math.round(activeT.y)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { y: v })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#0284C7] font-medium">Move Z (Depth)</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.z || 0)}
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-move-z"
                    ariaLabel="3D Move Z"
                    min={-500}
                    max={700}
                    step={2}
                    disabled={isLocked}
                    accentColor="#0284C7"
                    value={Math.round(activeT.z || 0)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { z: v })}
                  />
                </div>
              </div>

              {/* ROTATE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wide text-[#D97706]">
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

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#EF4444] font-medium">Rotate X (Pitch)</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.rotateX || 0)}°
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-rot-x"
                    ariaLabel="3D Rotate X"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    accentColor="#EF4444"
                    value={Math.round(activeT.rotateX || 0)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotateX: v })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#16A34A] font-medium">Rotate Y (Yaw)</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.rotateY || 0)}°
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-rot-y"
                    ariaLabel="3D Rotate Y"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    accentColor="#16A34A"
                    value={Math.round(activeT.rotateY || 0)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotateY: v })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#0284C7] font-medium">Rotate Z (Roll)</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Math.round(activeT.rotation || 0)}°
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-rot-z"
                    ariaLabel="3D Rotate Z"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    accentColor="#0284C7"
                    value={Math.round(activeT.rotation || 0)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { rotation: v })}
                  />
                </div>
              </div>

              {/* SCALE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold tracking-wide text-[#16A34A]">
                    Scale (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleX: 1,
                        scaleY: 1,
                        scaleZ: 1,
                      })
                    }
                    className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    Reset Scale
                  </button>
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#EF4444] font-medium">Scale X</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Number(activeT.scaleX).toFixed(2)}x
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-scale-x"
                    ariaLabel="3D Scale X"
                    min={10}
                    max={300}
                    step={1}
                    disabled={isLocked}
                    accentColor="#EF4444"
                    value={Math.round(activeT.scaleX * 100)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleX: v / 100 })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#16A34A] font-medium">Scale Y</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Number(activeT.scaleY).toFixed(2)}x
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-scale-y"
                    ariaLabel="3D Scale Y"
                    min={10}
                    max={300}
                    step={1}
                    disabled={isLocked}
                    accentColor="#16A34A"
                    value={Math.round(activeT.scaleY * 100)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleY: v / 100 })}
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#0284C7] font-medium">Scale Z (3D Depth)</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {Number(activeT.scaleZ ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-scale-z"
                    ariaLabel="3D Scale Z"
                    min={10}
                    max={300}
                    step={1}
                    disabled={isLocked}
                    accentColor="#0284C7"
                    value={Math.round((activeT.scaleZ ?? 1) * 100)}
                    onChange={(v) => onUpdateLayer3DTransform(selected3DLayer.id, { scaleZ: v / 100 })}
                  />
                </div>
              </div>
            </>
          ) : panelTab === 'color' ? (
            /* === 3D SURFACE COLORING & CLOSED-GAP SOLID FILL TAB === */
            <div className="space-y-3">
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    3D Surface Color &amp; Closed-Gap Fill
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Pick any color on the wheel to fill closed or near-closed gaps solid inside 3D Space with zero hollow seams or empty boxes.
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
                    className="h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-40"
                  >
                    Fill Closed Gaps &amp; Color 3D Object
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
          ) : (
            /* === 3D EFFECTS & VFX TAB === */
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Enable 3D Effects &amp; VFX
                </span>
                <StudioToggle
                  testId="3d-vfx-enable-toggle"
                  ariaLabel="Enable 3D Effects and VFX"
                  disabled={isLocked}
                  checked={activeVfx.enabled}
                  onChange={(checked) =>
                    onUpdateLayer3DVfx(selected3DLayer.id, { enabled: checked })
                  }
                />
              </div>

              {/* VFX Particle Presets */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <span className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)]">
                  3D Particle Preset
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {VFX_PRESETS.map((p) => {
                    const isCur = activeVfx.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isLocked}
                        data-testid={`3d-vfx-preset-${p.id}`}
                        onClick={() =>
                          onUpdateLayer3DVfx(selected3DLayer.id, {
                            enabled: true,
                            preset: p.id,
                          })
                        }
                        className={`h-7 rounded text-[11px] border transition-colors disabled:opacity-40 ${
                          isCur
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white font-semibold'
                            : 'bg-[var(--bg-input)] border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {activeVfx.preset !== 'none' && (
                  <div className="space-y-0.5 pt-1">
                    <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                      <span>Particle Density</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {activeVfx.particleCount}
                      </span>
                    </div>
                    <StudioSlider
                      ariaLabel="3D Particle Density"
                      min={0}
                      max={120}
                      disabled={isLocked}
                      value={activeVfx.particleCount}
                      onChange={(v) =>
                        onUpdateLayer3DVfx(selected3DLayer.id, {
                          enabled: true,
                          particleCount: v,
                        })
                      }
                    />
                  </div>
                )}
              </div>

              {/* 3D Extrude, Glow, Lighting, Shadow, Fog, Chromatic */}
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                <span className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)]">
                  3D Depth &amp; Lighting FX
                </span>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>3D Solid Extrude Thickness</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {activeVfx.extrudeDepth}
                    </span>
                  </div>
                  <StudioSlider
                    testId="3d-vfx-extrude"
                    ariaLabel="3D Extrude Depth"
                    min={0}
                    max={40}
                    disabled={isLocked}
                    value={activeVfx.extrudeDepth}
                    onChange={(v) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        extrudeDepth: v,
                      })
                    }
                  />
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                      <span>Rim Glow / Bloom</span>
                      <span className="font-mono tabular-nums text-[var(--text-primary)]">
                        {activeVfx.glowIntensity}
                      </span>
                    </div>
                    <StudioSlider
                      testId="3d-vfx-glow"
                      ariaLabel="3D Rim Glow"
                      min={0}
                      max={100}
                      disabled={isLocked}
                      value={activeVfx.glowIntensity}
                      onChange={(v) =>
                        onUpdateLayer3DVfx(selected3DLayer.id, {
                          enabled: true,
                          glowIntensity: v,
                        })
                      }
                    />
                  </div>
                  <StudioColorButton
                    ariaLabel="3D Glow Color"
                    value={activeVfx.glowColor}
                    onChange={(hex) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        glowColor: hex,
                      })
                    }
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>Volumetric Light Intensity</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {activeVfx.lightIntensity}%
                    </span>
                  </div>
                  <StudioSlider
                    ariaLabel="3D Light Intensity"
                    min={0}
                    max={100}
                    disabled={isLocked}
                    value={activeVfx.lightIntensity}
                    onChange={(v) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        lightIntensity: v,
                      })
                    }
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>Light Angle</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {activeVfx.lightAngle}°
                    </span>
                  </div>
                  <StudioSlider
                    ariaLabel="3D Light Angle"
                    min={-180}
                    max={180}
                    disabled={isLocked}
                    value={activeVfx.lightAngle}
                    onChange={(v) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        lightAngle: v,
                      })
                    }
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>3D Ground Shadow</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {activeVfx.shadowDepth}%
                    </span>
                  </div>
                  <StudioSlider
                    ariaLabel="3D Ground Shadow"
                    min={0}
                    max={100}
                    disabled={isLocked}
                    value={activeVfx.shadowDepth}
                    onChange={(v) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        shadowDepth: v,
                      })
                    }
                  />
                </div>

                <div className="space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                    <span>Chromatic Split</span>
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {activeVfx.chromaticAberration}
                    </span>
                  </div>
                  <StudioSlider
                    ariaLabel="3D Chromatic Split"
                    min={0}
                    max={25}
                    disabled={isLocked}
                    value={activeVfx.chromaticAberration}
                    onChange={(v) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        chromaticAberration: v,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
