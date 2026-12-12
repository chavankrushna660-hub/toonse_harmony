import { renderSceneFrameToContext } from './renderer';
import { AnimationScene } from './types';

const STORAGE_KEY = 'toonse_studio_autosave_v1';

export function saveSceneToLocalStorage(scene: AnimationScene): boolean {
  try {
    const serialized = JSON.stringify(scene);
    if (serialized.length > 4_500_000) return false;
    window.localStorage.setItem(STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function loadSceneFromLocalStorage(): AnimationScene | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnimationScene;
    if (!parsed || !Array.isArray(parsed.layers) || !Array.isArray(parsed.palette)) {
      return null;
    }
    return parsed;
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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSceneJson(scene: AnimationScene) {
  const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' });
  const safeName = scene.name.endsWith('.json') ? scene.name : `${scene.name}.json`;
  triggerDownload(blob, safeName);
}

export function exportCurrentFramePng(scene: AnimationScene, frame: number) {
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  renderSceneFrameToContext(ctx, scene, frame, { workspaceView: 'camera' });
  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}_f${String(frame).padStart(3, '0')}.png`);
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
    if (blob) triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}_spritesheet.png`);
  }, 'image/png');
}

export async function exportSceneWebm(
  scene: AnimationScene,
  onProgress?: (pct: number) => void
): Promise<boolean> {
  if (typeof MediaRecorder === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const stream = canvas.captureStream(scene.fps);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';

  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}.webm`);
      resolve();
    };
  });

  recorder.start();
  const frameDelayMs = Math.max(16, Math.round(1000 / scene.fps));

  for (let f = 1; f <= scene.totalFrames; f++) {
    ctx.clearRect(0, 0, scene.width, scene.height);
    renderSceneFrameToContext(ctx, scene, f, { workspaceView: 'camera' });
    onProgress?.(Math.round((f / scene.totalFrames) * 100));
    await new Promise((r) => setTimeout(r, frameDelayMs));
  }

  recorder.stop();
  await donePromise;
  return true;
}
