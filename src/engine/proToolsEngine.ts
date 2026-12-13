import {
  AnimationScene,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  DrawingCell,
  LayerCompPreset,
  Point2D,
  StrokePoint,
  StudioLayer,
  VectorStroke,
} from './types';
import { evaluateLayerStateAtFrame, getStrokesBounds } from './math';

/**
 * Pure TypeScript Pro Tools Engine:
 * - Adobe Animate Direct Curve Pull (rubber-band bending of vector edges)
 * - Vector Object Selection (connected spatial cluster detection)
 * - Convert Drawing/Selection to Smart Object / Graphic Symbol (F8 / Ctrl+J)
 * - Layer Comps Snapshot & Restore (Photoshop Layer Comps)
 * - 2.5D Parallax Head/Body Turn Calculator
 * - Auto Lip-Sync Preston Blair 8-Phoneme Generator (A..G, X)
 * - Non-Destructive Crop & Artboard Resizer
 */

/**
 * Adobe Animate Selection Tool (V) Direct Curve Pulling:
 * Finds the nearest vector segment to `hoverPt`, and pulls points smoothly along a Gaussian bell
 * around that segment so curves bend like a rubber band!
 */
export function findNearestStrokeSegment(
  strokes: VectorStroke[],
  pt: Point2D,
  maxDist = 18
): { strokeId: string; pointIndex: number; anchorRatio: number; closestPt: Point2D; distance: number } | null {
  let best: {
    strokeId: string;
    pointIndex: number;
    anchorRatio: number;
    closestPt: Point2D;
    distance: number;
  } | null = null;
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    const segCount = s.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = s.points[i];
      const b = s.points[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((pt.x - a.x) * abx + (pt.y - a.y) * aby) / lenSq)) : 0;
      const cx = a.x + abx * t;
      const cy = a.y + aby * t;
      const d = Math.hypot(pt.x - cx, pt.y - cy);
      if (d <= maxDist && (!best || d < best.distance)) {
        best = {
          strokeId: s.id,
          pointIndex: i,
          anchorRatio: (i + t) / Math.max(1, segCount),
          closestPt: { x: cx, y: cy },
          distance: d,
        };
      }
    }
  }
  return best;
}

export function applyDirectCurvePull(
  stroke: VectorStroke,
  anchorRatio: number,
  deltaX: number,
  deltaY: number,
  influenceSpan = 0.42
): VectorStroke {
  let pts: StrokePoint[] = stroke.points.map((p) => ({ ...p }));
  // Subdivide sparse lines (like 2-point straight edges) so they bend into smooth curves!
  if (pts.length < 11) {
    const subdiv: StrokePoint[] = [];
    const perSeg = Math.max(2, Math.ceil(12 / Math.max(1, pts.length - 1)));
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      for (let k = 0; k < perSeg; k++) {
        const t = k / perSeg;
        subdiv.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          pressure: a.pressure + (b.pressure - a.pressure) * t,
        });
      }
    }
    subdiv.push({ ...pts[pts.length - 1] });
    pts = subdiv;
  }

  const n = pts.length;
  const clampedRatio = Math.max(0, Math.min(1, anchorRatio));
  const anchorIdx = clampedRatio * (n - 1);
  const radiusIdx = Math.max(2, (n - 1) * influenceSpan);

  const nextPts = pts.map((p, idx) => {
    // Keep open endpoints anchored unless directly dragging near an endpoint
    if (!stroke.closed && (idx === 0 || idx === n - 1) && Math.abs(idx - anchorIdx) > 0.6) {
      return p;
    }
    const dist = Math.abs(idx - anchorIdx);
    if (dist > radiusIdx) return p;
    const u = dist / radiusIdx;
    const w = 0.5 * (1 + Math.cos(u * Math.PI));
    return {
      ...p,
      x: p.x + deltaX * w,
      y: p.y + deltaY * w,
    };
  });

  return { ...stroke, points: nextPts };
}

/**
 * Vector Object Selection: finds a hit stroke and automatically expands selection
 * to all overlapping / spatially touching strokes that form the same drawn object!
 */
export function selectConnectedVectorObject(
  strokes: VectorStroke[],
  clickPt: Point2D,
  proximityMargin = 16
): string[] {
  const boxes = strokes.map((s) => ({
    id: s.id,
    stroke: s,
    bounds: getStrokesBounds([s]),
  }));

  // Find seed stroke closest to clickPt
  let seedIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i].bounds;
    if (!b) continue;
    const inside =
      clickPt.x >= b.minX - proximityMargin &&
      clickPt.x <= b.maxX + proximityMargin &&
      clickPt.y >= b.minY - proximityMargin &&
      clickPt.y <= b.maxY + proximityMargin;
    if (!inside) continue;
    const d = Math.hypot(clickPt.x - b.cx, clickPt.y - b.cy);
    if (d < bestDist) {
      bestDist = d;
      seedIdx = i;
    }
  }
  if (seedIdx < 0) return [];

  // BFS cluster of overlapping bounding boxes
  const selected = new Set<number>([seedIdx]);
  const queue = [seedIdx];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const cb = boxes[cur].bounds;
    if (!cb) continue;
    for (let j = 0; j < boxes.length; j++) {
      if (selected.has(j)) continue;
      const ob = boxes[j].bounds;
      if (!ob) continue;
      const overlaps =
        cb.minX - proximityMargin <= ob.maxX &&
        cb.maxX + proximityMargin >= ob.minX &&
        cb.minY - proximityMargin <= ob.maxY &&
        cb.maxY + proximityMargin >= ob.minY;
      if (overlaps) {
        selected.add(j);
        queue.push(j);
      }
    }
  }

  return Array.from(selected).map((idx) => boxes[idx].id);
}

/**
 * Convert Selected Vector Strokes into an independent Reusable Smart Object / Graphic Symbol Layer!
 */
export function convertStrokesToSmartObjectLayer(
  strokes: VectorStroke[],
  scene: AnimationScene,
  name: string,
  sourceSubLayer: 'overlay' | 'line' | 'colour' | 'underlay' = 'line'
): StudioLayer {
  const bounds = getStrokesBounds(strokes);
  const pivotX = bounds ? bounds.cx : scene.width * 0.5;
  const pivotY = bounds ? bounds.cy : scene.height * 0.5;
  const id = `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

  const exposures: Record<number, string> = {};
  for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

  const clonedStrokes: VectorStroke[] = JSON.parse(JSON.stringify(strokes));
  const art = {
    overlay: [] as VectorStroke[],
    line: [] as VectorStroke[],
    colour: [] as VectorStroke[],
    underlay: [] as VectorStroke[],
  };
  for (const s of clonedStrokes) {
    if (s.kind === 'fill') art.colour.push(s);
    else art[sourceSubLayer].push(s);
  }

  return {
    id,
    name: name || 'Smart_Object',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    isSmartObject: true,
    colorTag: '#A855F7',
    blendMode: 'source-over',
    exposures,
    drawings: {
      '1': { id: '1', name: 'Pose_1', art },
    },
    keyframes: [
      {
        frame: 1,
        transform: { ...DEFAULT_TRANSFORM, pivotX, pivotY },
        easing: { ...DEFAULT_EASING },
      },
    ],
    bones: [],
    nodePos: { x: 240, y: 120 },
  };
}

/**
 * Photoshop Layer Comps: capture complete character pose (visibility, transform, bones, exposures)
 */
export function createLayerCompSnapshot(
  scene: AnimationScene,
  frame: number,
  name: string
): LayerCompPreset {
  const layerStates: LayerCompPreset['layerStates'] = {};
  for (const l of scene.layers) {
    const evalState = evaluateLayerStateAtFrame(l.keyframes, frame);
    layerStates[l.id] = {
      visible: l.visible,
      transform: { ...evalState.transform },
      boneAngles: { ...evalState.boneAngles },
      exposedDrawingId: l.exposures[frame],
    };
  }
  return {
    id: `comp_${Date.now().toString(36)}`,
    name: name.trim() || `Pose_${(scene.layerComps?.length ?? 0) + 1}`,
    layerStates,
  };
}

export function applyLayerCompToScene(
  scene: AnimationScene,
  comp: LayerCompPreset,
  frame: number
): AnimationScene {
  return {
    ...scene,
    layers: scene.layers.map((layer) => {
      const saved = comp.layerStates[layer.id];
      if (!saved) return layer;

      const nextExposures =
        saved.exposedDrawingId && layer.type === 'drawing'
          ? { ...layer.exposures, [frame]: saved.exposedDrawingId }
          : layer.exposures;

      const idx = layer.keyframes.findIndex((k) => k.frame === frame);
      const nextKfs = [...layer.keyframes];
      if (idx >= 0) {
        nextKfs[idx] = {
          ...nextKfs[idx],
          transform: { ...saved.transform },
          boneAngles: { ...saved.boneAngles },
        };
      } else {
        nextKfs.push({
          frame,
          transform: { ...saved.transform },
          boneAngles: { ...saved.boneAngles },
          easing: { ...DEFAULT_EASING },
        });
        nextKfs.sort((a, b) => a.frame - b.frame);
      }

      return {
        ...layer,
        visible: saved.visible,
        exposures: nextExposures,
        keyframes: nextKfs,
      };
    }),
  };
}

/**
 * Auto Lip-Sync Mapper (Preston Blair / Toon Boom Harmony 8-Phoneme Standard):
 * A (Closed M/B/P), B (Clenched S/T/K), C (Open E/Eh), D (Wide Ah),
 * E (Round O), F (Teeth/Lip F/V), G (Tongue L/Th), X (Rest).
 */
export type PhonemeCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'X';

export function mapTextToPhonemeTimeline(
  text: string,
  startFrame: number,
  totalFrames: number
): Record<number, PhonemeCode> {
  const clean = text.toUpperCase().replace(/[^A-Z\s]/g, '');
  const seq: PhonemeCode[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ') seq.push('X');
    else if ('MBP'.includes(ch)) seq.push('A');
    else if ('STCKZDGJN'.includes(ch)) seq.push('B');
    else if ('EIY'.includes(ch)) seq.push('C');
    else if ('A'.includes(ch)) seq.push('D');
    else if ('OUWQ'.includes(ch)) seq.push('E');
    else if ('FV'.includes(ch)) seq.push('F');
    else if ('LRH'.includes(ch)) seq.push('G');
    else seq.push('C');
  }
  if (seq.length === 0) seq.push('X', 'D', 'E', 'A', 'C', 'X');

  const exposures: Record<number, PhonemeCode> = {};
  for (let f = 1; f <= totalFrames; f++) {
    if (f < startFrame) {
      exposures[f] = 'X';
    } else {
      const idx = Math.floor((f - startFrame) / 2);
      exposures[f] = idx < seq.length ? seq[idx] : 'X';
    }
  }
  return exposures;
}

export function mapAudioPeaksToPhonemes(
  peaks: number[],
  totalFrames: number
): Record<number, PhonemeCode> {
  const exposures: Record<number, PhonemeCode> = {};
  if (!peaks || peaks.length === 0) {
    for (let f = 1; f <= totalFrames; f++) exposures[f] = 'X';
    return exposures;
  }
  for (let f = 1; f <= totalFrames; f++) {
    const pIdx = Math.min(peaks.length - 1, Math.floor(((f - 1) / Math.max(1, totalFrames)) * peaks.length));
    const amp = peaks[pIdx] ?? 0;
    if (amp < 0.08) exposures[f] = 'X';
    else if (amp < 0.2) exposures[f] = 'A';
    else if (amp < 0.35) exposures[f] = 'B';
    else if (amp < 0.52) exposures[f] = 'C';
    else if (amp < 0.72) exposures[f] = 'E';
    else exposures[f] = 'D';
  }
  return exposures;
}

/**
 * Builds crisp Preston Blair 8-Phoneme Vector Mouth DrawingCells for Graphic Symbol / Auto Lip-Sync!
 */
export function buildPrestonBlairMouthCells(
  cx: number,
  cy: number,
  inkColorId: string,
  fillColorId: string
): Record<string, DrawingCell> {
  const ellipsePts = (rx: number, ry: number, steps = 16): StrokePoint[] => {
    const pts: StrokePoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, pressure: 0.8 });
    }
    return pts;
  };

  const makeCell = (code: PhonemeCode, name: string, linePts: StrokePoint[], closed: boolean, fillPts?: StrokePoint[]): DrawingCell => ({
    id: code,
    name: `Mouth_${code}_${name}`,
    art: {
      underlay: [],
      colour: fillPts
        ? [
            {
              id: `mouth_fill_${code}`,
              kind: 'fill',
              colorId: fillColorId,
              fillColorId,
              points: fillPts,
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ]
        : [],
      line: [
        {
          id: `mouth_line_${code}`,
          kind: 'brush',
          colorId: inkColorId,
          points: linePts,
          closed,
          size: 5,
          minSizeRatio: 0.4,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
        },
      ],
      overlay: [],
    },
  });

  return {
    X: makeCell('X', 'Rest', [{ x: cx - 16, y: cy, pressure: 0.8 }, { x: cx, y: cy + 4, pressure: 0.9 }, { x: cx + 16, y: cy, pressure: 0.8 }], false),
    A: makeCell('A', 'Closed_MBP', [{ x: cx - 18, y: cy, pressure: 0.8 }, { x: cx, y: cy + 1, pressure: 0.9 }, { x: cx + 18, y: cy, pressure: 0.8 }], false),
    B: makeCell('B', 'Clenched', ellipsePts(20, 6), true, ellipsePts(19, 5)),
    C: makeCell('C', 'Open_Eh', ellipsePts(22, 13), true, ellipsePts(21, 12)),
    D: makeCell('D', 'Wide_Ah', ellipsePts(25, 21), true, ellipsePts(24, 20)),
    E: makeCell('E', 'Round_Oh', ellipsePts(14, 16), true, ellipsePts(13, 15)),
    F: makeCell('F', 'Bite_FV', [{ x: cx - 18, y: cy - 3, pressure: 0.8 }, { x: cx, y: cy + 6, pressure: 0.9 }, { x: cx + 18, y: cy - 3, pressure: 0.8 }], false),
    G: makeCell('G', 'Tongue_L', ellipsePts(19, 11), true, ellipsePts(18, 10)),
  };
}

/**
 * Generates the 3-layer Automatic Clipping Mask Eyeball Rig Demo (exact Photoshop workflow):
 * 1. Bottom Layer: Solid Eye White (Sclera)
 * 2. Middle Layer: Moving Iris/Pupil (Clipped to Eye White — ZERO blank gaps!)
 * 3. Top Layer: Eyelid Outline + Optional Closed Eyelid Blink Layer
 */
export function buildClippingMaskEyeballRigLayers(
  scene: AnimationScene,
  cx: number,
  cy: number
): StudioLayer[] {
  const ts = Date.now().toString(36);
  const exposures: Record<number, string> = {};
  for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

  const circlePts = (ox: number, oy: number, rx: number, ry: number, steps = 22): StrokePoint[] =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const a = (i / steps) * Math.PI * 2;
      return { x: ox + Math.cos(a) * rx, y: oy + Math.sin(a) * ry, pressure: 0.9 };
    });

  const whitePot = scene.palette.find((p) => p.color.toUpperCase() === '#FFFFFF' || p.id.includes('cream'))?.id ?? scene.palette[0]?.id ?? 'pot-ink';
  const inkPot = scene.palette[0]?.id ?? 'pot-ink';
  const accentPot = scene.palette[1]?.id ?? inkPot;

  const scleraId = `eye_sclera_${ts}`;
  const irisId = `eye_iris_${ts}`;
  const eyelidId = `eye_lid_${ts}`;

  const sclera: StudioLayer = {
    id: scleraId,
    name: '1_Eye_White_Sclera',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#E2E8F0',
    blendMode: 'source-over',
    exposures: { ...exposures },
    drawings: {
      '1': {
        id: '1',
        name: 'Sclera_1',
        art: {
          underlay: [],
          colour: [
            {
              id: `sclera_fill_${ts}`,
              kind: 'fill',
              colorId: whitePot,
              fillColorId: whitePot,
              points: circlePts(cx, cy, 44, 34),
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          line: [],
          overlay: [],
        },
      },
    },
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM, pivotX: cx, pivotY: cy }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 180, y: 180 },
  };

  const iris: StudioLayer = {
    id: irisId,
    name: '2_Iris_Pupil (Clipped)',
    type: 'drawing',
    parentId: null,
    clippedToLayerId: scleraId, // Automatic Photoshop Clipping Mask to Sclera!
    visible: true,
    locked: false,
    solo: false,
    isSmartObject: true,
    colorTag: '#38BDF8',
    blendMode: 'source-over',
    exposures: { ...exposures },
    drawings: {
      '1': {
        id: '1',
        name: 'Iris_1',
        art: {
          underlay: [],
          colour: [
            {
              id: `iris_ring_${ts}`,
              kind: 'fill',
              colorId: accentPot,
              fillColorId: accentPot,
              points: circlePts(cx, cy, 20, 20),
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
            {
              id: `pupil_dot_${ts}`,
              kind: 'fill',
              colorId: inkPot,
              fillColorId: inkPot,
              points: circlePts(cx, cy, 10, 10),
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          line: [
            {
              id: `spec_dot_${ts}`,
              kind: 'fill',
              colorId: whitePot,
              fillColorId: whitePot,
              points: circlePts(cx - 6, cy - 6, 4.5, 4.5, 10),
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          overlay: [],
        },
      },
    },
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, x: -12, y: 0, pivotX: cx, pivotY: cy }, easing: { ...DEFAULT_EASING } },
      { frame: Math.min(scene.totalFrames, 12), transform: { ...DEFAULT_TRANSFORM, x: 16, y: -4, pivotX: cx, pivotY: cy }, easing: { ...DEFAULT_EASING } },
      { frame: scene.totalFrames, transform: { ...DEFAULT_TRANSFORM, x: -12, y: 0, pivotX: cx, pivotY: cy }, easing: { ...DEFAULT_EASING } },
    ],
    bones: [],
    nodePos: { x: 180, y: 120 },
  };

  const eyelid: StudioLayer = {
    id: eyelidId,
    name: '3_Eyelids_Blink',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#F472B6',
    blendMode: 'source-over',
    exposures: { ...exposures },
    drawings: {
      '1': {
        id: '1',
        name: 'Open_Lid',
        art: {
          underlay: [],
          colour: [],
          line: [
            {
              id: `eyelid_open_${ts}`,
              kind: 'brush',
              colorId: inkPot,
              points: circlePts(cx, cy, 44, 34),
              closed: true,
              size: 6,
              minSizeRatio: 0.5,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          overlay: [],
        },
      },
      '2': {
        id: '2',
        name: 'Closed_Sleeping_Lid',
        art: {
          underlay: [],
          colour: [
            {
              id: `lid_skin_${ts}`,
              kind: 'fill',
              colorId: accentPot,
              fillColorId: accentPot,
              points: circlePts(cx, cy, 45, 35),
              closed: true,
              size: 1,
              minSizeRatio: 1,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          line: [
            {
              id: `lid_crease_${ts}`,
              kind: 'brush',
              colorId: inkPot,
              points: [
                { x: cx - 42, y: cy + 4, pressure: 0.7 },
                { x: cx, y: cy + 16, pressure: 1 },
                { x: cx + 42, y: cy + 4, pressure: 0.7 },
              ],
              closed: false,
              size: 6,
              minSizeRatio: 0.3,
              opacity: 1,
              texture: 'solid',
              hardness: 1,
            },
          ],
          overlay: [],
        },
      },
    },
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM, pivotX: cx, pivotY: cy }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 180, y: 60 },
  };

  // Top-to-bottom stack order in scene.layers: Eyelid -> Clipped Iris -> Sclera
  return [eyelid, iris, sclera];
}

/**
 * Crop & Artboard Tool: cleanly trims or expands scene canvas bounds and shifts all vector artwork
 * & keyframes accurately!
 */
export function cropSceneAndLayers(
  scene: AnimationScene,
  cropRect: { x: number; y: number; width: number; height: number }
): AnimationScene {
  const newW = Math.max(128, Math.min(4096, Math.round(cropRect.width)));
  const newH = Math.max(128, Math.min(4096, Math.round(cropRect.height)));
  const dx = -cropRect.x;
  const dy = -cropRect.y;

  const shiftStroke = (s: VectorStroke): VectorStroke => ({
    ...s,
    points: s.points.map((p) => ({
      ...p,
      x: p.x + dx,
      y: p.y + dy,
      inHandle: p.inHandle ? { x: p.inHandle.x + dx, y: p.inHandle.y + dy } : undefined,
      outHandle: p.outHandle ? { x: p.outHandle.x + dx, y: p.outHandle.y + dy } : undefined,
    })),
  });

  return {
    ...scene,
    width: newW,
    height: newH,
    layers: scene.layers.map((layer) => {
      const nextDrawings: Record<string, DrawingCell> = {};
      for (const [k, cell] of Object.entries(layer.drawings)) {
        nextDrawings[k] = {
          ...cell,
          art: {
            overlay: cell.art.overlay.map(shiftStroke),
            line: cell.art.line.map(shiftStroke),
            colour: cell.art.colour.map(shiftStroke),
            underlay: cell.art.underlay.map(shiftStroke),
          },
        };
      }
      return {
        ...layer,
        drawings: nextDrawings,
        bones: layer.bones.map((b) => ({
          ...b,
          x: b.x + dx,
          y: b.y + dy,
          endX: b.endX + dx,
          endY: b.endY + dy,
        })),
        keyframes: layer.keyframes.map((kf) => ({
          ...kf,
          transform: {
            ...kf.transform,
            pivotX: kf.transform.pivotX ? kf.transform.pivotX + dx : 0,
            pivotY: kf.transform.pivotY ? kf.transform.pivotY + dy : 0,
          },
        })),
      };
    }),
  };
}
