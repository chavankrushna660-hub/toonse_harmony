import React, { useState } from 'react';
import { X } from 'lucide-react';
import { AnimationScene } from '../engine/types';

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
        className="w-full max-w-md bg-[#2A2A2E] border border-[#42424A] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#232326] border-b border-[#383840] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Scene Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scene Settings"
            className="w-7 h-7 rounded hover:bg-[#383840] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[#D4D4D8]">Scene Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-2.5 rounded bg-[#1C1C1F] border border-[#3C3C44] text-white outline-none focus:border-[#3B82F6]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[#D4D4D8]">Resolution Width</span>
              <input
                type="number"
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[#1C1C1F] border border-[#3C3C44] font-mono text-white outline-none focus:border-[#3B82F6]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#D4D4D8]">Resolution Height</span>
              <input
                type="number"
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[#1C1C1F] border border-[#3C3C44] font-mono text-white outline-none focus:border-[#3B82F6]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[#D4D4D8]">Frame Rate (FPS)</span>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full h-9 px-2 rounded bg-[#1C1C1F] border border-[#3C3C44] font-mono text-white"
              >
                <option value={12}>12 fps (Animatic / 2s)</option>
                <option value={24}>24 fps (Cinema Harmony)</option>
                <option value={30}>30 fps (Broadcast)</option>
                <option value={60}>60 fps (Fluid)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#D4D4D8]">Scene Length (Frames)</span>
              <input
                type="number"
                min={1}
                max={360}
                value={totalFrames}
                onChange={(e) => setTotalFrames(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded bg-[#1C1C1F] border border-[#3C3C44] font-mono text-white outline-none focus:border-[#3B82F6]"
              />
            </label>
          </div>

          <label className="flex items-center justify-between pt-1">
            <span className="text-[#D4D4D8]">Stage Paper Colour</span>
            <input
              type="color"
              value={backgroundColor}
              onChange={(e) => setBackgroundColor(e.target.value)}
              className="w-10 h-8 rounded bg-transparent border border-[#52525B] cursor-pointer"
            />
          </label>
        </div>

        <div className="px-4 py-3 bg-[#232326] border-t border-[#383840] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded bg-[#35353B] hover:bg-[#44444C] text-[#E4E4E7] text-xs font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-9 px-4 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-semibold"
          >
            Apply Settings
          </button>
        </div>
      </form>
    </div>
  );
};
