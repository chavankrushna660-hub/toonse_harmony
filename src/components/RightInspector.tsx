import React, { useEffect, useRef, useState } from 'react';
import {
  Bone,
  BookOpen,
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
import {
  AnimationScene,
  BlendMode,
  BrushPreset,
  CloseGapLevel,
  ColourPot,
  DeformerType,
  EasingCurve,
  EffectType,
  LayerEffectConfig,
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
  onUpdateLayerEffect: (effect: LayerEffectConfig) => void;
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
  // === Selected Drawing Card, Rigging & 1-Tap Fill ===
  onSelectLayer?: (layerId: string) => void;
  onRenameLayer?: (layerId: string, name: string) => void;
  onDuplicateLayer?: (layerId: string) => void;
  onDeleteLayer?: (layerId: string) => void;
  onAddDrawingLayer?: () => void;
  onResetLayerTransform?: () => void;
  onOneTapFillSelected?: () => void;
  // === 3D Space, Single Object Merge, & Instant Keyframe Record ===
  hasLassoSelection?: boolean;
  onAddSelectedTo3DSpace?: () => void;
  onConvertLassoToSingleObject?: () => void;
  onInsertKeyframe?: () => void;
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
          ? 'bg-[#3B82F6]/20 border-[#3B82F6]'
          : 'bg-[#222226] border-[#34343B] hover:border-[#52525B]'
      }`}
    >
      <div className="flex items-center justify-between gap-1 mb-1">
        <span className="text-[11px] font-medium text-[#F4F4F5] truncate">{preset.name}</span>
        <span className="text-[9px] font-mono text-[#A1A1AA] shrink-0">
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
    <svg width="60" height="36" className="bg-[#1B1B1E] rounded border border-[#34343B] shrink-0">
      <polyline fill="none" stroke="#F59E0B" strokeWidth="2" points={pts.join(' ')} />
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
  onUpdateLayerEffect,
  onDeleteBone,
  onUpdateBoneAngle,
  onSetLayerDeformerMode,
  onInitLayerDeformer,
  onResetLayerDeformerPose,
  onRemoveLayerDeformer,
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
  onDuplicateLayer,
  onDeleteLayer,
  onAddDrawingLayer,
  onResetLayerTransform,
  onOneTapFillSelected,
  hasLassoSelection,
  onAddSelectedTo3DSpace,
  onConvertLassoToSingleObject,
  onInsertKeyframe,
}) => {
  const [breakdownBias, setBreakdownBias] = useState(50);
  const [slidersOpen, setSlidersOpen] = useState(true);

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
  const exposedIndex = exposedId ? drawingIds.indexOf(exposedId) : -1;

  const defaultFx: LayerEffectConfig = activeLayer?.effect ?? {
    type: 'blur',
    enabled: false,
    blurRadius: 6,
    shadowOffsetX: 6,
    shadowOffsetY: 8,
    shadowColor: '#000000',
    glowColor: '#F59E0B',
    glowStrength: 10,
    redScale: 1,
    greenScale: 1,
    blueScale: 1,
    alphaScale: 0.7,
  };

  return (
    <aside
      aria-label="Harmony Inspector Panels"
      className="w-full h-full bg-[#29292D] border-l border-[#161618] flex flex-col select-none overflow-hidden"
    >
      {/* Inspector Tab Bar */}
      <div
        role="tablist"
        aria-label="Inspector Sections"
        className="grid grid-cols-4 bg-[#222225] border-b border-[#161618] shrink-0"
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
                  ? 'border-[#3B82F6] text-white bg-[#29292D]'
                  : 'border-transparent text-[#9CA3AF] hover:text-white'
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
        {/* === SELECTED DRAWING CARD + X/Y TRANSFORM SLIDERS (Instant visibility on draw!) === */}
        {(activeTab === 'tool' || activeTab === 'layer') && activeLayer && layerEval && (
          <div
            data-testid="selected-drawing-card"
            className="p-2.5 rounded-lg bg-[#1F1F24] border border-[#3B82F6]/45 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7DD3FC]">
                Selected Drawing
              </span>
              {selectedStrokeCount > 0 && (
                <span className="text-[10px] font-mono text-[#38BDF8]">
                  {selectedStrokeCount} obj selected
                </span>
              )}
            </div>

            {/* Editable Drawing Name + Quick Actions */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Selected Drawing Name"
                data-testid="selected-drawing-name-input"
                value={activeLayer.name}
                onChange={(e) => onRenameLayer?.(activeLayer.id, e.target.value)}
                className="flex-1 min-w-0 h-7 px-2 rounded bg-[#161619] border border-[#3A3A44] text-xs font-medium text-white outline-none focus:border-[#38BDF8]"
              />
              {onAddDrawingLayer && (
                <button
                  type="button"
                  onClick={onAddDrawingLayer}
                  title="Add New Drawing Part"
                  aria-label="Add New Drawing Part"
                  className="h-7 px-2 rounded bg-[#2563EB] hover:bg-[#3B82F6] text-white text-[10px] font-semibold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>Part</span>
                </button>
              )}
            </div>

            {/* Duplicate / Delete / 1-Tap Fill Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="selected-drawing-duplicate-btn"
                onClick={() =>
                  selectedStrokeCount > 0
                    ? onDuplicateSelectedStrokes()
                    : onDuplicateLayer?.(activeLayer.id)
                }
                className="h-7 rounded bg-[#2E2E36] hover:bg-[#3E3E48] text-[#F4F4F5] text-[10px] font-medium flex items-center justify-center gap-1"
              >
                <Copy className="w-3 h-3 text-[#60A5FA]" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                data-testid="selected-drawing-delete-btn"
                onClick={() =>
                  selectedStrokeCount > 0
                    ? onDeleteSelectedStrokes()
                    : onDeleteLayer?.(activeLayer.id)
                }
                className="h-7 rounded bg-[#DC2626]/20 hover:bg-[#DC2626]/35 text-[#FCA5A5] text-[10px] font-medium flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Delete</span>
              </button>
              {activeLayer.type === 'drawing' && onOneTapFillSelected && (
                <button
                  type="button"
                  data-testid="one-tap-fill-btn"
                  onClick={onOneTapFillSelected}
                  className="h-7 rounded bg-[#0284C7]/25 hover:bg-[#0284C7]/45 border border-[#38BDF8]/40 text-[#7DD3FC] text-[10px] font-medium flex items-center justify-center gap-1"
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
                  data-testid="add-to-3d-space-btn"
                  onClick={onAddSelectedTo3DSpace}
                  className="h-7 px-2 rounded bg-[#0E7490] hover:bg-[#0891B2] text-white text-[10px] font-semibold truncate"
                >
                  Add to 3D Space
                </button>
              )}
              {onConvertLassoToSingleObject && (
                <button
                  type="button"
                  data-testid="merge-single-object-btn"
                  onClick={onConvertLassoToSingleObject}
                  className={`h-7 px-2 rounded text-[10px] font-semibold truncate transition-colors ${
                    hasLassoSelection || selectedStrokeCount >= 2
                      ? 'bg-[#16A34A] hover:bg-[#22C55E] text-white'
                      : 'bg-[#2A2B33] hover:bg-[#383A46] text-[#D4D4D8] border border-[#3F414E]'
                  }`}
                >
                  Merge to 1 Object
                </button>
              )}
            </div>

            {onInsertKeyframe && (
              <button
                type="button"
                data-testid="selected-record-kf-btn"
                onClick={onInsertKeyframe}
                className="w-full h-7 rounded bg-[#B45309]/35 hover:bg-[#D97706]/50 border border-[#F59E0B]/45 text-[#FDE68A] text-[10px] font-semibold"
              >
                Record Animation Keyframe (F{currentFrame})
              </button>
            )}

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
                  className="px-2 py-1.5 rounded bg-[#18181C] border border-[#FACC15]/40 text-[10px] space-y-0.5"
                >
                  {parentLayer && (
                    <div className="flex items-center gap-1 text-[#FDE047]">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        Rigged Child of <strong>{parentLayer.name}</strong> (Cannot Detach)
                      </span>
                    </div>
                  )}
                  {childLayers.length > 0 && (
                    <div className="text-[#4ADE80] truncate">
                      Rig Parent → {childLayers.map((c) => c.name).join(', ')}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Quick Drawing Parts Switcher (so user can select & rig multiple drawings easily) */}
            {scene.layers.filter((l) => l.type === 'drawing' || l.type === 'image').length > 1 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {scene.layers
                  .filter((l) => l.type === 'drawing' || l.type === 'image')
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
                            ? 'bg-[#3B82F6] border-[#60A5FA] text-white font-semibold'
                            : 'bg-[#18181B] border-[#34343B] text-[#A1A1AA] hover:text-white'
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
            <div className="pt-1.5 border-t border-[#32323A] space-y-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSlidersOpen((v) => !v)}
                  className="text-[11px] font-semibold text-[#E4E4E7] hover:text-white"
                >
                  {slidersOpen ? '▾' : '▸'} Transform Sliders (X / Y)
                </button>
                <button
                  type="button"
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
                  className="text-[10px] text-[#A1A1AA] hover:text-white flex items-center gap-0.5"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              {slidersOpen && (
                <div className="space-y-2">
                  {/* Move X & Y (locked on rigged child to prevent detaching from parent bone) */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Move X {activeLayer.rigLocked ? '(Rig)' : ''}</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.x)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Move X"
                        data-testid="slider-move-x"
                        min={-480}
                        max={480}
                        step={1}
                        disabled={Boolean(activeLayer.rigLocked)}
                        value={Math.round(layerEval.localTransform.x)}
                        onChange={(e) => onUpdateLayerTransform({ x: Number(e.target.value) })}
                        className="studio-slider w-full disabled:opacity-40"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Move Y {activeLayer.rigLocked ? '(Rig)' : ''}</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.y)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Move Y"
                        data-testid="slider-move-y"
                        min={-300}
                        max={300}
                        step={1}
                        disabled={Boolean(activeLayer.rigLocked)}
                        value={Math.round(layerEval.localTransform.y)}
                        onChange={(e) => onUpdateLayerTransform({ y: Number(e.target.value) })}
                        className="studio-slider w-full disabled:opacity-40"
                      />
                    </label>
                  </div>

                  {/* Rotate */}
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Rotate</span>
                      <span className="font-mono text-[#E4E4E7]">
                        {Math.round(layerEval.localTransform.rotation)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Transform Rotate"
                      data-testid="slider-rotate"
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.round(layerEval.localTransform.rotation)}
                      onChange={(e) => onUpdateLayerTransform({ rotation: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>

                  {/* Scale X & Y */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Scale X</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Number(layerEval.localTransform.scaleX).toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Scale X"
                        data-testid="slider-scale-x"
                        min={10}
                        max={300}
                        step={1}
                        value={Math.round(layerEval.localTransform.scaleX * 100)}
                        onChange={(e) =>
                          onUpdateLayerTransform({ scaleX: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Scale Y</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Number(layerEval.localTransform.scaleY).toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Scale Y"
                        data-testid="slider-scale-y"
                        min={10}
                        max={300}
                        step={1}
                        value={Math.round(layerEval.localTransform.scaleY * 100)}
                        onChange={(e) =>
                          onUpdateLayerTransform({ scaleY: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  </div>

                  {/* Skew X & Y */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Skew X</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.skewX || 0)}°
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Skew X"
                        data-testid="slider-skew-x"
                        min={-60}
                        max={60}
                        step={1}
                        value={Math.round(layerEval.localTransform.skewX || 0)}
                        onChange={(e) => onUpdateLayerTransform({ skewX: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Skew Y</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.skewY || 0)}°
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Skew Y"
                        data-testid="slider-skew-y"
                        min={-60}
                        max={60}
                        step={1}
                        value={Math.round(layerEval.localTransform.skewY || 0)}
                        onChange={(e) => onUpdateLayerTransform({ skewY: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </label>
                  </div>

                  {/* Perspective X & Y */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Perspective X</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.perspectiveX || 0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Perspective X"
                        data-testid="slider-persp-x"
                        min={-100}
                        max={100}
                        step={1}
                        value={Math.round(layerEval.localTransform.perspectiveX || 0)}
                        onChange={(e) =>
                          onUpdateLayerTransform({ perspectiveX: Number(e.target.value) })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                        <span>Perspective Y</span>
                        <span className="font-mono text-[#E4E4E7]">
                          {Math.round(layerEval.localTransform.perspectiveY || 0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Transform Perspective Y"
                        data-testid="slider-persp-y"
                        min={-100}
                        max={100}
                        step={1}
                        value={Math.round(layerEval.localTransform.perspectiveY || 0)}
                        onChange={(e) =>
                          onUpdateLayerTransform({ perspectiveY: Number(e.target.value) })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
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
              <h3 className="text-xs font-semibold text-white">Tool Properties</h3>
              <span className="text-[11px] font-mono text-[#60A5FA] capitalize">
                {toolConfig.activeTool}
              </span>
            </div>

            {/* Brush / Pencil Size & Dynamics */}
            {(toolConfig.activeTool === 'brush' ||
              toolConfig.activeTool === 'pencil' ||
              toolConfig.activeTool === 'polyline' ||
              toolConfig.activeTool === 'line' ||
              toolConfig.activeTool === 'rectangle' ||
              toolConfig.activeTool === 'ellipse') && (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Maximum Size</span>
                    <span className="font-mono tabular-nums">
                      {toolConfig.activeTool === 'brush'
                        ? toolConfig.brushSize
                        : toolConfig.pencilSize}
                      px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={80}
                    value={
                      toolConfig.activeTool === 'brush'
                        ? toolConfig.brushSize
                        : toolConfig.pencilSize
                    }
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onChangeToolConfig(
                        toolConfig.activeTool === 'brush' ? { brushSize: v } : { pencilSize: v }
                      );
                    }}
                    className="studio-slider w-full"
                  />
                </label>

                {toolConfig.activeTool === 'brush' && (
                  <>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Minimum Size (Taper)</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(toolConfig.minSizeRatio * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={Math.round(toolConfig.minSizeRatio * 100)}
                        onChange={(e) =>
                          onChangeToolConfig({ minSizeRatio: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Contour Smoothing</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(toolConfig.smoothing * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(toolConfig.smoothing * 100)}
                        onChange={(e) =>
                          onChangeToolConfig({ smoothing: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  </>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Opacity</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(toolConfig.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(toolConfig.opacity * 100)}
                    onChange={(e) =>
                      onChangeToolConfig({ opacity: Number(e.target.value) / 100 })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                {(toolConfig.activeTool === 'brush' || toolConfig.activeTool === 'pencil') && (
                  <>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Pull-String Stabilizer</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(toolConfig.stabilizer * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(toolConfig.stabilizer * 100)}
                        onChange={(e) =>
                          onChangeToolConfig({ stabilizer: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>

                    <div className="space-y-1">
                      <span className="text-[11px] text-[#D4D4D8]">Symmetry Mirror</span>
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
                                ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                                : 'bg-[#222226] border-[#383840] text-[#A1A1AA]'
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
                  <label className="flex items-center justify-between py-1 cursor-pointer">
                    <span className="text-[11px] text-[#D4D4D8]">Stylus / Velocity Pressure</span>
                    <input
                      type="checkbox"
                      checked={toolConfig.usePressure}
                      onChange={(e) => onChangeToolConfig({ usePressure: e.target.checked })}
                      className="accent-[#3B82F6] w-4 h-4"
                    />
                  </label>
                )}

                {(toolConfig.activeTool === 'rectangle' || toolConfig.activeTool === 'ellipse') && (
                  <label className="flex items-center justify-between py-1 cursor-pointer">
                    <span className="text-[11px] text-[#D4D4D8]">Auto-Fill Shape</span>
                    <input
                      type="checkbox"
                      checked={toolConfig.shapeFillEnabled}
                      onChange={(e) => onChangeToolConfig({ shapeFillEnabled: e.target.checked })}
                      className="accent-[#3B82F6] w-4 h-4"
                    />
                  </label>
                )}

                {toolConfig.activeTool === 'brush' && (
                  <div className="space-y-1.5 pt-2 border-t border-[#36363C]">
                    <div className="text-[11px] font-semibold text-[#D4D4D8]">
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

            {/* Photoshop Vector Liquify Brush Settings */}
            {toolConfig.activeTool === 'liquify' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[#D4D4D8]">Liquify Mode</span>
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
                            ? 'bg-[#38BDF8] border-[#7DD3FC] text-black font-semibold'
                            : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Brush Radius</span>
                    <span className="font-mono tabular-nums">{toolConfig.liquifyRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={220}
                    value={toolConfig.liquifyRadius}
                    onChange={(e) => onChangeToolConfig({ liquifyRadius: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Warp Strength</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(toolConfig.liquifyStrength * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(toolConfig.liquifyStrength * 100)}
                    onChange={(e) =>
                      onChangeToolConfig({ liquifyStrength: Number(e.target.value) / 100 })
                    }
                    className="studio-slider w-full"
                  />
                </label>
                <p className="text-[11px] text-[#A1A1AA]">
                  Drag across any vector artwork to sculpt, twirl, bloat, or smooth contours like clay.
                </p>
              </div>
            )}

            {/* Paint Bucket Settings */}
            {toolConfig.activeTool === 'paint' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[#D4D4D8]">Paint Mode</span>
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
                            ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                            : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] text-[#D4D4D8]">Auto-Close Gap</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['none', 'small', 'medium', 'large'] as CloseGapLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onChangeToolConfig({ closeGapLevel: lvl })}
                        className={`h-7 rounded text-[11px] capitalize border ${
                          toolConfig.closeGapLevel === lvl
                            ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                            : 'bg-[#222226] border-[#383840] text-[#A1A1AA]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-[11px] text-[#D4D4D8]">
                    Read Line Art → Paint Colour Art
                  </span>
                  <input
                    type="checkbox"
                    checked={toolConfig.paintUsesLineArt}
                    onChange={(e) => onChangeToolConfig({ paintUsesLineArt: e.target.checked })}
                    className="accent-[#3B82F6] w-4 h-4"
                  />
                </label>
              </div>
            )}

            {/* Eraser Settings */}
            {toolConfig.activeTool === 'eraser' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                  <span>Eraser Size</span>
                  <span className="font-mono tabular-nums">{toolConfig.eraserSize}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={100}
                  value={toolConfig.eraserSize}
                  onChange={(e) => onChangeToolConfig({ eraserSize: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            )}

            {/* Text Tool Settings */}
            {toolConfig.activeTool === 'text' && (
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#D4D4D8]">Text Label</span>
                  <input
                    type="text"
                    value={toolConfig.textContent}
                    onChange={(e) => onChangeToolConfig({ textContent: e.target.value })}
                    className="w-full h-8 px-2 rounded bg-[#1B1B1E] border border-[#383840] text-xs text-white outline-none focus:border-[#3B82F6]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Font Size</span>
                    <span className="font-mono tabular-nums">{toolConfig.textFontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={120}
                    value={toolConfig.textFontSize}
                    onChange={(e) => onChangeToolConfig({ textFontSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            )}

            {/* Select / Contour Tool Actions */}
            {(toolConfig.activeTool === 'select' ||
              toolConfig.activeTool === 'contour' ||
              toolConfig.activeTool === 'centerline') && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#A1A1AA]">
                  {toolConfig.activeTool === 'select'
                    ? `${selectedStrokeCount} vector object(s) selected.`
                    : 'Click a stroke to reveal its control vertices, then drag any vertex directly.'}
                </p>
                {selectedStrokeCount > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onDuplicateSelectedStrokes}
                      className="h-8 rounded bg-[#35353C] hover:bg-[#45454F] text-white text-xs flex items-center justify-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDeleteSelectedStrokes}
                      className="h-8 rounded bg-[#DC2626]/20 hover:bg-[#DC2626]/35 text-[#FCA5A5] text-xs flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Bone / Game Bone / Harmony 25 Shape-Aware Rig Settings */}
            {toolConfig.activeTool === 'bone' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="text-[11px] text-[#D4D4D8]">Harmony Bone Algorithm</span>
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
                            ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                            : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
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
                        ? 'bg-[#22C55E] border-[#4ADE80] text-black font-semibold'
                        : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                    }`}
                  >
                    Pose Rig
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToolConfig({ boneMode: 'setup' })}
                    className={`h-8 rounded text-xs font-medium border ${
                      toolConfig.boneMode === 'setup'
                        ? 'bg-[#F59E0B] border-[#FBBF24] text-black font-semibold'
                        : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                    }`}
                  >
                    Setup Bones
                  </button>
                </div>
                <p className="text-[11px] text-[#A1A1AA]">
                  {toolConfig.boneMode === 'setup'
                    ? 'Drag on the stage to create linked deformation bones.'
                    : 'Drag white bone tips on the stage or adjust sliders below. Shape-Aware prevents joint pinching.'}
                </p>

                {activeLayer && activeLayer.bones.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-[#36363C]">
                    {activeLayer.bones.map((bone) => {
                      const angle = Math.round(layerEval?.boneAngles[bone.id] ?? 0);
                      return (
                        <div
                          key={bone.id}
                          className="p-2 rounded bg-[#222226] border border-[#34343B] space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 text-[11px] font-medium text-white">
                              <Bone className="w-3.5 h-3.5 text-[#22C55E]" />
                              {bone.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteBone(bone.id)}
                              aria-label={`Delete bone ${bone.name}`}
                              className="text-[#71717A] hover:text-[#EF4444]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={-120}
                              max={120}
                              value={angle}
                              onChange={(e) => onUpdateBoneAngle(bone.id, Number(e.target.value))}
                              className="studio-slider flex-1"
                            />
                            <span className="w-9 text-right font-mono tabular-nums text-[11px] text-[#E4E4E7]">
                              {angle}°
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#71717A] py-2">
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
                <p className="text-[11px] text-[#A1A1AA]">
                  {toolConfig.activeTool === 'curveDeform' &&
                    'Harmony Curve Deformer: bend limbs/hair along a smooth Cubic Bezier spine.'}
                  {toolConfig.activeTool === 'envelopeDeform' &&
                    'Harmony Envelope Deformer: reshape contours with an 8-point perimeter cage.'}
                  {toolConfig.activeTool === 'meshWarp' &&
                    'Free Form / Mesh Warp: drag bilinear lattice vertices to warp artwork.'}
                  {toolConfig.activeTool === 'puppetWarp' &&
                    'Photoshop Puppet / Animate Asset Warp: place pins and drag for MLS organic bending.'}
                </p>

                {toolConfig.activeTool === 'curveDeform' && activeLayer && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInitLayerDeformer(activeLayer.id, 'curve')}
                      className="h-8 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11px] font-medium"
                    >
                      {activeLayer.curveDeformer ? 'Rebuild Curve' : 'Create Curve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetLayerDeformerPose('curve')}
                      className="h-8 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px]"
                    >
                      Reset Pose
                    </button>
                    {activeLayer.curveDeformer && (
                      <button
                        type="button"
                        onClick={() => onRemoveLayerDeformer('curve')}
                        className="col-span-2 h-7 rounded bg-[#DC2626]/20 text-[#FCA5A5] text-[11px]"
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
                      onClick={() => onInitLayerDeformer(activeLayer.id, 'envelope')}
                      className="h-8 rounded bg-[#EC4899] hover:bg-[#DB2777] text-white text-[11px] font-medium"
                    >
                      {activeLayer.envelopeDeformer ? 'Rebuild Cage' : 'Create Cage'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetLayerDeformerPose('envelope')}
                      className="h-8 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px]"
                    >
                      Reset Pose
                    </button>
                    {activeLayer.envelopeDeformer && (
                      <button
                        type="button"
                        onClick={() => onRemoveLayerDeformer('envelope')}
                        className="col-span-2 h-7 rounded bg-[#DC2626]/20 text-[#FCA5A5] text-[11px]"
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
                          onClick={() => onInitLayerDeformer(activeLayer.id, 'mesh', sz)}
                          className={`h-7 rounded text-[11px] border ${
                            activeLayer.meshWarp?.cols === sz
                              ? 'bg-[#06B6D4] border-[#22D3EE] text-black font-semibold'
                              : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                          }`}
                        >
                          {sz}×{sz} Grid
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onResetLayerDeformerPose('mesh')}
                        className="h-7 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px]"
                      >
                        Reset Mesh
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveLayerDeformer('mesh')}
                        className="h-7 rounded bg-[#DC2626]/20 text-[#FCA5A5] text-[11px]"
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
                            ? 'bg-[#F59E0B] border-[#FBBF24] text-black font-semibold'
                            : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                        }`}
                      >
                        Add / Drag Pins
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeToolConfig({ puppetMode: 'posePin' })}
                        className={`h-8 rounded text-[11px] font-medium border ${
                          toolConfig.puppetMode === 'posePin'
                            ? 'bg-[#22C55E] border-[#4ADE80] text-black font-semibold'
                            : 'bg-[#222226] border-[#383840] text-[#D4D4D8]'
                        }`}
                      >
                        Pose Only
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-[#A1A1AA]">
                      Active Pins: {activeLayer.puppetPins?.length ?? 0}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onResetLayerDeformerPose('puppet')}
                        className="h-7 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px]"
                      >
                        Reset Pins
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveLayerDeformer('puppet')}
                        className="h-7 rounded bg-[#DC2626]/20 text-[#FCA5A5] text-[11px]"
                      >
                        Clear All Pins
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pro Retouch / Selection / IK / Transform Tool Quick Settings (Fixes blank Tool Properties panel) */}
            {(toolConfig.activeTool === 'smudge' ||
              toolConfig.activeTool === 'cloneStamp' ||
              toolConfig.activeTool === 'spotHeal' ||
              toolConfig.activeTool === 'mixerBrush' ||
              toolConfig.activeTool === 'magicWand' ||
              toolConfig.activeTool === 'freeTransform' ||
              toolConfig.activeTool === 'perspectiveWarp' ||
              toolConfig.activeTool === 'ikBone') && (
              <div className="space-y-2.5 p-2 rounded bg-[#222226] border border-[#34343B]">
                {toolConfig.activeTool === 'smudge' && (
                  <>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Smudge Size</span>
                        <span className="font-mono">{toolConfig.smudgeSize ?? 26}px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={120}
                        value={toolConfig.smudgeSize ?? 26}
                        onChange={(e) => onChangeToolConfig({ smudgeSize: Number(e.target.value) })}
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                        <span>Smudge Strength</span>
                        <span className="font-mono">
                          {Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={95}
                        value={Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}
                        onChange={(e) =>
                          onChangeToolConfig({ smudgeStrength: Number(e.target.value) / 100 })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  </>
                )}
                {toolConfig.activeTool === 'cloneStamp' && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>Clone Stamp Size</span>
                      <span className="font-mono">{toolConfig.cloneSize ?? 26}px</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={120}
                      value={toolConfig.cloneSize ?? 26}
                      onChange={(e) => onChangeToolConfig({ cloneSize: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>
                )}
                {toolConfig.activeTool === 'spotHeal' && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>Remove / Heal Brush Size</span>
                      <span className="font-mono">{toolConfig.healSize ?? 28}px</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={120}
                      value={toolConfig.healSize ?? 28}
                      onChange={(e) => onChangeToolConfig({ healSize: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>
                )}
                {toolConfig.activeTool === 'mixerBrush' && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>Mixer Brush Size</span>
                      <span className="font-mono">{toolConfig.mixerSize ?? 26}px</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={120}
                      value={toolConfig.mixerSize ?? 26}
                      onChange={(e) => onChangeToolConfig({ mixerSize: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>
                )}
                {toolConfig.activeTool === 'magicWand' && (
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                      <span>Wand Tolerance</span>
                      <span className="font-mono">{toolConfig.wandTolerance ?? 12}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      value={toolConfig.wandTolerance ?? 12}
                      onChange={(e) => onChangeToolConfig({ wandTolerance: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                  </label>
                )}
                {(toolConfig.activeTool === 'freeTransform' ||
                  toolConfig.activeTool === 'perspectiveWarp' ||
                  toolConfig.activeTool === 'ikBone') && (
                  <p className="text-[11px] text-[#A1A1AA]">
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

        {/* === TAB 2: HARMONY LINKED COLOUR PALETTE === */}
        {activeTab === 'colour' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-white">Linked Colour Pots</h3>
                <p className="text-[10px] text-[#A1A1AA]">
                  Editing a pot updates every linked frame live.
                </p>
              </div>
              <button
                type="button"
                onClick={onAddColourPot}
                aria-label="Add Colour Pot"
                className="h-7 px-2 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11px] font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Pot</span>
              </button>
            </div>

            {/* Active Colour Pot Live Editor */}
            {activePot && (
              <div className="p-2.5 rounded-md bg-[#222226] border border-[#3A3A42] space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Active Pot Color Picker"
                    value={activePot.color}
                    onChange={(e) => onUpdateColourPot(activePot.id, { color: e.target.value })}
                    className="w-9 h-9 rounded border border-[#52525B] bg-transparent cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <input
                      type="text"
                      aria-label="Colour Pot Name"
                      value={activePot.name}
                      onChange={(e) => onUpdateColourPot(activePot.id, { name: e.target.value })}
                      className="w-full h-6 px-1.5 rounded bg-[#1B1B1E] border border-[#34343B] text-xs text-white outline-none focus:border-[#3B82F6]"
                    />
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Colour Pot Type"
                        value={activePot.type}
                        onChange={(e) =>
                          onUpdateColourPot(activePot.id, {
                            type: e.target.value as ColourPot['type'],
                            gradientEndColor: activePot.gradientEndColor || '#1E293B',
                          })
                        }
                        className="h-6 bg-[#1B1B1E] border border-[#34343B] rounded px-1 text-[10px] text-[#D4D4D8]"
                      >
                        <option value="solid">Solid</option>
                        <option value="linearGradient">Linear Grad</option>
                        <option value="radialGradient">Radial Grad</option>
                      </select>
                      <span className="text-[10px] font-mono text-[#A1A1AA] uppercase">
                        {activePot.color}
                      </span>
                    </div>
                  </div>
                </div>

                {activePot.type !== 'solid' && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[11px] text-[#A1A1AA]">End:</span>
                    <input
                      type="color"
                      aria-label="Gradient End Color"
                      value={activePot.gradientEndColor || '#1E293B'}
                      onChange={(e) =>
                        onUpdateColourPot(activePot.id, { gradientEndColor: e.target.value })
                      }
                      className="w-7 h-6 rounded border border-[#52525B] bg-transparent cursor-pointer"
                    />
                    <input
                      type="range"
                      min={0}
                      max={360}
                      value={activePot.gradientAngle ?? 90}
                      onChange={(e) =>
                        onUpdateColourPot(activePot.id, { gradientAngle: Number(e.target.value) })
                      }
                      className="studio-slider flex-1"
                    />
                  </div>
                )}

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                    <span>Alpha</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(activePot.alpha * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={Math.round(activePot.alpha * 100)}
                    onChange={(e) =>
                      onUpdateColourPot(activePot.id, { alpha: Number(e.target.value) / 100 })
                    }
                    className="studio-slider w-full"
                  />
                </label>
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
                        ? 'bg-[#3B82F6]/20 border-[#3B82F6]'
                        : 'bg-[#222226] border-transparent hover:border-[#3F3F46]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ activeColorId: pot.id })}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left"
                    >
                      <span
                        className="w-6 h-6 rounded border border-white/20 shrink-0"
                        style={swatchStyle}
                      />
                      <span className="text-xs text-[#F4F4F5] truncate">{pot.name}</span>
                    </button>
                    {scene.palette.length > 2 && (
                      <button
                        type="button"
                        onClick={() => onDeleteColourPot(pot.id)}
                        aria-label={`Delete colour pot ${pot.name}`}
                        className="text-[#71717A] hover:text-[#EF4444] p-1"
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
              <h3 className="text-xs font-semibold text-white truncate">{activeLayer.name}</h3>
              <p className="text-[11px] text-[#A1A1AA] capitalize">
                {activeLayer.type} layer · Frame {currentFrame}
              </p>
            </div>

            {/* Numeric Transform Grid (2D + 3D Multiplane) */}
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
                  <span className="text-[10px] text-[#A1A1AA]">{field.label}</span>
                  <input
                    type="number"
                    step={field.step}
                    value={Number((layerEval.localTransform[field.key] ?? 0).toFixed(2))}
                    onChange={(e) =>
                      onUpdateLayerTransform({ [field.key]: Number(e.target.value) || 0 })
                    }
                    className="w-full h-7 px-2 rounded bg-[#1B1B1E] border border-[#34343B] text-xs font-mono tabular-nums text-white outline-none focus:border-[#3B82F6]"
                  />
                </label>
              ))}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[#D4D4D8]">
                <span>Layer Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(layerEval.localTransform.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(layerEval.localTransform.opacity * 100)}
                onChange={(e) =>
                  onUpdateLayerTransform({ opacity: Number(e.target.value) / 100 })
                }
                className="studio-slider w-full"
              />
            </label>

            {/* Harmony 25 Breakdown Pose Assistant + Master Controller + Shape Tween */}
            <div className="pt-2 border-t border-[#36363C] space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#D4D4D8]">Breakdown Pose Assistant</span>
                  <span className="font-mono text-[#F59E0B]">{breakdownBias}%</span>
                </div>
                <input
                  type="range"
                  min={-30}
                  max={130}
                  value={breakdownBias}
                  onChange={(e) => setBreakdownBias(Number(e.target.value))}
                  className="studio-slider w-full"
                />
                <button
                  type="button"
                  onClick={() => onApplyBreakdownPose(breakdownBias / 100)}
                  className="w-full h-7 rounded bg-[#35353C] hover:bg-[#44444E] text-[#E4E4E7] text-[11px] font-medium"
                >
                  Apply Breakdown Pose (F{currentFrame})
                </button>
              </div>

              <label className="flex items-center justify-between py-0.5 cursor-pointer">
                <span className="text-[11px] text-[#D4D4D8]">On-Stage Master Controller Pad</span>
                <input
                  type="checkbox"
                  checked={Boolean(scene.masterController?.enabled)}
                  onChange={(e) =>
                    onUpdateMasterController({
                      enabled: e.target.checked,
                      targetLayerId: activeLayer.id,
                      name: `${activeLayer.name}_XY`,
                    })
                  }
                  className="accent-[#F59E0B] w-4 h-4"
                />
              </label>

              {activeLayer.type === 'drawing' && (
                <label className="flex items-center justify-between py-0.5 cursor-pointer">
                  <span className="text-[11px] text-[#34D399]">Adobe Animate Shape Morph Tween</span>
                  <input
                    type="checkbox"
                    checked={Boolean(currentKf?.shapeTween)}
                    onChange={onToggleShapeTween}
                    className="accent-[#10B981] w-4 h-4"
                  />
                </label>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] text-[#D4D4D8]">Blend Mode</span>
              <select
                value={activeLayer.blendMode}
                onChange={(e) => onUpdateLayerBlendMode(e.target.value as BlendMode)}
                className="w-full h-8 px-2 rounded bg-[#1B1B1E] border border-[#34343B] text-xs text-white"
              >
                <option value="source-over">Normal</option>
                <option value="multiply">Multiply</option>
                <option value="screen">Screen</option>
                <option value="overlay">Overlay</option>
                <option value="lighter">Add (Lighter)</option>
              </select>
            </label>

            {/* Keyframe Easing Curve */}
            <div className="pt-2 border-t border-[#36363C] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#D4D4D8]">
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
                    onClick={() =>
                      onUpdateLayerEasing({
                        type: preset.type,
                        x1: preset.x1,
                        y1: preset.y1,
                        x2: preset.x2,
                        y2: preset.y2,
                      })
                    }
                    className={`h-7 rounded text-[11px] border ${
                      activeEasing.type === preset.type
                        ? 'bg-[#F59E0B] border-[#FBBF24] text-black font-semibold'
                        : 'bg-[#222226] border-[#34343B] text-[#D4D4D8]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Layer FX Node Settings */}
            {activeLayer.type === 'drawing' && (
              <div className="pt-2 border-t border-[#36363C] space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[11px] font-semibold text-[#D4D4D8]">
                    Layer FX (Blur / Glow / Shadow)
                  </span>
                  <input
                    type="checkbox"
                    checked={defaultFx.enabled}
                    onChange={(e) =>
                      onUpdateLayerEffect({ ...defaultFx, enabled: e.target.checked })
                    }
                    className="accent-[#A855F7] w-4 h-4"
                  />
                </label>

                {defaultFx.enabled && (
                  <div className="space-y-2 p-2 rounded bg-[#222226] border border-[#34343B]">
                    <select
                      aria-label="Effect Type"
                      value={defaultFx.type}
                      onChange={(e) =>
                        onUpdateLayerEffect({ ...defaultFx, type: e.target.value as EffectType })
                      }
                      className="w-full h-7 px-2 rounded bg-[#1B1B1E] border border-[#34343B] text-xs text-white"
                    >
                      <option value="blur">Gaussian Blur</option>
                      <option value="shadow">Drop Shadow</option>
                      <option value="glow">Outer Glow</option>
                      <option value="hueSat">Hue / Saturation / Contrast</option>
                      <option value="colorScale">Color Scale</option>
                      <option value="transparency">Transparency FX</option>
                    </select>

                    {defaultFx.type === 'hueSat' && (
                      <div className="space-y-2">
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                            <span>Hue Rotate</span>
                            <span className="font-mono">{defaultFx.hueRotate ?? 0}°</span>
                          </div>
                          <input
                            type="range"
                            min={-180}
                            max={180}
                            value={defaultFx.hueRotate ?? 0}
                            onChange={(e) =>
                              onUpdateLayerEffect({ ...defaultFx, hueRotate: Number(e.target.value) })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                            <span>Saturation</span>
                            <span className="font-mono">
                              {Math.round((defaultFx.saturate ?? 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={200}
                            value={Math.round((defaultFx.saturate ?? 1) * 100)}
                            onChange={(e) =>
                              onUpdateLayerEffect({
                                ...defaultFx,
                                saturate: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                            <span>Contrast</span>
                            <span className="font-mono">
                              {Math.round((defaultFx.contrast ?? 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={50}
                            max={200}
                            value={Math.round((defaultFx.contrast ?? 1) * 100)}
                            onChange={(e) =>
                              onUpdateLayerEffect({
                                ...defaultFx,
                                contrast: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                      </div>
                    )}

                    {(defaultFx.type === 'blur' || defaultFx.type === 'shadow') && (
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                          <span>Blur Radius</span>
                          <span className="font-mono">{defaultFx.blurRadius}px</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={30}
                          value={defaultFx.blurRadius}
                          onChange={(e) =>
                            onUpdateLayerEffect({ ...defaultFx, blurRadius: Number(e.target.value) })
                          }
                          className="studio-slider w-full"
                        />
                      </label>
                    )}

                    {defaultFx.type === 'glow' && (
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={defaultFx.glowColor}
                          onChange={(e) =>
                            onUpdateLayerEffect({ ...defaultFx, glowColor: e.target.value })
                          }
                          className="w-7 h-7 rounded bg-transparent border border-[#52525B]"
                        />
                        <input
                          type="range"
                          min={2}
                          max={24}
                          value={defaultFx.glowStrength}
                          onChange={(e) =>
                            onUpdateLayerEffect({
                              ...defaultFx,
                              glowStrength: Number(e.target.value),
                            })
                          }
                          className="studio-slider flex-1"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* === TAB 4: HARMONY DRAWING SUBSTITUTION & LIBRARY === */}
        {activeTab === 'library' && (
          <div className="space-y-4">
            {/* Drawing Substitution */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">Drawing Substitution</h3>
                <span className="text-[11px] font-mono text-[#60A5FA]">
                  Cell: {exposedId ?? 'Empty'}
                </span>
              </div>

              {activeLayer && activeLayer.type === 'drawing' ? (
                <>
                  {drawingIds.length > 0 && (
                    <div className="space-y-2">
                      <input
                        type="range"
                        aria-label="Drawing Substitution Slider"
                        min={0}
                        max={Math.max(0, drawingIds.length - 1)}
                        value={Math.max(0, exposedIndex)}
                        onChange={(e) =>
                          onSubstituteDrawing(drawingIds[Number(e.target.value)])
                        }
                        className="studio-slider w-full"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        {drawingIds.map((dId) => {
                          const cell = activeLayer.drawings[dId];
                          const isCur = dId === exposedId;
                          return (
                            <button
                              key={dId}
                              type="button"
                              onClick={() => onSubstituteDrawing(dId)}
                              className={`h-9 px-2 rounded border text-xs font-mono transition-colors truncate ${
                                isCur
                                  ? 'bg-[#3B82F6] border-[#60A5FA] text-white font-semibold'
                                  : 'bg-[#222226] border-[#34343B] text-[#D4D4D8] hover:border-[#52525B]'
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
                      onClick={onCreateBlankDrawing}
                      className="h-8 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px] font-medium"
                    >
                      + Blank Cell
                    </button>
                    <button
                      type="button"
                      onClick={onDuplicateDrawing}
                      className="h-8 rounded bg-[#35353C] hover:bg-[#44444E] text-white text-[11px] font-medium"
                    >
                      Duplicate Cell
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-[#A1A1AA]">
                  Select a Drawing layer to swap Drawing Substitutions.
                </p>
              )}
            </div>

            {/* Lip-Sync Phoneme Quick Bar */}
            <div className="pt-3 border-t border-[#36363C] space-y-2">
              <h3 className="text-xs font-semibold text-white">Lip-Sync Phoneme Picker</h3>
              <div className="grid grid-cols-4 gap-1.5">
                {scene.library
                  .filter((t) => t.category === 'Mouth' && t.phoneme)
                  .map((mouth) => (
                    <button
                      key={mouth.id}
                      type="button"
                      onClick={() => onStampTemplate(mouth)}
                      className="h-9 rounded bg-[#222226] hover:bg-[#3B82F6] border border-[#383840] text-white font-mono text-xs font-semibold transition-colors"
                    >
                      {mouth.phoneme}
                    </button>
                  ))}
              </div>
            </div>

            {/* Scene Template Library */}
            <div className="pt-3 border-t border-[#36363C] space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">Scene Library</h3>
                <button
                  type="button"
                  onClick={onSaveCurrentToLibrary}
                  className="h-7 px-2 rounded bg-[#35353C] hover:bg-[#44444E] text-[#E4E4E7] text-[11px]"
                >
                  + Save Frame
                </button>
              </div>
              <div className="space-y-1.5">
                {scene.library.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-2 rounded bg-[#222226] border border-[#34343B] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{tpl.name}</div>
                      <div className="text-[10px] text-[#A1A1AA]">
                        {tpl.category} · {tpl.strokes.length} vector obj
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStampTemplate(tpl)}
                      className="h-7 px-2.5 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11px] font-medium shrink-0"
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
