import React, { useEffect, useRef, useState } from 'react';
import { Box, Layers, Move3D, RotateCcw } from 'lucide-react';
import { evaluateWorldTransform } from '../engine/math';
import { AnimationScene } from '../engine/types';

interface Stage3DViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayerZ: (layerId: string, z: number) => void;
  onUpdateLayer3DRotation: (layerId: string, rotateX: number, rotateY: number) => void;
}

type ViewAnglePreset = 'perspective' | 'top' | 'side';

/**
 * Authentic Toon Boom Harmony 3D Multiplane / Top / Side View!
 * Displays the Camera Frustum pyramid, all scene layers stacked along Z-depth in 3D space,
 * allows interactive 3D orbit dragging and direct Z-depth / Pitch / Yaw sliders per layer.
 */
export const Stage3DView: React.FC<Stage3DViewProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  onSelectLayer,
  onUpdateLayerZ,
  onUpdateLayer3DRotation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [preset, setPreset] = useState<ViewAnglePreset>('perspective');
  const [orbitYaw, setOrbitYaw] = useState(-34);
  const [orbitPitch, setOrbitPitch] = useState(22);
  const dragRef = useRef<{ startX: number; startY: number; yaw: number; pitch: number } | null>(
    null
  );

  const activeLayer = scene.layers.find((l) => l.id === activeLayerId);
  const activeEval = activeLayer
    ? evaluateWorldTransform(activeLayer, scene.layers, currentFrame)
    : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 700;
    const h = canvas.clientHeight || 450;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#1E1E22';
    ctx.fillRect(0, 0, w, h);

    const yawDeg = preset === 'top' ? 0 : preset === 'side' ? -90 : orbitYaw;
    const pitchDeg = preset === 'top' ? 86 : preset === 'side' ? 0 : orbitPitch;

    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    const scale = Math.min(w, h) / 1100;
    const project = (x: number, y: number, z: number) => {
      // Center around z = 120
      const rz = z - 120;
      const x1 = x * cy + rz * sy;
      const z1 = -x * sy + rz * cy;
      const y2 = y * cp - z1 * sp;
      const z2 = y * sp + z1 * cp;
      const f = 1400;
      const p = f / Math.max(200, f + z2);
      return {
        sx: w * 0.5 + x1 * scale * p,
        sy: h * 0.5 + y2 * scale * p,
        depth: z2,
      };
    };

    // Draw 3D Floor Grid (Y = +220)
    ctx.strokeStyle = 'rgba(113, 113, 122, 0.25)';
    ctx.lineWidth = 1;
    for (let gx = -500; gx <= 500; gx += 100) {
      const a = project(gx, 220, -400);
      const b = project(gx, 220, 600);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    for (let gz = -400; gz <= 600; gz += 100) {
      const a = project(-500, 220, gz);
      const b = project(500, 220, gz);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }

    // Draw Camera Frustum Cone from Camera Z = -520 to Z = +460
    const camLayer = scene.layers.find((l) => l.type === 'camera');
    const camT = camLayer
      ? evaluateWorldTransform(camLayer, scene.layers, currentFrame).localTransform
      : null;
    const camPos = project(camT?.x || 0, camT?.y || 0, (camT?.z || 0) - 520);
    const frustumCorners = [
      project(-340, -190, 460),
      project(340, -190, 460),
      project(340, 190, 460),
      project(-340, 190, 460),
    ];
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    for (const fc of frustumCorners) {
      ctx.beginPath();
      ctx.moveTo(camPos.sx, camPos.sy);
      ctx.lineTo(fc.sx, fc.sy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Camera Origin Marker
    ctx.fillStyle = '#06B6D4';
    ctx.beginPath();
    ctx.arc(camPos.sx, camPos.sy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('Camera', camPos.sx + 10, camPos.sy + 4);

    // Collect & Depth-Sort Drawing Layers as 3D Multiplane Cards
    const planes = scene.layers
      .filter((l) => l.type === 'drawing' && l.visible)
      .map((layer) => {
        const ev = evaluateWorldTransform(layer, scene.layers, currentFrame);
        const t = ev.localTransform;
        const hw = 260 * t.scaleX;
        const hh = 148 * t.scaleY;
        const rxRad = ((t.rotateX || 0) * Math.PI) / 180;
        const ryRad = ((t.rotateY || 0) * Math.PI) / 180;

        const transformCorner = (lx: number, ly: number) => {
          // Rotate local plane by rotateX and rotateY around center
          const y1 = ly * Math.cos(rxRad);
          const z1 = ly * Math.sin(rxRad);
          const x2 = lx * Math.cos(ryRad) + z1 * Math.sin(ryRad);
          const z2 = -lx * Math.sin(ryRad) + z1 * Math.cos(ryRad);
          return project(t.x * 0.45 + x2, t.y * 0.45 + y1, (t.z || 0) + z2);
        };

        const c0 = transformCorner(-hw, -hh);
        const c1 = transformCorner(hw, -hh);
        const c2 = transformCorner(hw, hh);
        const c3 = transformCorner(-hw, hh);
        const avgDepth = (c0.depth + c1.depth + c2.depth + c3.depth) * 0.25;
        return { layer, t, corners: [c0, c1, c2, c3], avgDepth };
      })
      .sort((a, b) => b.avgDepth - a.avgDepth);

    const placedLabels: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const pl of planes) {
      const isSel = pl.layer.id === activeLayerId;
      ctx.fillStyle = isSel ? 'rgba(59, 130, 246, 0.28)' : 'rgba(63, 63, 70, 0.34)';
      ctx.strokeStyle = isSel ? '#60A5FA' : pl.layer.colorTag || '#94A3B8';
      ctx.lineWidth = isSel ? 2.5 : 1.5;

      ctx.beginPath();
      pl.corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.sx, c.sy) : ctx.lineTo(c.sx, c.sy)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Label tag near top-left corner with collision avoidance
      const lbl = `${pl.layer.name} (Z: ${Math.round(pl.t.z || 0)})`;
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(lbl).width + 10;
      const th = 18;
      const anchorX = pl.corners[0].sx + 6;
      const anchorY = pl.corners[0].sy - 6;
      let lx = anchorX;
      let ly = anchorY;

      for (let attempt = 0; attempt < 8; attempt++) {
        const collides = placedLabels.some(
          (b) => lx < b.x + b.w && lx + tw > b.x && ly - th < b.y && ly > b.y - b.h
        );
        if (!collides) break;
        ly -= 20;
      }
      placedLabels.push({ x: lx, y: ly, w: tw, h: th });

      if (Math.abs(ly - anchorY) > 4) {
        ctx.strokeStyle = isSel ? 'rgba(96,165,250,0.75)' : 'rgba(161,161,170,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pl.corners[0].sx, pl.corners[0].sy);
        ctx.lineTo(lx + 4, ly - 2);
        ctx.stroke();
      }

      ctx.fillStyle = isSel ? 'rgba(30, 58, 138, 0.85)' : 'rgba(24, 24, 27, 0.78)';
      ctx.fillRect(lx - 4, ly - 13, tw, th - 2);
      ctx.fillStyle = isSel ? '#FFFFFF' : '#E4E4E7';
      ctx.fillText(lbl, lx + 1, ly - 1);
    }

    ctx.restore();
  }, [scene, currentFrame, activeLayerId, preset, orbitYaw, orbitPitch]);

  return (
    <div
      data-testid="toonse-stage3d-view"
      className="flex-1 min-w-0 min-h-0 bg-[#1E1E22] flex flex-col relative overflow-hidden select-none"
    >
      {/* Top 3D Viewport Bar */}
      <div className="px-3 py-2 bg-[#26262B] border-b border-[#161618] flex flex-wrap items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-2">
          <Box className="w-4 h-4 text-[#06B6D4]" />
          <span className="text-xs font-semibold text-white">Harmony 3D Multiplane Space</span>
          <span className="hidden sm:inline text-[11px] text-[#A1A1AA]">
            Drag viewport to orbit · Adjust layer Z-depth & 3D Pitch/Yaw below
          </span>
        </div>

        <div className="flex items-center gap-1 bg-[#1B1B1E] p-0.5 rounded border border-[#34343B]">
          {(
            [
              { id: 'perspective', label: 'Perspective' },
              { id: 'top', label: 'Top View' },
              { id: 'side', label: 'Side View' },
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setPreset(v.id)}
              className={`h-7 px-2.5 rounded text-[11px] font-medium transition-colors ${
                preset === v.id ? 'bg-[#3B82F6] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {v.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPreset('perspective');
              setOrbitYaw(-34);
              setOrbitPitch(22);
            }}
            aria-label="Reset 3D Orbit"
            className="w-7 h-7 rounded text-[#A1A1AA] hover:text-white flex items-center justify-center"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 3D Interactive Orbit Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          setPreset('perspective');
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            yaw: orbitYaw,
            pitch: orbitPitch,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          setOrbitYaw(dragRef.current.yaw + (e.clientX - dragRef.current.startX) * 0.45);
          setOrbitPitch(
            Math.max(-80, Math.min(85, dragRef.current.pitch + (e.clientY - dragRef.current.startY) * 0.35))
          );
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        className="flex-1 w-full min-h-0 cursor-grab active:cursor-grabbing block"
      />

      {/* Bottom Interactive 3D Layer Depth & Rotation Control Strip */}
      <div className="bg-[#25252A] border-t border-[#161618] px-3 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
          {scene.layers
            .filter((l) => l.type === 'drawing' || l.type === 'camera')
            .map((l) => {
              const ev = evaluateWorldTransform(l, scene.layers, currentFrame);
              const active = l.id === activeLayerId;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onSelectLayer(l.id)}
                  className={`h-7 px-2.5 rounded text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap border ${
                    active
                      ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                      : 'bg-[#1D1D21] border-[#34343B] text-[#D4D4D8]'
                  }`}
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>{l.name}</span>
                  <span className="font-mono text-[10px] opacity-80">
                    Z:{Math.round(ev.localTransform.z || 0)}
                  </span>
                </button>
              );
            })}
        </div>

        {activeLayer && activeEval && (
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <label className="flex items-center gap-2">
              <Move3D className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span className="text-[#D4D4D8]">Z-Depth</span>
              <input
                type="range"
                aria-label="3D Layer Z Depth"
                min={-350}
                max={550}
                value={Math.round(activeEval.localTransform.z || 0)}
                onChange={(e) => onUpdateLayerZ(activeLayer.id, Number(e.target.value))}
                className="studio-slider w-24"
              />
              <span className="font-mono tabular-nums w-10 text-right text-white">
                {Math.round(activeEval.localTransform.z || 0)}
              </span>
            </label>

            <label className="flex items-center gap-2">
              <span className="text-[#D4D4D8]">Rot X</span>
              <input
                type="range"
                aria-label="3D Rotate X"
                min={-75}
                max={75}
                value={Math.round(activeEval.localTransform.rotateX || 0)}
                onChange={(e) =>
                  onUpdateLayer3DRotation(
                    activeLayer.id,
                    Number(e.target.value),
                    activeEval.localTransform.rotateY || 0
                  )
                }
                className="studio-slider w-20"
              />
              <span className="font-mono tabular-nums w-8 text-right text-white">
                {Math.round(activeEval.localTransform.rotateX || 0)}°
              </span>
            </label>

            <label className="flex items-center gap-2">
              <span className="text-[#D4D4D8]">Rot Y</span>
              <input
                type="range"
                aria-label="3D Rotate Y"
                min={-75}
                max={75}
                value={Math.round(activeEval.localTransform.rotateY || 0)}
                onChange={(e) =>
                  onUpdateLayer3DRotation(
                    activeLayer.id,
                    activeEval.localTransform.rotateX || 0,
                    Number(e.target.value)
                  )
                }
                className="studio-slider w-20"
              />
              <span className="font-mono tabular-nums w-8 text-right text-white">
                {Math.round(activeEval.localTransform.rotateY || 0)}°
              </span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
};
