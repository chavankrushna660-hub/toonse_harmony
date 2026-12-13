import {
  applyCloneStampDab,
  applyContentAwareMove,
  applyLiquifyToImageData,
  applyMixerBrushStroke,
  applySmudgeStroke,
  buildSelectionMaskFromPolygon,
  extractCutoutFromRaster,
  floodFillMagicWand,
  getCachedImage,
  inpaintMaskedRegion,
  maskToDataUrl,
  PixelSelectionMask,
  refineSelectionMask,
  rgbaToDataUrl,
  selectRasterObjectAtPoint,
} from './rasterEngine';
import { renderSceneFrameToContext } from './renderer';
import { AnimationScene, Point2D, StudioLayer } from './types';

/**
 * Safe offscreen raster helpers bridging StageCanvas / App with pure rasterEngine algorithms.
 * All browser canvas calls are guarded with try/catch so tools never crash on edge inputs.
 */

export function readLayerOrStageImageData(
  layer: StudioLayer | undefined,
  scene: AnimationScene,
  frame: number
): { rgba: Uint8ClampedArray; width: number; height: number } | null {
  if (typeof document === 'undefined') return null;
  try {
    const w = layer?.type === 'image' && layer.imageWidth ? layer.imageWidth : scene.width;
    const h = layer?.type === 'image' && layer.imageHeight ? layer.imageHeight : scene.height;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    if (layer?.type === 'image' && layer.imageDataUrl) {
      const img = getCachedImage(layer.imageDataUrl);
      if (img) {
        ctx.drawImage(img, 0, 0, w, h);
        return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
      }
    }

    // Snapshot composited scene frame for sampling / Magic Wand / Color Range
    renderSceneFrameToContext(ctx, scene, frame, {
      workspaceView: 'camera',
      activeLayerId: layer?.id,
    });
    return { rgba: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
  } catch {
    return null;
  }
}

export function runMagicWandOnCanvas(
  layer: StudioLayer | undefined,
  scene: AnimationScene,
  frame: number,
  pt: Point2D,
  tolerance: number,
  contiguous: boolean,
  feather = 0,
  shiftEdge = 0
): { mask: PixelSelectionMask; maskUrl: string } | null {
  const img = readLayerOrStageImageData(layer, scene, frame);
  if (!img) return null;
  let mask = floodFillMagicWand(img.rgba, img.width, img.height, pt.x, pt.y, tolerance, contiguous);
  if (feather > 0 || shiftEdge !== 0) {
    mask = refineSelectionMask(mask, { featherRadius: feather, shiftEdge });
  }
  return { mask, maskUrl: maskToDataUrl(mask) };
}

export function runObjectSelectOnRaster(
  layer: StudioLayer,
  scene: AnimationScene,
  frame: number,
  pt: Point2D
): { mask: PixelSelectionMask; maskUrl: string } | null {
  const img = readLayerOrStageImageData(layer, scene, frame);
  if (!img) return null;
  const mask = selectRasterObjectAtPoint(img.rgba, img.width, img.height, pt.x, pt.y);
  if (!mask.bounds) return null;
  return { mask, maskUrl: maskToDataUrl(mask) };
}

export function runRasterBrushOp(
  layer: StudioLayer,
  scene: AnimationScene,
  frame: number,
  op:
    | { kind: 'smudge'; p0: Point2D; p1: Point2D; radius: number; strength: number }
    | { kind: 'clone'; dst: Point2D; offsetX: number; offsetY: number; radius: number; opacity: number }
    | { kind: 'mixer'; p0: Point2D; p1: Point2D; colorHex: string; radius: number; wetness: number; mix: number }
    | { kind: 'healCircle'; center: Point2D; radius: number }
    | { kind: 'contentAwareMove'; mask: PixelSelectionMask; dx: number; dy: number }
    | {
        kind: 'liquify';
        p0: Point2D;
        p1: Point2D;
        mode: 'push' | 'twirlCW' | 'twirlCCW' | 'bloat' | 'pucker' | 'smooth';
        radius: number;
        strength: number;
      }
): string | null {
  const img = readLayerOrStageImageData(layer, scene, frame);
  if (!img) return null;
  try {
    let nextRgba: Uint8ClampedArray = img.rgba;

    if (op.kind === 'smudge') {
      nextRgba = applySmudgeStroke(img.rgba, img.width, img.height, op.p0, op.p1, op.radius, op.strength);
    } else if (op.kind === 'clone') {
      nextRgba = applyCloneStampDab(
        img.rgba,
        img.rgba,
        img.width,
        img.height,
        op.dst,
        op.offsetX,
        op.offsetY,
        op.radius,
        op.opacity
      );
    } else if (op.kind === 'mixer') {
      nextRgba = applyMixerBrushStroke(
        img.rgba,
        img.width,
        img.height,
        op.p0,
        op.p1,
        op.colorHex,
        op.radius,
        op.wetness,
        op.mix
      );
    } else if (op.kind === 'healCircle') {
      const mask = new Uint8ClampedArray(img.width * img.height);
      const r = Math.max(4, Math.round(op.radius));
      const cx = Math.round(op.center.x);
      const cy = Math.round(op.center.y);
      for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= img.height) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          if (x < 0 || x >= img.width) continue;
          if (dx * dx + dy * dy <= r * r) mask[y * img.width + x] = 255;
        }
      }
      nextRgba = inpaintMaskedRegion(img.rgba, mask, img.width, img.height, 26);
    } else if (op.kind === 'contentAwareMove') {
      nextRgba = applyContentAwareMove(img.rgba, op.mask.data, img.width, img.height, op.dx, op.dy);
    } else if (op.kind === 'liquify') {
      let freezeArr: Uint8ClampedArray | null = null;
      if (layer.freezeMaskDataUrl) {
        const fImg = getCachedImage(layer.freezeMaskDataUrl);
        if (fImg) {
          const fc = document.createElement('canvas');
          fc.width = img.width;
          fc.height = img.height;
          const fctx = fc.getContext('2d');
          if (fctx) {
            fctx.drawImage(fImg, 0, 0, img.width, img.height);
            const fData = fctx.getImageData(0, 0, img.width, img.height).data;
            freezeArr = new Uint8ClampedArray(img.width * img.height);
            for (let p = 0; p < img.width * img.height; p++) freezeArr[p] = fData[p * 4 + 3];
          }
        }
      }
      nextRgba = applyLiquifyToImageData(
        img.rgba,
        img.width,
        img.height,
        op.p0,
        op.p1,
        op.mode,
        op.radius,
        op.strength,
        freezeArr
      );
    }

    return rgbaToDataUrl(nextRgba, img.width, img.height);
  } catch {
    return null;
  }
}

export function paintFreezeMaskStroke(
  existingUrl: string | null | undefined,
  width: number,
  height: number,
  p0: Point2D,
  p1: Point2D,
  radius: number,
  erase: boolean
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    if (existingUrl) {
      const img = getCachedImage(existingUrl);
      if (img) ctx.drawImage(img, 0, 0, width, height);
    }
    ctx.save();
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#EF4444';
    ctx.fillStyle = '#EF4444';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(4, radius * 2);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, Math.max(2, radius), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function paintGradientOnRasterLayer(
  layer: StudioLayer,
  width: number,
  height: number,
  start: Point2D,
  end: Point2D,
  startColor: string,
  endColor: string,
  type: 'linear' | 'radial',
  selectionMaskUrl?: string | null
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    if (layer.imageDataUrl) {
      const existing = getCachedImage(layer.imageDataUrl);
      if (existing) ctx.drawImage(existing, 0, 0, width, height);
    }

    const gCanvas = document.createElement('canvas');
    gCanvas.width = width;
    gCanvas.height = height;
    const gctx = gCanvas.getContext('2d');
    if (!gctx) return null;
    const grad =
      type === 'radial'
        ? gctx.createRadialGradient(start.x, start.y, 1, start.x, start.y, Math.max(10, Math.hypot(end.x - start.x, end.y - start.y)))
        : gctx.createLinearGradient(start.x, start.y, end.x, end.y);
    grad.addColorStop(0, startColor);
    grad.addColorStop(1, endColor);
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, width, height);

    if (selectionMaskUrl) {
      const mImg = getCachedImage(selectionMaskUrl);
      if (mImg) {
        gctx.globalCompositeOperation = 'destination-in';
        gctx.drawImage(mImg, 0, 0, width, height);
      }
    }

    ctx.drawImage(gCanvas, 0, 0);
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function separateRasterLayerByMask(
  layer: StudioLayer,
  mask: PixelSelectionMask,
  scene: AnimationScene,
  frame: number,
  fillHole: boolean
): { cutoutUrl: string; remainingUrl: string } | null {
  const img = readLayerOrStageImageData(layer, scene, frame);
  if (!img) return null;
  const { cutout, remaining } = extractCutoutFromRaster(img.rgba, mask.data, img.width, img.height, fillHole);
  return {
    cutoutUrl: rgbaToDataUrl(cutout, img.width, img.height),
    remainingUrl: rgbaToDataUrl(remaining, img.width, img.height),
  };
}

export function createSelectionMaskFromPolygonUrl(
  polygon: Point2D[],
  width: number,
  height: number,
  feather = 0,
  shiftEdge = 0
): { mask: PixelSelectionMask; maskUrl: string } {
  let mask = buildSelectionMaskFromPolygon(polygon, width, height);
  if (feather > 0 || shiftEdge !== 0) {
    mask = refineSelectionMask(mask, { featherRadius: feather, shiftEdge });
  }
  return { mask, maskUrl: maskToDataUrl(mask) };
}
