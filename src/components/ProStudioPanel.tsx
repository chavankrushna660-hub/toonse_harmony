import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Box,
  Check,
  Copy,
  Crop,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Link2,
  Lock,
  Mic,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  AdjustmentKind,
  AdjustmentLayerConfig,
  AnimationScene,
  LayerCompPreset,
  StudioLayer,
  ToolConfig,
  ToolId,
} from '../engine/types';
import { getExposedDrawingId } from '../engine/math';
import { StudioColorButton, StudioSlider, StudioToggle } from './StudioControls';
import { EditPencilIcon } from './ToolIcons';

export type ProStudioTab = 'tools' | 'layers' | 'symbols' | 'comps';

interface ProStudioPanelProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayer: StudioLayer | undefined;
  toolConfig: ToolConfig;
  hasActiveSelection: boolean;
  selectedStrokeCount: number;
  cropBox: { x: number; y: number; width: number; height: number } | null;
  hideHeader?: boolean;
  onClose?: () => void;
  onChangeToolConfig: (patch: Partial<ToolConfig>) => void;
  onSelectTool: (tool: ToolId) => void;
  onSelectLayer: (layerId: string) => void;
  onRenameLayer?: (layerId: string, name: string) => void;
  onToggleLayerLock?: (layerId: string) => void;
  onAddDrawingLayer: () => void;
  onImportPngLayer: (file: File) => void;
  onAddAdjustmentLayer: (kind: AdjustmentKind, fromSelection: boolean) => void;
  onUpdateAdjustmentConfig: (layerId: string, patch: Partial<AdjustmentLayerConfig>) => void;
  onDuplicateLayer: (layerId: string) => void;
  onDeleteLayer: (layerId: string) => void;
  onMoveLayerOrder: (layerId: string, direction: 'up' | 'down') => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleClippingMask: (layerId: string) => void;
  onToggleSmartObject: (layerId: string) => void;
  onAddEyeballClippingRig: () => void;
  onConvertSelectionToObject: () => void;
  onSeparateSelectionToLayer: (fillHole: boolean) => void;
  onApplySelectionAsLayerMask: () => void;
  onClearLayerMask: (layerId: string) => void;
  onInvertLayerMask: (layerId: string) => void;
  onClearSelection: () => void;
  onInitPerspectiveWarp: () => void;
  onResetPerspectiveWarp: () => void;
  onRemovePerspectiveWarp: () => void;
  onClearFreezeMask: () => void;
  onBakeSpringPhysics: (stiffness: number, damping: number) => void;
  onSetCropAspect: (ratio: '16:9' | '9:16' | '1:1' | '4:3' | 'full') => void;
  onApplyCrop: () => void;
  onSubstituteDrawing: (drawingId: string) => void;
  onDuplicateDrawing: () => void;
  onCreateBlankDrawing: () => void;
  onGenerateAutoLipSync: (dialogueText: string, useAudioLayerId?: string) => void;
  onApply25DParallaxTurn: (turnAmount: number) => void;
  onAssignTurnaroundAngle: (angleSlot: string) => void;
  onJumpTurnaroundAngle: (angleSlot: string) => void;
  onSaveLayerComp: (name: string) => void;
  onApplyLayerComp: (comp: LayerCompPreset) => void;
  onDeleteLayerComp: (compId: string) => void;
}

const TURN_SLOTS = [
  { id: 'front', label: 'Front' },
  { id: '3/4L', label: '3/4 Front' },
  { id: 'side', label: 'Side' },
  { id: '3/4B', label: '3/4 Back' },
  { id: 'back', label: 'Back' },
];

export const ProStudioPanel: React.FC<ProStudioPanelProps> = ({
  scene,
  currentFrame,
  activeLayer,
  toolConfig,
  hasActiveSelection,
  selectedStrokeCount,
  cropBox,
  hideHeader = false,
  onClose,
  onChangeToolConfig,
  onSelectTool,
  onSelectLayer,
  onRenameLayer,
  onToggleLayerLock,
  onAddDrawingLayer,
  onImportPngLayer,
  onAddAdjustmentLayer,
  onUpdateAdjustmentConfig,
  onDuplicateLayer,
  onDeleteLayer,
  onMoveLayerOrder,
  onToggleLayerVisible,
  onToggleClippingMask,
  onToggleSmartObject,
  onAddEyeballClippingRig,
  onConvertSelectionToObject,
  onSeparateSelectionToLayer,
  onApplySelectionAsLayerMask,
  onClearLayerMask,
  onInvertLayerMask,
  onClearSelection,
  onInitPerspectiveWarp,
  onResetPerspectiveWarp,
  onRemovePerspectiveWarp,
  onClearFreezeMask,
  onBakeSpringPhysics,
  onSetCropAspect,
  onApplyCrop,
  onSubstituteDrawing,
  onDuplicateDrawing,
  onCreateBlankDrawing,
  onGenerateAutoLipSync,
  onApply25DParallaxTurn,
  onAssignTurnaroundAngle,
  onJumpTurnaroundAngle,
  onSaveLayerComp,
  onApplyLayerComp,
  onDeleteLayerComp,
}) => {
  const [tab, setTab] = useState<ProStudioTab>('tools');
  const [dialogueText, setDialogueText] = useState('HELLO TOONSE');
  const [compName, setCompName] = useState('');
  const [parallaxVal, setParallaxVal] = useState(0);
  const [springStiff, setSpringStiff] = useState(24);
  const [springDamp, setSpringDamp] = useState(78);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const pngInputRef = useRef<HTMLInputElement | null>(null);

  const audioLayers = scene.layers.filter((l) => l.type === 'audio');
  const exposedId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
  const drawingIds = activeLayer ? Object.keys(activeLayer.drawings) : [];

  const commitRename = (layerId: string) => {
    const trimmed = draftName.trim();
    if (trimmed && onRenameLayer) {
      onRenameLayer(layerId, trimmed);
    }
    setEditingLayerId(null);
  };

  return (
    <aside
      data-testid="toonse-pro-studio-panel"
      aria-label="Photoshop & Animate Pro Studio"
      className="w-full md:w-[310px] h-full bg-[var(--bg-panel)] border-l border-[var(--border-subtle)] flex flex-col overflow-hidden select-none shrink-0"
    >
      {/* Header */}
      {!hideHeader && (
        <div className="h-9 px-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">Layers, Masks &amp; Symbols</span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Pro Studio Panel"
              className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 4 Clean Tabs */}
      <div
        role="tablist"
        aria-label="Pro Studio Tabs"
        className="grid grid-cols-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] shrink-0"
      >
        {(
          [
            { id: 'tools', label: 'PS Tools' },
            { id: 'layers', label: 'Layers+' },
            { id: 'symbols', label: 'Symbols' },
            { id: 'comps', label: 'Comps' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`h-8 text-[11px] font-medium border-b-2 transition-colors ${
              tab === t.id
                ? 'border-[var(--accent)] text-[var(--text-primary)] bg-[var(--bg-panel)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Hidden PNG file picker */}
      <input
        ref={pngInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportPngLayer(f);
          e.target.value = '';
        }}
      />

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
        {/* ==================== TAB 1: PS & ANIMATE PRO TOOLS ==================== */}
        {tab === 'tools' && (
          <>
            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-[var(--text-primary)]" />
                  <span>Convert &amp; Isolate Workflow</span>
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {hasActiveSelection ? 'Mask Ready' : `${selectedStrokeCount} sel`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onConvertSelectionToObject}
                  className="h-8 px-1.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10.5px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Box className="w-3.5 h-3.5 shrink-0" />
                  <span>Convert to Object</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSeparateSelectionToLayer(false)}
                  className="h-8 px-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[var(--text-primary)] hover:text-[var(--accent-fg)] text-[10.5px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0" />
                  <span>Separate (Ctrl+J)</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => onSeparateSelectionToLayer(true)}
                className="w-full h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11px]"
              >
                Separate + Content-Aware Fill Hole
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--accent)]">
                  Active Tool: {toolConfig.activeTool}
                </span>
              </div>

              {toolConfig.activeTool === 'magicWand' && (
                <div className="space-y-2">
                  <StudioSlider
                    label="Tolerance (0–5 exact pixel)"
                    ariaLabel="Magic Wand Tolerance"
                    min={0}
                    max={120}
                    value={toolConfig.wandTolerance ?? 12}
                    onChange={(v) => onChangeToolConfig({ wandTolerance: v })}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <StudioToggle
                      checked={toolConfig.wandContiguous !== false}
                      onChange={(c) => onChangeToolConfig({ wandContiguous: c })}
                      label="Contiguous (off = Color Range)"
                    />
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ wandTolerance: 4 })}
                      className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--accent)] shrink-0"
                    >
                      Exact (4)
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onAddAdjustmentLayer('hueSat', true)}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-medium"
                    >
                      + Hue/Sat for Sel
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddAdjustmentLayer('solidColor', true)}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-medium"
                    >
                      + Recolor Solid
                    </button>
                  </div>
                </div>
              )}

              {(toolConfig.activeTool === 'polyLasso' ||
                toolConfig.activeTool === 'objectSelect' ||
                toolConfig.activeTool === 'magicWand' ||
                toolConfig.activeTool === 'penBezier' ||
                hasActiveSelection) && (
                <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                    Select &amp; Mask Edge Refine
                  </div>
                  {toolConfig.activeTool === 'polyLasso' && (
                    <div className="grid grid-cols-2 gap-1">
                      {(['polygonal', 'freehand'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeToolConfig({ polyLassoMode: m })}
                          className={`h-7 rounded text-[11px] capitalize ${
                            (toolConfig.polyLassoMode ?? 'polygonal') === m
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {m} Lasso
                        </button>
                      ))}
                    </div>
                  )}
                  <StudioSlider
                    label="Feather Edge"
                    ariaLabel="Selection Feather Radius"
                    min={0}
                    max={20}
                    value={toolConfig.selectFeather ?? 0}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ selectFeather: v })}
                  />
                  <StudioSlider
                    label="Shift Edge (Expand/Contract)"
                    ariaLabel="Selection Shift Edge"
                    min={-8}
                    max={8}
                    value={toolConfig.selectShiftEdge ?? 0}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ selectShiftEdge: v })}
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onApplySelectionAsLayerMask}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[var(--text-primary)] hover:text-[var(--accent-fg)] text-[10px]"
                    >
                      Save as Layer Mask
                    </button>
                    <button
                      type="button"
                      onClick={onClearSelection}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[10px]"
                    >
                      Deselect (Ctrl+D)
                    </button>
                  </div>
                </div>
              )}

              {toolConfig.activeTool === 'freeTransform' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Drag the yellow crosshair onto any joint (elbow, neck, knee) and drag the top circle to rotate cleanly.
                  </p>
                  <StudioToggle
                    checked={toolConfig.freeTransformPivotVisible !== false}
                    onChange={(c) => onChangeToolConfig({ freeTransformPivotVisible: c })}
                    label="Show Reference Pivot Crosshair"
                  />
                </div>
              )}

              {toolConfig.activeTool === 'perspectiveWarp' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Drag any of the 4 magenta corners to apply real 3D projective homography perspective to vectors or PNG layers.
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={onInitPerspectiveWarp}
                      className="h-7 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-medium"
                    >
                      Init Quad
                    </button>
                    <button
                      type="button"
                      onClick={onResetPerspectiveWarp}
                      className="h-7 rounded bg-[var(--bg-elevated)] text-[var(--text-primary)] text-[10px]"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={onRemovePerspectiveWarp}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[10px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {toolConfig.activeTool === 'ikBone' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    Drag any blue IK tip ring on a rigged bone chain to bend the entire limb via FABRIK IK.
                  </p>
                  <div className="pt-1 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="text-[11px] font-medium text-[var(--text-primary)]">Follow-Through Spring Baker</div>
                    <StudioSlider
                      label="Stiffness"
                      min={10}
                      max={55}
                      value={springStiff}
                      formatValue={(v) => `${v}%`}
                      onChange={setSpringStiff}
                    />
                    <StudioSlider
                      label="Damping"
                      min={30}
                      max={95}
                      value={springDamp}
                      formatValue={(v) => `${v}%`}
                      onChange={setSpringDamp}
                    />
                    <button
                      type="button"
                      onClick={() => onBakeSpringPhysics(springStiff / 100, springDamp / 100)}
                      className="w-full h-7 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium"
                    >
                      Bake Secondary Spring Motion
                    </button>
                  </div>
                </div>
              )}

              {toolConfig.activeTool === 'spotHeal' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'remove', label: 'Remove' },
                        { id: 'spotHeal', label: 'Spot Heal' },
                        { id: 'patch', label: 'Patch' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeToolConfig({ healMode: m.id })}
                        className={`h-7 rounded text-[10px] font-medium ${
                          (toolConfig.healMode ?? 'remove') === m.id
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <StudioSlider
                    label="Brush Size"
                    min={8}
                    max={110}
                    value={toolConfig.healSize ?? 28}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ healSize: v })}
                  />
                </div>
              )}

              {toolConfig.activeTool === 'smudge' && (
                <div className="space-y-2">
                  <StudioSlider
                    label="Smudge Radius"
                    min={6}
                    max={90}
                    value={toolConfig.smudgeSize ?? 26}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ smudgeSize: v })}
                  />
                  <StudioSlider
                    label="Strength"
                    min={10}
                    max={95}
                    value={Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onChangeToolConfig({ smudgeStrength: v / 100 })}
                  />
                </div>
              )}

              {toolConfig.activeTool === 'cloneStamp' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Alt+Click (or tap canvas when no source is set) to place the green sample crosshair, then paint to clone pixels.
                  </p>
                  <StudioSlider
                    label="Stamp Size"
                    min={6}
                    max={90}
                    value={toolConfig.cloneSize ?? 26}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ cloneSize: v })}
                  />
                  <button
                    type="button"
                    onClick={() => onChangeToolConfig({ cloneSource: null })}
                    className="w-full h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11px] font-medium"
                  >
                    Re-Pick Sample Point (Next Tap)
                  </button>
                </div>
              )}

              {toolConfig.activeTool === 'mixerBrush' && (
                <div className="space-y-2">
                  <StudioSlider
                    label="Brush Size"
                    min={6}
                    max={90}
                    value={toolConfig.mixerSize ?? 26}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ mixerSize: v })}
                  />
                  <StudioSlider
                    label="Wetness (Canvas Pickup)"
                    min={0}
                    max={100}
                    value={Math.round((toolConfig.mixerWetness ?? 0.65) * 100)}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onChangeToolConfig({ mixerWetness: v / 100 })}
                  />
                  <StudioSlider
                    label="Pigment Mix"
                    min={0}
                    max={100}
                    value={Math.round((toolConfig.mixerMix ?? 0.5) * 100)}
                    formatValue={(v) => `${v}%`}
                    onChange={(v) => onChangeToolConfig({ mixerMix: v / 100 })}
                  />
                </div>
              )}

              {toolConfig.activeTool === 'gradientTool' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1">
                    {(['linear', 'radial'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => onChangeToolConfig({ gradientType: g })}
                        className={`h-7 rounded text-[11px] capitalize ${
                          (toolConfig.gradientType ?? 'linear') === g
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {g} Gradient
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">End Gradient Color</span>
                    <StudioColorButton
                      value={toolConfig.gradientEndColor ?? '#38BDF8'}
                      onChange={(hex) => onChangeToolConfig({ gradientEndColor: hex })}
                      ariaLabel="End Gradient Color"
                      align="right"
                    />
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Drag across the stage from start to end to fill with a smooth gradient.
                  </p>
                </div>
              )}

              {toolConfig.activeTool === 'freezeMask' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Paint red Freeze Mask over nose/chin/eyes to lock them before using Liquify on lips or jaw.
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ freezeEraseMode: false })}
                      className={`h-7 rounded text-[11px] ${
                        !toolConfig.freezeEraseMode
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Freeze Paint
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ freezeEraseMode: true })}
                      className={`h-7 rounded text-[11px] ${
                        toolConfig.freezeEraseMode
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      Thaw Erase
                    </button>
                  </div>
                  <StudioSlider
                    label="Mask Brush Size"
                    min={10}
                    max={100}
                    value={toolConfig.freezeBrushSize ?? 32}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ freezeBrushSize: v })}
                  />
                  <button
                    type="button"
                    onClick={onClearFreezeMask}
                    className="w-full h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px]"
                  >
                    Clear Freeze Mask
                  </button>
                </div>
              )}

              {toolConfig.activeTool === 'cropTool' && (
                <div className="space-y-2">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Drag on stage to set crop bounds, or pick an Artboard ratio:
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['16:9', '9:16', '1:1', '4:3'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onSetCropAspect(r)}
                        className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[10px] text-[var(--text-primary)] hover:text-[var(--accent-fg)] font-mono"
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  {cropBox && (
                    <div className="text-[10px] font-mono text-[var(--accent)]">
                      Crop: {Math.round(cropBox.width)} × {Math.round(cropBox.height)} px
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onApplyCrop}
                      className="h-7 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>Apply Crop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetCropAspect('full')}
                      className="h-7 rounded bg-[var(--bg-elevated)] text-[var(--text-primary)] text-[11px] flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>
              )}

              {![
                'magicWand',
                'polyLasso',
                'objectSelect',
                'penBezier',
                'freeTransform',
                'perspectiveWarp',
                'ikBone',
                'spotHeal',
                'smudge',
                'cloneStamp',
                'mixerBrush',
                'gradientTool',
                'freezeMask',
                'cropTool',
              ].includes(toolConfig.activeTool) && (
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'freeTransform', label: 'Free Transform' },
                      { id: 'perspectiveWarp', label: 'Perspective Warp' },
                      { id: 'ikBone', label: 'IK Bone Chain' },
                      { id: 'curvePull', label: 'Curve Pull (V)' },
                      { id: 'magicWand', label: 'Magic Wand' },
                      { id: 'objectSelect', label: 'Object Select' },
                      { id: 'spotHeal', label: 'Remove / Heal' },
                      { id: 'contentAwareMove', label: 'Content Move' },
                    ] as Array<{ id: ToolId; label: string }>
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTool(item.id)}
                      className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[10px] text-[var(--text-primary)] hover:text-[var(--accent-fg)] text-left truncate"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== TAB 2: PHOTOSHOP LAYERS+ MANAGER ==================== */}
        {tab === 'layers' && (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onAddDrawingLayer}
                className="h-8 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[var(--text-primary)] hover:text-[var(--accent-fg)] text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Layer</span>
              </button>
              <button
                type="button"
                onClick={() => pngInputRef.current?.click()}
                className="h-8 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Import PNG</span>
              </button>
              <button
                type="button"
                onClick={() => onAddAdjustmentLayer('hueSat', hasActiveSelection)}
                className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[10px] flex items-center justify-center gap-1"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>+ Hue/Sat Adj</span>
              </button>
              <button
                type="button"
                onClick={() => onAddAdjustmentLayer('solidColor', hasActiveSelection)}
                className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[10px] flex items-center justify-center gap-1"
              >
                <Layers className="w-3 h-3" />
                <span>+ Solid Recolor</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onAddEyeballClippingRig}
              className="w-full h-8 px-2.5 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--accent)]/40 text-[var(--accent)] text-[11px] font-medium flex items-center justify-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>+ Auto Clipping-Mask Eyeball Rig</span>
            </button>

            <div className="space-y-1">
              {scene.layers.map((layer, idx) => {
                const isSel = activeLayer?.id === layer.id;
                const isEditing = editingLayerId === layer.id;
                return (
                  <div
                    key={layer.id}
                    className={`rounded-md border p-1.5 transition-colors ${
                      isSel
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleLayerVisible(layer.id)}
                        aria-label={`Toggle visibility ${layer.name}`}
                        className="w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)]"
                      >
                        {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                      </button>

                      {isEditing ? (
                        <div className="flex-1 min-w-0 flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            onBlur={() => commitRename(layer.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(layer.id);
                              if (e.key === 'Escape') setEditingLayerId(null);
                            }}
                            className="flex-1 min-w-0 h-6 px-1.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-[11px] text-[var(--text-primary)] outline-none"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              commitRename(layer.id);
                            }}
                            aria-label="Confirm layer rename"
                            className="w-5 h-5 rounded bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectLayer(layer.id)}
                          className="flex-1 min-w-0 text-left flex items-center gap-1"
                        >
                          {layer.clippedToLayerId && (
                            <span className="text-[var(--accent)] font-mono text-[10px]" title="Clipped to layer below">
                              ↳
                            </span>
                          )}
                          <span className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                            {layer.name}
                          </span>
                          {layer.isSmartObject && (
                            <span className="px-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[9px] shrink-0">
                              OBJ
                            </span>
                          )}
                          {layer.type === 'image' && (
                            <span className="px-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[9px] shrink-0">
                              PNG
                            </span>
                          )}
                          {layer.type === 'adjustment' && (
                            <span className="px-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[9px] shrink-0">
                              ADJ
                            </span>
                          )}
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 shrink-0">
                        {onRenameLayer && !isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLayerId(layer.id);
                              setDraftName(layer.name);
                            }}
                            aria-label={`Rename ${layer.name}`}
                            title={`Rename ${layer.name}`}
                            className="w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent)]"
                          >
                            <EditPencilIcon className="w-3 h-3" />
                          </button>
                        )}
                        {onToggleLayerLock && (
                          <button
                            type="button"
                            onClick={() => onToggleLayerLock(layer.id)}
                            aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                            className={`w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center ${
                              layer.locked ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onMoveLayerOrder(layer.id, 'up')}
                          disabled={idx === 0}
                          aria-label={`Move ${layer.name} up`}
                          className="w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] disabled:opacity-25"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveLayerOrder(layer.id, 'down')}
                          disabled={idx === scene.layers.length - 1}
                          aria-label={`Move ${layer.name} down`}
                          className="w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] disabled:opacity-25"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {layer.type !== 'camera' && (
                          <button
                            type="button"
                            onClick={() => onDeleteLayer(layer.id)}
                            aria-label={`Remove ${layer.name}`}
                            className="w-5 h-5 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isSel && layer.type !== 'camera' && (
                      <div className="mt-1.5 pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleClippingMask(layer.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            layer.clippedToLayerId
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {layer.clippedToLayerId ? 'Unclip Mask' : 'Clip Below (Alt+G)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSmartObject(layer.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            layer.isSmartObject
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {layer.isSmartObject ? 'Smart Obj ON' : 'Make Smart Obj'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateLayer(layer.id)}
                          className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[10px] flex items-center gap-0.5"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          <span>Dup</span>
                        </button>
                        {layer.maskDataUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => onInvertLayerMask(layer.id)}
                              className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent)] text-[10px]"
                            >
                              Invert Mask
                            </button>
                            <button
                              type="button"
                              onClick={() => onClearLayerMask(layer.id)}
                              className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[10px]"
                            >
                              Drop Mask
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {activeLayer?.type === 'adjustment' && activeLayer.adjustment && (
              <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] space-y-2">
                <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Adjustment Layer ({activeLayer.adjustment.kind})
                </div>
                {activeLayer.adjustment.kind === 'hueSat' && (
                  <>
                    <StudioSlider
                      label="Hue"
                      min={-180}
                      max={180}
                      value={activeLayer.adjustment.hue}
                      formatValue={(v) => `${v}°`}
                      onChange={(v) => onUpdateAdjustmentConfig(activeLayer.id, { hue: v })}
                    />
                    <StudioSlider
                      label="Saturation"
                      min={-100}
                      max={100}
                      value={activeLayer.adjustment.saturation}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onUpdateAdjustmentConfig(activeLayer.id, { saturation: v })}
                    />
                    <StudioSlider
                      label="Lightness"
                      min={-80}
                      max={80}
                      value={activeLayer.adjustment.lightness}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onUpdateAdjustmentConfig(activeLayer.id, { lightness: v })}
                    />
                  </>
                )}
                {activeLayer.adjustment.kind === 'solidColor' && (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Recolor Swatch</span>
                    <StudioColorButton
                      value={activeLayer.adjustment.solidColor}
                      onChange={(hex) => onUpdateAdjustmentConfig(activeLayer.id, { solidColor: hex })}
                      ariaLabel="Recolor Swatch"
                      align="right"
                    />
                  </div>
                )}
                <StudioSlider
                  label="Strength / Opacity"
                  min={0}
                  max={100}
                  value={Math.round(activeLayer.adjustment.opacity * 100)}
                  formatValue={(v) => `${v}%`}
                  onChange={(v) => onUpdateAdjustmentConfig(activeLayer.id, { opacity: v / 100 })}
                />
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 3: SYMBOLS, FRAME PICKER, AUTO LIP-SYNC & 2.5D/360° ==================== */}
        {tab === 'symbols' && (
          <>
            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>Graphic Symbol Frame Picker</span>
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">F{currentFrame}</span>
              </div>
              {activeLayer?.type === 'drawing' ? (
                <>
                  <div className="grid grid-cols-4 gap-1.5">
                    {drawingIds.map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onSubstituteDrawing(id)}
                        className={`h-9 rounded border text-[11px] font-mono font-semibold ${
                          exposedId === id
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
                        }`}
                      >
                        {id}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onDuplicateDrawing}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[10px] text-[var(--text-primary)]"
                    >
                      + Duplicate Pose
                    </button>
                    <button
                      type="button"
                      onClick={onCreateBlankDrawing}
                      className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[10px] text-[var(--text-primary)]"
                    >
                      + Blank Pose
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Select a Drawing or Smart Object layer to swap symbol frames.
                </p>
              )}
            </div>

            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5" />
                <span>Auto Lip-Sync (8 Phonemes A–G, X)</span>
              </div>
              <input
                type="text"
                aria-label="Lip-Sync Dialogue Script"
                value={dialogueText}
                onChange={(e) => setDialogueText(e.target.value)}
                placeholder="Type speech e.g. HELLO TOONSE"
                className="w-full h-8 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => onGenerateAutoLipSync(dialogueText)}
                className="w-full h-8 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium"
              >
                Generate Mouth Symbol &amp; Keyframes
              </button>
              {audioLayers.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGenerateAutoLipSync('', audioLayers[0].id)}
                  className="w-full h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--accent)] text-[10px] text-[var(--text-primary)] hover:text-[var(--accent-fg)]"
                >
                  Sync from Audio: {audioLayers[0].name}
                </button>
              )}
            </div>

            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                2.5D Parallax Turn &amp; 360° Angles
              </div>
              <StudioSlider
                label="Head/Body Parallax Turn"
                ariaLabel="2.5D Parallax Turn"
                min={-100}
                max={100}
                value={parallaxVal}
                formatValue={(v) => `${v}%`}
                onChange={(v) => {
                  setParallaxVal(v);
                  onApply25DParallaxTurn(v / 100);
                }}
              />
              <div className="text-[10px] text-[var(--text-muted)] pt-1">360° 5-Angle Turnaround Slots:</div>
              <div className="grid grid-cols-5 gap-1">
                {TURN_SLOTS.map((s) => {
                  const assigned = activeLayer?.turnaroundAngles?.[s.id];
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        assigned ? onJumpTurnaroundAngle(s.id) : onAssignTurnaroundAngle(s.id)
                      }
                      title={
                        assigned
                          ? `Switch to ${s.label} (Cell ${assigned})`
                          : `Assign current drawing as ${s.label}`
                      }
                      className={`h-8 rounded text-[9px] font-medium border flex flex-col items-center justify-center ${
                        assigned
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      <span>{s.label.split(' ')[0]}</span>
                      <span className="font-mono text-[8px] opacity-80">
                        {assigned ? `#${assigned}` : '+Set'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* ==================== TAB 4: PHOTOSHOP LAYER COMPS ==================== */}
        {tab === 'comps' && (
          <div className="space-y-3">
            <div className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Layer Comps (1-Click Pose Presets)</span>
              </div>
              <p className="text-[10px] text-[var(--text-muted)]">
                Save complete character poses (visibility, transforms, bones, mouth/eye drawings) to switch instantly.
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="New Layer Comp Name"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="e.g. Sleeping Pose"
                  className="flex-1 h-8 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveLayerComp(compName || `Pose ${(scene.layerComps?.length ?? 0) + 1}`);
                    setCompName('');
                  }}
                  className="h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium shrink-0"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {(scene.layerComps ?? []).length === 0 ? (
                <div className="p-4 text-center text-[11px] text-[var(--text-muted)] border border-dashed border-[var(--border-strong)] rounded-lg">
                  No Layer Comps saved yet. Pose your character and click Save.
                </div>
              ) : (
                (scene.layerComps ?? []).map((comp) => (
                  <div
                    key={comp.id}
                    className="p-2 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onApplyLayerComp(comp)}
                      className="flex-1 text-left text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent)] truncate"
                    >
                      {comp.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyLayerComp(comp)}
                      className="px-2 py-1 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px]"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteLayerComp(comp.id)}
                      aria-label={`Delete comp ${comp.name}`}
                      className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
