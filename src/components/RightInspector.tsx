import React, { useEffect, useRef } from 'react';
import {
  Bone,
  Copy,
  Layers,
  Palette,
  Plus,
  Sliders,
  Sparkles,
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
  EasingCurve,
  EffectType,
  LayerEffectConfig,
  LibraryTemplate,
  PaintBucketMode,
  STUDIO_BRUSH_PRESETS,
  StudioLayer,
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
  onSubstituteDrawing: (drawingId: string) => void;
  onDuplicateDrawing: () => void;
  onCreateBlankDrawing: () => void;
  onStampTemplate: (tpl: LibraryTemplate) => void;
  onSaveCurrentToLibrary: () => void;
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
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-medium text-[#F4F4F5] truncate">{preset.name}</span>
        <span className="text-[10px] font-mono text-[#A1A1AA]">{preset.size}px</span>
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
  onSubstituteDrawing,
  onDuplicateDrawing,
  onCreateBlankDrawing,
  onStampTemplate,
  onSaveCurrentToLibrary,
}) => {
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
            { id: 'library', label: 'Library', icon: Sparkles },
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
                      Harmony Brush Presets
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

            {/* Bone Deformer Rig Settings */}
            {toolConfig.activeTool === 'bone' && (
              <div className="space-y-3">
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
                    : 'Drag white bone tips on the stage or adjust sliders below to animate.'}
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

            {/* Numeric Transform Grid */}
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: 'x', label: 'Pos X', step: 1 },
                  { key: 'y', label: 'Pos Y', step: 1 },
                  { key: 'scaleX', label: 'Scale X', step: 0.05 },
                  { key: 'scaleY', label: 'Scale Y', step: 0.05 },
                  { key: 'rotation', label: 'Rotate °', step: 1 },
                  { key: 'skewX', label: 'Skew °', step: 1 },
                ] as const
              ).map((field) => (
                <label key={field.key} className="space-y-1">
                  <span className="text-[10px] text-[#A1A1AA]">{field.label}</span>
                  <input
                    type="number"
                    step={field.step}
                    value={Number(layerEval.localTransform[field.key].toFixed(2))}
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
                      <option value="colorScale">Color Scale</option>
                      <option value="transparency">Transparency FX</option>
                    </select>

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
