import React, { useState } from 'react';
import { X } from 'lucide-react';
import { AnimationScene } from '../engine/types';
import { StudioColorButton, StudioSelect } from './StudioControls';

interface SceneSettingsModalProps {
  scene: AnimationScene;
  onClose: () => void;
  onApply: (patch: {
    name: string;
    width: number;
    height: number;
    fps: number;
    totalFrames: number;
    backgroundColor: string;
  }) => void;
}

export const SceneSettingsModal: React.FC<SceneSettingsModalProps> = ({
  scene,
  onClose,
  onApply,
}) => {
  const [name, setName] = useState(scene.name);
  const [width, setWidth] = useState(scene.width);
  const [height, setHeight] = useState(scene.height);
  const [fps, setFps] = useState(scene.fps);
  const [totalFrames, setTotalFrames] = useState(scene.totalFrames);
  const [backgroundColor, setBackgroundColor] = useState(scene.backgroundColor);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply({
      name: name.trim() || 'Untitled_Scene.toonse',
      width: Math.max(320, Math.min(3840, width)),
      height: Math.max(240, Math.min(2160, height)),
      fps: Math.max(1, Math.min(60, fps)),
      totalFrames: Math.max(1, Math.min(360, totalFrames)),
      backgroundColor,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scene Settings"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[var(--bg-panel)] border border-[var(--border-strong)] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Scene Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scene Settings"
            className="w-7 h-7 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[var(--text-secondary)]">Scene Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-2.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)]">Resolution Width</span>
              <input
                type="number"
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)]">Resolution Height</span>
              <input
                type="number"
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="text-[var(--text-secondary)]">Frame Rate (FPS)</span>
              <StudioSelect
                ariaLabel="Frame Rate"
                value={String(fps)}
                onChange={(v) => setFps(Number(v))}
                options={[
                  { value: '12', label: '12 fps (Animatic)' },
                  { value: '24', label: '24 fps (Cinema)' },
                  { value: '30', label: '30 fps (Broadcast)' },
                  { value: '60', label: '60 fps (Fluid)' },
                ]}
              />
            </div>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)]">Scene Length (Frames)</span>
              <input
                type="number"
                min={1}
                max={360}
                value={totalFrames}
                onChange={(e) => setTotalFrames(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-[var(--text-secondary)]">Stage Paper Colour</span>
            <StudioColorButton
              value={backgroundColor}
              onChange={setBackgroundColor}
              ariaLabel="Stage Paper Colour"
              align="right"
            />
          </div>
        </div>

        <div className="px-4 py-3 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-9 px-4 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold"
          >
            Apply Settings
          </button>
        </div>
      </form>
    </div>
  );
};
