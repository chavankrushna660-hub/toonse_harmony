import React, { useState } from 'react';
import {
  Download,
  FileCode2,
  FileJson,
  Film,
  FolderArchive,
  Image as ImageIcon,
  LayoutGrid,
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
import { exportSceneJson, exportSceneVideo } from '../engine/storage';
import { AnimationScene } from '../engine/types';

interface ExportModalProps {
  open?: boolean;
  scene: AnimationScene;
  currentFrame: number;
  onClose: () => void;
  onStatusMessage: (msg: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open = true,
  scene,
  currentFrame,
  onClose,
  onStatusMessage,
}) => {
  const [transparentBg, setTransparentBg] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [lastResult, setLastResult] = useState<string | null>(null);

  if (!open) return null;

  const runAsync = async (label: string, fn: () => Promise<string | void>) => {
    setBusyLabel(label);
    setProgress(5);
    setLastResult(null);
    try {
      const msg = await fn();
      const finalMsg = msg || `${label} exported cleanly!`;
      setLastResult(finalMsg);
      onStatusMessage(finalMsg);
    } catch (err) {
      const errMsg = `Export failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
      setLastResult(errMsg);
      onStatusMessage(errMsg);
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
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3"
    >
      <div className="w-full max-w-2xl bg-[#27272B] border border-[#42424A] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="h-12 px-4 bg-[#1E1E21] border-b border-[#383840] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[#3B82F6]" />
            <h2 className="text-sm font-semibold text-white">ToonSe Real Production Export</h2>
            <span className="text-[11px] font-mono text-[#A1A1AA] hidden sm:inline">
              {scene.width}×{scene.height} · {scene.fps}fps · {scene.totalFrames} frames
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export Studio"
            className="w-8 h-8 rounded hover:bg-[#35353C] text-[#A1A1AA] hover:text-white flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Global Export Options */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#1F1F23] border border-[#36363D]">
            <label className="flex items-center gap-2 text-xs text-[#E4E4E7] cursor-pointer">
              <input
                type="checkbox"
                checked={transparentBg}
                onChange={(e) => setTransparentBg(e.target.checked)}
                className="accent-[#3B82F6] w-4 h-4"
              />
              <span>Transparent Alpha Channel (PNG / PNG Sequence / Sprite Sheet)</span>
            </label>
            <span className="text-[11px] font-mono text-[#60A5FA]">
              Frame {currentFrame}/{scene.totalFrames}
            </span>
          </div>

          {busyLabel && (
            <div className="p-3 rounded-lg bg-[#1D4ED8]/20 border border-[#3B82F6] space-y-1.5">
              <div className="flex justify-between text-xs text-white font-medium">
                <span>Rendering {busyLabel}…</span>
                <span className="font-mono">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#18181B] overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-150"
                  style={{ width: `${Math.max(6, progress)}%` }}
                />
              </div>
            </div>
          )}

          {lastResult && !busyLabel && (
            <div
              data-testid="export-result-banner"
              className="p-2.5 rounded-lg bg-[#16A34A]/15 border border-[#22C55E]/50 text-xs text-[#BBF7D0]"
            >
              {lastResult}
            </div>
          )}

          {/* Export Format Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              data-testid="export-video-webm-btn"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('Real Video (WebM)', async () => {
                  const res = await exportSceneVideo(scene, setProgress, {
                    preferMp4: false,
                    download: true,
                  });
                  if (!res.ok) throw new Error(res.error || 'Video encoding failed');
                  const kb = Math.max(1, Math.round(res.size / 1024));
                  return `Exported ${res.filename} (${kb} KB · ${res.mimeType})`;
                })
              }
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#3B82F6]/70 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <Film className="w-4 h-4 text-[#3B82F6]" />
                <span>Real Video (.webm)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Full-resolution multi-frame video render with all layers, 3D cameras, bones &amp; deformers.
              </p>
            </button>

            <button
              type="button"
              data-testid="export-video-mp4-btn"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('Real Video (MP4 / H.264)', async () => {
                  const res = await exportSceneVideo(scene, setProgress, {
                    preferMp4: true,
                    download: true,
                  });
                  if (!res.ok) throw new Error(res.error || 'Video encoding failed');
                  const kb = Math.max(1, Math.round(res.size / 1024));
                  return `Exported ${res.filename} (${kb} KB · ${res.mimeType})`;
                })
              }
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#38BDF8] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <Film className="w-4 h-4 text-[#38BDF8]" />
                <span>MP4 Video (Auto-Fallback WebM)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Encodes H.264 MP4 where supported by browser/Android, or falls back cleanly to WebM.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('Animated GIF89a', async () => {
                  await exportAnimatedGifFile(scene, setProgress);
                  return 'Exported Animated GIF (.gif)';
                })
              }
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#EC4899] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <Film className="w-4 h-4 text-[#EC4899]" />
                <span>Animated GIF (.gif)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Real binary LZW-encoded GIF89a looping animation — ready to share anywhere.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('PNG Sequence ZIP', async () => {
                  await exportPngSequenceZip(scene, transparentBg, setProgress);
                  return 'Exported PNG Sequence (.zip)';
                })
              }
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#10B981] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <FolderArchive className="w-4 h-4 text-[#10B981]" />
                <span>PNG Image Sequence (.zip)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Every frame bundled into a real .zip archive for Premiere, After Effects, or Resolve.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('Sprite Sheet + Atlas ZIP', async () => {
                  await exportSpriteSheetWithAtlasZip(scene, transparentBg);
                  return 'Exported Sprite Sheet + JSON Atlas (.zip)';
                })
              }
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#F59E0B] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <LayoutGrid className="w-4 h-4 text-[#F59E0B]" />
                <span>Sprite Sheet + JSON Atlas (.zip)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Game-ready spritesheet PNG + frame coordinate JSON atlas for Unity, Godot, or Phaser.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() => {
                exportFrameSvgFile(scene, currentFrame);
                onStatusMessage(`Exported scalable vector SVG (Frame ${currentFrame})`);
              }}
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#06B6D4] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <FileCode2 className="w-4 h-4 text-[#06B6D4]" />
                <span>Scalable Vector SVG (Frame {currentFrame})</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Resolution-independent SVG paths with linked gradients &amp; deformers baked cleanly.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() => {
                exportTransparentPngFrame(scene, currentFrame, transparentBg);
                onStatusMessage(`Exported Frame ${currentFrame} PNG`);
              }}
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#A855F7] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <ImageIcon className="w-4 h-4 text-[#A855F7]" />
                <span>Current Frame PNG</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                High-resolution still render of Frame {currentFrame} (opaque or transparent alpha).
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() => {
                exportGameRigJson(scene);
                onStatusMessage('Exported Game Bone & Deformer Rig JSON');
              }}
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#EAB308] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <FileJson className="w-4 h-4 text-[#EAB308]" />
                <span>Game Engine Rig (.json)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Exports Bone chains, parent-child rigs, Curve, Envelope, Mesh &amp; Puppet keyframes.
              </p>
            </button>

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() => {
                exportSceneJson(scene);
                onStatusMessage('Saved full .toonse project file');
              }}
              className="p-3 rounded-lg bg-[#222226] hover:bg-[#2E2E36] border border-[#383840] hover:border-[#60A5FA] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-white mb-1">
                <Download className="w-4 h-4 text-[#60A5FA]" />
                <span>ToonSe Project (.toonse)</span>
              </div>
              <p className="text-[11px] text-[#A1A1AA]">
                Complete editable project archive with all layers, palettes, rigs, and timeline exposures.
              </p>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
