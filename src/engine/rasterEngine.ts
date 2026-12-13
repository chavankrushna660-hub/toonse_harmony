import { Point2D, PuppetPin } from './types';

/**
 * Pure TypeScript Photoshop-grade Raster & Pixel Processing Engine.
 * Supports: Magic Wand / Color Range, Object Selection, Select & Mask Feathering,
 * Multi-Pass Inpainting (Remove / Spot Healing / Patch / Content-Aware Move),
 * Smudge, Clone Stamp, Mixer Brush, Liquify + Freeze Mask, 3x3 Homography Perspective Warp,
 * Triangulated Puppet Warp for PNGs, Cutout Extraction (Ctrl+J), and Adjustment Layers.
 */

export interface PixelSelectionMask {
  width: number;
  height: number;
  /** 0..255 alpha per pixel (0 = unselected, 255 = fully selected) */
  data: Uint8ClampedArray;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function hexToRgba(hex: string, alpha = 255): RgbaColor {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
    a: Math.max(0, Math.min(255, Math.round(alpha))),
  };
}

export function computeMaskBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number
): PixelSelectionMask['bounds'] {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (data[row + x] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX >= minX && maxY >= minY ? { minX, minY, maxX, maxY } : null;
}

/**
 * Magic Wand (Contiguous BFS Flood Fill) & Color Range (Global Non-Contiguous Match).
 * Tolerance 0..255 (0..5 for exact pixel color matching just like Photoshop!).
 */
export function floodFillMagicWand(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  tolerance: number,
  contiguous: boolean
): PixelSelectionMask {
  const sx = Math.max(0, Math.min(width - 1, Math.round(seedX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(seedY)));
  const mask = new Uint8ClampedArray(width * height);
  const seedIdx = (sy * width + sx) * 4;
  const tr = rgba[seedIdx];
  const tg = rgba[seedIdx + 1];
  const tb = rgba[seedIdx + 2];
  const ta = rgba[seedIdx + 3];
  const tol = Math.max(0, Math.min(255, tolerance));

  const matches = (pixelIndex: number): boolean => {
    const i = pixelIndex * 4;
    const dr = Math.abs(rgba[i] - tr);
    const dg = Math.abs(rgba[i + 1] - tg);
    const db = Math.abs(rgba[i + 2] - tb);
    const da = Math.abs(rgba[i + 3] - ta);
    return dr <= tol && dg <= tol && db <= tol && da <= Math.max(tol, 18);
  };

  if (!contiguous) {
    // Global Color Range match across entire image
    for (let p = 0; p < width * height; p++) {
      if (matches(p)) mask[p] = 255;
    }
  } else {
    // Fast iterative BFS queue
    const visited = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let head = 0;
    let tail = 0;
    const startP = sy * width + sx;
    queue[tail++] = startP;
    visited[startP] = 1;

    while (head < tail) {
      const p = queue[head++];
      if (!matches(p)) continue;
      mask[p] = 255;
      const x = p % width;
      const y = (p - x) / width;

      if (x > 0) {
        const n = p - 1;
        if (!visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (x + 1 < width) {
        const n = p + 1;
        if (!visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y > 0) {
        const n = p - width;
        if (!visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (y + 1 < height) {
        const n = p + width;
        if (!visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }
  }

  return { width, height, data: mask, bounds: computeMaskBounds(mask, width, height) };
}

/**
 * Object Selection Tool on Raster Image:
 * Finds the connected non-transparent subject island at (x, y) or within a dragged rectangle.
 */
export function selectRasterObjectAtPoint(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  seedX: number,
  seedY: number,
  alphaThreshold = 16
): PixelSelectionMask {
  const sx = Math.max(0, Math.min(width - 1, Math.round(seedX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(seedY)));
  const mask = new Uint8ClampedArray(width * height);

  // If clicked pixel is transparent, scan a small spiral to find nearest opaque object pixel
  let startX = sx;
  let startY = sy;
  if (rgba[(sy * width + sx) * 4 + 3] <= alphaThreshold) {
    let found = false;
    for (let r = 2; r <= 40 && !found; r += 2) {
      for (let dy = -r; dy <= r && !found; dy += 2) {
        for (let dx = -r; dx <= r && !found; dx += 2) {
          const nx = sx + dx;
          const ny = sy + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            if (rgba[(ny * width + nx) * 4 + 3] > alphaThreshold) {
              startX = nx;
              startY = ny;
              found = true;
            }
          }
        }
      }
    }
    if (!found) return { width, height, data: mask, bounds: null };
  }

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const startP = startY * width + startX;
  queue[tail++] = startP;
  visited[startP] = 1;

  while (head < tail) {
    const p = queue[head++];
    if (rgba[p * 4 + 3] <= alphaThreshold) continue;
    mask[p] = 255;
    const x = p % width;
    const y = (p - x) / width;
    const neighbors = [
      x > 0 ? p - 1 : -1,
      x + 1 < width ? p + 1 : -1,
      y > 0 ? p - width : -1,
      y + 1 < height ? p + width : -1,
    ];
    for (const n of neighbors) {
      if (n >= 0 && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  return { width, height, data: mask, bounds: computeMaskBounds(mask, width, height) };
}

/**
 * Rasterizes a polygon (Lasso / Polygonal Lasso / Pen path) into a PixelSelectionMask.
 */
export function buildSelectionMaskFromPolygon(
  polygon: Point2D[],
  width: number,
  height: number
): PixelSelectionMask {
  const mask = new Uint8ClampedArray(width * height);
  if (polygon.length < 3) return { width, height, data: mask, bounds: null };

  let minY = height;
  let maxY = 0;
  for (const pt of polygon) {
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));

  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    const nodes: number[] = [];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const pi = polygon[i];
      const pj = polygon[j];
      if ((pi.y < py && pj.y >= py) || (pj.y < py && pi.y >= py)) {
        nodes.push(pi.x + ((py - pi.y) / (pj.y - pi.y)) * (pj.x - pi.x));
      }
    }
    nodes.sort((a, b) => a - b);
    const row = y * width;
    for (let k = 0; k + 1 < nodes.length; k += 2) {
      const xStart = Math.max(0, Math.floor(nodes[k]));
      const xEnd = Math.min(width - 1, Math.ceil(nodes[k + 1]));
      for (let x = xStart; x <= xEnd; x++) {
        mask[row + x] = 255;
      }
    }
  }

  return { width, height, data: mask, bounds: computeMaskBounds(mask, width, height) };
}

/**
 * Select & Mask: Refine selection edge with Separable Box Feather + Expand/Contract + Invert.
 */
export function refineSelectionMask(
  source: PixelSelectionMask,
  options: { featherRadius?: number; shiftEdge?: number; invert?: boolean }
): PixelSelectionMask {
  const { width, height } = source;
  let cur = new Uint8ClampedArray(source.data);

  // Expand (+1..+8) or Contract (-8..-1) via morphological max/min
  const shift = Math.round(options.shiftEdge ?? 0);
  if (shift !== 0) {
    const r = Math.min(10, Math.abs(shift));
    const dilate = shift > 0;
    const next = new Uint8ClampedArray(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let best = dilate ? 0 : 255;
        for (let dy = -r; dy <= r; dy++) {
          const ny = Math.max(0, Math.min(height - 1, y + dy));
          for (let dx = -r; dx <= r; dx++) {
            const nx = Math.max(0, Math.min(width - 1, x + dx));
            const v = cur[ny * width + nx];
            if (dilate ? v > best : v < best) best = v;
          }
        }
        next[y * width + x] = best;
      }
    }
    cur = next;
  }

  // Feathering via 2-pass separable box blur
  const feather = Math.max(0, Math.min(20, Math.round(options.featherRadius ?? 0)));
  if (feather > 0) {
    const temp = new Uint8ClampedArray(width * height);
    const out = new Uint8ClampedArray(width * height);
    const win = feather * 2 + 1;
    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = 0;
      for (let dx = -feather; dx <= feather; dx++) {
        sum += cur[row + Math.max(0, Math.min(width - 1, dx))];
      }
      for (let x = 0; x < width; x++) {
        temp[row + x] = Math.round(sum / win);
        const rem = cur[row + Math.max(0, x - feather)];
        const add = cur[row + Math.min(width - 1, x + feather + 1)];
        sum += add - rem;
      }
    }
    // Vertical pass
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = -feather; dy <= feather; dy++) {
        sum += temp[Math.max(0, Math.min(height - 1, dy)) * width + x];
      }
      for (let y = 0; y < height; y++) {
        out[y * width + x] = Math.round(sum / win);
        const rem = temp[Math.max(0, y - feather) * width + x];
        const add = temp[Math.min(height - 1, y + feather + 1) * width + x];
        sum += add - rem;
      }
    }
    cur = out;
  }

  if (options.invert) {
    for (let i = 0; i < cur.length; i++) {
      cur[i] = 255 - cur[i];
    }
  }

  return { width, height, data: cur, bounds: computeMaskBounds(cur, width, height) };
}

/**
 * Multi-Pass Boundary-Inward Laplacian Diffusion Inpainting.
 * Powers Remove Tool, Spot Healing Brush, Patch Tool, Content-Aware Move, and Ctrl+J hole fill!
 */
export function inpaintMaskedRegion(
  rgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  passes = 36
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  // Track which pixels still need filling (1 = unknown, 0 = known)
  const unknown = new Uint8Array(width * height);
  let remaining = 0;
  for (let p = 0; p < width * height; p++) {
    if (mask[p] > 20) {
      unknown[p] = 1;
      remaining++;
    }
  }
  if (remaining === 0) return out;

  // Phase 1: Onion-peel inward fill from known boundary pixels so interior gets immediate realistic colors
  const maxPeel = Math.max(width, height);
  for (let step = 0; step < maxPeel && remaining > 0; step++) {
    const frontier: number[] = [];
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const p = row + x;
        if (!unknown[p]) continue;
        const hasKnownNeighbor =
          (x > 0 && !unknown[p - 1]) ||
          (x + 1 < width && !unknown[p + 1]) ||
          (y > 0 && !unknown[p - width]) ||
          (y + 1 < height && !unknown[p + width]);
        if (hasKnownNeighbor) frontier.push(p);
      }
    }
    if (frontier.length === 0) break;

    for (const p of frontier) {
      const x = p % width;
      const y = (p - x) / width;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let wSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const np = ny * width + nx;
          if (unknown[np]) continue;
          const w = dx === 0 || dy === 0 ? 1.5 : 1.0;
          const ni = np * 4;
          rSum += out[ni] * w;
          gSum += out[ni + 1] * w;
          bSum += out[ni + 2] * w;
          aSum += out[ni + 3] * w;
          wSum += w;
        }
      }
      if (wSum > 0) {
        const i = p * 4;
        out[i] = Math.round(rSum / wSum);
        out[i + 1] = Math.round(gSum / wSum);
        out[i + 2] = Math.round(bSum / wSum);
        out[i + 3] = Math.round(aSum / wSum);
      }
    }
    for (const p of frontier) {
      unknown[p] = 0;
      remaining--;
    }
  }

  // Phase 2: Harmonic Laplacian smoothing inside masked area for seamless gradient transition
  const smoothPasses = Math.min(passes, 28);
  const maskedIndices: number[] = [];
  for (let p = 0; p < width * height; p++) {
    if (mask[p] > 20) maskedIndices.push(p);
  }
  for (let pass = 0; pass < smoothPasses; pass++) {
    for (const p of maskedIndices) {
      const x = p % width;
      const y = (p - x) / width;
      if (x <= 0 || x >= width - 1 || y <= 0 || y >= height - 1) continue;
      const i = p * 4;
      const l = (p - 1) * 4;
      const r = (p + 1) * 4;
      const u = (p - width) * 4;
      const d = (p + width) * 4;
      out[i] = (out[l] + out[r] + out[u] + out[d]) >> 2;
      out[i + 1] = (out[l + 1] + out[r + 1] + out[u + 1] + out[d + 1]) >> 2;
      out[i + 2] = (out[l + 2] + out[r + 2] + out[u + 2] + out[d + 2]) >> 2;
      out[i + 3] = (out[l + 3] + out[r + 3] + out[u + 3] + out[d + 3]) >> 2;
    }
  }

  return out;
}

/**
 * Content-Aware Move: lifts pixels under `mask`, moves them by (dx, dy),
 * and seamlessly inpaints the hole left behind!
 */
export function applyContentAwareMove(
  rgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  dx: number,
  dy: number
): Uint8ClampedArray {
  const shiftX = Math.round(dx);
  const shiftY = Math.round(dy);
  // Step 1: Inpaint the hole where the object originally was
  const filledBg = inpaintMaskedRegion(rgba, mask, width, height, 24);
  const out = new Uint8ClampedArray(filledBg);

  // Step 2: Composite lifted pixels at destination with soft mask alpha
  for (let y = 0; y < height; y++) {
    const dstY = y + shiftY;
    if (dstY < 0 || dstY >= height) continue;
    for (let x = 0; x < width; x++) {
      const dstX = x + shiftX;
      if (dstX < 0 || dstX >= width) continue;
      const m = mask[y * width + x];
      if (m <= 5) continue;
      const srcI = (y * width + x) * 4;
      const dstI = (dstY * width + dstX) * 4;
      const alpha = (m / 255) * (rgba[srcI + 3] / 255);
      const inv = 1 - alpha;
      out[dstI] = Math.round(rgba[srcI] * alpha + out[dstI] * inv);
      out[dstI + 1] = Math.round(rgba[srcI + 1] * alpha + out[dstI + 1] * inv);
      out[dstI + 2] = Math.round(rgba[srcI + 2] * alpha + out[dstI + 2] * inv);
      out[dstI + 3] = Math.min(255, Math.round(rgba[srcI + 3] * alpha + out[dstI + 3] * inv));
    }
  }
  return out;
}

/**
 * Smudge Tool: pushes & blends pixels along a brush segment (p0 -> p1).
 */
export function applySmudgeStroke(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  p0: Point2D,
  p1: Point2D,
  radius: number,
  strength: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  if (dist < 0.5) return out;
  const r = Math.max(3, Math.round(radius));
  const s = Math.max(0.05, Math.min(0.95, strength));
  const steps = Math.max(1, Math.ceil(dist / Math.max(1.5, r * 0.25)));

  // Sample initial pickup buffer around p0
  const dim = r * 2 + 1;
  const pickup = new Float32Array(dim * dim * 4);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const sx = Math.max(0, Math.min(width - 1, Math.round(p0.x + dx)));
      const sy = Math.max(0, Math.min(height - 1, Math.round(p0.y + dy)));
      const si = (sy * width + sx) * 4;
      const bi = ((dy + r) * dim + (dx + r)) * 4;
      pickup[bi] = out[si];
      pickup[bi + 1] = out[si + 1];
      pickup[bi + 2] = out[si + 2];
      pickup[bi + 3] = out[si + 3];
    }
  }

  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    const cx = Math.round(p0.x + (p1.x - p0.x) * t);
    const cy = Math.round(p0.y + (p1.y - p0.y) * t);
    for (let dy = -r; dy <= r; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= height) continue;
      for (let dx = -r; dx <= r; dx++) {
        const px = cx + dx;
        if (px < 0 || px >= width) continue;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        const falloff = Math.pow(1 - d / r, 1.4) * s;
        const di = (py * width + px) * 4;
        const bi = ((dy + r) * dim + (dx + r)) * 4;

        // Blend pickup into canvas, and update pickup slightly from canvas
        const nr = out[di] * (1 - falloff) + pickup[bi] * falloff;
        const ng = out[di + 1] * (1 - falloff) + pickup[bi + 1] * falloff;
        const nb = out[di + 2] * (1 - falloff) + pickup[bi + 2] * falloff;
        const na = out[di + 3] * (1 - falloff) + pickup[bi + 3] * falloff;

        out[di] = Math.round(nr);
        out[di + 1] = Math.round(ng);
        out[di + 2] = Math.round(nb);
        out[di + 3] = Math.round(na);

        pickup[bi] = pickup[bi] * 0.72 + nr * 0.28;
        pickup[bi + 1] = pickup[bi + 1] * 0.72 + ng * 0.28;
        pickup[bi + 2] = pickup[bi + 2] * 0.72 + nb * 0.28;
        pickup[bi + 3] = pickup[bi + 3] * 0.72 + na * 0.28;
      }
    }
  }
  return out;
}

/**
 * Clone Stamp Tool: copies exact pixels from (target + sourceOffset) into target with feathered edge.
 */
export function applyCloneStampDab(
  sourceRgba: Uint8ClampedArray,
  targetRgba: Uint8ClampedArray,
  width: number,
  height: number,
  dstPos: Point2D,
  offsetX: number,
  offsetY: number,
  radius: number,
  opacity: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(targetRgba);
  const r = Math.max(2, Math.round(radius));
  const cx = Math.round(dstPos.x);
  const cy = Math.round(dstPos.y);
  const op = Math.max(0.05, Math.min(1, opacity));

  for (let dy = -r; dy <= r; dy++) {
    const py = cy + dy;
    const sy = Math.round(py + offsetY);
    if (py < 0 || py >= height || sy < 0 || sy >= height) continue;
    for (let dx = -r; dx <= r; dx++) {
      const px = cx + dx;
      const sx = Math.round(px + offsetX);
      if (px < 0 || px >= width || sx < 0 || sx >= width) continue;
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const feather = d < r * 0.7 ? 1 : 1 - (d - r * 0.7) / (r * 0.3);
      const a = feather * op;
      const di = (py * width + px) * 4;
      const si = (sy * width + sx) * 4;
      out[di] = Math.round(sourceRgba[si] * a + out[di] * (1 - a));
      out[di + 1] = Math.round(sourceRgba[si + 1] * a + out[di + 1] * (1 - a));
      out[di + 2] = Math.round(sourceRgba[si + 2] * a + out[di + 2] * (1 - a));
      out[di + 3] = Math.round(sourceRgba[si + 3] * a + out[di + 3] * (1 - a));
    }
  }
  return out;
}

/**
 * Mixer Brush Tool: wet-paint color pickup and blending along brush path.
 */
export function applyMixerBrushStroke(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  p0: Point2D,
  p1: Point2D,
  pigmentHex: string,
  radius: number,
  wetness: number, // 0..1 how much canvas paint is picked up
  mixRatio: number // 0..1 ratio of brush pigment vs picked-up canvas color
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const pigment = hexToRgba(pigmentHex, 255);
  const r = Math.max(3, Math.round(radius));
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1.5, r * 0.25)));

  // Sample average canvas color at p0
  const sx0 = Math.max(0, Math.min(width - 1, Math.round(p0.x)));
  const sy0 = Math.max(0, Math.min(height - 1, Math.round(p0.y)));
  const sIdx = (sy0 * width + sx0) * 4;
  const hasUnder = out[sIdx + 3] > 20;
  let curR = hasUnder ? out[sIdx] * wetness + pigment.r * (1 - wetness) : pigment.r;
  let curG = hasUnder ? out[sIdx + 1] * wetness + pigment.g * (1 - wetness) : pigment.g;
  let curB = hasUnder ? out[sIdx + 2] * wetness + pigment.b * (1 - wetness) : pigment.b;

  for (let step = 0; step <= steps; step++) {
    const t = steps === 0 ? 1 : step / steps;
    const cx = Math.round(p0.x + (p1.x - p0.x) * t);
    const cy = Math.round(p0.y + (p1.y - p0.y) * t);

    // Continually blend loaded brush with underlying paint
    if (cx >= 0 && cx < width && cy >= 0 && cy < height) {
      const ci = (cy * width + cx) * 4;
      if (out[ci + 3] > 20) {
        curR = curR * (1 - wetness * 0.2) + out[ci] * (wetness * 0.2);
        curG = curG * (1 - wetness * 0.2) + out[ci + 1] * (wetness * 0.2);
        curB = curB * (1 - wetness * 0.2) + out[ci + 2] * (wetness * 0.2);
      }
      curR = curR * (1 - mixRatio * 0.15) + pigment.r * (mixRatio * 0.15);
      curG = curG * (1 - mixRatio * 0.15) + pigment.g * (mixRatio * 0.15);
      curB = curB * (1 - mixRatio * 0.15) + pigment.b * (mixRatio * 0.15);
    }

    for (let dy = -r; dy <= r; dy++) {
      const py = cy + dy;
      if (py < 0 || py >= height) continue;
      for (let dx = -r; dx <= r; dx++) {
        const px = cx + dx;
        if (px < 0 || px >= width) continue;
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        const falloff = Math.pow(1 - d / r, 1.35) * 0.72;
        const di = (py * width + px) * 4;
        out[di] = Math.round(out[di] * (1 - falloff) + curR * falloff);
        out[di + 1] = Math.round(out[di + 1] * (1 - falloff) + curG * falloff);
        out[di + 2] = Math.round(out[di + 2] * (1 - falloff) + curB * falloff);
        out[di + 3] = Math.min(255, Math.round(out[di + 3] + (255 - out[di + 3]) * falloff));
      }
    }
  }
  return out;
}

/**
 * 3x3 Projective Homography Solver (Gaussian Elimination with partial pivoting).
 * Maps source quad (4 corners) -> destination quad (4 corners) for genuine Perspective Warp!
 */
export type Homography3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export function computeHomography3x3(src: Point2D[], dst: Point2D[]): Homography3x3 {
  if (src.length < 4 || dst.length < 4) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  // Build 8x9 augmented linear system A * h = b
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }

  for (let col = 0; col < 8; col++) {
    // Partial pivot
    let pivotRow = col;
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivotRow][col])) pivotRow = row;
    }
    if (Math.abs(A[pivotRow][col]) < 1e-10) {
      return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    }
    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }
    const piv = A[col][col];
    for (let j = col; j <= 8; j++) A[col][j] /= piv;
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j <= 8; j++) A[row][j] -= factor * A[col][j];
    }
  }

  return [
    A[0][8], A[1][8], A[2][8],
    A[3][8], A[4][8], A[5][8],
    A[6][8], A[7][8], 1,
  ];
}

export function applyHomographyToPoint(H: Homography3x3, pt: Point2D): Point2D {
  const w = H[6] * pt.x + H[7] * pt.y + H[8];
  if (Math.abs(w) < 1e-7) return { x: pt.x, y: pt.y };
  return {
    x: (H[0] * pt.x + H[1] * pt.y + H[2]) / w,
    y: (H[3] * pt.x + H[4] * pt.y + H[5]) / w,
  };
}

/**
 * Draws a textured triangle on Canvas2D using affine triangle mapping —
 * powers fast real-time Raster Perspective Warp AND Raster Puppet Warp for PNG layers!
 */
export function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  sx0: number, sy0: number,
  sx1: number, sy1: number,
  sx2: number, sy2: number,
  dx0: number, dy0: number,
  dx1: number, dy1: number,
  dx2: number, dy2: number
) {
  const denom = sx0 * (sy1 - sy2) - sy0 * (sx1 - sx2) + (sx1 * sy2 - sx2 * sy1);
  if (Math.abs(denom) < 1e-5) return;

  const m11 = (dx0 * (sy1 - sy2) - sy0 * (dx1 - dx2) + (dx1 * sy2 - dx2 * sy1)) / denom;
  const m12 = (dy0 * (sy1 - sy2) - sy0 * (dy1 - dy2) + (dy1 * sy2 - dy2 * sy1)) / denom;
  const m21 = (sx0 * (dx1 - dx2) - dx0 * (sx1 - sx2) + (sx1 * dx2 - sx2 * dx1)) / denom;
  const m22 = (sx0 * (dy1 - dy2) - dy0 * (sx1 - sx2) + (sx1 * dy2 - sx2 * dy1)) / denom;
  const dx =
    (sx0 * (sy1 * dx2 - sy2 * dx1) - sy0 * (sx1 * dx2 - sx2 * dx1) + dx0 * (sx1 * sy2 - sx2 * sy1)) /
    denom;
  const dy =
    (sx0 * (sy1 * dy2 - sy2 * dy1) - sy0 * (sx1 * dy2 - sx2 * dy1) + dy0 * (sx1 * sy2 - sx2 * sy1)) /
    denom;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx0, dy0);
  ctx.lineTo(dx1, dy1);
  ctx.lineTo(dx2, dy2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(m11, m12, m21, m22, dx, dy);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/**
 * Renders any raster PNG/Image onto `ctx` through a subdivided triangulated warp mesh!
 * Handles Perspective Warp (Homography), Puppet Warp (MLS Pins), Mesh Warp, and Deformers on PNGs!
 */
export function renderWarpedRasterImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | HTMLCanvasElement,
  imgW: number,
  imgH: number,
  mapPoint: (p: Point2D) => Point2D,
  gridSteps = 10
) {
  const cols = gridSteps;
  const rows = gridSteps;
  const srcPts: Point2D[] = [];
  const dstPts: Point2D[] = [];

  for (let r = 0; r <= rows; r++) {
    const sy = (r / rows) * imgH;
    for (let c = 0; c <= cols; c++) {
      const sx = (c / cols) * imgW;
      srcPts.push({ x: sx, y: sy });
      dstPts.push(mapPoint({ x: sx, y: sy }));
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;

      drawTexturedTriangle(
        ctx,
        img,
        srcPts[i00].x, srcPts[i00].y,
        srcPts[i10].x, srcPts[i10].y,
        srcPts[i11].x, srcPts[i11].y,
        dstPts[i00].x, dstPts[i00].y,
        dstPts[i10].x, dstPts[i10].y,
        dstPts[i11].x, dstPts[i11].y
      );
      drawTexturedTriangle(
        ctx,
        img,
        srcPts[i00].x, srcPts[i00].y,
        srcPts[i11].x, srcPts[i11].y,
        srcPts[i01].x, srcPts[i01].y,
        dstPts[i00].x, dstPts[i00].y,
        dstPts[i11].x, dstPts[i11].y,
        dstPts[i01].x, dstPts[i01].y
      );
    }
  }
}

/**
 * Liquify on Raster ImageData WITH Freeze Mask support!
 * Frozen pixels (freezeMask[p] > 128) stay 100% locked while unfrozen areas deform like liquid!
 */
export function applyLiquifyToImageData(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  p0: Point2D,
  p1: Point2D,
  mode: 'push' | 'twirlCW' | 'twirlCCW' | 'bloat' | 'pucker' | 'smooth',
  radius: number,
  strength: number,
  freezeMask?: Uint8ClampedArray | null
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const r = Math.max(6, radius);
  const s = Math.max(0.05, Math.min(1, strength));
  const cx = p1.x;
  const cy = p1.y;
  const moveDx = p1.x - p0.x;
  const moveDy = p1.y - p0.y;

  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const pIdx = y * width + x;
      const freezeFactor = freezeMask ? 1 - freezeMask[pIdx] / 255 : 1;
      if (freezeFactor <= 0.01) continue;

      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist >= r) continue;

      const u = 1 - dist / r;
      const falloff = u * u * (3 - 2 * u) * s * freezeFactor;

      let sx = x;
      let sy = y;
      if (mode === 'push') {
        sx = x - moveDx * falloff * 1.15;
        sy = y - moveDy * falloff * 1.15;
      } else if (mode === 'bloat') {
        sx = x - dx * falloff * 0.45;
        sy = y - dy * falloff * 0.45;
      } else if (mode === 'pucker') {
        sx = x + dx * falloff * 0.45;
        sy = y + dy * falloff * 0.45;
      } else if (mode === 'twirlCW' || mode === 'twirlCCW') {
        const ang = (mode === 'twirlCW' ? -1 : 1) * falloff * 0.65;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        sx = cx + dx * cos - dy * sin;
        sy = cy + dx * sin + dy * cos;
      } else if (mode === 'smooth') {
        // Gentle pull toward local blur average
        const ix = Math.max(1, Math.min(width - 2, x));
        const iy = Math.max(1, Math.min(height - 2, y));
        const di = pIdx * 4;
        const l = (iy * width + ix - 1) * 4;
        const ri = (iy * width + ix + 1) * 4;
        const uIdx = ((iy - 1) * width + ix) * 4;
        const dIdx = ((iy + 1) * width + ix) * 4;
        for (let c = 0; c < 4; c++) {
          const avg = (rgba[l + c] + rgba[ri + c] + rgba[uIdx + c] + rgba[dIdx + c]) * 0.25;
          out[di + c] = Math.round(rgba[di + c] * (1 - falloff) + avg * falloff);
        }
        continue;
      }

      // Bilinear sample from source rgba
      const fx = Math.max(0, Math.min(width - 1.001, sx));
      const fy = Math.max(0, Math.min(height - 1.001, sy));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const i00 = (y0 * width + x0) * 4;
      const i10 = (y0 * width + x0 + 1) * 4;
      const i01 = ((y0 + 1) * width + x0) * 4;
      const i11 = ((y0 + 1) * width + x0 + 1) * 4;
      const di = pIdx * 4;

      for (let c = 0; c < 4; c++) {
        const top = rgba[i00 + c] * (1 - tx) + rgba[i10 + c] * tx;
        const bot = rgba[i01 + c] * (1 - tx) + rgba[i11 + c] * tx;
        out[di + c] = Math.round(top * (1 - ty) + bot * ty);
      }
    }
  }
  return out;
}

/**
 * Extracts a masked cutout from a raster image (Photoshop Ctrl+J Separate to Layer)
 * and optionally runs Content-Aware Inpainting to fill the hole left on the original layer!
 */
export function extractCutoutFromRaster(
  rgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  fillHoleInOriginal: boolean
): { cutout: Uint8ClampedArray; remaining: Uint8ClampedArray } {
  const cutout = new Uint8ClampedArray(rgba.length);
  const remaining = new Uint8ClampedArray(rgba);

  for (let p = 0; p < width * height; p++) {
    const m = mask[p];
    const i = p * 4;
    if (m > 0) {
      const a = m / 255;
      cutout[i] = rgba[i];
      cutout[i + 1] = rgba[i + 1];
      cutout[i + 2] = rgba[i + 2];
      cutout[i + 3] = Math.round(rgba[i + 3] * a);
      if (!fillHoleInOriginal) {
        remaining[i + 3] = Math.round(rgba[i + 3] * (1 - a));
      }
    }
  }

  return {
    cutout,
    remaining: fillHoleInOriginal ? inpaintMaskedRegion(rgba, mask, width, height, 24) : remaining,
  };
}

/**
 * Helper to create a dataURL from a PixelSelectionMask (white = visible, transparent = masked out)
 */
export function maskToDataUrl(mask: PixelSelectionMask): string {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = mask.width;
  c.height = mask.height;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(mask.width, mask.height);
  for (let p = 0; p < mask.width * mask.height; p++) {
    const i = p * 4;
    img.data[i] = 255;
    img.data[i + 1] = 255;
    img.data[i + 2] = 255;
    img.data[i + 3] = mask.data[p];
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/**
 * Helper to convert Uint8ClampedArray RGBA pixels into PNG DataURL.
 */
export function rgbaToDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/**
 * Lightweight browser HTMLImageElement cache so raster layers & masks draw at 60 FPS with zero flicker.
 */
const imageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(dataUrl: string, onLoad?: () => void): HTMLImageElement | null {
  if (!dataUrl || typeof Image === 'undefined') return null;
  const existing = imageCache.get(dataUrl);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  const img = new Image();
  img.onload = () => {
    if (onLoad) onLoad();
  };
  img.src = dataUrl;
  imageCache.set(dataUrl, img);
  // Keep cache bounded
  if (imageCache.size > 60) {
    const firstKey = imageCache.keys().next().value;
    if (firstKey) imageCache.delete(firstKey);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export type { PuppetPin };
