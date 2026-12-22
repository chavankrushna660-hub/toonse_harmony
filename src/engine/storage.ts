import { renderSceneFrameToContext } from './renderer';
import { AnimationScene } from './types';

const STORAGE_KEY = 'toonse_studio_scene_v1';

export function saveSceneToLocalStorage(scene: AnimationScene): boolean {
  try {
    const serialized = JSON.stringify(scene);
    localStorage.setItem(STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function loadSceneFromLocalStorage(): AnimationScene | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnimationScene;
    if (
      parsed &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number' &&
      Array.isArray(parsed.layers) &&
      Array.isArray(parsed.palette)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportSceneJson(scene: AnimationScene) {
  const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' });
  const safe = scene.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  triggerDownload(blob, safe.endsWith('.toonse') ? safe : `${safe}.toonse`);
}

export async function importSceneJsonFile(file: File): Promise<AnimationScene | null> {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as AnimationScene;
    if (parsed && Array.isArray(parsed.layers) && Array.isArray(parsed.palette)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function exportCurrentFramePng(scene: AnimationScene, frame: number) {
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  renderSceneFrameToContext(ctx, scene, frame, { workspaceView: 'camera' });
  canvas.toBlob((blob) => {
    if (blob) {
      triggerDownload(
        blob,
        `${scene.name.replace(/\.[^.]+$/, '')}_f${String(frame).padStart(3, '0')}.png`
      );
    }
  }, 'image/png');
}

export function exportSpriteSheetPng(scene: AnimationScene) {
  const cols = Math.min(8, scene.totalFrames);
  const rows = Math.ceil(scene.totalFrames / cols);
  const thumbW = 320;
  const thumbH = Math.round((scene.height / scene.width) * thumbW);

  const sheet = document.createElement('canvas');
  sheet.width = cols * thumbW;
  sheet.height = rows * thumbH;
  const sCtx = sheet.getContext('2d');
  if (!sCtx) return;

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = scene.width;
  frameCanvas.height = scene.height;
  const fCtx = frameCanvas.getContext('2d');
  if (!fCtx) return;

  for (let f = 1; f <= scene.totalFrames; f++) {
    fCtx.clearRect(0, 0, scene.width, scene.height);
    renderSceneFrameToContext(fCtx, scene, f, { workspaceView: 'camera' });
    const col = (f - 1) % cols;
    const row = Math.floor((f - 1) / cols);
    sCtx.drawImage(frameCanvas, col * thumbW, row * thumbH, thumbW, thumbH);
  }

  sheet.toBlob((blob) => {
    if (blob) {
      triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}_spritesheet.png`);
    }
  }, 'image/png');
}

export interface VideoExportResult {
  ok: boolean;
  size: number;
  mimeType: string;
  filename: string;
  error?: string;
}

/**
 * Picks the best supported browser MediaRecorder video MIME type, preferring real MP4 (H.264).
 */
export function selectSupportedVideoMimeType(preferMp4 = true): {
  mimeType: string;
  ext: 'webm' | 'mp4';
} {
  const candidates: Array<{ mimeType: string; ext: 'webm' | 'mp4' }> = preferMp4
    ? [
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
        { mimeType: 'video/mp4;codecs=avc1.4D401F', ext: 'mp4' },
        { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
        { mimeType: 'video/webm;codecs=h264', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
      ]
    : [
        { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
        { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
        { mimeType: 'video/webm', ext: 'webm' },
        { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
        { mimeType: 'video/mp4', ext: 'mp4' },
      ];

  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const c of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(c.mimeType)) {
          return c;
        }
      } catch {
        // Ignore unsupported checks
      }
    }
  }
  return { mimeType: '', ext: preferMp4 ? 'mp4' : 'webm' };
}

/**
 * Real Video Export (.webm / .mp4):
 * - Mounts the render canvas invisibly in DOM so Chromium/Android GPU compositor flushes every frame.
 * - Negotiates best supported codec automatically (VP9, VP8, WebM, or MP4 H.264).
 * - Forces explicit frame emission via requestFrame() + requestAnimationFrame + accurate FPS pacing.
 * - Uses timesliced MediaRecorder + final requestData() flush and verifies non-zero playable output!
 */
export async function exportSceneVideo(
  scene: AnimationScene,
  onProgress?: (pct: number) => void,
  options?: { preferMp4?: boolean; download?: boolean }
): Promise<VideoExportResult> {
  const baseName = scene.name.replace(/\.[^.]+$/, '') || 'ToonSe_Animation';
  if (typeof MediaRecorder === 'undefined') {
    return {
      ok: false,
      size: 0,
      mimeType: '',
      filename: `${baseName}.webm`,
      error: 'MediaRecorder is not supported in this browser.',
    };
  }

  // Ensure even dimensions (required by H.264 / VP8 / VP9 hardware encoders on Android!)
  const exportW = Math.max(2, scene.width & ~1);
  const exportH = Math.max(2, scene.height & ~1);

  const canvas = document.createElement('canvas');
  canvas.width = exportW;
  canvas.height = exportH;
  // Mount invisibly in DOM so Chrome/Android compositor actively pumps captureStream frames!
  canvas.style.position = 'fixed';
  canvas.style.left = '-10000px';
  canvas.style.top = '-10000px';
  canvas.style.width = `${exportW}px`;
  canvas.style.height = `${exportH}px`;
  canvas.style.pointerEvents = 'none';
  canvas.style.opacity = '0.001';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    document.body.removeChild(canvas);
    return {
      ok: false,
      size: 0,
      mimeType: '',
      filename: `${baseName}.webm`,
      error: 'Could not initialize 2D export canvas context.',
    };
  }

  let stream: MediaStream | null = null;
  try {
    // Draw frame 1 immediately before starting stream so first frame is never black/blank
    renderSceneFrameToContext(ctx, scene, 1, { workspaceView: 'camera' });

    const targetFps = Math.max(6, Math.min(60, scene.fps || 24));
    const capFn =
      (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream;
    if (typeof capFn !== 'function') {
      return {
        ok: false,
        size: 0,
        mimeType: '',
        filename: `${baseName}.webm`,
        error: 'Canvas captureStream() is not available in this browser.',
      };
    }

    stream = capFn.call(canvas, targetFps);
    const videoTrack = stream.getVideoTracks()[0] as
      | (MediaStreamTrack & { requestFrame?: () => void })
      | undefined;

    const chosen = selectSupportedVideoMimeType(Boolean(options?.preferMp4));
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
    const filename = `${baseName}.${ext}`;

    const chunks: Blob[] = [];
    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = (ev) => {
        reject(new Error(`Video recording failed: ${String((ev as { error?: unknown }).error ?? 'unknown')}`));
      };
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: actualMime }));
      };
    });

    // Start recording with 100ms timeslice so chunks flush continuously
    recorder.start(100);
    onProgress?.(2);

    const frameMs = Math.max(16, Math.round(1000 / targetFps));
    const totalFrames = Math.max(1, scene.totalFrames);

    // Render every frame sequentially with rAF + requestFrame() + FPS pacing
    for (let f = 1; f <= totalFrames; f++) {
      ctx.save();
      ctx.clearRect(0, 0, exportW, exportH);
      if (exportW !== scene.width || exportH !== scene.height) {
        ctx.scale(exportW / scene.width, exportH / scene.height);
      }
      renderSceneFrameToContext(ctx, scene, f, { workspaceView: 'camera' });
      ctx.restore();

      if (videoTrack && typeof videoTrack.requestFrame === 'function') {
        try {
          videoTrack.requestFrame();
        } catch {
          // Ignore if track doesn't accept manual requestFrame
        }
      }

      onProgress?.(Math.min(95, Math.round((f / totalFrames) * 95)));
      await new Promise<void>((res) => {
        requestAnimationFrame(() => {
          window.setTimeout(res, frameMs);
        });
      });
    }

    // Flush final frame & buffer cleanly before stopping recorder
    if (videoTrack && typeof videoTrack.requestFrame === 'function') {
      try {
        videoTrack.requestFrame();
      } catch {
        // Ignore
      }
    }
    await new Promise<void>((res) => window.setTimeout(res, Math.max(120, frameMs * 2)));
    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // Ignore if unsupported
      }
      await new Promise<void>((res) => window.setTimeout(res, 60));
      recorder.stop();
    }

    const blob = await stopped;
    onProgress?.(100);

    if (blob.size <= 0) {
      return {
        ok: false,
        size: 0,
        mimeType: actualMime,
        filename,
        error: 'Encoded video produced 0 bytes.',
      };
    }

    if (options?.download !== false) {
      triggerDownload(blob, filename);
    }

    return {
      ok: true,
      size: blob.size,
      mimeType: actualMime,
      filename,
    };
  } catch (err) {
    return {
      ok: false,
      size: 0,
      mimeType: '',
      filename: `${baseName}.webm`,
      error: err instanceof Error ? err.message : 'Video export failed',
    };
  } finally {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    if (canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
  }
}

export async function exportSceneWebm(
  scene: AnimationScene,
  onProgress?: (pct: number) => void
): Promise<boolean> {
  const res = await exportSceneVideo(scene, onProgress, { preferMp4: true, download: true });
  return res.ok;
}
