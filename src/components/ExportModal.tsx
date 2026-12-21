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
import {
  exportSceneJson,
  exportSceneVideo,
  selectSupportedVideoMimeType,
  triggerDownload,
} from '../engine/storage';
import { AnimationScene } from '../engine/types';
import { render3DStageFrameToContext, Stage3DWorldStyle } from './Stage3DView';
import { StudioToggle } from './StudioControls';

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
  const [export3DWorldStyle, setExport3DWorldStyle] = useState<Stage3DWorldStyle>('white');
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [lastResult, setLastResult] = useState<string | null>(null);

  if (!open) return null;

  const layersIn3D = scene.layers.filter(
    (l) => (l.type === 'drawing' || l.type === 'image') && l.in3DSpace
  );

  const export3DStageVideo = async (): Promise<string> => {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Video recording is not supported in this browser.');
    }
    const exportW = Math.max(2, scene.width & ~1);
    const exportH = Math.max(2, scene.height & ~1);
    const cam = {
      viewportW: exportW,
      viewportH: exportH,
      sceneW: scene.width,
      sceneH: scene.height,
      yawDeg: -24,
      pitchDeg: 14,
      zoom: 1,
      panX: 0,
      panY: 0,
      panZ: 0,
      camDist: 1450,
    };

    const offCanvas = document.createElement('canvas');
    offCanvas.width = exportW;
    offCanvas.height = exportH;
    offCanvas.style.position = 'fixed';
    offCanvas.style.left = '-10000px';
    offCanvas.style.top = '-10000px';
    offCanvas.style.width = `${exportW}px`;
    offCanvas.style.height = `${exportH}px`;
    offCanvas.style.pointerEvents = 'none';
    offCanvas.style.opacity = '0.001';
    document.body.appendChild(offCanvas);

    let stream: MediaStream | null = null;
    try {
      const ctx = offCanvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Could not initialize 3D export canvas.');
      render3DStageFrameToContext(ctx, exportW, exportH, scene, 1, layersIn3D, cam, {
        forExport: true,
        worldStyle: export3DWorldStyle,
      });

      const targetFps = Math.max(6, Math.min(60, scene.fps || 24));
      const capFn = (
        offCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
      ).captureStream;
      if (typeof capFn !== 'function') {
        throw new Error('Canvas captureStream() is not available in this browser.');
      }

      stream = capFn.call(offCanvas, targetFps);
      const videoTrack = stream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const chosen = selectSupportedVideoMimeType(false);
      let recorder: MediaRecorder;
      try {
        recorder = chosen.mimeType
          ? new MediaRecorder(stream, {
              mimeType: chosen.mimeType,
              videoBitsPerSecond: 5_000_000,
            })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      const actualMime = recorder.mimeType || chosen.mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const baseName = scene.name.replace(/\.[^.]+$/, '') || 'ToonSe_3D';
      const filename = `${baseName}_3D.${ext}`;

      const chunks: Blob[] = [];
      const stopped = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = (ev) => {
          reject(
            new Error(`3D recording failed: ${String((ev as { error?: unknown }).error ?? 'unknown')}`)
          );
        };
        recorder.onstop = () => resolve(new Blob(chunks, { type: actualMime }));
      });

      recorder.start(100);
      const frameMs = Math.max(16, Math.round(1000 / targetFps));
      const totalFrames = Math.max(1, scene.totalFrames);

      for (let f = 1; f <= totalFrames; f++) {
        render3DStageFrameToContext(ctx, exportW, exportH, scene, f, layersIn3D, cam, {
          forExport: true,
          worldStyle: export3DWorldStyle,
        });
        if (videoTrack && typeof videoTrack.requestFrame === 'function') {
          try {
            videoTrack.requestFrame();
          } catch {
            // Ignore
          }
        }
        setProgress(Math.min(95, Math.round((f / totalFrames) * 95)));
        await new Promise<void>((res) => {
          requestAnimationFrame(() => window.setTimeout(res, frameMs));
        });
      }

      await new Promise<void>((res) => window.setTimeout(res, Math.max(120, frameMs * 2)));
      if (recorder.state === 'recording') {
        try {
          recorder.requestData();
        } catch {
          // Ignore
        }
        await new Promise<void>((res) => window.setTimeout(res, 60));
        recorder.stop();
      }

      const blob = await stopped;
      setProgress(100);
      if (blob.size <= 0) throw new Error('3D video recording produced an empty file.');
      triggerDownload(blob, filename);
      const kb = Math.max(1, Math.round(blob.size / 1024));
      return `Exported 3D Space video ${filename} (${kb} KB · ${export3DWorldStyle === 'white' ? 'White World' : 'Dark Wired'})`;
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (offCanvas.parentNode) offCanvas.parentNode.removeChild(offCanvas);
    }
  };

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
      <div className="w-full max-w-2xl bg-[var(--bg-panel)] border border-[var(--border-strong)] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="h-12 px-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">ToonSe Real Production Export</h2>
            <span className="text-[11px] font-mono text-[var(--text-muted)] hidden sm:inline">
              {scene.width}×{scene.height} · {scene.fps}fps · {scene.totalFrames} frames
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Export Studio"
            className="w-8 h-8 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Global Export Options */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <StudioToggle
              checked={transparentBg}
              onChange={setTransparentBg}
              label="Transparent Alpha Channel (PNG / Sequence / Sprite Sheet)"
            />
            <span className="text-[11px] font-mono text-[var(--accent)]">
              Frame {currentFrame}/{scene.totalFrames}
            </span>
          </div>

          {busyLabel && (
            <div className="p-3 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)] space-y-1.5">
              <div className="flex justify-between text-xs text-[var(--text-primary)] font-medium">
                <span>Rendering {busyLabel}…</span>
                <span className="font-mono">{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--bg-track)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{ width: `${Math.max(6, progress)}%` }}
                />
              </div>
            </div>
          )}

          {lastResult && !busyLabel && (
            <div
              data-testid="export-result-banner"
              className="p-2.5 rounded-lg bg-[#16A34A]/15 border border-[#22C55E]/50 text-xs text-[#16A34A] dark:text-[#BBF7D0]"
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--accent)]/70 text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <Film className="w-4 h-4 text-[#3B82F6]" />
                <span>Real Video (.webm)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#38BDF8] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <Film className="w-4 h-4 text-[#38BDF8]" />
                <span>MP4 Video (Auto-Fallback WebM)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Encodes H.264 MP4 where supported by browser/Android, or falls back cleanly to WebM.
              </p>
            </button>

            {layersIn3D.length > 0 && (
              <div className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[#F59E0B]/50 sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Film className="w-4 h-4 text-[#F59E0B]" />
                    <span>3D Space Animation Video ({layersIn3D.length} 3D layer{layersIn3D.length === 1 ? '' : 's'})</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Renders all animated 3D keyframes directly from 3D Space in your chosen backdrop style.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setExport3DWorldStyle((w) => (w === 'white' ? 'darkWired' : 'white'))
                    }
                    className="h-7 px-2 rounded text-[11px] font-medium border border-[var(--border-strong)] bg-[var(--bg-input)] text-[var(--text-primary)]"
                  >
                    {export3DWorldStyle === 'white' ? 'White World' : 'Dark Wired'}
                  </button>
                  <button
                    type="button"
                    data-testid="export-video-3d-btn"
                    disabled={Boolean(busyLabel)}
                    onClick={() => runAsync('3D Space Video', export3DStageVideo)}
                    className="h-7 px-3 rounded bg-[#D97706] hover:bg-[#F59E0B] text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    Export 3D Video
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={() =>
                runAsync('Animated GIF89a', async () => {
                  await exportAnimatedGifFile(scene, setProgress);
                  return 'Exported Animated GIF (.gif)';
                })
              }
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#EC4899] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <Film className="w-4 h-4 text-[#EC4899]" />
                <span>Animated GIF (.gif)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#10B981] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <FolderArchive className="w-4 h-4 text-[#10B981]" />
                <span>PNG Image Sequence (.zip)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#F59E0B] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <LayoutGrid className="w-4 h-4 text-[#F59E0B]" />
                <span>Sprite Sheet + JSON Atlas (.zip)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#06B6D4] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <FileCode2 className="w-4 h-4 text-[#06B6D4]" />
                <span>Scalable Vector SVG (Frame {currentFrame})</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#A855F7] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <ImageIcon className="w-4 h-4 text-[#A855F7]" />
                <span>Current Frame PNG</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#EAB308] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <FileJson className="w-4 h-4 text-[#EAB308]" />
                <span>Game Engine Rig (.json)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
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
              className="p-3 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[#60A5FA] text-left transition-colors disabled:opacity-50"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] mb-1">
                <Download className="w-4 h-4 text-[#60A5FA]" />
                <span>ToonSe Project (.toonse)</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Complete editable project archive with all layers, palettes, rigs, and timeline exposures.
              </p>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
