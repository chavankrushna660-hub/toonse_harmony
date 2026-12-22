import React from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import { MWPAxis, MWPProperty } from '../engine/animstudio/meshPuppetWrapEngine';
import { StudioSlider } from './StudioControls';

interface MWPTransformHudProps {
  property: MWPProperty;
  onPropertyChange: (prop: MWPProperty) => void;
  incrementValue: number;
  onIncrementChange: (val: number) => void;
  decrementValue: number;
  onDecrementChange: (val: number) => void;
  axis: MWPAxis;
  onAxisChange: (ax: MWPAxis) => void;
  pointCount: number;
  influenceRadius: number;
  onInfluenceRadiusChange: (r: number) => void;
  isDeleteMode: boolean;
  onToggleDeleteMode: () => void;
  onApplyAndCommit: () => void;
  onClearAllPoints: () => void;
  onReset: () => void;
  onClose: () => void;
}

const PROPS_LIST: MWPProperty[] = ['scale', 'rotate', 'move', 'width', 'height', 'skew'];

export const MWPTransformHud: React.FC<MWPTransformHudProps> = ({
  property,
  onPropertyChange,
  incrementValue,
  onIncrementChange,
  decrementValue,
  onDecrementChange,
  axis,
  onAxisChange,
  pointCount,
  influenceRadius,
  onInfluenceRadiusChange,
  isDeleteMode,
  onToggleDeleteMode,
  onApplyAndCommit,
  onClearAllPoints,
  onReset,
  onClose,
}) => {
  return (
    <div
      data-testid="mwp-transform-hud"
      className="absolute top-12 left-3 z-30 w-[264px] bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-xl shadow-2xl p-3 text-xs text-[var(--text-primary)] space-y-2.5 select-none"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <span className="font-semibold text-[var(--text-primary)]">
          Mesh Warp HUD ({pointCount} {pointCount === 1 ? 'pt' : 'pts'})
        </span>
        <button
          type="button"
          aria-label="Close Mesh Warp HUD"
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1">
        {PROPS_LIST.map((p) => (
          <button
            key={p}
            type="button"
            data-testid={`mwp-prop-${p}`}
            onClick={() => onPropertyChange(p)}
            className={`h-7 px-2 rounded capitalize font-medium text-[11px] border transition-colors ${
              property === p
                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-1">
        {(['all', 'x', 'y'] as const).map((ax) => (
          <button
            key={ax}
            type="button"
            data-testid={`mwp-axis-${ax}`}
            onClick={() => onAxisChange(ax)}
            className={`h-6 rounded uppercase font-semibold text-[10px] border transition-colors ${
              axis === ax
                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {ax}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <StudioSlider
          testId="mwp-inc-slider"
          label="Positive (+)"
          ariaLabel="Mesh Warp Positive Value"
          min={0}
          max={100}
          step={1}
          value={incrementValue}
          formatValue={(v) => `+${Math.round(v)}`}
          onChange={onIncrementChange}
        />
        <StudioSlider
          testId="mwp-dec-slider"
          label="Negative (-)"
          ariaLabel="Mesh Warp Negative Value"
          min={0}
          max={100}
          step={1}
          value={decrementValue}
          formatValue={(v) => `-${Math.round(v)}`}
          onChange={onDecrementChange}
        />
        <StudioSlider
          testId="mwp-radius-slider"
          label="Influence Radius"
          ariaLabel="Mesh Warp Influence Radius"
          min={30}
          max={360}
          step={5}
          value={influenceRadius}
          formatValue={(v) => `${Math.round(v)}px`}
          onChange={onInfluenceRadiusChange}
        />
      </div>

      <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
        <button
          type="button"
          data-testid="mwp-apply-btn"
          onClick={onApplyAndCommit}
          className="flex-1 h-7 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold text-[11px]"
        >
          Bake Warp
        </button>
        <button
          type="button"
          onClick={onToggleDeleteMode}
          className={`h-7 px-2 rounded text-[10px] font-medium border ${
            isDeleteMode
              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
          }`}
        >
          {isDeleteMode ? 'Del On' : 'Del Pt'}
        </button>
        <button
          type="button"
          onClick={onReset}
          aria-label="Reset Mesh Warp"
          title="Reset sliders"
          className="h-7 w-7 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClearAllPoints}
          aria-label="Clear Mesh Warp Points"
          title="Clear all points"
          className="h-7 w-7 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
