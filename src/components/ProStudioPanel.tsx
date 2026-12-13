import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Box,
  Copy,
  Crop,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Link2,
  Mic,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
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
  // Layer Manager Actions (Add/Remove/Reorder/PNG/Clipping/Smart Object/Adjustments)
  onSelectLayer: (layerId: string) => void;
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
  // Selection, Convert to Object, Separate (Ctrl+J), Masks, Perspective, IK, Crop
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
  // Symbols, Frame Picker, Auto Lip-Sync, 2.5D Turn & 360° Angles
  onSubstituteDrawing: (drawingId: string) => void;
  onDuplicateDrawing: () => void;
  onCreateBlankDrawing: () => void;
  onGenerateAutoLipSync: (dialogueText: string, useAudioLayerId?: string) => void;
  onApply25DParallaxTurn: (turnAmount: number) => void;
  onAssignTurnaroundAngle: (angleSlot: string) => void;
  onJumpTurnaroundAngle: (angleSlot: string) => void;
  // Layer Comps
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
  const pngInputRef = useRef<HTMLInputElement | null>(null);

  const audioLayers = scene.layers.filter((l) => l.type === 'audio');
  const exposedId = activeLayer ? getExposedDrawingId(activeLayer, currentFrame) : null;
  const drawingIds = activeLayer ? Object.keys(activeLayer.drawings) : [];

  return (
    <aside
      data-testid="toonse-pro-studio-panel"
      aria-label="Photoshop & Animate Pro Studio"
      className="w-full md:w-[310px] h-full bg-[#242429] border-l border-[#161618] flex flex-col overflow-hidden select-none shrink-0"
    >
      {/* Header */}
      {!hideHeader && (
        <div className="h-9 px-3 bg-[#1E1E23] border-b border-[#141416] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span className="text-xs font-semibold text-white">Layers, Masks & Symbols</span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Pro Studio Panel"
              className="w-6 h-6 rounded hover:bg-[#32323A] flex items-center justify-center text-[#A1A1AA] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 4 Clean Tabs */}
      <div role="tablist" aria-label="Pro Studio Tabs" className="grid grid-cols-4 bg-[#1B1B20] border-b border-[#141416] shrink-0">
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
                ? 'border-[#38BDF8] text-white bg-[#242429]'
                : 'border-transparent text-[#A1A1AA] hover:text-white'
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
            {/* Quick Convert to Object & Separate Parts Bar (Always handy!) */}
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#E4E4E7] flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5 text-[#A855F7]" />
                  <span>Convert & Isolate Workflow</span>
                </span>
                <span className="text-[10px] font-mono text-[#A1A1AA]">
                  {hasActiveSelection ? 'Mask Ready' : `${selectedStrokeCount} sel`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onConvertSelectionToObject}
                  className="h-8 px-1.5 rounded bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-[10.5px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Box className="w-3.5 h-3.5 shrink-0" />
                  <span>Convert to Object</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSeparateSelectionToLayer(false)}
                  className="h-8 px-1.5 rounded bg-[#2E2E36] hover:bg-[#3B82F6] text-white text-[10.5px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5 shrink-0" />
                  <span>Separate (Ctrl+J)</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => onSeparateSelectionToLayer(true)}
                className="w-full h-7 px-2 rounded bg-[#27272E] hover:bg-[#35353F] border border-[#3F3F46] text-[#D4D4D8] text-[11px]"
              >
                Separate + Content-Aware Fill Hole
              </button>
            </div>

            {/* Active Tool Options */}
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#38BDF8]">
                  Active Tool: {toolConfig.activeTool}
                </span>
              </div>

              {/* Magic Wand / Color Range Options */}
              {toolConfig.activeTool === 'magicWand' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#D4D4D8]">Tolerance (0–5 exact pixel)</span>
                    <span className="font-mono text-white">{toolConfig.wandTolerance ?? 12}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Magic Wand Tolerance"
                    min={0}
                    max={120}
                    value={toolConfig.wandTolerance ?? 12}
                    onChange={(e) => onChangeToolConfig({ wandTolerance: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-[#E4E4E7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={toolConfig.wandContiguous !== false}
                        onChange={(e) => onChangeToolConfig({ wandContiguous: e.target.checked })}
                      />
                      <span>Contiguous (uncheck = Color Range)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ wandTolerance: 4 })}
                      className="px-1.5 py-0.5 rounded bg-[#2E2E36] text-[10px] text-[#38BDF8]"
                    >
                      Exact (4)
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => onAddAdjustmentLayer('hueSat', true)}
                      className="h-7 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[10px] font-medium"
                    >
                      + Hue/Sat for Sel
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddAdjustmentLayer('solidColor', true)}
                      className="h-7 rounded bg-[#0EA5E9] hover:bg-[#0284C7] text-white text-[10px] font-medium"
                    >
                      + Recolor Solid
                    </button>
                  </div>
                </div>
              )}

              {/* Select & Mask Controls (Lasso / Object Select / Magic Wand / Pen) */}
              {(toolConfig.activeTool === 'polyLasso' ||
                toolConfig.activeTool === 'objectSelect' ||
                toolConfig.activeTool === 'magicWand' ||
                toolConfig.activeTool === 'penBezier' ||
                hasActiveSelection) && (
                <div className="space-y-2 pt-1 border-t border-[#2E2E36]">
                  <div className="text-[11px] font-semibold text-[#D4D4D8]">Select & Mask Edge Refine</div>
                  {toolConfig.activeTool === 'polyLasso' && (
                    <div className="grid grid-cols-2 gap-1">
                      {(['polygonal', 'freehand'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeToolConfig({ polyLassoMode: m })}
                          className={`h-7 rounded text-[11px] capitalize ${
                            (toolConfig.polyLassoMode ?? 'polygonal') === m
                              ? 'bg-[#3B82F6] text-white'
                              : 'bg-[#2B2B32] text-[#A1A1AA]'
                          }`}
                        >
                          {m} Lasso
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Feather Edge</span>
                    <span className="font-mono">{toolConfig.selectFeather ?? 0}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Selection Feather Radius"
                    min={0}
                    max={20}
                    value={toolConfig.selectFeather ?? 0}
                    onChange={(e) => onChangeToolConfig({ selectFeather: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Shift Edge (Expand/Contract)</span>
                    <span className="font-mono">{toolConfig.selectShiftEdge ?? 0}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Selection Shift Edge"
                    min={-8}
                    max={8}
                    value={toolConfig.selectShiftEdge ?? 0}
                    onChange={(e) => onChangeToolConfig({ selectShiftEdge: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onApplySelectionAsLayerMask}
                      className="h-7 rounded bg-[#2E2E36] hover:bg-[#3B82F6] text-white text-[10px]"
                    >
                      Save as Layer Mask
                    </button>
                    <button
                      type="button"
                      onClick={onClearSelection}
                      className="h-7 rounded bg-[#27272E] hover:bg-[#DC2626] text-[#D4D4D8] hover:text-white text-[10px]"
                    >
                      Deselect (Ctrl+D)
                    </button>
                  </div>
                </div>
              )}

              {/* Free Transform (Ctrl+T) with Custom Pivot */}
              {toolConfig.activeTool === 'freeTransform' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A1A1AA] leading-snug">
                    Drag the yellow crosshair onto any joint (elbow, neck, knee) and drag the top circle to rotate cleanly with zero pixel distortion.
                  </p>
                  <label className="flex items-center gap-2 text-[11px] text-[#E4E4E7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={toolConfig.freeTransformPivotVisible !== false}
                      onChange={(e) => onChangeToolConfig({ freeTransformPivotVisible: e.target.checked })}
                    />
                    <span>Show Reference Pivot Crosshair</span>
                  </label>
                </div>
              )}

              {/* Perspective Warp (4-Corner Homography) */}
              {toolConfig.activeTool === 'perspectiveWarp' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A1A1AA] leading-snug">
                    Drag any of the 4 magenta corners to apply real 3D projective homography perspective to vectors or PNG layers.
                  </p>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={onInitPerspectiveWarp}
                      className="h-7 rounded bg-[#A21CAF] hover:bg-[#86198F] text-white text-[10px] font-medium"
                    >
                      Init Quad
                    </button>
                    <button
                      type="button"
                      onClick={onResetPerspectiveWarp}
                      className="h-7 rounded bg-[#2E2E36] text-[#E4E4E7] text-[10px]"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={onRemovePerspectiveWarp}
                      className="h-7 rounded bg-[#3F1D1D] text-[#FCA5A5] text-[10px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {/* IK Bone Chain + Spring Physics Baker */}
              {toolConfig.activeTool === 'ikBone' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A1A1AA] leading-snug">
                    Drag any blue IK tip ring on a rigged bone chain (like Fox_Tail_Rig) to bend the entire limb via FABRIK IK.
                  </p>
                  <div className="pt-1 border-t border-[#2E2E36] space-y-1.5">
                    <div className="text-[11px] font-medium text-[#F59E0B]">Follow-Through Spring Baker</div>
                    <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                      <span>Stiffness: {springStiff}%</span>
                      <span>Damping: {springDamp}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={55}
                      value={springStiff}
                      onChange={(e) => setSpringStiff(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <button
                      type="button"
                      onClick={() => onBakeSpringPhysics(springStiff / 100, springDamp / 100)}
                      className="w-full h-7 rounded bg-[#D97706] hover:bg-[#B45309] text-white text-[11px] font-medium"
                    >
                      Bake Secondary Spring Motion
                    </button>
                  </div>
                </div>
              )}

              {/* Spot Healing / Remove / Patch Tool */}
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
                            ? 'bg-[#F59E0B] text-[#18181B]'
                            : 'bg-[#2B2B32] text-[#D4D4D8]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Brush Size</span>
                    <span className="font-mono">{toolConfig.healSize ?? 28}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={110}
                    value={toolConfig.healSize ?? 28}
                    onChange={(e) => onChangeToolConfig({ healSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              {/* Smudge Tool */}
              {toolConfig.activeTool === 'smudge' && (
                <div className="space-y-2">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Smudge Radius</span>
                    <span className="font-mono">{toolConfig.smudgeSize ?? 26}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={90}
                    value={toolConfig.smudgeSize ?? 26}
                    onChange={(e) => onChangeToolConfig({ smudgeSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Strength</span>
                    <span className="font-mono">{Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={95}
                    value={Math.round((toolConfig.smudgeStrength ?? 0.65) * 100)}
                    onChange={(e) => onChangeToolConfig({ smudgeStrength: Number(e.target.value) / 100 })}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              {/* Clone Stamp Tool */}
              {toolConfig.activeTool === 'cloneStamp' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A1A1AA]">
                    Alt+Click (or tap canvas when no source is set) to place the green sample crosshair, then paint to clone exact pixels.
                  </p>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Stamp Size</span>
                    <span className="font-mono">{toolConfig.cloneSize ?? 26}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={90}
                    value={toolConfig.cloneSize ?? 26}
                    onChange={(e) => onChangeToolConfig({ cloneSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <button
                    type="button"
                    onClick={() => onChangeToolConfig({ cloneSource: null })}
                    className="w-full h-7 rounded bg-[#2E2E36] hover:bg-[#22C55E] hover:text-[#18181B] text-[11px] font-medium"
                  >
                    Re-Pick Sample Point (Next Tap)
                  </button>
                </div>
              )}

              {/* Mixer Brush Tool */}
              {toolConfig.activeTool === 'mixerBrush' && (
                <div className="space-y-2">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Brush Size</span>
                    <span className="font-mono">{toolConfig.mixerSize ?? 26}px</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={90}
                    value={toolConfig.mixerSize ?? 26}
                    onChange={(e) => onChangeToolConfig({ mixerSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Wetness (Canvas Pickup)</span>
                    <span className="font-mono">{Math.round((toolConfig.mixerWetness ?? 0.65) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((toolConfig.mixerWetness ?? 0.65) * 100)}
                    onChange={(e) => onChangeToolConfig({ mixerWetness: Number(e.target.value) / 100 })}
                    className="studio-slider w-full"
                  />
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">Pigment Mix</span>
                    <span className="font-mono">{Math.round((toolConfig.mixerMix ?? 0.5) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((toolConfig.mixerMix ?? 0.5) * 100)}
                    onChange={(e) => onChangeToolConfig({ mixerMix: Number(e.target.value) / 100 })}
                    className="studio-slider w-full"
                  />
                </div>
              )}

              {/* Gradient Fill Tool */}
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
                            ? 'bg-[#3B82F6] text-white'
                            : 'bg-[#2B2B32] text-[#A1A1AA]'
                        }`}
                      >
                        {g} Gradient
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between text-[11px]">
                    <span className="text-[#A1A1AA]">End Gradient Color</span>
                    <input
                      type="color"
                      value={toolConfig.gradientEndColor ?? '#38BDF8'}
                      onChange={(e) => onChangeToolConfig({ gradientEndColor: e.target.value })}
                      className="w-8 h-6 rounded bg-transparent cursor-pointer"
                    />
                  </label>
                  <p className="text-[10px] text-[#A1A1AA]">
                    Drag across the stage from start to end to fill with a smooth gradient.
                  </p>
                </div>
              )}

              {/* Liquify Freeze Mask Tool */}
              {toolConfig.activeTool === 'freezeMask' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[#A1A1AA]">
                    Paint red Freeze Mask over nose/chin/eyes to lock them before using Liquify on lips or jaw.
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ freezeEraseMode: false })}
                      className={`h-7 rounded text-[11px] ${
                        !toolConfig.freezeEraseMode ? 'bg-[#EF4444] text-white' : 'bg-[#2B2B32] text-[#A1A1AA]'
                      }`}
                    >
                      Freeze Paint
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeToolConfig({ freezeEraseMode: true })}
                      className={`h-7 rounded text-[11px] ${
                        toolConfig.freezeEraseMode ? 'bg-[#38BDF8] text-[#18181B]' : 'bg-[#2B2B32] text-[#A1A1AA]'
                      }`}
                    >
                      Thaw Erase
                    </button>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={toolConfig.freezeBrushSize ?? 32}
                    onChange={(e) => onChangeToolConfig({ freezeBrushSize: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                  <button
                    type="button"
                    onClick={onClearFreezeMask}
                    className="w-full h-7 rounded bg-[#2E2E36] text-[#FCA5A5] text-[11px]"
                  >
                    Clear Freeze Mask
                  </button>
                </div>
              )}

              {/* Crop & Artboard Tool */}
              {toolConfig.activeTool === 'cropTool' && (
                <div className="space-y-2">
                  <div className="text-[11px] text-[#A1A1AA]">
                    Drag on stage to set crop bounds, or pick an Artboard ratio:
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['16:9', '9:16', '1:1', '4:3'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onSetCropAspect(r)}
                        className="h-7 rounded bg-[#2B2B32] hover:bg-[#3B82F6] text-[10px] text-white font-mono"
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  {cropBox && (
                    <div className="text-[10px] font-mono text-[#38BDF8]">
                      Crop: {Math.round(cropBox.width)} × {Math.round(cropBox.height)} px
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onApplyCrop}
                      className="h-7 rounded bg-[#22C55E] hover:bg-[#16A34A] text-[#18181B] text-[11px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>Apply Crop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetCropAspect('full')}
                      className="h-7 rounded bg-[#2E2E36] text-[#D4D4D8] text-[11px] flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Helpful quick launcher when a Harmony classic tool is active */}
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
                      className="h-7 px-2 rounded bg-[#2B2B32] hover:bg-[#3B82F6] text-[10px] text-[#E4E4E7] hover:text-white text-left truncate"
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
            {/* Add Layers Toolbar */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onAddDrawingLayer}
                className="h-8 px-2 rounded bg-[#2E2E36] hover:bg-[#3B82F6] text-white text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Layer</span>
              </button>
              <button
                type="button"
                onClick={() => pngInputRef.current?.click()}
                className="h-8 px-2 rounded bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-medium flex items-center justify-center gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Import PNG</span>
              </button>
              <button
                type="button"
                onClick={() => onAddAdjustmentLayer('hueSat', hasActiveSelection)}
                className="h-7 px-2 rounded bg-[#27272E] hover:bg-[#38BDF8] hover:text-[#18181B] border border-[#3F3F46] text-[#E4E4E7] text-[10px] flex items-center justify-center gap-1"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>+ Hue/Sat Adj</span>
              </button>
              <button
                type="button"
                onClick={() => onAddAdjustmentLayer('solidColor', hasActiveSelection)}
                className="h-7 px-2 rounded bg-[#27272E] hover:bg-[#EC4899] border border-[#3F3F46] text-[#E4E4E7] text-[10px] flex items-center justify-center gap-1"
              >
                <Layers className="w-3 h-3" />
                <span>+ Solid Recolor</span>
              </button>
            </div>

            {/* 1-Click Automatic Clipping Mask Eyeball Rig Demo */}
            <button
              type="button"
              onClick={onAddEyeballClippingRig}
              className="w-full h-8 px-2.5 rounded bg-[#1E293B] hover:bg-[#334155] border border-[#38BDF8]/40 text-[#7DD3FC] text-[11px] font-medium flex items-center justify-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>+ Auto Clipping-Mask Eyeball Rig</span>
            </button>

            {/* Full Layer Stack with Clipping Mask, Smart Object, Reorder, Duplicate, Remove */}
            <div className="space-y-1">
              {scene.layers.map((layer, idx) => {
                const isSel = activeLayer?.id === layer.id;
                return (
                  <div
                    key={layer.id}
                    className={`rounded-md border p-1.5 transition-colors ${
                      isSel ? 'bg-[#2B3448] border-[#3B82F6]' : 'bg-[#1D1D22] border-[#2E2E36]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleLayerVisible(layer.id)}
                        aria-label={`Toggle visibility ${layer.name}`}
                        className="w-5 h-5 rounded hover:bg-[#353540] flex items-center justify-center text-[#A1A1AA]"
                      >
                        {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectLayer(layer.id)}
                        className="flex-1 min-w-0 text-left flex items-center gap-1"
                      >
                        {layer.clippedToLayerId && (
                          <span className="text-[#38BDF8] font-mono text-[10px]" title="Clipped to layer below">
                            ↳
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-white truncate">{layer.name}</span>
                        {layer.isSmartObject && (
                          <span className="px-1 rounded bg-[#7C3AED]/30 text-[#C4B5FD] text-[9px] shrink-0">
                            OBJ
                          </span>
                        )}
                        {layer.type === 'image' && (
                          <span className="px-1 rounded bg-[#0284C7]/30 text-[#7DD3FC] text-[9px] shrink-0">
                            PNG
                          </span>
                        )}
                        {layer.type === 'adjustment' && (
                          <span className="px-1 rounded bg-[#F59E0B]/25 text-[#FCD34D] text-[9px] shrink-0">
                            ADJ
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onMoveLayerOrder(layer.id, 'up')}
                          disabled={idx === 0}
                          aria-label={`Move ${layer.name} up`}
                          className="w-5 h-5 rounded hover:bg-[#3A3A44] flex items-center justify-center text-[#A1A1AA] disabled:opacity-25"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveLayerOrder(layer.id, 'down')}
                          disabled={idx === scene.layers.length - 1}
                          aria-label={`Move ${layer.name} down`}
                          className="w-5 h-5 rounded hover:bg-[#3A3A44] flex items-center justify-center text-[#A1A1AA] disabled:opacity-25"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {layer.type !== 'camera' && (
                          <button
                            type="button"
                            onClick={() => onDeleteLayer(layer.id)}
                            aria-label={`Remove ${layer.name}`}
                            className="w-5 h-5 rounded hover:bg-[#7F1D1D] flex items-center justify-center text-[#A1A1AA] hover:text-white"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isSel && layer.type !== 'camera' && (
                      <div className="mt-1.5 pt-1.5 border-t border-[#3F3F46]/60 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleClippingMask(layer.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            layer.clippedToLayerId
                              ? 'bg-[#0284C7] text-white'
                              : 'bg-[#2B2B33] text-[#D4D4D8]'
                          }`}
                        >
                          {layer.clippedToLayerId ? 'Unclip Mask' : 'Clip Below (Alt+G)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSmartObject(layer.id)}
                          className={`px-1.5 py-0.5 rounded text-[10px] ${
                            layer.isSmartObject
                              ? 'bg-[#7C3AED] text-white'
                              : 'bg-[#2B2B33] text-[#D4D4D8]'
                          }`}
                        >
                          {layer.isSmartObject ? 'Smart Obj ON' : 'Make Smart Obj'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateLayer(layer.id)}
                          className="px-1.5 py-0.5 rounded bg-[#2B2B33] text-[#D4D4D8] text-[10px] flex items-center gap-0.5"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          <span>Dup</span>
                        </button>
                        {layer.maskDataUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => onInvertLayerMask(layer.id)}
                              className="px-1.5 py-0.5 rounded bg-[#2B2B33] text-[#38BDF8] text-[10px]"
                            >
                              Invert Mask
                            </button>
                            <button
                              type="button"
                              onClick={() => onClearLayerMask(layer.id)}
                              className="px-1.5 py-0.5 rounded bg-[#3F1D1D] text-[#FCA5A5] text-[10px]"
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

            {/* Live Non-Destructive Adjustment Layer Controls */}
            {activeLayer?.type === 'adjustment' && activeLayer.adjustment && (
              <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#F59E0B]/40 space-y-2">
                <div className="text-[11px] font-semibold text-[#FCD34D]">
                  Adjustment Layer ({activeLayer.adjustment.kind})
                </div>
                {activeLayer.adjustment.kind === 'hueSat' && (
                  <>
                    <div className="flex justify-between text-[10px]">
                      <span>Hue</span>
                      <span className="font-mono">{activeLayer.adjustment.hue}°</span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={activeLayer.adjustment.hue}
                      onChange={(e) => onUpdateAdjustmentConfig(activeLayer.id, { hue: Number(e.target.value) })}
                      className="studio-slider w-full"
                    />
                    <div className="flex justify-between text-[10px]">
                      <span>Saturation</span>
                      <span className="font-mono">{activeLayer.adjustment.saturation}%</span>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      value={activeLayer.adjustment.saturation}
                      onChange={(e) =>
                        onUpdateAdjustmentConfig(activeLayer.id, { saturation: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                    <div className="flex justify-between text-[10px]">
                      <span>Lightness</span>
                      <span className="font-mono">{activeLayer.adjustment.lightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={-80}
                      max={80}
                      value={activeLayer.adjustment.lightness}
                      onChange={(e) =>
                        onUpdateAdjustmentConfig(activeLayer.id, { lightness: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </>
                )}
                {activeLayer.adjustment.kind === 'solidColor' && (
                  <label className="flex items-center justify-between text-[11px]">
                    <span>Recolor Swatch</span>
                    <input
                      type="color"
                      value={activeLayer.adjustment.solidColor}
                      onChange={(e) => onUpdateAdjustmentConfig(activeLayer.id, { solidColor: e.target.value })}
                      className="w-10 h-7 rounded bg-transparent cursor-pointer"
                    />
                  </label>
                )}
                <div className="flex justify-between text-[10px]">
                  <span>Strength / Opacity</span>
                  <span className="font-mono">{Math.round(activeLayer.adjustment.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(activeLayer.adjustment.opacity * 100)}
                  onChange={(e) =>
                    onUpdateAdjustmentConfig(activeLayer.id, { opacity: Number(e.target.value) / 100 })
                  }
                  className="studio-slider w-full"
                />
              </div>
            )}
          </>
        )}

        {/* ==================== TAB 3: SYMBOLS, FRAME PICKER, AUTO LIP-SYNC & 2.5D/360° ==================== */}
        {tab === 'symbols' && (
          <>
            {/* Graphic Symbol Frame Picker (Animate F8) */}
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Graphic Symbol Frame Picker</span>
                </span>
                <span className="text-[10px] font-mono text-[#A1A1AA]">F{currentFrame}</span>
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
                            ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                            : 'bg-[#25252C] border-[#383842] text-[#D4D4D8] hover:border-[#60A5FA]'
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
                      className="h-7 rounded bg-[#2B2B33] hover:bg-[#3A3A44] text-[10px] text-white"
                    >
                      + Duplicate Pose
                    </button>
                    <button
                      type="button"
                      onClick={onCreateBlankDrawing}
                      className="h-7 rounded bg-[#2B2B33] hover:bg-[#3A3A44] text-[10px] text-white"
                    >
                      + Blank Pose
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-[#A1A1AA]">
                  Select a Drawing or Smart Object layer to swap symbol frames.
                </p>
              )}
            </div>

            {/* Auto Lip-Sync Generator */}
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2">
              <div className="text-[11px] font-semibold text-[#F59E0B] flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5" />
                <span>Auto Lip-Sync (8 Phonemes A–G, X)</span>
              </div>
              <input
                type="text"
                aria-label="Lip-Sync Dialogue Script"
                value={dialogueText}
                onChange={(e) => setDialogueText(e.target.value)}
                placeholder="Type speech e.g. HELLO TOONSE"
                className="w-full h-8 px-2 rounded bg-[#141418] border border-[#3F3F46] text-xs text-white"
              />
              <button
                type="button"
                onClick={() => onGenerateAutoLipSync(dialogueText)}
                className="w-full h-8 rounded bg-[#D97706] hover:bg-[#B45309] text-white text-[11px] font-medium"
              >
                Generate Mouth Symbol & Keyframes
              </button>
              {audioLayers.length > 0 && (
                <button
                  type="button"
                  onClick={() => onGenerateAutoLipSync('', audioLayers[0].id)}
                  className="w-full h-7 rounded bg-[#2E2E36] hover:bg-[#3B82F6] text-[10px] text-white"
                >
                  Sync from Audio: {audioLayers[0].name}
                </button>
              )}
            </div>

            {/* 2.5D Parallax Turn & 360° 5-Angle Turnaround */}
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2">
              <div className="text-[11px] font-semibold text-[#A855F7]">
                2.5D Parallax Turn & 360° Angles
              </div>
              <div className="flex justify-between text-[10px] text-[#A1A1AA]">
                <span>Head/Body Parallax Turn</span>
                <span className="font-mono text-white">{parallaxVal}%</span>
              </div>
              <input
                type="range"
                aria-label="2.5D Parallax Turn"
                min={-100}
                max={100}
                value={parallaxVal}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setParallaxVal(v);
                  onApply25DParallaxTurn(v / 100);
                }}
                className="studio-slider w-full"
              />
              <div className="text-[10px] text-[#A1A1AA] pt-1">360° 5-Angle Turnaround Slots:</div>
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
                      title={assigned ? `Switch to ${s.label} (Cell ${assigned})` : `Assign current drawing as ${s.label}`}
                      className={`h-8 rounded text-[9px] font-medium border flex flex-col items-center justify-center ${
                        assigned
                          ? 'bg-[#7C3AED]/30 border-[#A855F7] text-white'
                          : 'bg-[#25252C] border-[#383842] text-[#A1A1AA]'
                      }`}
                    >
                      <span>{s.label.split(' ')[0]}</span>
                      <span className="font-mono text-[8px] opacity-80">{assigned ? `#${assigned}` : '+Set'}</span>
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
            <div className="p-2.5 rounded-lg bg-[#1C1C21] border border-[#32323A] space-y-2">
              <div className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Layer Comps (1-Click Pose Presets)</span>
              </div>
              <p className="text-[10px] text-[#A1A1AA]">
                Save complete character poses (visibility, transforms, bones, mouth/eye drawings) to switch instantly between Standing, Sleeping, or Talking.
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="New Layer Comp Name"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="e.g. Sleeping Pose"
                  className="flex-1 h-8 px-2 rounded bg-[#141418] border border-[#3F3F46] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveLayerComp(compName || `Pose ${(scene.layerComps?.length ?? 0) + 1}`);
                    setCompName('');
                  }}
                  className="h-8 px-3 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[11px] font-medium shrink-0"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {(scene.layerComps ?? []).length === 0 ? (
                <div className="p-4 text-center text-[11px] text-[#71717A] border border-dashed border-[#34343B] rounded-lg">
                  No Layer Comps saved yet. Pose your character and click Save!
                </div>
              ) : (
                (scene.layerComps ?? []).map((comp) => (
                  <div
                    key={comp.id}
                    className="p-2 rounded-md bg-[#1D1D22] border border-[#32323A] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onApplyLayerComp(comp)}
                      className="flex-1 text-left text-xs font-medium text-white hover:text-[#38BDF8] truncate"
                    >
                      {comp.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyLayerComp(comp)}
                      className="px-2 py-1 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[10px]"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteLayerComp(comp.id)}
                      aria-label={`Delete comp ${comp.name}`}
                      className="w-6 h-6 rounded hover:bg-[#7F1D1D] flex items-center justify-center text-[#A1A1AA] hover:text-white"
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
