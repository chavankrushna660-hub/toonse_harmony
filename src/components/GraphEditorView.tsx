import React, { useMemo, useState } from 'react';
import { Activity, Diamond } from 'lucide-react';
import { evaluateLayerStateAtFrame } from '../engine/math';
import { AnimationScene, EasingCurve, StudioLayer, Transform2D } from '../engine/types';

interface GraphEditorViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  onSetFrame: (frame: number) => void;
  onSelectLayer: (layerId: string) => void;
  onUpdateLayerEasing: (easing: EasingCurve) => void;
  onUpdateLayerTransform: (patch: Partial<Transform2D>) => void;
}

type ChannelKey = 'x' | 'y' | 'z' | 'rotation' | 'scaleX' | 'scaleY' | 'opacity';

const CHANNELS: Array<{ key: ChannelKey; label: string; color: string; unit: string }> = [
  { key: 'x', label: 'Pos X', color: '#EF4444', unit: 'px' },
  { key: 'y', label: 'Pos Y', color: '#22C55E', unit: 'px' },
  { key: 'z', label: 'Pos Z', color: '#06B6D4', unit: 'px' },
  { key: 'rotation', label: 'Rot', color: '#F59E0B', unit: '°' },
  { key: 'scaleX', label: 'Scale X', color: '#A855F7', unit: 'x' },
  { key: 'scaleY', label: 'Scale Y', color: '#EC4899', unit: 'x' },
  { key: 'opacity', label: 'Opacity', color: '#38BDF8', unit: '' },
];

const EASING_PRESETS: Array<{ label: string; curve: EasingCurve }> = [
  { label: 'Linear', curve: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 } },
  { label: 'Ease In', curve: { type: 'easeIn', x1: 0.42, y1: 0, x2: 1, y2: 1 } },
  { label: 'Ease Out', curve: { type: 'easeOut', x1: 0, y1: 0, x2: 0.58, y2: 1 } },
  { label: 'Ease In-Out', curve: { type: 'easeInOut', x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
  { label: 'Overshoot', curve: { type: 'custom', x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 } },
  { label: 'Hold / Step', curve: { type: 'step', x1: 0, y1: 0, x2: 1, y2: 1 } },
];

export const GraphEditorView: React.FC<GraphEditorViewProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  onSetFrame,
  onSelectLayer,
  onUpdateLayerEasing,
  onUpdateLayerTransform,
}) => {
  const [enabledChannels, setEnabledChannels] = useState<ChannelKey[]>(['x', 'y', 'rotation']);
  const activeLayer: StudioLayer | undefined =
    scene.layers.find((l) => l.id === activeLayerId) ?? scene.layers[0];

  const samples = useMemo(() => {
    if (!activeLayer) return [];
    const list: Array<{ frame: number; transform: Transform2D }> = [];
    for (let f = 1; f <= scene.totalFrames; f++) {
      list.push({ frame: f, transform: evaluateLayerStateAtFrame(activeLayer.keyframes, f).transform });
    }
    return list;
  }, [activeLayer, scene.totalFrames]);

  const { minVal, maxVal } = useMemo(() => {
    let mn = -50;
    let mx = 50;
    for (const s of samples) {
      for (const ch of enabledChannels) {
        const v = s.transform[ch] ?? 0;
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
    }
    const pad = Math.max(10, (mx - mn) * 0.15);
    return { minVal: mn - pad, maxVal: mx + pad };
  }, [samples, enabledChannels]);

  const W = 860;
  const H = 360;
  const padL = 48;
  const padR = 20;
  const padT = 20;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const frameToX = (f: number) =>
    padL + ((f - 1) / Math.max(1, scene.totalFrames - 1)) * plotW;
  const valToY = (v: number) =>
    padT + (1 - (v - minVal) / Math.max(1e-4, maxVal - minVal)) * plotH;

  const curEval = activeLayer
    ? evaluateLayerStateAtFrame(activeLayer.keyframes, currentFrame).transform
    : null;

  return (
    <div
      data-testid="toonse-graph-editor"
      className="flex-1 min-w-0 min-h-0 bg-[#1E1E22] flex flex-col overflow-hidden select-none"
    >
      {/* Top Bar */}
      <div className="px-3 py-2 bg-[#26262B] border-b border-[#161618] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#F59E0B]" />
          <span className="text-xs font-semibold text-white">Function & Motion Graph Editor</span>
          <select
            aria-label="Graph Editor Layer"
            value={activeLayer?.id ?? ''}
            onChange={(e) => onSelectLayer(e.target.value)}
            className="h-7 px-2 rounded bg-[#1B1B1E] border border-[#3F3F46] text-[11px] text-white"
          >
            {scene.layers
              .filter((l) => l.type !== 'audio')
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {EASING_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onUpdateLayerEasing(p.curve)}
              className="h-7 px-2 rounded bg-[#1B1B1E] hover:bg-[#3B82F6] border border-[#34343B] text-[11px] text-[#E4E4E7] hover:text-white transition-colors"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Channel Filter Pills */}
      <div className="px-3 py-1.5 bg-[#222227] border-b border-[#18181B] flex flex-wrap items-center gap-1.5">
        {CHANNELS.map((ch) => {
          const active = enabledChannels.includes(ch.key);
          return (
            <button
              key={ch.key}
              type="button"
              onClick={() =>
                setEnabledChannels((prev) =>
                  prev.includes(ch.key)
                    ? prev.length > 1
                      ? prev.filter((k) => k !== ch.key)
                      : prev
                    : [...prev, ch.key]
                )
              }
              className={`h-6 px-2 rounded text-[11px] font-medium flex items-center gap-1.5 border ${
                active
                  ? 'bg-[#2E2E36] border-[#52525B] text-white'
                  : 'bg-[#1B1B1F] border-[#2A2A30] text-[#71717A]'
              }`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ch.color }} />
              <span>{ch.label}</span>
              {curEval && active && (
                <span className="font-mono text-[10px] text-[#A1A1AA]">
                  {Math.round((curEval[ch.key] ?? 0) * 100) / 100}
                  {ch.unit}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Interactive Spline Graph SVG */}
      <div className="flex-1 min-h-0 p-3 flex items-center justify-center overflow-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-full max-w-[980px] max-h-[420px] bg-[#17171A] rounded-lg border border-[#32323A]"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = ((e.clientX - rect.left) / rect.width) * W;
            const ratio = Math.max(0, Math.min(1, (sx - padL) / plotW));
            const frame = Math.max(1, Math.min(scene.totalFrames, Math.round(1 + ratio * (scene.totalFrames - 1))));
            onSetFrame(frame);
          }}
        >
          {/* Horizontal Value Grid */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + t * plotH;
            const v = maxVal - t * (maxVal - minVal);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#27272E" strokeWidth="1" />
                <text x={padL - 6} y={y + 4} textAnchor="end" fill="#71717A" fontSize="10" fontFamily="monospace">
                  {Math.round(v)}
                </text>
              </g>
            );
          })}

          {/* Vertical Frame Grid */}
          {Array.from({ length: scene.totalFrames }, (_, i) => i + 1).map((f) => {
            const x = frameToX(f);
            const major = f === 1 || f % 5 === 0 || f === scene.totalFrames;
            return (
              <g key={f}>
                <line
                  x1={x}
                  y1={padT}
                  x2={x}
                  y2={H - padB}
                  stroke={major ? '#2D2D36' : '#202026'}
                  strokeWidth="1"
                />
                {major && (
                  <text x={x} y={H - 10} textAnchor="middle" fill="#A1A1AA" fontSize="10" fontFamily="monospace">
                    F{f}
                  </text>
                )}
              </g>
            );
          })}

          {/* Zero Baseline */}
          {minVal < 0 && maxVal > 0 && (
            <line
              x1={padL}
              y1={valToY(0)}
              x2={W - padR}
              y2={valToY(0)}
              stroke="#3F3F46"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
          )}

          {/* Curves per enabled channel */}
          {enabledChannels.map((chKey) => {
            const meta = CHANNELS.find((c) => c.key === chKey)!;
            const pts = samples.map((s) => `${frameToX(s.frame).toFixed(1)},${valToY(s.transform[chKey] ?? 0).toFixed(1)}`).join(' ');
            return (
              <g key={chKey}>
                <polyline fill="none" stroke={meta.color} strokeWidth="2.2" points={pts} />
                {activeLayer?.keyframes.map((kf) => {
                  const kx = frameToX(kf.frame);
                  const ky = valToY(kf.transform[chKey] ?? 0);
                  return (
                    <circle
                      key={`${chKey}_${kf.frame}`}
                      cx={kx}
                      cy={ky}
                      r={kf.frame === currentFrame ? 5.5 : 4}
                      fill={kf.frame === currentFrame ? '#FFFFFF' : meta.color}
                      stroke="#18181B"
                      strokeWidth="1.5"
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Playhead */}
          <line
            x1={frameToX(currentFrame)}
            y1={padT}
            x2={frameToX(currentFrame)}
            y2={H - padB}
            stroke="#EF4444"
            strokeWidth="1.6"
          />
        </svg>
      </div>

      {/* Bottom Live Channel Sliders for Current Frame */}
      {curEval && (
        <div className="px-3 py-2 bg-[#25252A] border-t border-[#161618] flex flex-wrap items-center gap-4 text-[11px]">
          <div className="flex items-center gap-1.5 text-[#F59E0B] font-mono">
            <Diamond className="w-3.5 h-3.5" />
            <span>Frame {currentFrame}</span>
          </div>
          <label className="flex items-center gap-2">
            <span className="text-[#EF4444]">X</span>
            <input
              type="range"
              min={-500}
              max={500}
              value={Math.round(curEval.x)}
              onChange={(e) => onUpdateLayerTransform({ x: Number(e.target.value) })}
              className="studio-slider w-20"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[#22C55E]">Y</span>
            <input
              type="range"
              min={-400}
              max={400}
              value={Math.round(curEval.y)}
              onChange={(e) => onUpdateLayerTransform({ y: Number(e.target.value) })}
              className="studio-slider w-20"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[#F59E0B]">Rot</span>
            <input
              type="range"
              min={-180}
              max={180}
              value={Math.round(curEval.rotation)}
              onChange={(e) => onUpdateLayerTransform({ rotation: Number(e.target.value) })}
              className="studio-slider w-20"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[#38BDF8]">Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(curEval.opacity * 100)}
              onChange={(e) => onUpdateLayerTransform({ opacity: Number(e.target.value) / 100 })}
              className="studio-slider w-20"
            />
          </label>
        </div>
      )}
    </div>
  );
};
