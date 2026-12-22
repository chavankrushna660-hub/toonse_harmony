import React, { useEffect, useRef, useState } from 'react';
import {
  Bone,
  BookOpen,
  Check,
  Copy,
  Layers,
  Lock,
  PaintBucket,
  Palette,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
} from 'lucide-react';
import { renderBrushPreviewCanvas } from '../engine/brushEngine';
import { evaluateEasing, evaluateWorldTransform, getExposedDrawingId } from '../engine/math';
import { createArcDeformFromBounds, DEFAULT_ARC_DEFORM } from '../engine/arcDeform';
import {
  AnimationScene,
  ArcDeformConfig,
  BlendMode,
  BooleanOpType,
  BrushPreset,
  CloseGapLevel,
  ColourPot,
  DeformerType,
  EasingCurve,
  LibraryTemplate,
  LiquifyMode,
  MasterControllerState,
  PaintBucketMode,
  STUDIO_BRUSH_PRESETS,
  StudioLayer,
  SymmetryMode,
  ToolConfig,
  Transform2D,
} from '../engine/types';
import {
  StudioColorButton,
  StudioColorWheel,
  StudioSelect,
  StudioSlider,
  StudioToggle,
} from './StudioControls';
import { EditPencilIcon } from './ToolIcons';
import {
  BooleanAndUtilitiesBar,
  RebuiltToolProperties,
} from './RebuiltProToolsInspector';

export type InspectorTab = 'tool' | 'colour' | 'layer' | 'library';

interface RightInspectorProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayer: StudioLayer | undefined;
  activeTab: InspectorTab;
  toolConfig: ToolConfig;
  selectedStrokeCount: number;
  onChangeTab: (tab: InspectorTab) => void;
  onChangeToolConfig: (patch: Partial<ToolConfig>) => void;
  onSelectBrushPreset: (preset: BrushPreset) => void;
  onUpdateColourPot: (potId: string, patch: Partial<ColourPot>) => void;
  onAddColourPot: () => void;
  onDeleteColourPot: (potId: string) => void;
  onDuplicateSelectedStrokes: () => void;
  onDeleteSelectedStrokes: () => void;
  onUpdateLayerTransform: (patch: Partial<Transform2D>) => void;
  onUpdateLayerBlendMode: (blendMode: BlendMode) => void;
  onUpdateLayerEasing: (easing: EasingCurve) => void;
  onDeleteBone: (boneId: string) => void;
  onUpdateBoneAngle: (boneId: string, angle: number) => void;
  onSetLayerDeformerMode: (mode: DeformerType) => void;
  onInitLayerDeformer: (layerId: string, kind: 'curve' | 'envelope' | 'mesh', gridSize?: number) => void;
  onResetLayerDeformerPose: (kind: 'curve' | 'envelope' | 'mesh' | 'puppet') => void;
  onRemoveLayerDeformer: (kind: 'curve' | 'envelope' | 'mesh' | 'puppet') => void;
  onApplyBreakdownPose: (biasWeight: number) => void;
  onToggleShapeTween: () => void;
  onUpdateMasterController: (patch: Partial<MasterControllerState>) => void;
  onSubstituteDrawing: (drawingId: string) => void;
  onDuplicateDrawing: () => void;
  onCreateBlankDrawing: () => void;
  onStampTemplate: (tpl: LibraryTemplate) => void;
  onSaveCurrentToLibrary: () => void;
  onSelectLayer?: (layerId: string) => void;
  onRenameLayer?: (layerId: string, name: string) => void;
  onRenameDrawingCell?: (layerId: string, drawingId: string, name: string) => void;
  onDuplicateLayer?: (layerId: string) => void;
  onDeleteLayer?: (layerId: string) => void;
  onAddDrawingLayer?: () => void;
  onResetLayerTransform?: () => void;
  onOneTapFillSelected?: () => void;
  hasLassoSelection?: boolean;
  onAddSelectedTo3DSpace?: () => void;
  onConvertLassoToSingleObject?: () => void;
  onInsertKeyframe?: () => void;
  autoRecordMode?: boolean;
  onToggleAutoRecordMode?: () => void;
  onRecordKeyframeAndStep?: () => void;
  onOpenExportStudio?: () => void;
  // === AnimStudio & Pro Studio Tool Callbacks ===
  mwpPointCount?: number;
  onClearMwpPoints?: () => void;
  onRegister360Angle?: (angle: number, label: string) => void;
  onSet360Angle?: (angle: number) => void;
  onCenterPivot?: () => void;
  onRunBooleanOp?: (op: BooleanOpType) => void;
  onUpdateArcDeform?: (layerId: string, config: ArcDeformConfig | null) => void;
}

const BrushPresetItem: React.FC<{
  preset: BrushPreset;
  active: boolean;
  onClick: () => void;
}> = ({ preset, active, onClick }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      renderBrushPreviewCanvas(
        ref.current,
        preset.texture,
        preset.size,
        preset.minSizeRatio,
        preset.calligraphyAngle
      );
    }
  }, [preset]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Brush preset ${preset.name}`}
      aria-pressed={active}
      className={`w-full rounded-md border p-1.5 text-left transition-colors ${
        active
          ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-center justify-between gap-1 mb-1">
        <span className="text-[11px] font-medium text-[var(--text-primary)] truncate">{preset.name}</span>
        <span className="text-[9px] font-mono text-[var(--text-muted)] shrink-0">
          {preset.category} · {preset.size}px
        </span>
      </div>
      <canvas ref={ref} width={196} height={26} className="w-full h-[26px] block rounded bg-[#1B1B1E]" />
    </button>
  );
};

const EasingPreviewSvg: React.FC<{ easing: EasingCurve }> = ({ easing }) => {
  const pts: string[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = evaluateEasing(easing, t);
    pts.push(`${(4 + t * 52).toFixed(1)},${(32 - y * 28).toFixed(1)}`);
  }
  return (
    <svg width="60" height="36" className="bg-[var(--bg-input)] rounded border border-[var(--border-subtle)] shrink-0">
      <polyline fill="none" stroke="currentColor" strokeWidth="2" points={pts.join(' ')} />
    </svg>
  );
};

export const RightInspector: React.FC<RightInspectorProps> = ({
  scene,
  currentFrame,
  activeLayer,
  activeTab,
  toolConfig,
  selectedStrokeCount,
  onChangeTab,
  onChangeToolConfig,
  onSelectBrushPreset,
  onUpdateColourPot,
  onAddColourPot,
  onDeleteColourPot,
  onDuplicateSelectedStrokes,
  onDeleteSelectedStrokes,
  onUpdateLayerTransform,
  onUpdateLayerBlendMode,
  onUpdateLayerEasing,
  onDeleteBone,
  onUpdateBoneAngle,
  onSetLayerDeformerMode,
  onInitLayerDeformer,
  onResetLayerDeformerPose,
  onRemoveLayerDeformer,
  onUpdateArcDeform,
  onApplyBreakdownPose,
  onToggleShapeTween,
  onUpdateMasterController,
  onSubstituteDrawing,
  onDuplicateDrawing,
  onCreateBlankDrawing,
  onStampTemplate,
  onSaveCurrentToLibrary,
  onSelectLayer,
  onRenameLayer,
  onRenameDrawingCell,
  onDuplicateLayer,
  onDeleteLayer,
  onAddDrawingLayer,
  onResetLayerTransform,
  onOneTapFillSelected,
  hasLassoSelection,
  onAddSelectedTo3DSpace,
  onConvertLassoToSingleObject,
  onInsertKeyframe,
  autoRecordMode = false,
  onToggleAutoRecordMode,
  onRecordKeyframeAndStep,
  onOpenExportStudio,
  mwpPointCount = 0,
  onClearMwpPoints,
  onRegister360Angle,
  onSet360Angle,
  onCenterPivot,
  onRunBooleanOp,
}) => {
  const [breakdownBias, setBreakdownBias] = useState(50);
  const [slidersOpen, setSlidersOpen] = useState(true);
  const [editingLayerName, setEditingLayerName] = useState(false);
  const [layerNameDraft, setLayerNameDraft] = useState('');
  const [editingDrawingName, setEditingDrawingName] = useState(false);
  const [drawingNameDraft, setDrawingNameDraft] = useState('');

  const activePot =
    scene.palette.find((p) => p.id === toolConfig.activeColorId) ?? scene.palette[0];

  const layerEval = activeLayer
    ? evaluateWorldTransform(activeLayer, scene.layers, currentFrame)
    : null;

  const currentKf = activeLayer?.keyframes.find((k) => k.frame === currentFrame);
  const activeEasing: EasingCurve = currentKf?.easing ?? {
    type: 'easeInOut',
    x1: 0.42,
    y1: 0,
    x2: 0.58,
    y2: 1,
  };

  const drawingIds = activeLayer ? Object.keys(activeLayer.drawings) : [];
  const exposedId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
  const exposedCell = activeLayer && exposedId ? activeLayer.drawings[exposedId] : null;
  const exposedIndex = exposedId ? drawingIds.indexOf(exposedId) : -1;
  const isLocked = Boolean(activeLayer?.locked);

  useEffect(() => {
    setEditingLayerName(false);
    setEditingDrawingName(false);
  }, [activeLayer?.id, exposedId]);

  const commitLayerRename = () => {
    const trimmed = layerNameDraft.trim();
    if (activeLayer && trimmed && onRenameLayer) {
      onRenameLayer(activeLayer.id, trimmed);
    }
    setEditingLayerName(false);
  };

  const commitDrawingRename = () => {
    const trimmed = drawingNameDraft.trim();
    if (activeLayer && exposedId && trimmed && onRenameDrawingCell) {
      onRenameDrawingCell(activeLayer.id, exposedId, trimmed);
    }
    setEditingDrawingName(false);
  };

  return (
    <aside
      aria-label="Harmony Inspector Panels"
      className="w-full h-full bg-[var(--bg-panel)] border-l border-[var(--border-subtle)] flex flex-col select-none overflow-hidden"
    >
      {/* Inspector Tab Bar */}
      <div
        role="tablist"
        aria-label="Inspector Sections"
        className="grid grid-cols-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] shrink-0"
      >
        {(
          [
            { id: 'tool', label: 'Tool', icon: Sliders },
            { id: 'colour', label: 'Colour', icon: Palette },
            { id: 'layer', label: 'Layer', icon: Layers },
            { id: 'library', label: 'Library', icon: BookOpen },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(tab.id)}
              className={`h-9 flex items-center justify-center gap-1 text-[11px] font-medium border-b-2 transition-colors ${
                active
                  ? 'border-[var(--accent)] text-[var(--text-primary)] bg-[var(--bg-panel)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
        {/* === SELECTED DRAWING CARD + X/Y TRANSFORM SLIDERS === */}
        {(activeTab === 'tool' || activeTab === 'layer') && activeLayer && layerEval && (
          <div
            data-testid="selected-drawing-card"
            className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent)]/40 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                Selected Layer &amp; Drawing
              </span>
              {isLocked ? (
                <span className="text-[10px] font-semibold text-[var(--text-primary)] flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Locked</span>
                </span>
              ) : (
                selectedStrokeCount > 0 && (
                  <span className="text-[10px] font-mono text-[var(--accent)]">
                    {selectedStrokeCount} obj selected
                  </span>
                )
              )}
            </div>

            {/* Layer Name Row with Edit Pencil Icon */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[var(--text-muted)] w-11 shrink-0">Layer</span>
                {editingLayerName ? (
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      aria-label="Selected Drawing Name"
                      data-testid="selected-drawing-name-input"
                      value={layerNameDraft}
                      onChange={(e) => setLayerNameDraft(e.target.value)}
                      onBlur={commitLayerRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitLayerRename();
                        if (e.key === 'Escape') setEditingLayerName(false);
                      }}
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] outline-none"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitLayerRename();
                      }}
                      aria-label="Save Layer Name"
                      className="w-7 h-7 rounded bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <div
                      data-testid="selected-layer-name-label"
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] flex items-center truncate"
                    >
                      {activeLayer.name}
                    </div>
                    {onRenameLayer && (
                      <button
                        type="button"
                        data-testid="edit-layer-name-btn"
                        aria-label="Edit Layer Name"
                        title="Rename Layer"
                        onClick={() => {
                          setLayerNameDraft(activeLayer.name);
                          setEditingLayerName(true);
                        }}
                        className="w-7 h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center justify-center shrink-0"
                      >
                        <EditPencilIcon className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onAddDrawingLayer && (
                      <button
                        type="button"
                        onClick={onAddDrawingLayer}
                        title="Add New Drawing Part"
                        aria-label="Add New Drawing Part"
                        className="h-7 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-semibold flex items-center gap-0.5 shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Part</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Drawing Cell Name Row with Edit Pencil Icon */}
              {activeLayer.type === 'drawing' && exposedCell && exposedId && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-[var(--text-muted)] w-11 shrink-0">Drawing</span>
                  {editingDrawingName ? (
                    <div className="flex-1 min-w-0 flex items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        aria-label="Drawing Cell Name"
                        data-testid="drawing-cell-name-input"
                        value={drawingNameDraft}
                        onChange={(e) => setDrawingNameDraft(e.target.value)}
                        onBlur={commitDrawingRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitDrawingRename();
                          if (e.key === 'Escape') setEditingDrawingName(false);
                        }}
                        className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          commitDrawingRename();
                        }}
                        aria-label="Save Drawing Name"
                        className="w-7 h-7 rounded bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex-1 min-w-0 flex items-center gap-1">
                      <div
                        data-testid="selected-drawing-cell-label"
                        className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] flex items-center justify-between gap-1 truncate"
                      >
                        <span className="truncate">{exposedCell.name}</span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
                          #{exposedId}
                        </span>
                      </div>
                      {onRenameDrawingCell && (
                        <button
                          type="button"
                          data-testid="edit-drawing-name-btn"
                          aria-label="Edit Drawing Name"
                          title="Rename Drawing Cell"
                          onClick={() => {
                            setDrawingNameDraft(exposedCell.name);
                            setEditingDrawingName(true);
                          }}
                          className="w-7 h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] flex items-center justify-center shrink-0"
                        >
                          <EditPencilIcon className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {isLocked && (
              <div className="px-2 py-1.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-[10px] text-[var(--text-primary)]">
                This layer is locked. Unlock it in the Timeline to select or modify its drawings.
              </div>
            )}

            {/* Duplicate / Delete / 1-Tap Fill Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={isLocked}
                data-testid="selected-drawing-duplicate-btn"
                onClick={() =>
                  selectedStrokeCount > 0
                    ? onDuplicateSelectedStrokes()
                    : onDuplicateLayer?.(activeLayer.id)
                }
                className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[10px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Copy className="w-3 h-3 text-[var(--accent)]" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                disabled={isLocked}
                data-testid="selected-drawing-delete-btn"
                onClick={() =>
                  selectedStrokeCount > 0
                    ? onDeleteSelectedStrokes()
                    : onDeleteLayer?.(activeLayer.id)
                }
                className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[10px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </button>
              {activeLayer.type === 'drawing' && onOneTapFillSelected && (
                <button
                  type="button"
                  disabled={isLocked}
                  data-testid="one-tap-fill-btn"
                  onClick={onOneTapFillSelected}
                  className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <PaintBucket className="w-3 h-3" />
                  <span>1-Tap Fill</span>
                </button>
              )}
            </div>

            {/* 3D Space / Merge to 1 Single Object / Record Keyframe Row */}
            <div className="grid grid-cols-2 gap-1.5">
              {onAddSelectedTo3DSpace && (
                <button
                  type="button"
                  disabled={isLocked || Boolean(activeLayer.in3DSpace)}
                  data-testid="add-to-3d-space-btn"
                  onClick={onAddSelectedTo3DSpace}
                  className="h-7 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-semibold truncate disabled:opacity-40"
                >
                  {activeLayer.in3DSpace ? 'In 3D Space' : 'Add to 3D Space'}
                </button>
              )}
              {onConvertLassoToSingleObject && (
                <button
                  type="button"
                  disabled={isLocked}
                  data-testid="merge-single-object-btn"
                  onClick={onConvertLassoToSingleObject}
                  className={`h-7 px-2 rounded text-[10px] font-semibold truncate transition-colors disabled:opacity-40 ${
                    hasLassoSelection || selectedStrokeCount >= 2
                      ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  }`}
                >
                  Merge to 1 Object
                </button>
              )}
            </div>

            {onInsertKeyframe && (
              <div className="p-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-strong)] space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  {onToggleAutoRecordMode ? (
                    <button
                      type="button"
                      data-testid="inspector-auto-rec-toggle"
                      onClick={onToggleAutoRecordMode}
                      className={`h-6 px-2 rounded text-[10px] font-semibold flex items-center gap-1.5 border transition-colors ${
                        autoRecordMode
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          autoRecordMode
                            ? 'bg-[var(--accent-fg)] animate-pulse'
                            : 'border border-[var(--text-muted)]'
                        }`}
                      />
                      <span>{autoRecordMode ? 'Auto-Rec ON' : 'Auto-Rec OFF'}</span>
                    </button>
                  ) : (
                    <span className="text-[10px] font-semibold text-[var(--text-primary)]">Animation Keyframes</span>
                  )}
                  <span
                    data-testid="active-layer-kf-count"
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      activeLayer.keyframes.length >= 2
                        ? 'bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] font-semibold'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {activeLayer.keyframes.length} KF{activeLayer.keyframes.length === 1 ? '' : 's'}
                    {activeLayer.keyframes.length >= 2 ? ' · Anim' : ''}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isLocked}
                    data-testid="selected-record-kf-btn"
                    onClick={onInsertKeyframe}
                    className="h-7 px-2 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-semibold disabled:opacity-40 truncate"
                  >
                    Record KF (F{currentFrame})
                  </button>
                  {onRecordKeyframeAndStep ? (
                    <button
                      type="button"
                      disabled={isLocked}
                      data-testid="selected-record-kf-next-btn"
                      onClick={onRecordKeyframeAndStep}
                      className="h-7 px-1.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[10px] font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      Rec + Next (+6f)
                    </button>
                  ) : null}
                </div>
                {onOpenExportStudio && (
                  <button
                    type="button"
                    data-testid="inspector-quick-export-btn"
                    onClick={onOpenExportStudio}
                    className="w-full h-6 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-semibold"
                  >
                    Export Animation Video
                  </button>
                )}
              </div>
            )}

            <BooleanAndUtilitiesBar
              activeLayer={activeLayer}
              onRunBooleanOp={onRunBooleanOp}
            />

            {/* Rig Parent-Child Relationship Badge */}
            {(() => {
              const parentLayer = activeLayer.parentId
                ? scene.layers.find((l) => l.id === activeLayer.parentId)
                : null;
              const childLayers = scene.layers.filter((l) => l.parentId === activeLayer.id);
              if (!parentLayer && childLayers.length === 0) return null;
              return (
                <div
                  data-testid="rig-hierarchy-badge"
                  className="px-2 py-1.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-[10px] space-y-0.5"
                >
                  {parentLayer && (
                    <div className="flex items-center gap-1 text-[var(--text-primary)]">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        Rigged Child of <strong>{parentLayer.name}</strong> (Cannot Detach)
                      </span>
                    </div>
                  )}
                  {childLayers.length > 0 && (
                    <div className="text-[var(--text-secondary)] truncate">
                      Rig Parent → {childLayers.map((c) => c.name).join(', ')}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Quick Drawing Parts Switcher (strictly 2D canvas layers only — never mixes 3D Space objects) */}
            {scene.layers.filter((l) => (l.type === 'drawing' || l.type === 'image') && !l.in3DSpace).length > 1 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {scene.layers
                  .filter((l) => (l.type === 'drawing' || l.type === 'image') && !l.in3DSpace)
                  .slice(0, 8)
                  .map((l) => {
                    const isCur = l.id === activeLayer.id;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onSelectLayer?.(l.id)}
                        className={`px-1.5 py-0.5 rounded text-[10px] border truncate max-w-[115px] transition-colors ${
                          isCur
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                            : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {l.isUnifiedObject ? '[1] ' : l.rigLocked ? '[Rig] ' : ''}
                        {l.name}
                      </button>
                    );
                  })}
              </div>
            )}

            {/* Collapsible Transform Sliders (Move X/Y, Rotate, Scale X/Y, Skew X/Y, Perspective X/Y) */}
            <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSlidersOpen((v) => !v)}
                  className="text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  {slidersOpen ? '▾' : '▸'} Transform Sliders (X / Y)
                </button>
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() =>
                    onResetLayerTransform
                      ? onResetLayerTransform()
                      : onUpdateLayerTransform({
                          x: 0,
                          y: 0,
                          rotation: 0,
                          scaleX: 1,
                          scaleY: 1,
                          skewX: 0,
                          skewY: 0,
                          perspectiveX: 0,
                          perspectiveY: 0,
                        })
                  }
                  title="Reset Transform"
                  className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-0.5 disabled:opacity-40"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              {slidersOpen && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <StudioSlider
                      label={`Move X${activeLayer.rigLocked ? ' (Rig)' : ''}`}
                      ariaLabel="Transform Move X"
                      testId="slider-move-x"
                      min={-480}
                      max={480}
                      step={1}
                      disabled={isLocked || Boolean(activeLayer.rigLocked)}
                      value={Math.round(layerEval.localTransform.x)}
                      onChange={(v) => onUpdateLayerTransform({ x: v })}
                    />
                    <StudioSlider
                      label={`Move Y${activeLayer.rigLocked ? ' (Rig)' : ''}`}
                      ariaLabel="Transform Move Y"
                      testId="slider-move-y"
                      min={-300}
                      max={300}
                      step={1}
                      disabled={isLocked || Boolean(activeLayer.rigLocked)}
                      value={Math.round(layerEval.localTransform.y)}
                      onChange={(v) => onUpdateLayerTransform({ y: v })}
                    />
                  </div>

                  <StudioSlider
                    label="Rotate"
                    ariaLabel="Transform Rotate"
                    testId="slider-rotate"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(layerEval.localTransform.rotation)}
                    formatValue={(v) => `${v}°`}
                    onChange={(v) => onUpdateLayerTransform({ rotation: v })}
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <StudioSlider
                      label="Scale X"
                      ariaLabel="Transform Scale X"
                      testId="slider-scale-x"
                      min={10}
                      max={300}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.scaleX * 100)}
                      formatValue={(v) => `${(v / 100).toFixed(2)}x`}
                      onChange={(v) => onUpdateLayerTransform({ scaleX: v / 100 })}
                    />
                    <StudioSlider
                      label="Scale Y"
                      ariaLabel="Transform Scale Y"
                      testId="slider-scale-y"
                      min={10}
                      max={300}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.scaleY * 100)}
                      formatValue={(v) => `${(v / 100).toFixed(2)}x`}
                      onChange={(v) => onUpdateLayerTransform({ scaleY: v / 100 })}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <StudioSlider
                      label="Skew X"
                      ariaLabel="Transform Skew X"
                      testId="slider-skew-x"
                      min={-60}
                      max={60}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.skewX || 0)}
                      formatValue={(v) => `${v}°`}
                      onChange={(v) => onUpdateLayerTransform({ skewX: v })}
                    />
                    <StudioSlider
                      label="Skew Y"
                      ariaLabel="Transform Skew Y"
                      testId="slider-skew-y"
                      min={-60}
                      max={60}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.skewY || 0)}
                      formatValue={(v) => `${v}°`}
                      onChange={(v) => onUpdateLayerTransform({ skewY: v })}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <StudioSlider
                      label="Perspective X"
                      ariaLabel="Transform Perspective X"
                      testId="slider-persp-x"
                      min={-100}
                      max={100}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.perspectiveX || 0)}
                      onChange={(v) => onUpdateLayerTransform({ perspectiveX: v })}
                    />
                    <StudioSlider
                      label="Perspective Y"
                      ariaLabel="Transform Perspective Y"
                      testId="slider-persp-y"
                      min={-100}
                      max={100}
                      step={1}
                      disabled={isLocked}
                      value={Math.round(layerEval.localTransform.perspectiveY || 0)}
                      onChange={(v) => onUpdateLayerTransform({ perspectiveY: v })}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* === TAB 1: TOOL PROPERTIES === */}
        {activeTab === 'tool' && (
          <>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">Tool Properties</h3>
              <span className="text-[11px] font-mono text-[var(--accent)] capitalize">
                {toolConfig.activeTool}
              </span>
            </div>

            {(toolConfig.activeTool === 'knife' ||
              toolConfig.activeTool === 'pivot' ||
              toolConfig.activeTool === 'mwpWarp' ||
              toolConfig.activeTool === 'studio360' ||
              toolConfig.activeTool === 'shapeStar') && (
              <RebuiltToolProperties
                activeLayer={activeLayer}
                toolConfig={toolConfig}
                mwpPointCount={mwpPointCount}
                onChangeToolConfig={onChangeToolConfig}
                onClearMwpPoints={onClearMwpPoints}
                onRegister360Angle={onRegister360Angle}
                onSet360Angle={onSet360Angle}
                onCenterPivot={onCenterPivot}
              />
            )}

            {(toolConfig.activeTool === 'brush' ||
              toolConfig.activeTool === 'pencil' ||
              toolConfig.activeTool === 'polyline' ||
              toolConfig.activeTool === 'line' ||
              toolConfig.activeTool === 'rectangle' ||
              toolConfig.activeTool === 'ellipse') && (
              <div className="space-y-3">
                <StudioSlider
                  label="Maximum Size"
                  min={1}
                  max={80}
                  value={toolConfig.activeTool === 'brush' ? toolConfig.brushSize : toolConfig.pencilSize}
                  formatValue={(v) => `${v}px`}
                  onChange={(v) =>
                    onChangeToolConfig(toolConfig.activeTool === 'brush' ? { brushSize: v } : { pencilSize: v })
                  }
                />

                {toolConfig.activeTool === 'brush' && (
                  <>
                    <StudioSlider
                      label="Minimum Size (Taper)"
                      min={5}
                      max={100}
                      value={Math.round(toolConfig.minSizeRatio * 100)}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onChangeToolConfig({ minSizeRatio: v / 100 })}
                    />

                    <StudioSlider
                      label="Contour Smoothing"
                      min={0}
                      max={100}
                      value={Math.round(toolConfig.smoothing * 100)}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onChangeToolConfig({ smoothing: v / 100 })}
                    />
                  </>
                )}

                <StudioSlider
                  label="Opacity"
                  min={10}
                  max={100}
                  value={Math.round(toolConfig.opacity * 100)}
                  formatValue={(v) => `${v}%`}
                  onChange={(v) => onChangeToolConfig({ opacity: v / 100 })}
                />

                {(toolConfig.activeTool === 'brush' || toolConfig.activeTool === 'pencil') && (
                  <>
                    <StudioSlider
                      label="Pull-String Stabilizer"
                      min={0}
                      max={100}
                      value={Math.round(toolConfig.stabilizer * 100)}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onChangeToolConfig({ stabilizer: v / 100 })}
                    />

                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">Symmetry Mirror</span>
                      <div className="grid grid-cols-5 gap-1">
                        {(
                          [
                            { id: 'off', label: 'Off' },
                            { id: 'vertical', label: 'V' },
                            { id: 'horizontal', label: 'H' },
                            { id: 'quad', label: 'Quad' },
                            { id: 'radial6', label: '6x' },
                          ] as Array<{ id: SymmetryMode; label: string }>
                        ).map((sym) => (
                          <button
                            key={sym.id}
                            type="button"
                            onClick={() => onChangeToolConfig({ symmetry: sym.id })}
                            className={`h-7 rounded text-[10px] font-medium border ${
                              toolConfig.symmetry === sym.id
                                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {sym.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {toolConfig.activeTool === 'brush' && (
                  <StudioToggle
                    checked={toolConfig.usePressure}
                    onChange={(c) => onChangeToolConfig({ usePressure: c })}
                    label="Stylus / Velocity Pressure"
                  />
                )}

                {(toolConfig.activeTool === 'rectangle' || toolConfig.activeTool === 'ellipse') && (
                  <StudioToggle
                    checked={toolConfig.shapeFillEnabled}
                    onChange={(c) => onChangeToolConfig({ shapeFillEnabled: c })}
                    label="Auto-Fill Shape"
                  />
                )}

                {toolConfig.activeTool === 'brush' && (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                      Harmony / Photoshop / Animate Brushes
                    </div>
                    <div className="space-y-1.5">
                      {STUDIO_BRUSH_PRESETS.map((preset) => (
                        <BrushPresetItem
                          key={preset.id}
                          preset={preset}
                          active={toolConfig.brushPresetId === preset.id}
                          onClick={() => onSelectBrushPreset(preset)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Liquify Brush Settings */}
            {toolConfig.activeTool === 'liquify' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--text-secondary)]">Liquify Mode</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'push', label: 'Push' },
                        { id: 'twirlCW', label: 'Twirl CW' },
                        { id: 'twirlCCW', label: 'Twirl CCW' },
                        { id: 'bloat', label: 'Bloat' },
                        { id: 'pucker', label: 'Pucker' },
                        { id: 'smooth', label: 'Smooth' },
                      ] as Array<{ id: LiquifyMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeToolConfig({ liquifyMode: m.id })}
                        className={`h-7 rounded text-[10px] font-medium border ${
                          toolConfig.liquifyMode === m.id
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <StudioSlider
                  label="Brush Radius"
                  min={20}
                  max={220}
                  value={toolConfig.liquifyRadius}
                  formatValue={(v) => `${v}px`}
                  onChange={(v) => onChangeToolConfig({ liquifyRadius: v })}
                />
                <StudioSlider
                  label="Warp Strength"
                  min={10}
                  max={100}
                  value={Math.round(toolConfig.liquifyStrength * 100)}
                  formatValue={(v) => `${v}%`}
                  onChange={(v) => onChangeToolConfig({ liquifyStrength: v / 100 })}
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  Drag across any selected vector artwork to sculpt, twirl, bloat, or smooth contours.
                </p>
              </div>
            )}

            {/* Paint Bucket Settings */}
            {toolConfig.activeTool === 'paint' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--text-secondary)]">Paint Mode</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'paint', label: 'Paint' },
                        { id: 'paintUnpainted', label: 'Unpainted' },
                        { id: 'repaint', label: 'Repaint' },
                        { id: 'unpaint', label: 'Unpaint' },
                      ] as Array<{ id: PaintBucketMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeToolConfig({ paintMode: m.id })}
                        className={`h-8 rounded text-[11px] font-medium border transition-colors ${
                          toolConfig.paintMode === m.id
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] text-[var(--text-secondary)]">Auto-Close Gap</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['none', 'small', 'medium', 'large'] as CloseGapLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onChangeToolConfig({ closeGapLevel: lvl })}
                        className={`h-7 rounded text-[11px] capitalize border ${
                          toolConfig.closeGapLevel === lvl
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <StudioToggle
                  checked={toolConfig.paintUsesLineArt}
                  onChange={(c) => onChangeToolConfig({ paintUsesLineArt: c })}
                  label="Read Line Art → Paint Colour Art"
                />
              </div>
            )}

            {/* Eraser Settings */}
            {toolConfig.activeTool === 'eraser' && (
              <StudioSlider
                label="Eraser Size"
                min={4}
                max={100}
                value={toolConfig.eraserSize}
                formatValue={(v) => `${v}px`}
                onChange={(v) => onChangeToolConfig({ eraserSize: v })}
              />
            )}

            {/* Text Tool Settings */}
            {toolConfig.activeTool === 'text' && (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Text Label</span>
                  <input
                    type="text"
                    value={toolConfig.textContent}
                    onChange={(e) => onChangeToolConfig({ textContent: e.target.value })}
                    className="w-full h-8 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <StudioSlider
                  label="Font Size"
                  min={14}
                  max={120}
                  value={toolConfig.textFontSize}
                  formatValue={(v) => `${v}px`}
                  onChange={(v) => onChangeToolConfig({ textFontSize: v })}
                />
              </div>
            )}

            {/* Select / Contour Tool Actions */}
            {(toolConfig.activeTool === 'select' ||
              toolConfig.activeTool === 'contour' ||
              toolConfig.activeTool === 'centerline') && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[var(--text-muted)]">
                  {toolConfig.activeTool === 'select'
                    ? `${selectedStrokeCount} vector object(s) selected.`
                    : 'Click a stroke to reveal its control vertices, then drag any vertex directly.'}
                </p>
                {selectedStrokeCount > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={onDuplicateSelectedStrokes}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={onDeleteSelectedStrokes}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Bone Rig Settings */}
            {toolConfig.activeTool === 'bone' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="text-[11px] text-[var(--text-secondary)]">Harmony Bone Algorithm</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'bone', label: 'Bone' },
                        { id: 'gameBone', label: 'Game Bone' },
                        { id: 'shapeAware', label: 'Shape-Aware' },
                      ] as const
                    ).map((bk) => (
                      <button
                        key={bk.id}
                        type="button"
                        onClick={() => {
                          onChangeToolConfig({ boneKind: bk.id });
                          onSetLayerDeformerMode(bk.id);
                        }}
                        className={`h-7 rounded text-[10px] font-medium border ${
                          (activeLayer?.deformerMode ?? toolConfig.boneKind) === bk.id
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {bk.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeToolConfig({ boneMode: 'pose' })}
                      className={`h-8 rounded text-xs font-medium border ${
                      toolConfig.boneMode === 'pose'
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                        : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Pose Rig
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToolConfig({ boneMode: 'setup' })}
                    className={`h-8 rounded text-xs font-medium border ${
                      toolConfig.boneMode === 'setup'
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                        : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    Setup Bones
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {toolConfig.boneMode === 'setup'
                    ? 'Drag on the stage to create linked deformation bones.'
                    : 'Drag white bone tips on the stage or adjust sliders below.'}
                </p>

                {activeLayer && activeLayer.bones.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    {activeLayer.bones.map((bone) => {
                      const angle = Math.round(layerEval?.boneAngles[bone.id] ?? 0);
                      return (
                        <div
                          key={bone.id}
                          className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                              <Bone className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                              {bone.name}
                            </span>
                            <button
                              type="button"
                              disabled={isLocked}
                              onClick={() => onDeleteBone(bone.id)}
                              aria-label={`Delete bone ${bone.name}`}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <StudioSlider
                            label="Angle"
                            min={-120}
                            max={120}
                            disabled={isLocked}
                            value={angle}
                            formatValue={(v) => `${v}°`}
                            onChange={(v) => onUpdateBoneAngle(bone.id, v)}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--text-muted)] py-2">
                    No bones on this layer yet. Switch to Setup Bones or select Fox_Tail_Rig.
                  </div>
                )}
              </div>
            )}

            {/* Curve / Envelope / Mesh Warp / Puppet Warp Deformer Controls */}
            {(toolConfig.activeTool === 'curveDeform' ||
              toolConfig.activeTool === 'envelopeDeform' ||
              toolConfig.activeTool === 'meshWarp' ||
              toolConfig.activeTool === 'puppetWarp') && (
              <div className="space-y-3">
                <p className="text-[11px] text-[var(--text-muted)]">
                  {toolConfig.activeTool === 'curveDeform' &&
                    'Harmony Curve Deformer: bend limbs/hair along a smooth Cubic Bezier spine.'}
                  {toolConfig.activeTool === 'envelopeDeform' &&
                    'Harmony Envelope Deformer: reshape contours with an 8-point perimeter cage.'}
                  {toolConfig.activeTool === 'meshWarp' &&
                    'Free Form / Mesh Warp: drag bilinear lattice vertices to warp artwork.'}
                  {toolConfig.activeTool === 'puppetWarp' &&
                    'Puppet / Asset Warp: place pins and drag for organic MLS bending.'}
                </p>

                {toolConfig.activeTool === 'curveDeform' && activeLayer && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onInitLayerDeformer(activeLayer.id, 'curve')}
                      className="h-8 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-40"
                    >
                      {activeLayer.curveDeformer ? 'Rebuild Curve' : 'Create Curve'}
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onResetLayerDeformerPose('curve')}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                    >
                      Reset Pose
                    </button>
                    {activeLayer.curveDeformer && (
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onRemoveLayerDeformer('curve')}
                        className="col-span-2 h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Remove Curve Deformer
                      </button>
                    )}
                  </div>
                )}

                {toolConfig.activeTool === 'envelopeDeform' && activeLayer && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onInitLayerDeformer(activeLayer.id, 'envelope')}
                      className="h-8 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-40"
                    >
                      {activeLayer.envelopeDeformer ? 'Rebuild Cage' : 'Create Cage'}
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onResetLayerDeformerPose('envelope')}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                    >
                      Reset Pose
                    </button>
                    {activeLayer.envelopeDeformer && (
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onRemoveLayerDeformer('envelope')}
                        className="col-span-2 h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Remove Envelope Cage
                      </button>
                    )}
                  </div>
                )}

                {toolConfig.activeTool === 'meshWarp' && activeLayer && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1">
                      {[2, 3, 4].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          disabled={isLocked}
                          onClick={() => onInitLayerDeformer(activeLayer.id, 'mesh', sz)}
                          className={`h-7 rounded text-[11px] border disabled:opacity-40 ${
                            activeLayer.meshWarp?.cols === sz
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {sz}×{sz} Grid
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onResetLayerDeformerPose('mesh')}
                        className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Reset Mesh
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onRemoveLayerDeformer('mesh')}
                        className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Remove Mesh
                      </button>
                    </div>
                  </div>
                )}

                {toolConfig.activeTool === 'puppetWarp' && activeLayer && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onChangeToolConfig({ puppetMode: 'addPin' })}
                        className={`h-8 rounded text-[11px] font-medium border ${
                          toolConfig.puppetMode === 'addPin'
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Add / Drag Pins
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeToolConfig({ puppetMode: 'posePin' })}
                        className={`h-8 rounded text-[11px] font-medium border ${
                          toolConfig.puppetMode === 'posePin'
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Pose Only
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">
                      Active Pins: {activeLayer.puppetPins?.length ?? 0}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onResetLayerDeformerPose('puppet')}
                        className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Reset Pins
                      </button>
                      <button
                        type="button"
                        disabled={isLocked}
                        onClick={() => onRemoveLayerDeformer('puppet')}
                        className="h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                      >
                        Clear All Pins
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Distinct Parametric Arc Bend, Twist, Wave, Taper & Bulge Deformer */}
            {toolConfig.activeTool === 'arcDeform' && activeLayer && (() => {
              const cid = getExposedDrawingId(activeLayer, currentFrame);
              const cell = cid ? activeLayer.drawings[cid] : undefined;
              const allS = cell
                ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
                : [];
              let minX = Infinity;
              let minY = Infinity;
              let maxX = -Infinity;
              let maxY = -Infinity;
              for (const s of allS) {
                for (const p of s.points) {
                  if (p.x < minX) minX = p.x;
                  if (p.y < minY) minY = p.y;
                  if (p.x > maxX) maxX = p.x;
                  if (p.y > maxY) maxY = p.y;
                }
              }
              const bounds = Number.isFinite(minX)
                ? { minX, minY, maxX, maxY }
                : DEFAULT_ARC_DEFORM.bounds;
              const activeArc: ArcDeformConfig =
                activeLayer.keyframes.find((k) => k.frame === currentFrame)?.arcDeformPose ??
                activeLayer.arcDeform ??
                createArcDeformFromBounds(bounds);
              const applyPatch = (patch: Partial<ArcDeformConfig>) => {
                onUpdateArcDeform?.(activeLayer.id, {
                  ...activeArc,
                  ...patch,
                  enabled: true,
                  bounds: activeArc.bounds ?? createArcDeformFromBounds(bounds).bounds,
                });
              };
              return (
                <div className="space-y-3" data-testid="arc-deform-panel">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Bends, swirls, ripples, tapers, and bulges strokes and fills together as one piece. Keyframeable on the timeline.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['vertical', 'horizontal'] as const).map((ax) => (
                      <button
                        key={ax}
                        type="button"
                        disabled={isLocked}
                        onClick={() => applyPatch({ axis: ax })}
                        className={`h-7 rounded capitalize text-[11px] font-medium border ${
                          activeArc.axis === ax
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {ax} Spine
                      </button>
                    ))}
                  </div>
                  <StudioSlider
                    testId="arc-deform-bend"
                    label="Arc Bend"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(activeArc.bendDeg)}
                    formatValue={(v) => `${Math.round(v)}°`}
                    onChange={(v) => applyPatch({ bendDeg: v })}
                  />
                  <StudioSlider
                    testId="arc-deform-twist"
                    label="Twist Swirl"
                    min={-180}
                    max={180}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(activeArc.twistDeg)}
                    formatValue={(v) => `${Math.round(v)}°`}
                    onChange={(v) => applyPatch({ twistDeg: v })}
                  />
                  <StudioSlider
                    testId="arc-deform-wave-amp"
                    label="Wave Ripple"
                    min={0}
                    max={120}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(activeArc.waveAmp)}
                    formatValue={(v) => `${Math.round(v)}px`}
                    onChange={(v) => applyPatch({ waveAmp: v })}
                  />
                  <StudioSlider
                    label="Wave Cycles"
                    min={1}
                    max={8}
                    step={0.5}
                    disabled={isLocked}
                    value={activeArc.waveFreq}
                    formatValue={(v) => `${v.toFixed(1)}x`}
                    onChange={(v) => applyPatch({ waveFreq: v })}
                  />
                  <StudioSlider
                    label="Wave Phase"
                    min={0}
                    max={360}
                    step={5}
                    disabled={isLocked}
                    value={Math.round(activeArc.wavePhase)}
                    formatValue={(v) => `${Math.round(v)}°`}
                    onChange={(v) => applyPatch({ wavePhase: v })}
                  />
                  <StudioSlider
                    testId="arc-deform-taper"
                    label="Taper"
                    min={-80}
                    max={80}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(activeArc.taper * 100)}
                    formatValue={(v) => `${Math.round(v)}%`}
                    onChange={(v) => applyPatch({ taper: v / 100 })}
                  />
                  <StudioSlider
                    testId="arc-deform-bulge"
                    label="Mid Bulge"
                    min={-80}
                    max={80}
                    step={1}
                    disabled={isLocked}
                    value={Math.round(activeArc.bulge * 100)}
                    formatValue={(v) => `${Math.round(v)}%`}
                    onChange={(v) => applyPatch({ bulge: v / 100 })}
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() =>
                        applyPatch({
                          bendDeg: 0,
                          twistDeg: 0,
                          waveAmp: 0,
                          wavePhase: 0,
                          taper: 0,
                          bulge: 0,
                        })
                      }
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                    >
                      Reset Pose
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onUpdateArcDeform?.(activeLayer.id, null)}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] disabled:opacity-40"
                    >
                      Remove Deformer
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Pro Retouch / Selection / IK / Transform Tool Quick Settings */}
            {(toolConfig.activeTool === 'smudge' ||
              toolConfig.activeTool === 'cloneStamp' ||
              toolConfig.activeTool === 'spotHeal' ||
              toolConfig.activeTool === 'mixerBrush' ||
              toolConfig.activeTool === 'magicWand' ||
              toolConfig.activeTool === 'freeTransform' ||
              toolConfig.activeTool === 'perspectiveWarp' ||
              toolConfig.activeTool === 'ikBone') && (
              <div className="space-y-2.5 p-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                {toolConfig.activeTool === 'smudge' && (
                  <>
                    <StudioSlider
                      label="Smudge Size"
                      min={6}
                      max={120}
                      value={toolConfig.smudgeSize ?? 26}
                      formatValue={(v) => `${v}px`}
                      onChange={(v) => onChangeToolConfig({ smudgeSize: v })}
                    />
                    <StudioSlider
                      label="Smudge Strength"
                      min={10}
                      max={95}
                      value={Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => onChangeToolConfig({ smudgeStrength: v / 100 })}
                    />
                  </>
                )}
                {toolConfig.activeTool === 'cloneStamp' && (
                  <StudioSlider
                    label="Clone Stamp Size"
                    min={6}
                    max={120}
                    value={toolConfig.cloneSize ?? 26}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ cloneSize: v })}
                  />
                )}
                {toolConfig.activeTool === 'spotHeal' && (
                  <StudioSlider
                    label="Remove / Heal Brush Size"
                    min={6}
                    max={120}
                    value={toolConfig.healSize ?? 28}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ healSize: v })}
                  />
                )}
                {toolConfig.activeTool === 'mixerBrush' && (
                  <StudioSlider
                    label="Mixer Brush Size"
                    min={6}
                    max={120}
                    value={toolConfig.mixerSize ?? 26}
                    formatValue={(v) => `${v}px`}
                    onChange={(v) => onChangeToolConfig({ mixerSize: v })}
                  />
                )}
                {toolConfig.activeTool === 'magicWand' && (
                  <StudioSlider
                    label="Wand Tolerance"
                    min={0}
                    max={120}
                    value={toolConfig.wandTolerance ?? 12}
                    onChange={(v) => onChangeToolConfig({ wandTolerance: v })}
                  />
                )}
                {(toolConfig.activeTool === 'freeTransform' ||
                  toolConfig.activeTool === 'perspectiveWarp' ||
                  toolConfig.activeTool === 'ikBone') && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {toolConfig.activeTool === 'freeTransform' &&
                      'Drag any of the 8 handles to resize X/Y, drag the top circle to rotate, or drag the yellow crosshair to set the joint pivot.'}
                    {toolConfig.activeTool === 'perspectiveWarp' &&
                      'Drag any magenta corner pin on the stage or use the Perspective X / Y sliders above.'}
                    {toolConfig.activeTool === 'ikBone' &&
                      'Drag any cyan IK tip ring to pull the entire connected bone chain smoothly.'}
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {/* === TAB 2: IN-APP STUDIO HSV COLOUR WHEEL & LINKED COLOUR POTS === */}
        {activeTab === 'colour' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Studio Colour Wheel &amp; Pots</h3>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Editing a linked pot updates every frame live.
                </p>
              </div>
              <button
                type="button"
                onClick={onAddColourPot}
                aria-label="Add Colour Pot"
                className="h-7 px-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Pot</span>
              </button>
            </div>

            {activePot && (
              <div className="p-2.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5">
                {/* Inline Custom In-App HSV Color Wheel (Zero Browser Picker) */}
                <StudioColorWheel
                  value={activePot.color}
                  onChange={(hex) => onUpdateColourPot(activePot.id, { color: hex })}
                  testId="inspector-color-wheel"
                  size={156}
                />

                <div className="space-y-1.5 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Colour Pot Name"
                      value={activePot.name}
                      onChange={(e) => onUpdateColourPot(activePot.id, { name: e.target.value })}
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="w-28 shrink-0">
                      <StudioSelect
                        ariaLabel="Colour Pot Type"
                        compact
                        value={activePot.type}
                        onChange={(v) =>
                          onUpdateColourPot(activePot.id, {
                            type: v as ColourPot['type'],
                            gradientEndColor: activePot.gradientEndColor || '#1E293B',
                          })
                        }
                        options={[
                          { value: 'solid', label: 'Solid' },
                          { value: 'linearGradient', label: 'Linear Grad' },
                          { value: 'radialGradient', label: 'Radial Grad' },
                        ]}
                      />
                    </div>
                  </div>
                </div>

                {activePot.type !== 'solid' && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-secondary)]">Gradient End</span>
                      <StudioColorButton
                        value={activePot.gradientEndColor || '#1E293B'}
                        onChange={(hex) => onUpdateColourPot(activePot.id, { gradientEndColor: hex })}
                        ariaLabel="Gradient End Color"
                        align="right"
                      />
                    </div>
                    <StudioSlider
                      label="Gradient Angle"
                      min={0}
                      max={360}
                      value={activePot.gradientAngle ?? 90}
                      formatValue={(v) => `${v}°`}
                      onChange={(v) => onUpdateColourPot(activePot.id, { gradientAngle: v })}
                    />
                  </div>
                )}

                <StudioSlider
                  label="Alpha"
                  min={5}
                  max={100}
                  value={Math.round(activePot.alpha * 100)}
                  formatValue={(v) => `${v}%`}
                  onChange={(v) => onUpdateColourPot(activePot.id, { alpha: v / 100 })}
                />
              </div>
            )}

            {/* Pot List */}
            <div className="space-y-1">
              {scene.palette.map((pot) => {
                const isSelected = pot.id === toolConfig.activeColorId;
                const swatchStyle: React.CSSProperties =
                  pot.type === 'solid'
                    ? { backgroundColor: pot.color, opacity: pot.alpha }
                    : {
                        background: `linear-gradient(${pot.gradientAngle ?? 90}deg, ${pot.color}, ${
                          pot.gradientEndColor || '#ffffff'
                        })`,
                        opacity: pot.alpha,
                      };
                return (
                  <div
                    key={pot.id}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded border transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] border-transparent hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ activeColorId: pot.id })}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left"
                    >
                      <span
                        className="w-6 h-6 rounded border border-black/20 dark:border-white/20 shrink-0"
                        style={swatchStyle}
                      />
                      <span className="text-xs text-[var(--text-primary)] truncate">{pot.name}</span>
                    </button>
                    {scene.palette.length > 2 && (
                      <button
                        type="button"
                        onClick={() => onDeleteColourPot(pot.id)}
                        aria-label={`Delete colour pot ${pot.name}`}
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* === TAB 3: LAYER / PEG TRANSFORM, EASING & FX === */}
        {activeTab === 'layer' && activeLayer && layerEval && (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)] truncate">{activeLayer.name}</h3>
              <p className="text-[11px] text-[var(--text-muted)] capitalize">
                {activeLayer.type} layer · Frame {currentFrame}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: 'x', label: 'Pos X', step: 1 },
                  { key: 'y', label: 'Pos Y', step: 1 },
                  { key: 'z', label: '3D Depth Z', step: 10 },
                  { key: 'rotation', label: 'Roll Z °', step: 1 },
                  { key: 'rotateX', label: '3D Pitch X °', step: 1 },
                  { key: 'rotateY', label: '3D Yaw Y °', step: 1 },
                  { key: 'scaleX', label: 'Scale X', step: 0.05 },
                  { key: 'scaleY', label: 'Scale Y', step: 0.05 },
                ] as const
              ).map((field) => (
                <label key={field.key} className="space-y-1">
                  <span className="text-[10px] text-[var(--text-muted)]">{field.label}</span>
                  <input
                    type="number"
                    disabled={isLocked}
                    step={field.step}
                    value={Number((layerEval.localTransform[field.key] ?? 0).toFixed(2))}
                    onChange={(e) =>
                      onUpdateLayerTransform({ [field.key]: Number(e.target.value) || 0 })
                    }
                    className="w-full h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-xs font-mono tabular-nums text-[var(--text-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-40"
                  />
                </label>
              ))}
            </div>

            <StudioSlider
              label="Layer Opacity"
              min={0}
              max={100}
              disabled={isLocked}
              value={Math.round(layerEval.localTransform.opacity * 100)}
              formatValue={(v) => `${v}%`}
              onChange={(v) => onUpdateLayerTransform({ opacity: v / 100 })}
            />

            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="space-y-1.5">
                <StudioSlider
                  label="Breakdown Pose Assistant"
                  min={-30}
                  max={130}
                  disabled={isLocked}
                  value={breakdownBias}
                  formatValue={(v) => `${v}%`}
                  onChange={setBreakdownBias}
                />
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => onApplyBreakdownPose(breakdownBias / 100)}
                  className="w-full h-7 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium disabled:opacity-40"
                >
                  Apply Breakdown Pose (F{currentFrame})
                </button>
              </div>

              <StudioToggle
                checked={Boolean(scene.masterController?.enabled)}
                onChange={(c) =>
                  onUpdateMasterController({
                    enabled: c,
                    targetLayerId: activeLayer.id,
                    name: `${activeLayer.name}_XY`,
                  })
                }
                label="On-Stage Master Controller Pad"
              />

              {activeLayer.type === 'drawing' && (
                <StudioToggle
                  checked={Boolean(currentKf?.shapeTween)}
                  disabled={isLocked}
                  onChange={() => onToggleShapeTween()}
                  label="Shape Morph Tween"
                />
              )}
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">Blend Mode</span>
              <StudioSelect
                ariaLabel="Blend Mode"
                disabled={isLocked}
                value={activeLayer.blendMode}
                onChange={(v) => onUpdateLayerBlendMode(v as BlendMode)}
                options={[
                  { value: 'source-over', label: 'Normal' },
                  { value: 'multiply', label: 'Multiply' },
                  { value: 'screen', label: 'Screen' },
                  { value: 'overlay', label: 'Overlay' },
                  { value: 'lighter', label: 'Add (Lighter)' },
                ]}
              />
            </div>

            {/* Keyframe Easing Curve */}
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Motion Easing Curve
                </span>
                <EasingPreviewSvg easing={activeEasing} />
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { type: 'linear', label: 'Linear', x1: 0, y1: 0, x2: 1, y2: 1 },
                    { type: 'easeIn', label: 'Ease In', x1: 0.42, y1: 0, x2: 1, y2: 1 },
                    { type: 'easeOut', label: 'Ease Out', x1: 0, y1: 0, x2: 0.58, y2: 1 },
                    { type: 'easeInOut', label: 'In-Out', x1: 0.42, y1: 0, x2: 0.58, y2: 1 },
                    { type: 'step', label: 'Hold', x1: 0, y1: 0, x2: 1, y2: 1 },
                  ] as Array<EasingCurve & { label: string }>
                ).map((preset) => (
                  <button
                    key={preset.type}
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateLayerEasing({
                        type: preset.type,
                        x1: preset.x1,
                        y1: preset.y1,
                        x2: preset.x2,
                        y2: preset.y2,
                      })
                    }
                    className={`h-7 rounded text-[11px] border disabled:opacity-40 ${
                      activeEasing.type === preset.type
                        ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                        : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* === TAB 4: HARMONY DRAWING SUBSTITUTION & LIBRARY === */}
        {activeTab === 'library' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Drawing Substitution</h3>
                <span className="text-[11px] font-mono text-[var(--accent)]">
                  Cell: {exposedId ?? 'Empty'}
                </span>
              </div>

              {activeLayer && activeLayer.type === 'drawing' ? (
                <>
                  {drawingIds.length > 0 && (
                    <div className="space-y-2">
                      <StudioSlider
                        ariaLabel="Drawing Substitution Slider"
                        min={0}
                        max={Math.max(0, drawingIds.length - 1)}
                        disabled={isLocked}
                        value={Math.max(0, exposedIndex)}
                        onChange={(v) => {
                          const id = drawingIds[Math.round(v)];
                          if (id) onSubstituteDrawing(id);
                        }}
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        {drawingIds.map((dId) => {
                          const cell = activeLayer.drawings[dId];
                          const isCur = dId === exposedId;
                          return (
                            <button
                              key={dId}
                              type="button"
                              disabled={isLocked}
                              onClick={() => onSubstituteDrawing(dId)}
                              className={`h-9 px-2 rounded border text-xs font-mono transition-colors truncate disabled:opacity-40 ${
                                isCur
                                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {dId} · {cell.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={onCreateBlankDrawing}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium disabled:opacity-40"
                    >
                      + Blank Cell
                    </button>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={onDuplicateDrawing}
                      className="h-8 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium disabled:opacity-40"
                    >
                      Duplicate Cell
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Select a Drawing layer to swap Drawing Substitutions.
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">Lip-Sync Phoneme Picker</h3>
              <div className="grid grid-cols-4 gap-1.5">
                {scene.library
                  .filter((t) => t.category === 'Mouth' && t.phoneme)
                  .map((mouth) => (
                    <button
                      key={mouth.id}
                      type="button"
                      disabled={isLocked}
                      onClick={() => onStampTemplate(mouth)}
                      className="h-9 rounded bg-[var(--bg-surface)] hover:bg-[var(--accent)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:text-[var(--accent-fg)] font-mono text-xs font-semibold transition-colors disabled:opacity-40"
                    >
                      {mouth.phoneme}
                    </button>
                  ))}
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Scene Library</h3>
                <button
                  type="button"
                  onClick={onSaveCurrentToLibrary}
                  className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px]"
                >
                  + Save Frame
                </button>
              </div>
              <div className="space-y-1.5">
                {scene.library.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-2 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">{tpl.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {tpl.category} · {tpl.strokes.length} vector obj
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => onStampTemplate(tpl)}
                      className="h-7 px-2.5 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[11px] font-medium shrink-0 disabled:opacity-40"
                    >
                      Insert
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
