import { applyAllDeformersToStrokePoints, interpolateDeformerKeyframes } from './deformers';
import { buildVariableWidthOutline, evaluateWorldTransform, getExposedDrawingId } from './math';
import { renderSceneFrameToContext } from './renderer';
import { triggerDownload } from './storage';
import { AnimationScene, ColourPot } from './types';

/**
 * ============================================================================
 * 1. PURE-TYPESCRIPT CRC32 + STORE-MODE ZIP ARCHIVE WRITER
 * Builds a valid binary .zip archive for PNG Image Sequence export (zero deps)
 * ============================================================================
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = computeCrc32(file.data);
    const size = file.data.length;

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0, true); // Flags
    lv.setUint16(8, 0, true); // Method 0 = STORE
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, file.data);

    // Central Directory File Header (46 bytes + name)
    const cdfh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdfh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdfh.set(nameBytes, 46);
    centralParts.push(cdfh);

    offset += lfh.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of localParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  result.set(eocd, cursor);
  return result;
}

/**
 * ============================================================================
 * 2. PURE-TYPESCRIPT GIF89a ANIMATED GIF LZW ENCODER
 * Encodes real multi-frame animated GIFs with global 256-color palette (6x6x6
 * RGB color cube + 40-step grayscale ramp) & variable-bit-width LZW compression.
 * ============================================================================
 */
function buildGlobal256Palette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  // 6 x 6 x 6 RGB cube = 216 colors
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx * 3 + 0] = Math.round((r * 255) / 5);
        pal[idx * 3 + 1] = Math.round((g * 255) / 5);
        pal[idx * 3 + 2] = Math.round((b * 255) / 5);
        idx++;
      }
    }
  }
  // 40 fine grayscale steps for crisp anti-aliased inks & shadows
  for (let k = 0; k < 40; k++) {
    const v = Math.round((k * 255) / 39);
    pal[idx * 3 + 0] = v;
    pal[idx * 3 + 1] = v;
    pal[idx * 3 + 2] = v;
    idx++;
  }
  return pal;
}

function mapRgbaToPaletteIndices(rgba: Uint8ClampedArray): Uint8Array {
  const pixelCount = rgba.length / 4;
  const indices = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const r = rgba[i * 4 + 0];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    // Use grayscale ramp when pixel is nearly neutral
    if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10 && Math.abs(r - b) < 10) {
      const lum = (r + g + b) / 3;
      indices[i] = 216 + Math.min(39, Math.round((lum / 255) * 39));
    } else {
      const ri = Math.round((r / 255) * 5);
      const gi = Math.round((g / 255) * 5);
      const bi = Math.round((b / 255) * 5);
      indices[i] = ri * 36 + gi * 6 + bi;
    }
  }
  return indices;
}

function lzwEncodeGifFrame(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const maxTableSize = 4096;

  // Hash map: (prefix << 8) | suffix -> code
  let table = new Map<number, number>();
  const resetTable = () => {
    table = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const outBytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  emitCode(clearCode);
  let prefix = indices.length > 0 ? indices[0] : 0;

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = table.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      emitCode(prefix);
      if (nextCode < maxTableSize) {
        table.set(key, nextCode++);
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        emitCode(clearCode);
        resetTable();
      }
      prefix = k;
    }
  }

  emitCode(prefix);
  emitCode(eoiCode);
  if (bitCount > 0) {
    outBytes.push(bitBuf & 0xff);
  }

  // Pack into GIF sub-blocks (max 255 bytes each) + 0x00 terminator
  const blocks: number[] = [minCodeSize];
  let pos = 0;
  while (pos < outBytes.length) {
    const chunkLen = Math.min(255, outBytes.length - pos);
    blocks.push(chunkLen);
    for (let j = 0; j < chunkLen; j++) {
      blocks.push(outBytes[pos + j]);
    }
    pos += chunkLen;
  }
  blocks.push(0);
  return new Uint8Array(blocks);
}

export function encodeAnimatedGif(
  framesRgba: Uint8ClampedArray[],
  width: number,
  height: number,
  fps: number
): Uint8Array {
  const palette = buildGlobal256Palette();
  const delayCs = Math.max(2, Math.round(100 / Math.max(1, fps)));
  const chunks: Uint8Array[] = [];

  // Header + Logical Screen Descriptor (13 bytes)
  const header = new Uint8Array(13);
  header.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // "GIF89a"
  const hv = new DataView(header.buffer);
  hv.setUint16(6, width, true);
  hv.setUint16(8, height, true);
  header[10] = 0xf7; // Global Color Table flag=1, color res=7, size=7 (256 colors)
  header[11] = 0;
  header[12] = 0;
  chunks.push(header, palette);

  // NETSCAPE2.0 Infinite Loop Application Extension
  chunks.push(
    new Uint8Array([
      0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03,
      0x01, 0x00, 0x00, 0x00,
    ])
  );

  for (const rgba of framesRgba) {
    // Graphic Control Extension (8 bytes)
    const gce = new Uint8Array(8);
    gce[0] = 0x21;
    gce[1] = 0xf9;
    gce[2] = 0x04;
    gce[3] = 0x04; // Disposal method = do not dispose
    gce[4] = delayCs & 0xff;
    gce[5] = (delayCs >> 8) & 0xff;
    gce[6] = 0;
    gce[7] = 0;
    chunks.push(gce);

    // Image Descriptor (10 bytes)
    const desc = new Uint8Array(10);
    desc[0] = 0x2c;
    const dv = new DataView(desc.buffer);
    dv.setUint16(1, 0, true);
    dv.setUint16(3, 0, true);
    dv.setUint16(5, width, true);
    dv.setUint16(7, height, true);
    desc[9] = 0;
    chunks.push(desc);

    const indexed = mapRgbaToPaletteIndices(rgba);
    chunks.push(lzwEncodeGifFrame(indexed, 8));
  }

  // GIF Trailer
  chunks.push(new Uint8Array([0x3b]));

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * ============================================================================
 * 3. REAL SCALABLE SVG VECTOR EXPORTER
 * ============================================================================
 */
export function buildSceneFrameSvg(scene: AnimationScene, frame: number): string {
  const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
  const defs: string[] = [];

  for (const pot of scene.palette) {
    if (pot.type === 'linearGradient') {
      defs.push(
        `<linearGradient id="pot_${pot.id}" gradientTransform="rotate(${pot.gradientAngle ?? 90})">` +
          `<stop offset="0%" stop-color="${pot.color}" stop-opacity="${pot.alpha}" />` +
          `<stop offset="100%" stop-color="${pot.gradientEndColor || '#ffffff'}" stop-opacity="${pot.alpha}" />` +
          `</linearGradient>`
      );
    } else if (pot.type === 'radialGradient') {
      defs.push(
        `<radialGradient id="pot_${pot.id}">` +
          `<stop offset="0%" stop-color="${pot.color}" stop-opacity="${pot.alpha}" />` +
          `<stop offset="100%" stop-color="${pot.gradientEndColor || '#ffffff'}" stop-opacity="${pot.alpha}" />` +
          `</radialGradient>`
      );
    }
  }

  const potFill = (colorId: string) => {
    const pot = paletteMap.get(colorId);
    if (!pot) return '#18181B';
    if (pot.type !== 'solid') return `url(#pot_${pot.id})`;
    return pot.color;
  };

  const drawingLayers = [...scene.layers].filter((l) => l.type === 'drawing' && l.visible).reverse();
  const elements: string[] = [];

  for (const layer of drawingLayers) {
    const cellId = getExposedDrawingId(layer, frame);
    if (!cellId) continue;
    const cell = layer.drawings[cellId];
    if (!cell) continue;

    const world = evaluateWorldTransform(layer, scene.layers, frame);
    const deformState = interpolateDeformerKeyframes(layer, frame, world.boneAngles);
    const m = world.matrix;
    const groupItems: string[] = [];

    for (const sub of ['underlay', 'colour', 'line', 'overlay'] as const) {
      for (const stroke of cell.art[sub]) {
        if (stroke.kind === 'gapCloser' || stroke.points.length === 0) continue;
        const pts = applyAllDeformersToStrokePoints(stroke.points, deformState);
        const fillCol = potFill(stroke.colorId);
        const potAlpha = paletteMap.get(stroke.colorId)?.alpha ?? 1;
        const op = Number((stroke.opacity * potAlpha).toFixed(3));

        if (stroke.kind === 'text') {
          const safeTxt = (stroke.text || '').replace(/[<>&]/g, '');
          groupItems.push(
            `<text x="${pts[0].x.toFixed(1)}" y="${pts[0].y.toFixed(1)}" fill="${fillCol}" opacity="${op}" font-size="${stroke.size}" font-family="sans-serif" font-weight="700">${safeTxt}</text>`
          );
        } else if (stroke.kind === 'fill') {
          const d =
            pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
            ' Z';
          groupItems.push(`<path d="${d}" fill="${fillCol}" opacity="${op}" />`);
        } else if (stroke.kind === 'pencil' || stroke.kind === 'shape') {
          const d =
            pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
            (stroke.closed ? ' Z' : '');
          const fillAttr = stroke.fillColorId ? potFill(stroke.fillColorId) : 'none';
          groupItems.push(
            `<path d="${d}" fill="${fillAttr}" stroke="${fillCol}" stroke-width="${stroke.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" />`
          );
        } else {
          const poly = buildVariableWidthOutline(
            pts,
            stroke.size,
            stroke.minSizeRatio,
            stroke.texture === 'calligraphy' ? stroke.calligraphyAngle : undefined
          );
          if (poly.length >= 3) {
            const d =
              poly.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
              ' Z';
            groupItems.push(`<path d="${d}" fill="${fillCol}" opacity="${op}" />`);
          }
        }
      }
    }

    elements.push(
      `<g id="${layer.id}" opacity="${world.opacity.toFixed(3)}" transform="matrix(${m.a.toFixed(4)} ${m.b.toFixed(4)} ${m.c.toFixed(4)} ${m.d.toFixed(4)} ${m.e.toFixed(2)} ${m.f.toFixed(2)})">${groupItems.join('')}</g>`
    );
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}">\n` +
    `  <defs>${defs.join('')}</defs>\n` +
    `  <rect width="100%" height="100%" fill="${scene.backgroundColor || '#FFFFFF'}" />\n` +
    `  ${elements.join('\n  ')}\n` +
    `</svg>`
  );
}

/**
 * ============================================================================
 * 4. HIGH-LEVEL EXPORT RUNNERS (GIF, PNG SEQUENCE ZIP, SVG, TRANSPARENT PNG,
 *    SPRITE SHEET + JSON ATLAS, GAME BONE RIG JSON)
 * ============================================================================
 */
export async function exportAnimatedGifFile(
  scene: AnimationScene,
  onProgress?: (pct: number) => void
): Promise<boolean> {
  const maxW = 480;
  const scale = Math.min(1, maxW / scene.width);
  const w = Math.max(64, Math.round(scene.width * scale));
  const h = Math.max(64, Math.round(scene.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  const framesRgba: Uint8ClampedArray[] = [];
  for (let f = 1; f <= scene.totalFrames; f++) {
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.scale(scale, scale);
    renderSceneFrameToContext(ctx, scene, f, { workspaceView: 'camera' });
    ctx.restore();
    framesRgba.push(ctx.getImageData(0, 0, w, h).data);
    onProgress?.(Math.round((f / scene.totalFrames) * 70));
    await new Promise((r) => setTimeout(r, 0));
  }

  const gifBytes = encodeAnimatedGif(framesRgba, w, h, scene.fps);
  onProgress?.(100);
  const blob = new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' });
  triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}.gif`);
  return true;
}

export async function exportPngSequenceZip(
  scene: AnimationScene,
  transparentBg: boolean,
  onProgress?: (pct: number) => void
): Promise<boolean> {
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const files: Array<{ name: string; data: Uint8Array }> = [];
  for (let f = 1; f <= scene.totalFrames; f++) {
    ctx.clearRect(0, 0, scene.width, scene.height);
    renderSceneFrameToContext(ctx, scene, f, {
      workspaceView: 'camera',
      clearTransparentOnly: transparentBg,
    });
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    if (blob) {
      const buf = new Uint8Array(await blob.arrayBuffer());
      files.push({
        name: `frame_${String(f).padStart(4, '0')}.png`,
        data: buf,
      });
    }
    onProgress?.(Math.round((f / scene.totalFrames) * 90));
  }

  const zipBytes = buildZipArchive(files);
  onProgress?.(100);
  const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
  triggerDownload(zipBlob, `${scene.name.replace(/\.[^.]+$/, '')}_png_sequence.zip`);
  return true;
}

export function exportFrameSvgFile(scene: AnimationScene, frame: number) {
  const svg = buildSceneFrameSvg(scene, frame);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}_f${String(frame).padStart(3, '0')}.svg`);
}

export function exportTransparentPngFrame(scene: AnimationScene, frame: number, transparent: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = scene.width;
  canvas.height = scene.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, scene.width, scene.height);
  renderSceneFrameToContext(ctx, scene, frame, {
    workspaceView: 'camera',
    clearTransparentOnly: transparent,
  });
  canvas.toBlob((blob) => {
    if (blob) {
      triggerDownload(
        blob,
        `${scene.name.replace(/\.[^.]+$/, '')}_f${String(frame).padStart(3, '0')}${transparent ? '_alpha' : ''}.png`
      );
    }
  }, 'image/png');
}

export function exportGameRigJson(scene: AnimationScene) {
  const rigPayload = {
    format: 'ToonSe-Harmony-GameRig-v1',
    sceneName: scene.name,
    fps: scene.fps,
    totalFrames: scene.totalFrames,
    resolution: { width: scene.width, height: scene.height },
    layers: scene.layers.map((l) => ({
      id: l.id,
      name: l.name,
      type: l.type,
      parentId: l.parentId,
      deformerMode: l.deformerMode || 'bone',
      bones: l.bones,
      curveDeformer: l.curveDeformer || null,
      envelopeDeformer: l.envelopeDeformer || null,
      meshWarp: l.meshWarp || null,
      puppetPins: l.puppetPins || [],
      keyframes: l.keyframes,
    })),
  };
  const blob = new Blob([JSON.stringify(rigPayload, null, 2)], { type: 'application/json' });
  triggerDownload(blob, `${scene.name.replace(/\.[^.]+$/, '')}_gamerig.json`);
}

export async function exportSpriteSheetWithAtlasZip(
  scene: AnimationScene,
  transparentBg: boolean
): Promise<boolean> {
  const cols = Math.min(8, scene.totalFrames);
  const rows = Math.ceil(scene.totalFrames / cols);
  const thumbW = 320;
  const thumbH = Math.round((scene.height / scene.width) * thumbW);

  const sheet = document.createElement('canvas');
  sheet.width = cols * thumbW;
  sheet.height = rows * thumbH;
  const sCtx = sheet.getContext('2d');
  if (!sCtx) return false;

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = scene.width;
  frameCanvas.height = scene.height;
  const fCtx = frameCanvas.getContext('2d');
  if (!fCtx) return false;

  const atlasFrames: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};

  for (let f = 1; f <= scene.totalFrames; f++) {
    fCtx.clearRect(0, 0, scene.width, scene.height);
    renderSceneFrameToContext(fCtx, scene, f, {
      workspaceView: 'camera',
      clearTransparentOnly: transparentBg,
    });
    const col = (f - 1) % cols;
    const row = Math.floor((f - 1) / cols);
    sCtx.drawImage(frameCanvas, col * thumbW, row * thumbH, thumbW, thumbH);
    atlasFrames[`frame_${String(f).padStart(4, '0')}`] = {
      frame: { x: col * thumbW, y: row * thumbH, w: thumbW, h: thumbH },
    };
  }

  const sheetBlob: Blob | null = await new Promise((res) => sheet.toBlob(res, 'image/png'));
  if (!sheetBlob) return false;
  const sheetBytes = new Uint8Array(await sheetBlob.arrayBuffer());
  const atlasJson = new TextEncoder().encode(
    JSON.stringify(
      {
        frames: atlasFrames,
        meta: {
          app: 'ToonSe',
          image: 'spritesheet.png',
          size: { w: sheet.width, h: sheet.height },
          fps: scene.fps,
        },
      },
      null,
      2
    )
  );

  const zip = buildZipArchive([
    { name: 'spritesheet.png', data: sheetBytes },
    { name: 'spritesheet_atlas.json', data: atlasJson },
  ]);
  triggerDownload(
    new Blob([zip.buffer as ArrayBuffer], { type: 'application/zip' }),
    `${scene.name.replace(/\.[^.]+$/, '')}_spritesheet_bundle.zip`
  );
  return true;
}
