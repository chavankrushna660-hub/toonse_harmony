import React, { useState } from 'react';
import { Film, X } from 'lucide-react';
import { render3DStageFrameToContext, Stage3DWorldStyle } from './Stage3DView';
import {
  exportSceneVideo,
  selectSupportedVideoMimeType,
  triggerDownload,
} from '../engine/storage';
import { AnimationScene } from '../engine/types';

interface ExportModalProps {
  open: boolean;
  scene: AnimationScene;
  currentFrame: number;
  onClose: () => void;
  onStatusMessage: (msg: string) => void;
}

/**
 * Single MP4 Export Modal.
 * All other export formats (WebM, GIF, PNG sequence, Sprite Sheet, SVG, PNG frame, JSON)
 * have been strictly removed per user request — only ONE single MP4 video export remains.
 */
export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  scene,
  onClose,
  onStatusMessage,
}) => {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [exportError, setExportError] = useState('');

  if (!open) return null;

  const layersIn3D = scene.layers.filter(
    (l) => (l.type === 'drawing' || l.type === 'image') && l.in3DSpace
  );
  const has3D = layersIn3D.length > 0;
  const exportSource: '2d' | '3d' = has3D ? '3d' : '2d';

  const exportClean3DMp4 = async (
    onProg: (p: number) => void,
    worldStyle: Stage3DWorldStyle = 'white'
  ) => {
    const baseName = scene.name.replace(/\.[^.]+$/, '') || 'ToonSe_3D';
    if (typeof MediaRecorder === 'undefined') {
      return { ok: false, filename: `${baseName}.mp4`, size: 0, error: 'MediaRecorder is not supported in this browser.' };
    }

    const exportW = Math.max(2, scene.width & ~1);
    const exportH = Math.max(2, scene.height & ~1);
    const canvas = document.createElement('canvas');
    canvas.width = exportW;
    canvas.height = exportH;
    canvas.style.position = 'fixed';
    canvas.style.left = '-10000px';
    canvas.style.top = '-10000px';
    canvas.style.width = `${exportW}px`;
    canvas.style.height = `${exportH}px`;
    canvas.style.pointerEvents = 'none';
    canvas.style.opacity = '0.001';
    document.body.appendChild(canvas);

    let stream: MediaStream | null = null;
    try {
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        return { ok: false, filename: `${baseName}.mp4`, size: 0, error: 'Could not initialize export canvas.' };
      }

      const cam = {
        viewportW: exportW,
        viewportH: exportH,
        sceneW: scene.width,
        sceneH: scene.height,
        yawDeg: -24,
        pitchDeg: 14,
        zoom: 1.0,
        panX: 0,
        panY: 0,
        panZ: 0,
        camDist: 1450,
      };

      // Strictly clean drawings-only pass: forExport=true strips ALL wires, grid, axes, labels, bounds, and overlays!
      render3DStageFrameToContext(ctx, exportW, exportH, scene, 1, layersIn3D, cam, {
        forExport: true,
        worldStyle,
      });

      const targetFps = Math.max(6, Math.min(60, scene.fps || 24));
      const capFn = (
        canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }
      ).captureStream;
      if (typeof capFn !== 'function') {
        return { ok: false, filename: `${baseName}.mp4`, size: 0, error: 'Canvas captureStream() is unavailable.' };
      }

      stream = capFn.call(canvas, targetFps);
      const videoTrack = stream.getVideoTracks()[0] as
        | (MediaStreamTrack & { requestFrame?: () => void })
        | undefined;
      const chosen = selectSupportedVideoMimeType(true);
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

      const actualMime = recorder.mimeType || chosen.mimeType || 'video/mp4';
      const filename = `${baseName}_3D.mp4`;

      const chunks: Blob[] = [];
      const stopped = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = (ev) => {
          reject(new Error(`Recording error: ${String((ev as { error?: unknown }).error ?? 'unknown')}`));
        };
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: actualMime }));
        };
      });

      recorder.start(100);
      onProg(2);
      const frameMs = Math.max(16, Math.round(1000 / targetFps));
      const totalFrames = Math.max(1, scene.totalFrames);

      for (let f = 1; f <= totalFrames; f++) {
        render3DStageFrameToContext(ctx, exportW, exportH, scene, f, layersIn3D, cam, {
          forExport: true,
          worldStyle,
        });
        if (videoTrack && typeof videoTrack.requestFrame === 'function') {
          try {
            videoTrack.requestFrame();
          } catch {
            // Ignore if unsupported
          }
        }
        onProg(Math.min(95, Math.round((f / totalFrames) * 95)));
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
      onProg(100);
      if (blob.size <= 0) {
        return { ok: false, filename, size: 0, error: 'Encoded video produced 0 bytes.' };
      }
      triggerDownload(blob, filename);
      return { ok: true, filename, size: blob.size };
    } catch (err) {
      return {
        ok: false,
        filename: `${baseName}_3D.mp4`,
        size: 0,
        error: err instanceof Error ? err.message : 'MP4 export failed.',
      };
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
  };

  const handleExportMp4 = async () => {
    setBusy(true);
    setProgress(0);
    setExportError('');
    setStatusLabel(
      exportSource === '3d'
        ? 'Recording 3D animation (drawings only) to MP4...'
        : 'Encoding scene animation to MP4...'
    );

    const res =
      exportSource === '3d'
        ? await exportClean3DMp4(setProgress, 'white')
        : await exportSceneVideo(scene, setProgress, { preferMp4: true, download: true });

    setBusy(false);
    setStatusLabel('');

    if (res.ok) {
      const kb = (res.size / 1024).toFixed(0);
      const savedName = res.filename.replace(/\.webm$/i, '.mp4');
      onStatusMessage(`Saved MP4 video: ${savedName} (${kb} KB)`);
    } else {
      const msg = res.error || 'MP4 export failed on this browser.';
      setExportError(msg);
      onStatusMessage(msg);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export MP4 Video"
    >
      <div className="w-full max-w-[420px] rounded-xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Export MP4 Video
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {scene.width}x{scene.height} · {scene.fps} fps · {scene.totalFrames} frames
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="w-8 h-8 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-start gap-3">
            <Film className="w-5 h-5 text-[var(--text-primary)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                MP4 Video (.mp4)
              </div>
              <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {exportSource === '3d'
                  ? `Exports ${layersIn3D.length} animated 3D drawing${layersIn3D.length === 1 ? '' : 's'} only — no grid, wires, axes, handles, or overlays.`
                  : 'Exports your animated 2D canvas sequence as a single MP4 video file.'}
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="export-video-mp4-btn"
            disabled={busy}
            onClick={handleExportMp4}
            className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <Film className="w-4 h-4" />
            <span>{busy ? `Exporting MP4 (${progress}%)...` : 'Export MP4 Video'}</span>
          </button>

          {exportError && (
            <div className="p-2.5 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-primary)]">
              {exportError}
            </div>
          )}

          {busy && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-primary)]">
                <span>{statusLabel}</span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--bg-input)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
