import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ArtSubLayerId,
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

interface Stage3DViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayer3DTransform: (layerId: string, patch: Partial<Transform2D>) => void;
  onUpdateLayer3DVfx: (layerId: string, patch: Partial<Layer3DVfxConfig>) => void;
  onRecord3DKeyframe: (layerId: string) => void;
  onAddActiveTo3DSpace?: () => void;
  onRemoveFrom3DSpace?: (layerId: string) => void;
  onBackToCamera?: () => void;
}

type CameraPreset = 'perspective' | 'top' | 'side' | 'front';

const SUB_KEYS: ArtSubLayerId[] = ['underlay', 'colour', 'line', 'overlay'];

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
  onSelectLayer,
  onUpdateLayer3DTransform,
  onUpdateLayer3DVfx,
  onRecord3DKeyframe,
  onAddActiveTo3DSpace,
  onRemoveFrom3DSpace,
  onBackToCamera,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>('perspective');
  const [orbitYaw, setOrbitYaw] = useState(-24);
  const [orbitPitch, setOrbitPitch] = useState(16);
  const [orbitZoom, setOrbitZoom] = useState(1.0);
  const [showAllSceneLayers, setShowAllSceneLayers] = useState(false);
  const [panelTab, setPanelTab] = useState<'transform' | 'vfx'>('transform');
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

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

  // Prefer the active layer if it's visible in 3D Space, otherwise first 3D layer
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

    // Clean architectural 3D viewport backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#131419');
    bgGrad.addColorStop(1, '#1B1D24');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const effYaw =
      preset === 'top' ? 0 : preset === 'side' ? -90 : preset === 'front' ? 0 : orbitYaw;
    const effPitch =
      preset === 'top' ? 86 : preset === 'side' ? 0 : preset === 'front' ? 0 : orbitPitch;

    const yawRad = (effYaw * Math.PI) / 180;
    const pitchRad = (effPitch * Math.PI) / 180;
    const cy = Math.cos(yawRad);
    const sy = Math.sin(yawRad);
    const cp = Math.cos(pitchRad);
    const sp = Math.sin(pitchRad);

    const cx = w * 0.5;
    const cyScr = h * 0.52;
    const worldScale = Math.min(w / Math.max(640, scene.width * 1.25), h / Math.max(420, scene.height * 1.25)) * orbitZoom;

    const projectView = (p: Point3D): { x: number; y: number; depth: number; scale: number } => {
      // Shift stage coordinates so stage center is (0, 0, 0)
      const lx = p.x - scene.width * 0.5;
      const ly = p.y - scene.height * 0.5;
      const lz = p.z;

      // Orbit yaw (around Y) then pitch (around X)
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

    // 1. 3D Floor Reference Grid at Y = scene.height * 0.85
    const floorY = scene.height * 0.85;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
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
    const axisX = projectView({ x: scene.width * 0.5 + 150, y: floorY, z: 0 });
    const axisY = projectView({ x: scene.width * 0.5, y: floorY - 150, z: 0 });
    const axisZ = projectView({ x: scene.width * 0.5, y: floorY, z: 150 });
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
    drawAxis(axisY, '#22C55E', 'Y');
    drawAxis(axisZ, '#38BDF8', 'Z');

    const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));

    const resolveStrokeColor = (stroke: VectorStroke): string => {
      if (stroke.customColor) return stroke.customColor;
      return paletteMap.get(stroke.colorId)?.color || '#18181B';
    };

    const resolveFillColor = (stroke: VectorStroke): string | null => {
      if (stroke.kind === 'fill') return stroke.customColor || paletteMap.get(stroke.colorId)?.color || '#3B82F6';
      if (stroke.fillColorId) return paletteMap.get(stroke.fillColorId)?.color || null;
      return null;
    };

    // 3. Prepare and depth-sort 3D drawing cards (back to front)
    const renderItems = visible3DLayers
      .filter((l) => l.visible)
      .map((layer) => {
        const evalW = evaluateWorldTransform(layer, scene.layers, currentFrame);
        const mat4 = transformToMat4(evalW.localTransform, scene.width, scene.height);
        const cellId = layer.type === 'drawing' ? getExposedDrawingId(layer, currentFrame) : null;
        const cell = cellId ? layer.drawings[cellId] : undefined;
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

        const fillCol = tintOverride || resolveFillColor(stroke);
        if (fillCol && (stroke.kind === 'fill' || stroke.fillColorId)) {
          ctx.fillStyle = fillCol;
          ctx.fill();
        }
        if (stroke.kind !== 'fill') {
          ctx.strokeStyle = tintOverride || resolveStrokeColor(stroke);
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

      // 3D Floor Shadow projection when shadowDepth > 0
      if (vfx.enabled && vfx.shadowDepth > 0) {
        const sCorners = [
          { x: bounds.minX, y: bounds.minY, z: 0 },
          { x: bounds.maxX, y: bounds.minY, z: 0 },
          { x: bounds.maxX, y: bounds.maxY, z: 0 },
          { x: bounds.minX, y: bounds.maxY, z: 0 },
        ].map((c) => {
          const w3 = applyMat4ToPoint3D(mat4, c);
          return projectView({ x: w3.x, y: floorY - 2, z: w3.z });
        });
        ctx.save();
        ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.55, vfx.shadowDepth / 110)})`;
        ctx.beginPath();
        sCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Volumetric 3D Light Beam VFX (soft radial falloff with zero clipped edge)
      if (vfx.enabled && vfx.lightIntensity > 2) {
        const angRad = ((vfx.lightAngle || -35) * Math.PI) / 180;
        const outerR = Math.max(170, Math.max(bounds.width, bounds.height) * centerProj.scale * 1.15);
        const srcX = centerProj.x + Math.cos(angRad) * (outerR * 0.35);
        const srcY = centerProj.y + Math.sin(angRad) * (outerR * 0.35);
        const grad = ctx.createRadialGradient(
          srcX,
          srcY,
          4,
          centerProj.x,
          centerProj.y,
          outerR
        );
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

      // Draw translucent 3D card frame around the drawing's actual bounds
      const pad = 16;
      const corners3D = [
        { x: bounds.minX - pad, y: bounds.minY - pad, z: 0 },
        { x: bounds.maxX + pad, y: bounds.minY - pad, z: 0 },
        { x: bounds.maxX + pad, y: bounds.maxY + pad, z: 0 },
        { x: bounds.minX - pad, y: bounds.maxY + pad, z: 0 },
      ];
      const projCorners = corners3D.map((c) => projectView(applyMat4ToPoint3D(mat4, c)));

      ctx.save();
      ctx.beginPath();
      projCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = isSelected ? 'rgba(59, 130, 246, 0.10)' : 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#38BDF8' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();
      ctx.restore();

      // Draw 3D Extrusion Depth slices along local Z (scaled by scaleZ!)
      const extrudeLayers = vfx.enabled
        ? Math.max(0, Math.min(14, Math.round((vfx.extrudeDepth * scaleZ) / 3.5)))
        : 0;
      if (extrudeLayers > 0 && strokes.length > 0) {
        const totalDepth = vfx.extrudeDepth * scaleZ * 2.2;
        for (let s = extrudeLayers; s >= 1; s--) {
          const zOff = (s / extrudeLayers) * totalDepth;
          drawVectorLayerAtOffsetZ(strokes, mat4, zOff, '#1E293B', 0.28 + (1 - s / extrudeLayers) * 0.25);
        }
      }

      // Chromatic Aberration VFX split
      if (vfx.enabled && vfx.chromaticAberration > 0 && strokes.length > 0) {
        const shift = vfx.chromaticAberration * 0.85;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        drawVectorLayerAtOffsetZ(strokes, mat4Multiply(mat4, mat4Translate(-shift, 0, -2)), 0, '#EF4444', 0.45);
        drawVectorLayerAtOffsetZ(strokes, mat4Multiply(mat4, mat4Translate(shift, 0, -2)), 0, '#06B6D4', 0.45);
        ctx.restore();
      }

      // Main front artwork (with optional 3D Rim Glow!)
      ctx.save();
      if (vfx.enabled && vfx.glowIntensity > 0) {
        ctx.shadowColor = vfx.glowColor || '#38BDF8';
        ctx.shadowBlur = Math.max(4, vfx.glowIntensity * 0.45);
      }

      if (layer.type === 'image' && layer.imageDataUrl) {
        const img = getCachedImage(layer.imageDataUrl);
        if (img) {
          // Project image bounding box corners cleanly into 3D viewport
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
        drawVectorLayerAtOffsetZ(strokes, mat4, 0, undefined, 1);
      }
      ctx.restore();

      // Atmospheric Fog tint over distant objects
      if (vfx.enabled && vfx.fogDensity > 0) {
        const fogAlpha = Math.min(0.65, (vfx.fogDensity / 100) * 0.48);
        ctx.save();
        ctx.beginPath();
        projCorners.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = `rgba(27, 29, 36, ${fogAlpha})`;
        ctx.fill();
        ctx.restore();
      }

      // Animated 3D VFX Particles around this 3D drawing
      if (vfx.enabled && vfx.preset !== 'none') {
        const particles = computeDeterministic3DParticles(vfx, currentFrame, bounds);
        ctx.save();
        ctx.globalCompositeOperation = vfx.preset === 'snow' || vfx.preset === 'rain' ? 'source-over' : 'lighter';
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

      // Layer label at top-left of 3D plane
      ctx.fillStyle = isSelected ? '#7DD3FC' : '#A1A1AA';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(
        `${layer.name} [Z:${Math.round(evalW.localTransform.z)}]`,
        projCorners[0].x + 4,
        projCorners[0].y - 6
      );
    }

    ctx.restore();
  }, [scene, currentFrame, visible3DLayers, selected3DLayer, preset, orbitYaw, orbitPitch, orbitZoom]);

  const activeT = activeEval?.localTransform;

  return (
    <div
      data-testid="toonse-3d-stage"
      className="flex-1 min-w-0 min-h-0 bg-[#15161B] flex flex-col lg:flex-row overflow-hidden select-none"
    >
      {/* Left/Main 3D Viewport Area */}
      <div className="flex-1 min-w-0 min-h-[260px] flex flex-col relative">
        {/* Top 3D Camera Controls Bar */}
        <div className="h-10 bg-[#1F2026] border-b border-[#2D2F38] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-xs font-semibold text-white mr-1">3D Space</span>
            {(['perspective', 'front', 'top', 'side'] as CameraPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                className={`h-6 px-2 rounded text-[11px] capitalize transition-colors ${
                  preset === p
                    ? 'bg-[#3B82F6] text-white font-medium'
                    : 'bg-[#2A2C34] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAllSceneLayers((v) => !v)}
              className={`h-6 px-2 rounded text-[10px] border transition-colors ${
                showAllSceneLayers
                  ? 'bg-[#3B82F6]/20 border-[#3B82F6] text-[#93C5FD]'
                  : 'bg-[#262830] border-[#3B3E4A] text-[#A1A1AA] hover:text-white'
              }`}
            >
              {showAllSceneLayers ? 'Showing All Layers' : `3D Added Only (${layersIn3D.length})`}
            </button>
            {onBackToCamera && (
              <button
                type="button"
                onClick={onBackToCamera}
                className="h-6 px-2 rounded bg-[#2A2C34] hover:bg-[#383B46] text-[10px] text-[#E4E4E7]"
              >
                Back to 2D Stage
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
              setOrbitZoom((z) => Math.max(0.4, Math.min(2.6, Number((z * (e.deltaY < 0 ? 1.08 : 0.92)).toFixed(2)))));
            }}
            className="w-full h-full block cursor-grab active:cursor-grabbing touch-none"
          />

          {/* Empty 3D Space Guidance Overlay (when user opens 3D Space before adding a selected drawing) */}
          {visible3DLayers.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
              <div className="pointer-events-auto max-w-sm rounded-xl bg-[#1E1F26]/95 border border-[#383B47] p-4 text-center space-y-2.5 shadow-2xl">
                <div className="text-sm font-semibold text-white">No Drawing Added to 3D Space Yet</div>
                <p className="text-xs text-[#A1A1AA]">
                  Draw on the 2D stage, select your drawing, and click <strong className="text-[#7DD3FC]">Add to 3D Space</strong> — only your selected drawing will appear here with X/Y/Z sliders and 3D VFX.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {onAddActiveTo3DSpace && (
                    <button
                      type="button"
                      data-testid="empty-add-active-3d-btn"
                      onClick={onAddActiveTo3DSpace}
                      className="h-8 px-3 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-medium"
                    >
                      Add Selected Drawing to 3D
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAllSceneLayers(true)}
                    className="h-8 px-3 rounded bg-[#2E303A] hover:bg-[#3C3F4D] text-[#E4E4E7] text-xs"
                  >
                    Show All Layers
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Subtle Bottom-Left Orbit Help */}
          <div className="pointer-events-none absolute bottom-2 left-2 px-2.5 py-1 rounded bg-black/50 border border-white/10 text-[10px] font-mono text-[#A1A1AA]">
            Drag canvas to orbit 3D · Scroll to zoom · Frame {currentFrame}
          </div>
        </div>
      </div>

      {/* Right / Bottom 3D Transform (X/Y/Z) & 3D Effects / VFX Control Panel */}
      <aside
        aria-label="3D Transform and VFX Controls"
        className="w-full lg:w-[300px] max-h-[45vh] lg:max-h-none bg-[#212228] border-t lg:border-t-0 lg:border-l border-[#141519] flex flex-col shrink-0 overflow-hidden"
      >
        {/* 3D Object Selector Strip */}
        <div className="p-2.5 border-b border-[#2D2F38] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              3D Drawing Object
            </span>
            {selected3DLayer && (
              <button
                type="button"
                data-testid="3d-record-keyframe-btn"
                onClick={() => onRecord3DKeyframe(selected3DLayer.id)}
                className="h-6 px-2 rounded bg-[#D97706] hover:bg-[#F59E0B] text-black text-[10px] font-semibold"
              >
                Record 3D KF
              </button>
            )}
          </div>
          {visible3DLayers.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Select 3D Drawing"
                data-testid="3d-layer-select"
                value={selected3DLayer?.id || ''}
                onChange={(e) => onSelectLayer(e.target.value)}
                className="flex-1 min-w-0 h-7 px-2 rounded bg-[#15161B] border border-[#383B47] text-xs text-white outline-none"
              >
                {visible3DLayers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              {selected3DLayer?.in3DSpace && onRemoveFrom3DSpace && (
                <button
                  type="button"
                  onClick={() => onRemoveFrom3DSpace(selected3DLayer.id)}
                  title="Remove from 3D Space list"
                  className="h-7 px-2 rounded bg-[#2B2D36] hover:bg-[#DC2626]/30 text-[10px] text-[#FCA5A5] shrink-0"
                >
                  Remove
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-[#71717A]">No active 3D drawing selected</div>
          )}
        </div>

        {/* Sub-Tabs: 3D Sliders (X/Y/Z) vs 3D Effects & VFX */}
        <div className="grid grid-cols-2 bg-[#1A1B20] border-b border-[#2D2F38] shrink-0">
          <button
            type="button"
            data-testid="3d-tab-transform"
            onClick={() => setPanelTab('transform')}
            className={`h-8 text-[11px] font-medium border-b-2 transition-colors ${
              panelTab === 'transform'
                ? 'border-[#3B82F6] text-white bg-[#23242C]'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            3D Move / Rot / Scale
          </button>
          <button
            type="button"
            data-testid="3d-tab-vfx"
            onClick={() => setPanelTab('vfx')}
            className={`h-8 text-[11px] font-medium border-b-2 transition-colors ${
              panelTab === 'vfx'
                ? 'border-[#38BDF8] text-white bg-[#23242C]'
                : 'border-transparent text-[#9CA3AF] hover:text-white'
            }`}
          >
            3D Effects & VFX
          </button>
        </div>

        {/* Scrollable Sliders Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {!selected3DLayer || !activeT ? (
            <div className="text-center text-[11px] text-[#71717A] py-6">
              Add a selected drawing to 3D Space to adjust X, Y, Z sliders and 3D VFX.
            </div>
          ) : panelTab === 'transform' ? (
            <>
              {/* MOVE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#93C5FD]">
                    Move (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, { x: 0, y: 0, z: 0 })
                    }
                    className="text-[10px] text-[#9CA3AF] hover:text-white"
                  >
                    Reset Pos
                  </button>
                </div>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#F87171]">Move X</span>
                    <span className="font-mono text-[#E4E4E7]">{Math.round(activeT.x)} px</span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-move-x"
                    aria-label="3D Move X"
                    min={-600}
                    max={600}
                    step={1}
                    value={Math.round(activeT.x)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, { x: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#4ADE80]">Move Y</span>
                    <span className="font-mono text-[#E4E4E7]">{Math.round(activeT.y)} px</span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-move-y"
                    aria-label="3D Move Y"
                    min={-400}
                    max={400}
                    step={1}
                    value={Math.round(activeT.y)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, { y: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#38BDF8]">Move Z (Depth)</span>
                    <span className="font-mono text-[#E4E4E7]">{Math.round(activeT.z || 0)}</span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-move-z"
                    aria-label="3D Move Z"
                    min={-500}
                    max={700}
                    step={2}
                    value={Math.round(activeT.z || 0)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, { z: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>

              {/* ROTATE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#FCD34D]">
                    Rotate (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        rotateX: 0,
                        rotateY: 0,
                        rotation: 0,
                      })
                    }
                    className="text-[10px] text-[#9CA3AF] hover:text-white"
                  >
                    Reset Rot
                  </button>
                </div>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#F87171]">Rotate X (Pitch)</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Math.round(activeT.rotateX || 0)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-rot-x"
                    aria-label="3D Rotate X"
                    min={-180}
                    max={180}
                    step={1}
                    value={Math.round(activeT.rotateX || 0)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        rotateX: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#4ADE80]">Rotate Y (Yaw)</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Math.round(activeT.rotateY || 0)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-rot-y"
                    aria-label="3D Rotate Y"
                    min={-180}
                    max={180}
                    step={1}
                    value={Math.round(activeT.rotateY || 0)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        rotateY: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#38BDF8]">Rotate Z (Roll)</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Math.round(activeT.rotation || 0)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-rot-z"
                    aria-label="3D Rotate Z"
                    min={-180}
                    max={180}
                    step={1}
                    value={Math.round(activeT.rotation || 0)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        rotation: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>

              {/* SCALE X / Y / Z */}
              <div className="p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#86EFAC]">
                    Scale (X / Y / Z)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleX: 1,
                        scaleY: 1,
                        scaleZ: 1,
                      })
                    }
                    className="text-[10px] text-[#9CA3AF] hover:text-white"
                  >
                    Reset Scale
                  </button>
                </div>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#F87171]">Scale X</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Number(activeT.scaleX).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-scale-x"
                    aria-label="3D Scale X"
                    min={10}
                    max={300}
                    step={1}
                    value={Math.round(activeT.scaleX * 100)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleX: Number(e.target.value) / 100,
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#4ADE80]">Scale Y</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Number(activeT.scaleY).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-scale-y"
                    aria-label="3D Scale Y"
                    min={10}
                    max={300}
                    step={1}
                    value={Math.round(activeT.scaleY * 100)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleY: Number(e.target.value) / 100,
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-[#38BDF8]">Scale Z (3D Depth)</span>
                    <span className="font-mono text-[#E4E4E7]">
                      {Number(activeT.scaleZ ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-scale-z"
                    aria-label="3D Scale Z"
                    min={10}
                    max={300}
                    step={1}
                    value={Math.round((activeT.scaleZ ?? 1) * 100)}
                    onChange={(e) =>
                      onUpdateLayer3DTransform(selected3DLayer.id, {
                        scaleZ: Number(e.target.value) / 100,
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            </>
          ) : (
            /* === 3D EFFECTS & VFX TAB === */
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C]">
                <span className="text-xs font-medium text-white">Enable 3D Effects & VFX</span>
                <input
                  type="checkbox"
                  data-testid="3d-vfx-enable-toggle"
                  checked={activeVfx.enabled}
                  onChange={(e) =>
                    onUpdateLayer3DVfx(selected3DLayer.id, { enabled: e.target.checked })
                  }
                  className="accent-[#3B82F6] w-4 h-4 cursor-pointer"
                />
              </div>

              {/* VFX Particle Presets */}
              <div className="p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C] space-y-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  3D VFX Particle Preset
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {VFX_PRESETS.map((p) => {
                    const isCur = activeVfx.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`3d-vfx-preset-${p.id}`}
                        onClick={() =>
                          onUpdateLayer3DVfx(selected3DLayer.id, {
                            enabled: true,
                            preset: p.id,
                          })
                        }
                        className={`h-7 rounded text-[11px] border transition-colors ${
                          isCur
                            ? 'bg-[#2563EB] border-[#60A5FA] text-white font-semibold'
                            : 'bg-[#262832] border-[#383B47] text-[#D4D4D8] hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {activeVfx.preset !== 'none' && (
                  <label className="block space-y-0.5 pt-1">
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Particle Density</span>
                      <span className="font-mono text-[#E4E4E7]">{activeVfx.particleCount}</span>
                    </div>
                    <input
                      type="range"
                      aria-label="3D Particle Density"
                      min={0}
                      max={120}
                      value={activeVfx.particleCount}
                      onChange={(e) =>
                        onUpdateLayer3DVfx(selected3DLayer.id, {
                          enabled: true,
                          particleCount: Number(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                )}
              </div>

              {/* 3D Extrude, Glow, Lighting, Shadow, Fog, Chromatic */}
              <div className="p-2.5 rounded-lg bg-[#1A1B21] border border-[#2F313C] space-y-2.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  3D Depth & Lighting FX
                </span>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>3D Extrude Thickness</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.extrudeDepth}</span>
                  </div>
                  <input
                    type="range"
                    data-testid="3d-vfx-extrude"
                    aria-label="3D Extrude Depth"
                    min={0}
                    max={40}
                    value={activeVfx.extrudeDepth}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        extrudeDepth: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <label className="flex-1 space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Rim Glow / Bloom</span>
                      <span className="font-mono text-[#E4E4E7]">{activeVfx.glowIntensity}</span>
                    </div>
                    <input
                      type="range"
                      data-testid="3d-vfx-glow"
                      aria-label="3D Rim Glow"
                      min={0}
                      max={100}
                      value={activeVfx.glowIntensity}
                      onChange={(e) =>
                        onUpdateLayer3DVfx(selected3DLayer.id, {
                          enabled: true,
                          glowIntensity: Number(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <input
                    type="color"
                    aria-label="3D Glow Color"
                    value={activeVfx.glowColor}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        glowColor: e.target.value,
                      })
                    }
                    className="w-7 h-7 rounded bg-transparent border border-[#3F3F46] cursor-pointer shrink-0"
                  />
                </div>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>Volumetric Light Intensity</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.lightIntensity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="3D Light Intensity"
                    min={0}
                    max={100}
                    value={activeVfx.lightIntensity}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        lightIntensity: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>Light Angle</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.lightAngle}°</span>
                  </div>
                  <input
                    type="range"
                    aria-label="3D Light Angle"
                    min={-180}
                    max={180}
                    value={activeVfx.lightAngle}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        lightAngle: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>3D Ground Shadow</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.shadowDepth}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="3D Ground Shadow"
                    min={0}
                    max={60}
                    value={activeVfx.shadowDepth}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        shadowDepth: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>Atmospheric Depth Fog</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.fogDensity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="3D Fog Density"
                    min={0}
                    max={100}
                    value={activeVfx.fogDensity}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        fogDensity: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                    <span>Chromatic Split</span>
                    <span className="font-mono text-[#E4E4E7]">{activeVfx.chromaticAberration}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="3D Chromatic Aberration"
                    min={0}
                    max={20}
                    value={activeVfx.chromaticAberration}
                    onChange={(e) =>
                      onUpdateLayer3DVfx(selected3DLayer.id, {
                        enabled: true,
                        chromaticAberration: Number(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
