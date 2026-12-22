import React from 'react';
import {
  Combine,
  Crosshair,
  GitBranch,
  RotateCw,
  Scissors,
  Shapes,
} from 'lucide-react';
import { findClosestView360 } from '../engine/animstudio/math';
import { AnimShapeType } from '../engine/animstudio/strokePullEngine';
import {
  BooleanOpType,
  KnifeKeepSide,
  StudioLayer,
  ToolConfig,
  View360Slot,
} from '../engine/types';
import {
  StudioSlider,
  StudioToggle,
} from './StudioControls';

interface RebuiltToolPropertiesProps {
  activeLayer?: StudioLayer;
  toolConfig: ToolConfig;
  mwpPointCount?: number;
  onChangeToolConfig: (patch: Partial<ToolConfig>) => void;
  onClearMwpPoints?: () => void;
  onRegister360Angle?: (angle: number, label: string) => void;
  onSet360Angle?: (angle: number) => void;
  onCenterPivot?: () => void;
}

const ANIM_SHAPE_TYPES: Array<{ id: AnimShapeType; label: string }> = [
  { id: 'star', label: 'Star' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'polygon', label: 'Hexagon' },
  { id: 'circle', label: 'Circle' },
  { id: 'rect', label: 'Rect' },
  { id: 'line', label: 'Line' },
];

const DEFAULT_360_ANGLES = [
  { angle: 0, label: 'Front (0°)' },
  { angle: 45, label: '3/4 R (45°)' },
  { angle: 90, label: 'Side R (90°)' },
  { angle: 180, label: 'Back (180°)' },
  { angle: 270, label: 'Side L (270°)' },
  { angle: 315, label: '3/4 L (315°)' },
];

export const RebuiltToolProperties: React.FC<RebuiltToolPropertiesProps> = ({
  activeLayer,
  toolConfig,
  mwpPointCount = 0,
  onChangeToolConfig,
  onClearMwpPoints,
  onRegister360Angle,
  onSet360Angle,
  onCenterPivot,
}) => {
  const tool = toolConfig.activeTool;

  // === 1. VECTOR KNIFE SLICE PROPERTIES ===
  if (tool === 'knife') {
    const keepSide: KnifeKeepSide = toolConfig.knifeKeepSide ?? 'both';
    const separatePx = toolConfig.knifeSeparatePx ?? 12;

    return (
      <div
        data-testid="knife-tool-panel"
        className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
          <Scissors className="w-3.5 h-3.5 text-[var(--text-primary)]" />
          <span>Vector Knife Slice</span>
        </div>
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          Drag a cut line across any open stroke or filled shape to split it cleanly into separate editable pieces.
        </p>

        <div className="space-y-1">
          <span className="text-[10px] text-[var(--text-secondary)] font-medium">Keep Side</span>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'both', label: 'Both' },
                { id: 'left', label: 'Left' },
                { id: 'right', label: 'Right' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`knife-keep-${opt.id}`}
                onClick={() => onChangeToolConfig({ knifeKeepSide: opt.id })}
                className={`h-7 rounded text-[11px] font-medium border transition-colors ${
                  keepSide === opt.id
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                    : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <StudioSlider
          label="Slice Separation Gap"
          value={separatePx}
          min={0}
          max={60}
          step={1}
          formatValue={(v) => `${v}px`}
          onChange={(v) => onChangeToolConfig({ knifeSeparatePx: v })}
        />
      </div>
    );
  }

  // === 2. ANIMSTUDIO PIVOT TOOL ===
  if (tool === 'pivot') {
    return (
      <div
        data-testid="pivot-tool-panel"
        className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
          <Crosshair className="w-3.5 h-3.5 text-[var(--text-primary)]" />
          <span>Pivot Point Tool</span>
        </div>
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          Click anywhere on the canvas to reposition the active drawing&apos;s rotation &amp; scale pivot point.
        </p>
        {onCenterPivot && (
          <button
            type="button"
            data-testid="pivot-center-btn"
            onClick={onCenterPivot}
            className="w-full h-7 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-primary)]"
          >
            Center Pivot on Drawing Bounds
          </button>
        )}
      </div>
    );
  }

  // === 4. ANIMSTUDIO MESH WARP PUPPET WRAP (MWP) ===
  if (tool === 'mwpWarp') {
    return (
      <div
        data-testid="mwp-tool-panel"
        className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
            <GitBranch className="w-3.5 h-3.5 text-[var(--text-primary)]" />
            <span>Mesh Warp (MWP)</span>
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">{mwpPointCount} pts</span>
        </div>
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          Click on your drawing to place radial MWP control points, then use the floating Mesh Warp HUD to scale, rotate, move, stretch, or skew localized regions cleanly.
        </p>
        {onClearMwpPoints && mwpPointCount > 0 && (
          <button
            type="button"
            onClick={onClearMwpPoints}
            className="w-full h-7 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)]"
          >
            Clear All MWP Points
          </button>
        )}
      </div>
    );
  }

  // === 5. ANIMSTUDIO 360° TURNAROUND STUDIO ===
  if (tool === 'studio360') {
    const views: View360Slot[] = activeLayer?.views360 ?? [];
    const curAngle = activeLayer?.currentAngle360 ?? 0;
    const closest = findClosestView360(views, curAngle);

    return (
      <div
        data-testid="studio360-tool-panel"
        className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
            <RotateCw className="w-3.5 h-3.5 text-[var(--text-primary)]" />
            <span>360° Turnaround Studio</span>
          </span>
          <span className="text-[10px] font-mono text-[var(--text-secondary)]">{Math.round(curAngle)}°</span>
        </div>
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          Bind your current drawing cell to any turnaround angle slot, then scrub the 360° dial to switch views automatically.
        </p>

        <StudioSlider
          testId="studio360-angle-slider"
          label="360° Turnaround Angle"
          ariaLabel="360 Turnaround Angle"
          value={Math.round(curAngle)}
          min={0}
          max={359}
          step={1}
          formatValue={(v) => `${Math.round(v)}°`}
          onChange={(v) => onSet360Angle?.(v)}
        />

        {closest && (
          <div className="text-[10px] text-[var(--text-secondary)] font-mono">
            Active View: <span className="text-[var(--text-primary)] font-semibold">{closest.label}</span> (Cell {closest.drawingId})
          </div>
        )}

        <div className="grid grid-cols-2 gap-1">
          {DEFAULT_360_ANGLES.map((slot) => {
            const bound = views.find((v) => v.angle === slot.angle);
            return (
              <button
                key={slot.angle}
                type="button"
                data-testid={`studio360-bind-${slot.angle}`}
                onClick={() => onRegister360Angle?.(slot.angle, slot.label)}
                className={`h-7 px-2 rounded text-[10px] font-medium border text-left truncate transition-colors ${
                  bound
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                    : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {bound ? `✓ ${slot.label}` : `+ ${slot.label}`}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // === 6. ANIMSTUDIO SHAPES (STAR / TRIANGLE / HEXAGON / CIRCLE / RECT / LINE) ===
  if (tool === 'shapeStar') {
    const activeShape: AnimShapeType = toolConfig.animShapeType ?? 'star';
    return (
      <div
        data-testid="anim-shapes-panel"
        className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
          <Shapes className="w-3.5 h-3.5 text-[var(--text-primary)]" />
          <span>Vector Shape Builder</span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {ANIM_SHAPE_TYPES.map((s) => (
            <button
              key={s.id}
              type="button"
              data-testid={`anim-shape-${s.id}`}
              onClick={() => onChangeToolConfig({ animShapeType: s.id })}
              className={`h-7 rounded text-[11px] font-medium border transition-colors ${
                activeShape === s.id
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <StudioToggle
          label="Auto-Fill Closed Shape"
          checked={toolConfig.shapeFillEnabled}
          onChange={(c) => onChangeToolConfig({ shapeFillEnabled: c })}
        />
      </div>
    );
  }

  return null;
};

interface BooleanAndUtilitiesBarProps {
  activeLayer: StudioLayer | undefined;
  onRunBooleanOp?: (op: BooleanOpType) => void;
}

export const BooleanAndUtilitiesBar: React.FC<BooleanAndUtilitiesBarProps> = ({
  activeLayer,
  onRunBooleanOp,
}) => {
  if (!activeLayer || activeLayer.in3DSpace || activeLayer.type !== 'drawing' || !onRunBooleanOp) {
    return null;
  }

  return (
    <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
      <div className="space-y-1">
        <div className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-muted)]">
          <Combine className="w-3 h-3 text-[var(--text-secondary)]" />
          <span>Vector Booleans (2+ Strokes)</span>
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
              data-testid={`boolean-op-${b.id}`}
              onClick={() => onRunBooleanOp(b.id)}
              className="h-6 rounded bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[10px] font-medium text-[var(--text-primary)] transition-colors"
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
