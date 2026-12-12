import React, { useRef } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Diamond,
  Eye,
  EyeOff,
  FilePlus2,
  GitBranch,
  Layers,
  Lock,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  SkipForward,
  Trash2,
  Unlock,
} from 'lucide-react';
import { AnimationScene, OnionSkinConfig, StudioLayer } from '../engine/types';

interface TimelinePanelProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  isPlaying: boolean;
  loopPlayback: boolean;
  onionSkin: OnionSkinConfig;
  compactMobile?: boolean;
  onSetFrame: (frame: number) => void;
  onSelectLayer: (layerId: string) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onChangeFps: (fps: number) => void;
  onChangeTotalFrames: (total: number) => void;
  onChangeOnionSkin: (patch: Partial<OnionSkinConfig>) => void;
  onAddDrawingLayer: () => void;
  onAddPegForLayer: () => void;
  onImportAudioLayer: (file: File) => void;
  onDeleteLayer: (layerId: string) => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleLayerLock: (layerId: string) => void;
  onToggleLayerSolo: (layerId: string) => void;
  onInsertKeyframe: () => void;
  onToggleStopMotionKeyframe: () => void;
  onToggleShapeTween: () => void;
  onCreateBlankDrawing: () => void;
  onDuplicateDrawing: () => void;
  onExtendExposure: () => void;
}

const CELL_W = 24;

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  isPlaying,
  loopPlayback,
  onionSkin,
  compactMobile = false,
  onSetFrame,
  onSelectLayer,
  onTogglePlay,
  onToggleLoop,
  onChangeFps,
  onChangeTotalFrames,
  onChangeOnionSkin,
  onAddDrawingLayer,
  onAddPegForLayer,
  onImportAudioLayer,
  onDeleteLayer,
  onToggleLayerVisible,
  onToggleLayerLock,
  onToggleLayerSolo,
  onInsertKeyframe,
  onToggleStopMotionKeyframe,
  onToggleShapeTween,
  onCreateBlankDrawing,
  onDuplicateDrawing,
  onExtendExposure,
}) => {
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const frames = Array.from({ length: scene.totalFrames }, (_, i) => i + 1);

  const getLayerIcon = (layer: StudioLayer) => {
    if (layer.type === 'peg') return <GitBranch className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />;
    if (layer.type === 'camera') return <Camera className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />;
    if (layer.type === 'audio') return <Music className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />;
    return <Layers className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />;
  };

  return (
    <section
      aria-label="Harmony Timeline"
      className={`bg-[#262629] border-t border-[#161618] flex flex-col select-none ${
        compactMobile ? 'h-full' : 'h-[224px] shrink-0'
      }`}
    >
      {/* Timeline Top Toolbar: Transport + Onion Skin + Frame Actions */}
      <div className="min-h-[38px] bg-[#2C2C30] border-b border-[#1A1A1D] px-2 py-1 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
        {/* Left: Layer & Cell Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddDrawingLayer}
            aria-label="Add Drawing Layer"
            title="Add Drawing Layer"
            className="h-7 px-2 rounded bg-[#35353B] hover:bg-[#44444C] text-[#E4E4E7] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Draw</span>
          </button>
          <button
            type="button"
            onClick={onAddPegForLayer}
            aria-label="Add Peg Layer"
            title="Add Peg Parent (Ctrl+P)"
            className="h-7 px-2 rounded bg-[#35353B] hover:bg-[#44444C] text-[#E4E4E7] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5 text-[#22C55E]" />
            <span>Peg</span>
          </button>
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            aria-label="Import Audio Track"
            title="Import Audio Track"
            className="h-7 px-2 rounded bg-[#35353B] hover:bg-[#44444C] text-[#E4E4E7] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Music className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span className="hidden sm:inline">Audio</span>
          </button>
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportAudioLayer(f);
              e.target.value = '';
            }}
          />

          <div className="w-px h-4 bg-[#3F3F46] mx-1" />

          <button
            type="button"
            onClick={onInsertKeyframe}
            aria-label="Insert Keyframe"
            title="Insert Keyframe (F6)"
            className="h-7 px-2 rounded hover:bg-[#3A3A42] text-[#F59E0B] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Diamond className="w-3.5 h-3.5" />
            <span>KF</span>
          </button>
          <button
            type="button"
            onClick={onToggleStopMotionKeyframe}
            aria-label="Toggle Stop-Motion Hold Keyframe"
            title="Toggle Motion / Stop-Motion Keyframe"
            className="h-7 px-1.5 rounded hover:bg-[#3A3A42] text-[#A1A1AA] hover:text-white text-[11px] whitespace-nowrap"
          >
            Hold
          </button>
          <button
            type="button"
            onClick={onToggleShapeTween}
            aria-label="Toggle Shape Morph Tween"
            title="Adobe Animate Shape Morph Tween between drawings"
            className="h-7 px-1.5 rounded hover:bg-[#3A3A42] text-[#34D399] hover:text-white text-[11px] whitespace-nowrap"
          >
            Shape
          </button>
          <button
            type="button"
            onClick={onDuplicateDrawing}
            aria-label="Duplicate Drawing"
            title="Duplicate Drawing on Frame"
            className="h-7 px-1.5 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center gap-1 text-[11px] whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Dup</span>
          </button>
          <button
            type="button"
            onClick={onCreateBlankDrawing}
            aria-label="Create Blank Drawing"
            title="Create Empty Drawing"
            className="h-7 px-1.5 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center gap-1 text-[11px] whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Blank</span>
          </button>
          <button
            type="button"
            onClick={onExtendExposure}
            aria-label="Extend Exposure"
            title="Extend Exposure to Current Frame (F5)"
            className="h-7 px-1.5 rounded hover:bg-[#3A3A42] text-[#D4D4D8] text-[11px] whitespace-nowrap"
          >
            F5
          </button>
        </div>

        {/* Center: Playback Transport */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onSetFrame(1)}
            aria-label="First Frame"
            className="w-7 h-7 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center justify-center"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(Math.max(1, currentFrame - 1))}
            aria-label="Previous Frame"
            className="w-7 h-7 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`w-8 h-7 rounded flex items-center justify-center transition-colors ${
              isPlaying ? 'bg-[#DC2626] text-white' : 'bg-[#3B82F6] text-white hover:bg-[#2563EB]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(Math.min(scene.totalFrames, currentFrame + 1))}
            aria-label="Next Frame"
            className="w-7 h-7 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(scene.totalFrames)}
            aria-label="Last Frame"
            className="w-7 h-7 rounded hover:bg-[#3A3A42] text-[#D4D4D8] flex items-center justify-center"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            aria-label="Toggle Loop Playback"
            aria-pressed={loopPlayback}
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors ${
              loopPlayback ? 'bg-[#3B82F6]/25 text-[#60A5FA]' : 'text-[#71717A] hover:text-white'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <div
            data-testid="timeline-frame-counter"
            className="ml-1 px-2 h-7 rounded bg-[#1B1B1E] border border-[#34343A] flex items-center gap-1 text-xs font-mono tabular-nums text-[#F4F4F5]"
          >
            <span>F</span>
            <span className="text-[#3B82F6] font-semibold">{currentFrame}</span>
            <span className="text-[#71717A]">/</span>
            <button
              type="button"
              onClick={() => onChangeTotalFrames(scene.totalFrames + 12)}
              title="Click to add +12 frames"
              aria-label="Add 12 frames to timeline"
              className="hover:text-[#3B82F6]"
            >
              {scene.totalFrames}
            </button>
          </div>
        </div>

        {/* Right: Onion Skin + FPS */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeOnionSkin({ enabled: !onionSkin.enabled })}
            aria-label="Toggle Onion Skin"
            aria-pressed={onionSkin.enabled}
            className={`h-7 px-2 rounded text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              onionSkin.enabled
                ? 'bg-[#DC2626]/20 border border-[#DC2626]/60 text-[#FCA5A5]'
                : 'bg-[#35353B] text-[#A1A1AA] hover:text-white'
            }`}
          >
            <span className="inline-block w-2 h-2 rounded-full bg-[#DC2626]" />
            <span className="inline-block w-2 h-2 rounded-full bg-[#22C55E] -ml-1" />
            <span>Onion</span>
          </button>

          {onionSkin.enabled && (
            <button
              type="button"
              onClick={() =>
                onChangeOnionSkin({
                  shiftAndTraceEnabled: !onionSkin.shiftAndTraceEnabled,
                  shiftOffsetX: onionSkin.shiftAndTraceEnabled ? 0 : 28,
                })
              }
              aria-label="Toggle Shift and Trace"
              aria-pressed={onionSkin.shiftAndTraceEnabled}
              title="Shift and Trace Onion Skin Offset"
              className={`h-7 px-2 rounded text-[11px] whitespace-nowrap transition-colors ${
                onionSkin.shiftAndTraceEnabled
                  ? 'bg-[#F59E0B] text-black font-semibold'
                  : 'bg-[#35353B] text-[#D4D4D8] hover:text-white'
              }`}
            >
              Shift+Trace
            </button>
          )}

          <label className="flex items-center gap-1 text-[11px] text-[#A1A1AA]">
            <span className="sr-only">Frames per second</span>
            <select
              aria-label="FPS"
              value={scene.fps}
              onChange={(e) => onChangeFps(Number(e.target.value))}
              className="h-7 bg-[#1B1B1E] border border-[#34343A] rounded px-1.5 text-[11px] font-mono tabular-nums text-[#E4E4E7] outline-none"
            >
              <option value={12}>12 fps</option>
              <option value={24}>24 fps</option>
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
            </select>
          </label>
        </div>
      </div>

      {/* Timeline Body: Left Layer Stack + Right Frame Grid */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Layer Track Headers */}
        <div className="w-[180px] sm:w-[228px] bg-[#262629] border-r border-[#161618] flex flex-col shrink-0 overflow-y-auto">
          {/* Ruler header spacer */}
          <div className="h-6 bg-[#202023] border-b border-[#161618] px-2 flex items-center justify-between text-[10px] font-medium text-[#8B8B94] shrink-0">
            <span>Layers</span>
            <span className="font-mono">Vis · Lock</span>
          </div>

          {scene.layers.map((layer) => {
            const isSelected = layer.id === activeLayerId;
            const isChild = Boolean(layer.parentId);
            return (
              <div
                key={layer.id}
                className={`h-8 border-b border-[#1D1D20] px-1.5 flex items-center justify-between gap-1 shrink-0 transition-colors ${
                  isSelected ? 'bg-[#3B82F6]/22' : 'hover:bg-[#2E2E33]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectLayer(layer.id)}
                  className={`flex-1 min-w-0 flex items-center gap-1.5 text-left h-full ${
                    isChild ? 'pl-3.5' : ''
                  }`}
                >
                  <span
                    className="w-1.5 h-4 rounded-xs shrink-0"
                    style={{ backgroundColor: layer.colorTag }}
                  />
                  {getLayerIcon(layer)}
                  <span
                    className={`text-xs truncate ${
                      isSelected ? 'text-white font-semibold' : 'text-[#D4D4D8]'
                    }`}
                  >
                    {layer.name}
                  </span>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleLayerVisible(layer.id)}
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                    className={`w-6 h-6 rounded flex items-center justify-center ${
                      layer.visible ? 'text-[#D4D4D8]' : 'text-[#52525B]'
                    } hover:bg-[#3A3A42]`}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLayerLock(layer.id)}
                    aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                    className={`w-6 h-6 rounded flex items-center justify-center ${
                      layer.locked ? 'text-[#F59E0B]' : 'text-[#71717A]'
                    } hover:bg-[#3A3A42]`}
                  >
                    {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  {layer.type === 'drawing' && (
                    <button
                      type="button"
                      onClick={() => onToggleLayerSolo(layer.id)}
                      aria-label={`Solo ${layer.name}`}
                      title="Solo Layer"
                      className={`w-5 h-6 rounded text-[10px] font-bold flex items-center justify-center ${
                        layer.solo ? 'bg-[#EAB308] text-black' : 'text-[#71717A] hover:text-white'
                      }`}
                    >
                      S
                    </button>
                  )}
                  {layer.type !== 'camera' && scene.layers.length > 2 && (
                    <button
                      type="button"
                      onClick={() => onDeleteLayer(layer.id)}
                      aria-label={`Delete ${layer.name}`}
                      className="w-6 h-6 rounded flex items-center justify-center text-[#71717A] hover:text-[#EF4444] hover:bg-[#3A3A42]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Scrollable Frame Grid */}
        <div className="flex-1 min-w-0 overflow-auto relative bg-[#212124]">
          <div style={{ width: `${scene.totalFrames * CELL_W}px` }} className="relative min-w-full">
            {/* Frame Ruler */}
            <div className="h-6 bg-[#202023] border-b border-[#161618] flex sticky top-0 z-20">
              {frames.map((f) => {
                const isCur = f === currentFrame;
                const isMajor = f === 1 || f % 5 === 0;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onSetFrame(f)}
                    aria-label={`Go to frame ${f}`}
                    style={{ width: `${CELL_W}px` }}
                    className={`h-full shrink-0 border-r border-[#2B2B30] text-[10px] font-mono tabular-nums flex items-center justify-center transition-colors ${
                      isCur
                        ? 'bg-[#DC2626] text-white font-semibold'
                        : isMajor
                          ? 'text-[#D4D4D8] hover:bg-[#2F2F35]'
                          : 'text-[#6E6E77] hover:bg-[#2F2F35]'
                    }`}
                  >
                    {isMajor || isCur ? f : '·'}
                  </button>
                );
              })}
            </div>

            {/* Playhead vertical red indicator line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-6 bottom-0 w-0.5 bg-[#DC2626]/80 z-10"
              style={{ left: `${(currentFrame - 1) * CELL_W + CELL_W * 0.5}px` }}
            />

            {/* Layer Frame Tracks */}
            {scene.layers.map((layer) => {
              const isSelected = layer.id === activeLayerId;
              const kfMap = new Map(layer.keyframes.map((k) => [k.frame, k]));
              const sortedKfFrames = [...layer.keyframes].map((k) => k.frame).sort((a, b) => a - b);

              return (
                <div
                  key={layer.id}
                  className={`h-8 border-b border-[#1D1D20] flex relative ${
                    isSelected ? 'bg-[#3B82F6]/10' : ''
                  }`}
                >
                  {/* Audio waveform overlay for audio layers */}
                  {layer.type === 'audio' && layer.audioPeaks && layer.audioPeaks.length > 0 && (
                    <div className="pointer-events-none absolute inset-0 flex items-center gap-[1px] px-1 opacity-75">
                      {layer.audioPeaks.map((amp, i) => (
                        <div
                          key={i}
                          className="bg-[#F59E0B] w-1 rounded-xs"
                          style={{ height: `${Math.max(12, Math.round(amp * 88))}%` }}
                        />
                      ))}
                    </div>
                  )}

                  {frames.map((f) => {
                    const exp = layer.exposures[f];
                    const prevExp = layer.exposures[f - 1];
                    const isNewExp = Boolean(exp) && exp !== prevExp;
                    const kf = kfMap.get(f);

                    // Check if frame is inside an active motion or shape tween span
                    let inMotionTween = false;
                    let inShapeTween = false;
                    for (let i = 0; i < sortedKfFrames.length - 1; i++) {
                      const fStart = sortedKfFrames[i];
                      const fEnd = sortedKfFrames[i + 1];
                      if (f > fStart && f < fEnd) {
                        const startKf = kfMap.get(fStart);
                        if (startKf && startKf.easing.type !== 'step') {
                          inMotionTween = true;
                          if (startKf.shapeTween) inShapeTween = true;
                        }
                      }
                    }

                    return (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          onSelectLayer(layer.id);
                          onSetFrame(f);
                        }}
                        aria-label={`${layer.name} frame ${f}${exp ? ` drawing ${exp}` : ''}`}
                        style={{ width: `${CELL_W}px` }}
                        className={`h-full shrink-0 border-r border-[#27272C] relative flex items-center justify-center transition-colors ${
                          exp
                            ? isSelected
                              ? 'bg-[#3F485A]/80'
                              : 'bg-[#34343B]'
                            : 'hover:bg-[#2A2A30]'
                        }`}
                      >
                        {/* Exposure start separator & Drawing ID */}
                        {isNewExp && (
                          <span
                            className={`font-mono text-[#E4E4E7] leading-none ${
                              kf ? 'absolute top-0.5 left-1 text-[8px] opacity-80' : 'text-[10px]'
                            }`}
                          >
                            {exp}
                          </span>
                        )}

                        {/* Motion / Shape tween connector line */}
                        {inMotionTween && (
                          <span
                            aria-hidden="true"
                            className={`absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] ${
                              inShapeTween ? 'bg-[#10B981]/85' : 'bg-[#E5A00D]/70'
                            }`}
                          />
                        )}

                        {/* Harmony Keyframe Dot */}
                        {kf && (
                          <span
                            title={
                              kf.easing.type === 'step'
                                ? 'Stop-Motion Keyframe'
                                : `Motion Keyframe (${kf.easing.type})`
                            }
                            className={`w-2.5 h-2.5 rounded-full z-10 border ${
                              kf.easing.type === 'step'
                                ? 'bg-[#EF4444] border-[#FCA5A5]'
                                : 'bg-[#F59E0B] border-[#FEF08A]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
