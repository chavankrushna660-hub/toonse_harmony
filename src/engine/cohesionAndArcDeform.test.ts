import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyArcDeformToStrokePoints,
  createArcDeformFromBounds,
  deformPointWithArcDeform,
  hasActiveArcDeform,
  lerpArcDeform,
} from './arcDeform';
import { sanitizeTransform2D } from './canvasBounds';
import { applyAllDeformersToStrokePoints, interpolateDeformerKeyframes } from './deformers';
import { createBlankScene } from './demoScene';
import { upsertLayerKeyframe } from './keyframeEngine';
import {
  applyGroupToDrawingStrokes,
  clampScaleZ,
  expandSelectionWithGroups,
  fastHitTestStrokes,
  getStableStrokeHex,
  linkFillWithNearbyOutlines,
  pointInProjectedQuad,
} from './selectionCohesion';
import { DEFAULT_TRANSFORM, DrawingCell, VectorStroke } from './types';

function makeRectOutline(id: string, x0: number, y0: number, x1: number, y1: number, groupId?: string): VectorStroke {
  return {
    id,
    kind: 'brush',
    colorId: 'pot-ink',
    customColor: '#18181B',
    groupId,
    points: [
      { x: x0, y: y0, pressure: 1 },
      { x: x1, y: y0, pressure: 1 },
      { x: x1, y: y1, pressure: 1 },
      { x: x0, y: y1, pressure: 1 },
      { x: x0, y: y0, pressure: 1 },
    ],
    closed: true,
    size: 6,
    minSizeRatio: 0.4,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
}

function makeRectFill(id: string, x0: number, y0: number, x1: number, y1: number, hex: string, groupId?: string): VectorStroke {
  return {
    id,
    kind: 'fill',
    colorId: 'pot-fill',
    customColor: hex,
    groupId,
    points: [
      { x: x0, y: y0, pressure: 1 },
      { x: x1, y: y0, pressure: 1 },
      { x: x1, y: y1, pressure: 1 },
      { x: x0, y: y1, pressure: 1 },
    ],
    closed: true,
    size: 1,
    minSizeRatio: 1,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
}

test('outline and fill linked by groupId always select together as one unit', () => {
  const outline = makeRectOutline('stroke_out', 100, 100, 260, 260, 'grp_body');
  const fill = makeRectFill('stroke_fill', 100, 100, 260, 260, '#EF4444', 'grp_body');
  const unrelated = makeRectOutline('stroke_other', 400, 100, 500, 200);
  const all = [fill, outline, unrelated];

  assert.deepEqual(expandSelectionWithGroups(all, ['stroke_out']).sort(), ['stroke_fill', 'stroke_out']);
  assert.deepEqual(expandSelectionWithGroups(all, ['stroke_fill']).sort(), ['stroke_fill', 'stroke_out']);
  assert.deepEqual(expandSelectionWithGroups(all, ['stroke_other']), ['stroke_other']);
  assert.equal(expandSelectionWithGroups(all, ['stroke_other'], true).length, 3);
});

test('linkFillWithNearbyOutlines welds paint fill to enclosing outline with exact locked color', () => {
  const outline = makeRectOutline('o1', 120, 120, 280, 280);
  const fill = makeRectFill('f1', 124, 124, 276, 276, '#16A34A');
  const cell: DrawingCell = {
    id: '1',
    name: 'Test',
    art: { overlay: [], line: [outline], colour: [], underlay: [] },
  };
  const linked = linkFillWithNearbyOutlines(cell, fill);
  assert.ok(linked.groupId.startsWith('grp_'));
  assert.deepEqual(linked.linkedStrokeIds, ['o1']);

  const updated = applyGroupToDrawingStrokes(cell, linked.linkedStrokeIds, linked.groupId, {
    sub: 'colour',
    fill,
  });
  assert.equal(updated.art.line[0].groupId, updated.art.colour[0].groupId);

  // Changing the palette pot color MUST NOT drift locked stroke/fill customColor!
  const changedPalette = new Map([
    ['pot-fill', { color: '#0000FF' }],
    ['pot-ink', { color: '#FF0000' }],
  ]);
  assert.equal(getStableStrokeHex(updated.art.colour[0], changedPalette), '#16A34A');
  assert.equal(getStableStrokeHex(updated.art.line[0], changedPalette), '#18181B');
});

test('fastHitTestStrokes hits fills, outlines, and single dots immediately', () => {
  const fill = makeRectFill('f1', 100, 100, 250, 250, '#F59E0B');
  const outline = makeRectOutline('o1', 100, 100, 250, 250);
  const dot: VectorStroke = {
    ...makeRectOutline('d1', 0, 0, 0, 0),
    points: [{ x: 400, y: 300, pressure: 1 }],
    size: 10,
  };
  const pool = [fill, outline, dot];

  assert.equal(fastHitTestStrokes(pool, { x: 175, y: 175 }, 8)?.id, 'f1');
  assert.equal(fastHitTestStrokes(pool, { x: 100, y: 180 }, 10)?.id, 'o1');
  assert.equal(fastHitTestStrokes(pool, { x: 405, y: 302 }, 10)?.id, 'd1');
  assert.equal(fastHitTestStrokes(pool, { x: 800, y: 800 }, 10), null);
});

test('pointInProjectedQuad accurately selects rotated 3D cards on single click', () => {
  const quad = [
    { x: 200, y: 120 },
    { x: 380, y: 150 },
    { x: 350, y: 340 },
    { x: 170, y: 300 },
  ];
  assert.equal(pointInProjectedQuad({ x: 270, y: 220 }, quad, 0), true);
  assert.equal(pointInProjectedQuad({ x: 200, y: 112 }, quad, 12), true);
  assert.equal(pointInProjectedQuad({ x: 600, y: 500 }, quad, 12), false);
});

test('arcDeform bends, twists, waves, tapers, and bulges strokes and fills identically', () => {
  const cfg = {
    ...createArcDeformFromBounds({ minX: 100, minY: 100, maxX: 260, maxY: 360 }),
    bendDeg: 65,
    twistDeg: 40,
    waveAmp: 18,
    waveFreq: 2,
    wavePhase: 30,
    taper: 0.35,
    bulge: 0.25,
  };
  assert.equal(hasActiveArcDeform(cfg), true);

  const outline = makeRectOutline('o', 120, 120, 240, 340);
  const fill = makeRectFill('f', 120, 120, 240, 340, '#EF4444');
  const warpedOut = applyArcDeformToStrokePoints(outline.points, cfg);
  const warpedFill = applyArcDeformToStrokePoints(fill.points, cfg);

  // Zero NaN and meaningful displacement
  for (let i = 0; i < 4; i++) {
    assert.ok(Number.isFinite(warpedOut[i].x) && Number.isFinite(warpedOut[i].y));
    // Outline corner and coincident fill corner MUST deform to the exact same coordinates (zero detachment!)
    assert.equal(warpedOut[i].x, warpedFill[i].x);
    assert.equal(warpedOut[i].y, warpedFill[i].y);
  }
  const movedDist = Math.hypot(warpedOut[0].x - outline.points[0].x, warpedOut[0].y - outline.points[0].y);
  assert.ok(movedDist > 5, 'arcDeform must visibly reshape geometry');

  // Keyframe interpolation produces smooth halfway pose
  const neutral = createArcDeformFromBounds(cfg.bounds);
  const half = lerpArcDeform(neutral, cfg, 0.5);
  assert.ok(Math.abs(half.bendDeg - 32.5) < 0.01);
  assert.ok(Math.abs(half.waveAmp - 9) < 0.01);

  const scene = createBlankScene();
  const baseLayer = scene.layers.find((l) => l.type === 'drawing')!;
  const kfLayer = upsertLayerKeyframe(
    { ...baseLayer, arcDeform: neutral },
    12,
    { arcDeformPose: cfg },
    { anchorFrameOne: true }
  );
  const midDeform = interpolateDeformerKeyframes(kfLayer, 6, {});
  assert.ok(midDeform.arcDeform && midDeform.arcDeform.bendDeg > 20 && midDeform.arcDeform.bendDeg < 50);
  const deformedViaStack = applyAllDeformersToStrokePoints(outline.points, midDeform);
  const stackDisp = Math.hypot(
    deformedViaStack[0].x - outline.points[0].x,
    deformedViaStack[0].y - outline.points[0].y
  );
  assert.ok(stackDisp > 2, `expected visible arcDeform stack displacement, got ${stackDisp.toFixed(2)}`);

  // Direct point check for neutral no-op
  const pt = { x: 150, y: 200 };
  assert.deepEqual(deformPointWithArcDeform(pt, neutral), pt);
});

test('clampScaleZ and sanitizeTransform2D clamp 3D depth thickness cleanly to 0..30', () => {
  assert.equal(clampScaleZ(-5), 0);
  assert.equal(clampScaleZ(0), 0);
  assert.equal(clampScaleZ(12.5), 12.5);
  assert.equal(clampScaleZ(99), 30);
  assert.equal(clampScaleZ(Number.NaN), 0);

  const t0 = sanitizeTransform2D({ ...DEFAULT_TRANSFORM, scaleZ: 0 });
  assert.equal(t0.scaleZ, 0);
  const tMax = sanitizeTransform2D({ ...DEFAULT_TRANSFORM, scaleZ: 45 });
  assert.equal(tMax.scaleZ, 30);
});
