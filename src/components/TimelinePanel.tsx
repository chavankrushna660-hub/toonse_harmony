import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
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
import { StudioSelect } from './StudioControls';
import { EditPencilIcon } from './ToolIcons';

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
  onRenameLayer?: (layerId: string, name: string) => void;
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
  autoRecordMode?: boolean;
  onToggleAutoRecordMode?: () => void;
  onRecordKeyframeAndStep?: () => void;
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
  onRenameLayer,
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
  autoRecordMode = false,
  onToggleAutoRecordMode,
  onRecordKeyframeAndStep,
  onToggleStopMotionKeyframe,
  onToggleShapeTween,
  onCreateBlankDrawing,
  onDuplicateDrawing,
  onExtendExposure,
}) => {
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [editingLayerId, setEditingLayerId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState<string>('');
  const [scrollWindow, setScrollWindow] = useState<{ scrollLeft: number; viewportW: number }>({
    scrollLeft: 0,
    viewportW: 1200,
  });

  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const syncWidth = () => {
      setScrollWindow((prev) =>
        prev.viewportW === el.clientWidth ? prev : { ...prev, viewportW: el.clientWidth || 1200 }
      );
    };
    syncWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  // Horizontal window virtualization: renders only visible frames + small overscan buffer
  // so 10,000+ frame / 100k-drawing projects keep a constant lightweight DOM (~50 cells/row).
  const { visibleFrames, leftSpacerW, rightSpacerW } = useMemo(() => {
    const overscan = 10;
    const startIdx = Math.max(0, Math.floor(scrollWindow.scrollLeft / CELL_W) - overscan);
    const visibleCount = Math.ceil(scrollWindow.viewportW / CELL_W) + overscan * 2;
    const endIdx = Math.min(scene.totalFrames - 1, startIdx + visibleCount);
    const list: number[] = [];
    for (let i = startIdx; i <= endIdx; i++) list.push(i + 1);
    return {
      visibleFrames: list,
      leftSpacerW: startIdx * CELL_W,
      rightSpacerW: Math.max(0, (scene.totalFrames - 1 - endIdx) * CELL_W),
    };
  }, [scene.totalFrames, scrollWindow.scrollLeft, scrollWindow.viewportW]);

  const commitRename = (layerId: string) => {
    const trimmed = draftName.trim();
    if (trimmed && onRenameLayer) {
      onRenameLayer(layerId, trimmed);
    }
    setEditingLayerId(null);
  };

  const getLayerIcon = (layer: StudioLayer) => {
    if (layer.type === 'peg') return <GitBranch className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
    if (layer.type === 'camera') return <Camera className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
    if (layer.type === 'audio') return <Music className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
    return <Layers className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
  };

  return (
    <section
      aria-label="Harmony Timeline"
      className={`bg-[var(--bg-panel)] border-t border-[var(--border-subtle)] flex flex-col select-none ${
        compactMobile ? 'h-full' : 'h-[224px] shrink-0'
      }`}
    >
      {/* Timeline Top Toolbar: Transport + Onion Skin + Frame Actions */}
      <div className="min-h-[38px] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-2 py-1 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
        {/* Left: Layer & Cell Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddDrawingLayer}
            aria-label="Add Drawing Layer"
            title="Add Drawing Layer"
            className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--text-primary)]" />
            <span>Draw</span>
          </button>
          <button
            type="button"
            onClick={onAddPegForLayer}
            aria-label="Add Peg Layer"
            title="Add Peg Parent (Ctrl+P)"
            className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <span>Peg</span>
          </button>
          <button
            type="button"
            onClick={() => audioInputRef.current?.click()}
            aria-label="Import Audio Track"
            title="Import Audio Track"
            className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <Music className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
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

          <div className="w-px h-4 bg-[var(--border-strong)] mx-1" />

          {onToggleAutoRecordMode && (
            <button
              type="button"
              data-testid="timeline-auto-rec-toggle"
              onClick={onToggleAutoRecordMode}
              title="Auto-Record Keyframe Mode: automatically records animated keyframes on every move/pose"
              className={`h-7 px-2 rounded text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap border transition-colors ${
                autoRecordMode
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoRecordMode
                    ? 'bg-[var(--accent-fg)] animate-pulse'
                    : 'border border-[var(--text-muted)]'
                }`}
              />
              <span>Auto-Rec</span>
            </button>
          )}
          <button
            type="button"
            data-testid="timeline-add-kf-btn"
            onClick={onInsertKeyframe}
            aria-label="Insert Keyframe"
            title="Record / Add Keyframe on Current Frame (F6)"
            className="h-7 px-2 rounded hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <Diamond className="w-3.5 h-3.5" />
            <span>+KF</span>
          </button>
          {onRecordKeyframeAndStep && (
            <button
              type="button"
              data-testid="timeline-kf-step-btn"
              onClick={onRecordKeyframeAndStep}
              title="Record Keyframe and advance +6 frames for next animation pose"
              className="h-7 px-1.5 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[10px] font-semibold whitespace-nowrap"
            >
              KF+6f
            </button>
          )}
          <button
            type="button"
            onClick={onToggleStopMotionKeyframe}
            aria-label="Toggle Stop-Motion Hold Keyframe"
            title="Toggle Motion / Stop-Motion Keyframe"
            className="h-7 px-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[11px] whitespace-nowrap"
          >
            Hold
          </button>
          <button
            type="button"
            onClick={onToggleShapeTween}
            aria-label="Toggle Shape Morph Tween"
            title="Shape Morph Tween between drawings"
            className="h-7 px-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[11px] font-medium whitespace-nowrap"
          >
            Shape
          </button>
          <button
            type="button"
            onClick={onDuplicateDrawing}
            aria-label="Duplicate Drawing"
            title="Duplicate Drawing on Frame"
            className="h-7 px-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center gap-1 text-[11px] whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Dup</span>
          </button>
          <button
            type="button"
            onClick={onCreateBlankDrawing}
            aria-label="Create Blank Drawing"
            title="Create Empty Drawing"
            className="h-7 px-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center gap-1 text-[11px] whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Blank</span>
          </button>
          <button
            type="button"
            onClick={onExtendExposure}
            aria-label="Extend Exposure"
            title="Extend Exposure to Current Frame (F5)"
            className="h-7 px-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] text-[11px] whitespace-nowrap"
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
            className="w-7 h-7 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(Math.max(1, currentFrame - 1))}
            aria-label="Previous Frame"
            className="w-7 h-7 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`w-8 h-7 rounded flex items-center justify-center transition-colors ${
              isPlaying
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] ring-1 ring-[var(--border-strong)]'
                : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(Math.min(scene.totalFrames, currentFrame + 1))}
            aria-label="Next Frame"
            className="w-7 h-7 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSetFrame(scene.totalFrames)}
            aria-label="Last Frame"
            className="w-7 h-7 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleLoop}
            aria-label="Toggle Loop Playback"
            aria-pressed={loopPlayback}
            className={`w-7 h-7 rounded flex items-center justify-center transition-colors ${
              loopPlayback
                ? 'bg-[var(--accent)]/20 text-[var(--accent)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <div
            data-testid="timeline-frame-counter"
            className="ml-1 px-2 h-7 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] flex items-center gap-1 text-xs font-mono tabular-nums text-[var(--text-primary)]"
          >
            <span>F</span>
            <span className="text-[var(--accent)] font-semibold">{currentFrame}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <button
              type="button"
              onClick={() => onChangeTotalFrames(scene.totalFrames + 12)}
              title="Click to add +12 frames"
              aria-label="Add 12 frames to timeline"
              className="hover:text-[var(--accent)]"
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
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="inline-block w-2 h-2 rounded-full border border-current opacity-60" />
            <span className="inline-block w-2 h-2 rounded-full bg-current -ml-1.5" />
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
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Shift+Trace
            </button>
          )}

          <div className="w-[82px]">
            <StudioSelect
              ariaLabel="FPS"
              compact
              value={String(scene.fps)}
              onChange={(v) => onChangeFps(Number(v))}
              options={[
                { value: '12', label: '12 fps' },
                { value: '24', label: '24 fps' },
                { value: '30', label: '30 fps' },
                { value: '60', label: '60 fps' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Timeline Body: Left Layer Stack + Right Frame Grid */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Layer Track Headers */}
        <div className="w-[196px] sm:w-[248px] bg-[var(--bg-panel)] border-r border-[var(--border-subtle)] flex flex-col shrink-0 overflow-y-auto">
          {/* Ruler header spacer */}
          <div className="h-6 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-2 flex items-center justify-between text-[10px] font-medium text-[var(--text-muted)] shrink-0">
            <span>Layers</span>
            <span className="font-mono">Edit · Vis · Lock</span>
          </div>

          {scene.layers.map((layer) => {
            const isSelected = layer.id === activeLayerId;
            const isChild = Boolean(layer.parentId);
            const isEditing = editingLayerId === layer.id;
            return (
              <div
                key={layer.id}
                className={`h-8 border-b border-[var(--border-subtle)] px-1.5 flex items-center justify-between gap-1 shrink-0 transition-colors ${
                  isSelected ? 'bg-[var(--accent)]/18' : 'hover:bg-[var(--bg-hover)]/60'
                }`}
              >
                {isEditing ? (
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      data-testid={`timeline-rename-input-${layer.id}`}
                      aria-label={`Rename ${layer.name}`}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={() => commitRename(layer.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(layer.id);
                        if (e.key === 'Escape') setEditingLayerId(null);
                      }}
                      className="flex-1 min-w-0 h-6 px-1.5 rounded bg-[var(--bg-input)] border border-[var(--accent)] text-xs text-[var(--text-primary)] outline-none"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitRename(layer.id);
                      }}
                      aria-label="Save layer name"
                      className="w-5 h-5 rounded bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectLayer(layer.id)}
                    className={`flex-1 min-w-0 flex items-center gap-1.5 text-left h-full ${
                      isChild ? 'pl-3' : ''
                    }`}
                  >
                    <span
                      className={`w-1 h-4 rounded-xs shrink-0 ${
                        isSelected ? 'bg-[var(--text-primary)]' : 'bg-[var(--border-strong)]'
                      }`}
                    />
                    {getLayerIcon(layer)}
                    <span
                      className={`text-xs truncate ${
                        isSelected
                          ? 'text-[var(--text-primary)] font-semibold'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {layer.name}
                    </span>
                    {layer.in3DSpace && (
                      <span className="px-1 py-0.2 rounded bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[9px] font-mono font-semibold text-[var(--text-primary)] shrink-0">
                        3D
                      </span>
                    )}
                  </button>
                )}

                <div className="flex items-center gap-0.5 shrink-0">
                  {onRenameLayer && !isEditing && (
                    <button
                      type="button"
                      data-testid={`timeline-rename-btn-${layer.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingLayerId(layer.id);
                        setDraftName(layer.name);
                      }}
                      aria-label={`Rename ${layer.name}`}
                      title={`Rename ${layer.name}`}
                      className="w-5 h-6 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                    >
                      <EditPencilIcon className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleLayerVisible(layer.id)}
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                    className={`w-6 h-6 rounded flex items-center justify-center ${
                      layer.visible ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)] opacity-50'
                    } hover:bg-[var(--bg-hover)]`}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    data-testid={`timeline-lock-btn-${layer.id}`}
                    onClick={() => onToggleLayerLock(layer.id)}
                    aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                    title={layer.locked ? 'Unlock Layer' : 'Lock Layer (Prevents Selection & Editing)'}
                    className={`w-6 h-6 rounded flex items-center justify-center ${
                      layer.locked
                        ? 'text-[var(--accent-fg)] bg-[var(--accent)]'
                        : 'text-[var(--text-muted)]'
                    } hover:bg-[var(--bg-hover)]`}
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
                        layer.solo
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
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
                      className="w-5 h-6 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Scrollable Frame Grid (Virtualized for 100k-drawing scalability) */}
        <div
          ref={gridScrollRef}
          onScroll={(e) => {
            const sl = e.currentTarget.scrollLeft;
            setScrollWindow((prev) =>
              Math.abs(prev.scrollLeft - sl) < CELL_W * 0.5 ? prev : { ...prev, scrollLeft: sl }
            );
          }}
          className="flex-1 min-w-0 overflow-auto relative bg-[var(--bg-app)]"
        >
          <div style={{ width: `${scene.totalFrames * CELL_W}px` }} className="relative min-w-full">
            {/* Frame Ruler */}
            <div className="h-6 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex sticky top-0 z-20">
              {leftSpacerW > 0 && <div style={{ width: `${leftSpacerW}px` }} className="shrink-0" />}
              {visibleFrames.map((f) => {
                const isCur = f === currentFrame;
                const isMajor = f === 1 || f % 5 === 0;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onSetFrame(f)}
                    aria-label={`Go to frame ${f}`}
                    style={{ width: `${CELL_W}px` }}
                    className={`h-full shrink-0 border-r border-[var(--border-subtle)] text-[10px] font-mono tabular-nums flex items-center justify-center transition-colors ${
                      isCur
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                        : isMajor
                          ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {isMajor || isCur ? f : '·'}
                  </button>
                );
              })}
              {rightSpacerW > 0 && <div style={{ width: `${rightSpacerW}px` }} className="shrink-0" />}
            </div>

            {/* Playhead vertical indicator line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-6 bottom-0 w-0.5 bg-[var(--text-primary)]/75 z-10"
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
                  className={`h-8 border-b border-[var(--border-subtle)] flex relative ${
                    isSelected ? 'bg-[var(--accent)]/10' : ''
                  }`}
                >
                  {layer.type === 'audio' && layer.audioPeaks && layer.audioPeaks.length > 0 && (
                    <div className="pointer-events-none absolute inset-0 flex items-center gap-[1px] px-1 opacity-70">
                      {layer.audioPeaks.map((amp, i) => (
                        <div
                          key={i}
                          className="bg-[var(--text-secondary)] w-1 rounded-xs"
                          style={{ height: `${Math.max(12, Math.round(amp * 88))}%` }}
                        />
                      ))}
                    </div>
                  )}

                  {leftSpacerW > 0 && <div style={{ width: `${leftSpacerW}px` }} className="shrink-0" />}
                  {visibleFrames.map((f) => {
                    const exp = layer.exposures[f];
                    const prevExp = layer.exposures[f - 1];
                    const isNewExp = Boolean(exp) && exp !== prevExp;
                    const kf = kfMap.get(f);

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
                        className={`h-full shrink-0 border-r border-[var(--border-subtle)] relative flex items-center justify-center transition-colors ${
                          exp
                            ? isSelected
                              ? 'bg-[var(--accent)]/25'
                              : 'bg-[var(--bg-elevated)]'
                            : 'hover:bg-[var(--bg-hover)]/50'
                        }`}
                      >
                        {isNewExp && (
                          <span
                            className={`font-mono text-[var(--text-primary)] leading-none ${
                              kf ? 'absolute top-0.5 left-1 text-[8px] opacity-80' : 'text-[10px]'
                            }`}
                          >
                            {exp}
                          </span>
                        )}

                        {inMotionTween && (
                          <span
                            aria-hidden="true"
                            className={`absolute inset-x-0 top-1/2 -translate-y-1/2 ${
                              inShapeTween
                                ? 'h-0 border-t-2 border-dashed border-[var(--text-primary)]/70'
                                : 'h-[2px] bg-[var(--text-secondary)]/65'
                            }`}
                          />
                        )}

                        {kf && (
                          <span
                            title={
                              kf.easing.type === 'step'
                                ? 'Stop-Motion Keyframe'
                                : `Motion Keyframe (${kf.easing.type})`
                            }
                            className={`w-2.5 h-2.5 z-10 border ${
                              kf.easing.type === 'step'
                                ? 'rounded-xs bg-[var(--bg-surface)] border-[var(--text-primary)] border-2'
                                : 'rounded-full bg-[var(--text-primary)] border-[var(--bg-surface)]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                  {rightSpacerW > 0 && <div style={{ width: `${rightSpacerW}px` }} className="shrink-0" />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
