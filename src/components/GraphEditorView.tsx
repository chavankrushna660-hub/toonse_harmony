import React, { useMemo, useState } from 'react';
import { Activity, Diamond } from 'lucide-react';
import { evaluateLayerStateAtFrame } from '../engine/math';
import { AnimationScene, EasingCurve, StudioLayer, Transform2D } from '../engine/types';
import { StudioSelect, StudioSlider } from './StudioControls';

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

const CHANNELS: Array<{
  key: ChannelKey;
  label: string;
  stroke: string;
  dash?: string;
  unit: string;
}> = [
  { key: 'x', label: 'Pos X', stroke: 'var(--text-primary)', unit: 'px' },
  { key: 'y', label: 'Pos Y', stroke: 'var(--text-secondary)', dash: '6 3', unit: 'px' },
  { key: 'z', label: 'Pos Z', stroke: 'var(--text-muted)', dash: '2 2', unit: 'px' },
  { key: 'rotation', label: 'Rot', stroke: 'var(--text-primary)', dash: '10 3 2 3', unit: '°' },
  { key: 'scaleX', label: 'Scale X', stroke: 'var(--text-secondary)', unit: 'x' },
  { key: 'scaleY', label: 'Scale Y', stroke: 'var(--text-muted)', dash: '8 4', unit: 'x' },
  { key: 'opacity', label: 'Opacity', stroke: 'var(--text-muted)', unit: '' },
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

  const layerOptions = scene.layers
    .filter((l) => l.type !== 'audio')
    .map((l) => ({ value: l.id, label: l.name }));

  const isLocked = Boolean(activeLayer?.locked);

  return (
    <div
      data-testid="toonse-graph-editor"
      className="flex-1 min-w-0 min-h-0 bg-[var(--bg-app)] flex flex-col overflow-hidden select-none"
    >
      {/* Top Bar */}
      <div className="px-3 py-2 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[var(--text-primary)]" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">Function &amp; Motion Graph Editor</span>
          <div className="w-40">
            <StudioSelect
              ariaLabel="Graph Editor Layer"
              compact
              value={activeLayer?.id ?? ''}
              onChange={onSelectLayer}
              options={layerOptions}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {EASING_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={isLocked}
              onClick={() => onUpdateLayerEasing(p.curve)}
              className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] hover:text-[var(--accent-fg)] transition-colors disabled:opacity-45"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Channel Filter Buttons */}
      <div className="px-3 py-1.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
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
                  ? 'bg-[var(--bg-elevated)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-panel)] border-[var(--border-subtle)] text-[var(--text-muted)]'
              }`}
            >
              <svg width="14" height="6" aria-hidden="true" className="shrink-0">
                <line
                  x1="0"
                  y1="3"
                  x2="14"
                  y2="3"
                  stroke={ch.stroke}
                  strokeWidth="2"
                  strokeDasharray={ch.dash}
                />
              </svg>
              <span>{ch.label}</span>
              {curEval && active && (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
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
          className="w-full h-full max-w-[980px] max-h-[420px] bg-[var(--bg-surface)] rounded-lg border border-[var(--border-strong)]"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = ((e.clientX - rect.left) / rect.width) * W;
            const ratio = Math.max(0, Math.min(1, (sx - padL) / plotW));
            const frame = Math.max(1, Math.min(scene.totalFrames, Math.round(1 + ratio * (scene.totalFrames - 1))));
            onSetFrame(frame);
          }}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + t * plotH;
            const v = maxVal - t * (maxVal - minVal);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--border-subtle)" strokeWidth="1" />
                <text x={padL - 6} y={y + 4} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontFamily="monospace">
                  {Math.round(v)}
                </text>
              </g>
            );
          })}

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
                  stroke={major ? 'var(--border-strong)' : 'var(--border-subtle)'}
                  strokeWidth="1"
                  opacity={major ? 0.8 : 0.4}
                />
                {major && (
                  <text x={x} y={H - 10} textAnchor="middle" fill="var(--text-muted)" fontSize="10" fontFamily="monospace">
                    F{f}
                  </text>
                )}
              </g>
            );
          })}

          {minVal < 0 && maxVal > 0 && (
            <line
              x1={padL}
              y1={valToY(0)}
              x2={W - padR}
              y2={valToY(0)}
              stroke="var(--text-muted)"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
          )}

          {enabledChannels.map((chKey) => {
            const meta = CHANNELS.find((c) => c.key === chKey)!;
            const pts = samples.map((s) => `${frameToX(s.frame).toFixed(1)},${valToY(s.transform[chKey] ?? 0).toFixed(1)}`).join(' ');
            return (
              <g key={chKey}>
                <polyline
                  fill="none"
                  stroke={meta.stroke}
                  strokeWidth="2"
                  strokeDasharray={meta.dash}
                  points={pts}
                />
                {activeLayer?.keyframes.map((kf) => {
                  const kx = frameToX(kf.frame);
                  const ky = valToY(kf.transform[chKey] ?? 0);
                  return (
                    <circle
                      key={`${chKey}_${kf.frame}`}
                      cx={kx}
                      cy={ky}
                      r={kf.frame === currentFrame ? 5.5 : 3.8}
                      fill={kf.frame === currentFrame ? 'var(--bg-surface)' : meta.stroke}
                      stroke="var(--text-primary)"
                      strokeWidth="1.5"
                    />
                  );
                })}
              </g>
            );
          })}

          <line
            x1={frameToX(currentFrame)}
            y1={padT}
            x2={frameToX(currentFrame)}
            y2={H - padB}
            stroke="var(--text-primary)"
            strokeWidth="1.6"
          />
        </svg>
      </div>

      {/* Bottom Live Channel Sliders for Current Frame */}
      {curEval && (
        <div className="px-3 py-2 bg-[var(--bg-panel)] border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-4 text-[11px]">
          <div className="flex items-center gap-1.5 text-[var(--text-primary)] font-mono">
            <Diamond className="w-3.5 h-3.5" />
            <span>Frame {currentFrame}</span>
          </div>
          <div className="w-32">
            <StudioSlider
              label="X"
              value={Math.round(curEval.x)}
              min={-500}
              max={500}
              disabled={isLocked}
              onChange={(v) => onUpdateLayerTransform({ x: v })}
            />
          </div>
          <div className="w-32">
            <StudioSlider
              label="Y"
              value={Math.round(curEval.y)}
              min={-400}
              max={400}
              disabled={isLocked}
              onChange={(v) => onUpdateLayerTransform({ y: v })}
            />
          </div>
          <div className="w-32">
            <StudioSlider
              label="Rot"
              value={Math.round(curEval.rotation)}
              min={-180}
              max={180}
              disabled={isLocked}
              formatValue={(v) => `${v}°`}
              onChange={(v) => onUpdateLayerTransform({ rotation: v })}
            />
          </div>
          <div className="w-32">
            <StudioSlider
              label="Opacity"
              value={Math.round(curEval.opacity * 100)}
              min={0}
              max={100}
              disabled={isLocked}
              formatValue={(v) => `${v}%`}
              onChange={(v) => onUpdateLayerTransform({ opacity: v / 100 })}
            />
          </div>
        </div>
      )}
    </div>
  );
};
