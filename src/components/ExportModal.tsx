import React, { useState } from 'react';
import {
  Archive,
  Bone,
  Download,
  FileCode2,
  Film,
  Grid,
  Image as ImageIcon,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import {
  exportAnimatedGifFile,
  exportFrameSvgFile,
  exportGameRigJson,
  exportPngSequenceZip,
  exportSpriteSheetWithAtlasZip,
  exportTransparentPngFrame,
} from '../engine/exporters';
import { exportSceneJson, exportSceneWebm } from '../engine/storage';
import { AnimationScene } from '../engine/types';

interface ExportModalProps {
  scene: AnimationScene;
  currentFrame: number;
  onClose: () => void;
  onStatusMessage: (msg: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  scene,
  currentFrame,
  onClose,
  onStatusMessage,
}) => {
  const [transparentBg, setTransparentBg] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);

  const runAsync = async (label: string, fn: () => Promise<boolean>, successMsg: string) => {
    if (busyLabel) return;
    setBusyLabel(label);
    setProgress(5);
    try {
      const ok = await fn();
      onStatusMessage(ok ? successMsg : `${label} unavailable in this browser`);
    } catch {
      onStatusMessage(`Export failed for ${label}`);
    } finally {
      setBusyLabel(null);
      setProgress(0);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ToonSe Export Studio"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-xl bg-[#262629] border border-[#3F3F46] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-[#202024] border-b border-[#34343B] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-[#3B82F6] shrink-0" />
            <h2 className="text-sm font-semibold text-white truncate">Export & Render Studio</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export Studio"
            className="w-8 h-8 rounded flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-[#35353C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scene Meta + Alpha Toggle */}
        <div className="px-4 py-2.5 bg-[#1F1F23] border-b border-[#34343B] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="text-[#A1A1AA] font-mono">
            {scene.width}×{scene.height} · {scene.fps} fps · {scene.totalFrames} frames · Frame {currentFrame}
          </div>
          <label className="flex items-center gap-2 text-[#E4E4E7] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={transparentBg}
              onChange={(e) => setTransparentBg(e.target.checked)}
              className="accent-[#3B82F6] w-4 h-4"
            />
            <span>Transparent Alpha Background</span>
          </label>
        </div>

        {/* Live Progress Indicator */}
        {busyLabel && (
          <div className="px-4 py-2 bg-[#1D283A] border-b border-[#2D4566] space-y-1 shrink-0">
            <div className="flex items-center justify-between text-xs text-[#93C5FD]">
              <span>Rendering {busyLabel}…</span>
              <span className="font-mono tabular-nums">{progress}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#172030] rounded overflow-hidden">
              <div
                className="h-full bg-[#3B82F6] transition-all duration-150"
                style={{ width: `${Math.max(6, progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Export Grid */}
        <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* 1. WebM Movie */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() =>
              runAsync(
                'WebM Movie',
                () => exportSceneWebm(scene, setProgress),
                'Exported animation movie (.webm)'
              )
            }
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#3B82F6]/20 text-[#60A5FA] flex items-center justify-center shrink-0">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Video Movie (.webm)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Full 3D + Deformer composite movie at {scene.fps} fps
              </div>
            </div>
          </button>

          {/* 2. Animated GIF */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() =>
              runAsync(
                'Animated GIF',
                () => exportAnimatedGifFile(scene, setProgress),
                'Exported Animated GIF (.gif)'
              )
            }
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#F59E0B]/20 text-[#FBBF24] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Animated GIF (.gif)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Looping GIF89a with real LZW compression
              </div>
            </div>
          </button>

          {/* 3. PNG Sequence ZIP */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() =>
              runAsync(
                'PNG Sequence ZIP',
                () => exportPngSequenceZip(scene, transparentBg, setProgress),
                'Exported PNG Image Sequence (.zip)'
              )
            }
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#22C55E]/20 text-[#4ADE80] flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">PNG Sequence (.zip)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                All {scene.totalFrames} frames packed in a real ZIP archive
              </div>
            </div>
          </button>

          {/* 4. Sprite Sheet + JSON Atlas ZIP */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() =>
              runAsync(
                'Sprite Sheet + Atlas',
                () => exportSpriteSheetWithAtlasZip(scene, transparentBg),
                'Exported Sprite Sheet + JSON Atlas (.zip)'
              )
            }
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#A855F7]/20 text-[#C084FC] flex items-center justify-center shrink-0">
              <Grid className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Sprite Sheet + Atlas (.zip)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Unity / Godot / Phaser sheet PNG + frame atlas JSON
              </div>
            </div>
          </button>

          {/* 5. Single Frame PNG */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              exportTransparentPngFrame(scene, currentFrame, transparentBg);
              onStatusMessage(
                `Exported Frame ${currentFrame} PNG${transparentBg ? ' (Alpha)' : ''}`
              );
            }}
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#06B6D4]/20 text-[#22D3EE] flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Current Frame (.png)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Full-res Frame {currentFrame} ({transparentBg ? 'Transparent' : 'Opaque'})
              </div>
            </div>
          </button>

          {/* 6. Vector Frame SVG */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              exportFrameSvgFile(scene, currentFrame);
              onStatusMessage(`Exported scalable Vector SVG (Frame ${currentFrame})`);
            }}
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#EC4899]/20 text-[#F472B6] flex items-center justify-center shrink-0">
              <FileCode2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Vector Artwork (.svg)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Resolution-independent deformed SVG paths
              </div>
            </div>
          </button>

          {/* 7. Game Bone Rig JSON */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              exportGameRigJson(scene);
              onStatusMessage('Exported Harmony Game Bone Rig (.json)');
            }}
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#10B981]/20 text-[#34D399] flex items-center justify-center shrink-0">
              <Bone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Game Rig & Deformers (.json)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Bones, Curve, Envelope, Mesh, Puppet pins & keyframes
              </div>
            </div>
          </button>

          {/* 8. Save ToonSe Project */}
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              exportSceneJson(scene);
              onStatusMessage('Saved project archive (.toonse.json)');
            }}
            className="p-3 rounded-lg bg-[#2E2E33] hover:bg-[#37373E] border border-[#3F3F46] hover:border-[#3B82F6] text-left flex items-start gap-3 transition-colors disabled:opacity-50"
          >
            <div className="w-9 h-9 rounded-md bg-[#64748B]/25 text-[#CBD5E1] flex items-center justify-center shrink-0">
              <Save className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">ToonSe Project (.toonse.json)</div>
              <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                Complete editable scene, palette, layers & audio
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
