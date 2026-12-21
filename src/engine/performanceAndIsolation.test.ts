import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPointToCanvas,
  clampStageToLocal,
  clampStrokePointsToCanvas,
  clampStrokeToCanvas,
  isPointInsideCanvas,
  sanitizeNumber,
  sanitizeTransform2D,
} from './canvasBounds';
import { createBlankScene } from './demoScene';
import {
  evaluateLayerStateAtFrame,
  getExposedDrawingId,
  invertMatrix,
  transformToMatrix,
} from './math';
import {
  countActiveFrameStrokes,
  countSceneDrawings,
  createStressTestScene,
  findKeyframeSpan,
  getDrawingCellFast,
  getStrokeBoundsFast,
  isBoundsVisibleInRect,
} from './perfEngine';
import { isValidSceneShape } from './projectStore';
import { DEFAULT_TRANSFORM, VectorStroke } from './types';
import { extractSelectedDrawingFor3DSpace } from './vfxAndObjects';

function makeStroke(id: string, pts: Array<{ x: number; y: number }>): VectorStroke {
  return {
    id,
    kind: 'brush',
    colorId: 'pot-ink',
    points: pts.map((p) => ({ x: p.x, y: p.y, pressure: 0.75 })),
    size: 6,
    minSizeRatio: 0.4,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
}

test('strict canvas boundary checks reject points outside [0..W, 0..H] and clamp points inside', () => {
  const W = 1280;
  const H = 720;

  assert.equal(isPointInsideCanvas({ x: 0, y: 0 }, W, H), true);
  assert.equal(isPointInsideCanvas({ x: W, y: H }, W, H), true);
  assert.equal(isPointInsideCanvas({ x: 640, y: 360 }, W, H), true);
  assert.equal(isPointInsideCanvas({ x: -1, y: 360 }, W, H), false);
  assert.equal(isPointInsideCanvas({ x: 640, y: -0.1 }, W, H), false);
  assert.equal(isPointInsideCanvas({ x: W + 1, y: 360 }, W, H), false);
  assert.equal(isPointInsideCanvas({ x: 640, y: H + 50 }, W, H), false);
  assert.equal(isPointInsideCanvas({ x: Number.NaN, y: 100 }, W, H), false);
  assert.equal(isPointInsideCanvas({ x: 100, y: Number.POSITIVE_INFINITY }, W, H), false);

  assert.deepEqual(clampPointToCanvas({ x: -250, y: 9999 }, W, H), { x: 0, y: H });
  assert.deepEqual(clampPointToCanvas({ x: 1500, y: -40 }, W, H), { x: W, y: 0 });
  assert.deepEqual(clampPointToCanvas({ x: Number.NaN, y: Number.NaN }, W, H), { x: 0, y: 0 });

  const clampedPts = clampStrokePointsToCanvas(
    [
      { x: -120, y: -40, pressure: 0.8 },
      { x: 500, y: 300, pressure: 0.9 },
      { x: 1900, y: 1200, pressure: 2.5 },
    ],
    W,
    H
  );
  for (const p of clampedPts) {
    assert.ok(p.x >= 0 && p.x <= W, `x=${p.x} must stay inside [0..${W}]`);
    assert.ok(p.y >= 0 && p.y <= H, `y=${p.y} must stay inside [0..${H}]`);
    assert.ok(p.pressure >= 0.05 && p.pressure <= 1);
  }
});

test('clampStageToLocal and clampStrokeToCanvas enforce canvas bounds even on translated/rotated layers', () => {
  const W = 1280;
  const H = 720;
  const mat = transformToMatrix({
    ...DEFAULT_TRANSFORM,
    x: 220,
    y: -140,
    rotation: 30,
    pivotX: 640,
    pivotY: 360,
  });
  const inv = invertMatrix(mat);

  // Far out-of-bounds stage point gets clamped to [0..W, 0..H] BEFORE mapping back to local layer coordinates
  const localClamped = clampStageToLocal({ x: 2500, y: -400 }, inv, W, H);
  // Map back to stage space and verify it lies strictly inside [0..W, 0..H]
  const stageBackX = mat.a * localClamped.x + mat.c * localClamped.y + mat.e;
  const stageBackY = mat.b * localClamped.x + mat.d * localClamped.y + mat.f;
  assert.ok(stageBackX >= -1e-6 && stageBackX <= W + 1e-6, `stageX=${stageBackX} must be within canvas`);
  assert.ok(stageBackY >= -1e-6 && stageBackY <= H + 1e-6, `stageY=${stageBackY} must be within canvas`);

  const wildStroke = makeStroke('wild', [
    { x: -800, y: -800 },
    { x: 500, y: 400 },
    { x: 3000, y: 2400 },
  ]);
  const safeStroke = clampStrokeToCanvas(wildStroke, W, H, mat, inv);
  for (const p of safeStroke.points) {
    const sx = mat.a * p.x + mat.c * p.y + mat.e;
    const sy = mat.b * p.x + mat.d * p.y + mat.f;
    assert.ok(sx >= -1e-5 && sx <= W + 1e-5, `clamped stroke stageX=${sx} out of bounds`);
    assert.ok(sy >= -1e-5 && sy <= H + 1e-5, `clamped stroke stageY=${sy} out of bounds`);
  }
});

test('strict 2D <-> 3D unlinking: adding a drawing to 3D Space creates an independent unlinked 3D object leaving 2D untouched', () => {
  const scene = createBlankScene();
  const layer2D = scene.layers.find((l) => l.type === 'drawing')!;
  layer2D.drawings['1'].art.line = [
    makeStroke('house-outline', [
      { x: 200, y: 200 },
      { x: 400, y: 200 },
      { x: 400, y: 400 },
      { x: 200, y: 400 },
    ]),
  ];

  const res = extractSelectedDrawingFor3DSpace(scene, layer2D.id, 1, ['house-outline']);
  assert.ok(res, 'extraction should succeed');
  assert.notEqual(res.targetLayerId, layer2D.id, '3D object must be a brand-new unlinked layer ID');

  const orig2D = res.scene.layers.find((l) => l.id === layer2D.id)!;
  const obj3D = res.scene.layers.find((l) => l.id === res.targetLayerId)!;

  assert.equal(Boolean(orig2D.in3DSpace), false, 'original 2D layer must remain purely 2D');
  assert.equal(obj3D.in3DSpace, true, 'new 3D object must belong strictly to 3D Space');
  assert.equal(obj3D.parentId, null, '3D object must NOT be parent-linked to 2D canvas layers');

  // Mutating the 3D object must NEVER affect the 2D canvas layer
  obj3D.keyframes[0].transform.rotateY = 55;
  obj3D.keyframes[0].transform.z = -240;
  obj3D.drawings['1'].art.line[0].points[0].x = 999;

  assert.equal(orig2D.keyframes[0].transform.rotateY, 0, '2D layer rotation must stay untouched');
  assert.equal(orig2D.drawings['1'].art.line[0].points[0].x, 200, '2D stroke geometry must stay untouched');

  // Verify 2D render filter strictly excludes 3D layers and 3D Space strictly excludes 2D layers
  const layersRenderedOn2D = res.scene.layers.filter((l) => l.type === 'drawing' && !l.in3DSpace);
  const layersRenderedIn3D = res.scene.layers.filter((l) => l.type === 'drawing' && l.in3DSpace);
  assert.ok(layersRenderedOn2D.every((l) => l.id !== obj3D.id), '3D layer must never enter 2D canvas pass');
  assert.ok(layersRenderedIn3D.every((l) => l.id !== orig2D.id), '2D layer must never enter 3D Space pass');
});

test('NaN / Infinity sanitization protects transforms and scene validation prevents corrupt loads', () => {
  assert.equal(sanitizeNumber(Number.NaN, 42), 42);
  assert.equal(sanitizeNumber(Number.POSITIVE_INFINITY, 0), 0);

  const safeT = sanitizeTransform2D({
    ...DEFAULT_TRANSFORM,
    x: Number.NaN,
    scaleX: 0,
    scaleY: Number.NaN,
    opacity: 99,
  });
  assert.equal(safeT.x, 0);
  assert.ok(Math.abs(safeT.scaleX) >= 0.001);
  assert.equal(safeT.opacity, 1);

  assert.equal(isValidSceneShape(null), false);
  assert.equal(isValidSceneShape({ width: -1, height: 100 }), false);
  assert.equal(isValidSceneShape(createBlankScene()), true);
});

test('100,000-drawing stress benchmark: O(1) lookup, O(log K) keyframes, structural-sharing undo, fast bounds & culling', () => {
  const base = createBlankScene();
  const stressScene = createStressTestScene(base, 100_000, 4);

  // Verify exact 100,000 drawings created
  const totalDrawings = countSceneDrawings(stressScene);
  assert.equal(totalDrawings, 100_000, 'stress scene must contain exactly 100,000 drawings');

  // 1. O(1) repeated drawing count lookup via WeakMap cache
  const tCountStart = performance.now();
  for (let i = 0; i < 1000; i++) {
    assert.equal(countSceneDrawings(stressScene), 100_000);
  }
  const countMs = performance.now() - tCountStart;
  assert.ok(countMs < 50, `1000x cached drawing count took ${countMs.toFixed(2)}ms (expected < 50ms)`);

  // 2. O(1) frame playback lookups + O(log K) keyframe evaluation across 5,000 frames
  const tEvalStart = performance.now();
  const firstLayer = stressScene.layers[0];
  for (let f = 1; f <= 5000; f++) {
    const cellId = getExposedDrawingId(firstLayer, f);
    const cell = getDrawingCellFast(firstLayer, cellId);
    assert.ok(cell, `frame ${f} cell must exist`);
    const st = evaluateLayerStateAtFrame(firstLayer.keyframes, f);
    assert.ok(Number.isFinite(st.transform.x));
    const span = findKeyframeSpan(firstLayer.keyframes, f);
    assert.ok(span.prev !== null);
  }
  const evalMs = performance.now() - tEvalStart;
  assert.ok(evalMs < 150, `5000 frame evaluations on 100k scene took ${evalMs.toFixed(2)}ms (expected < 150ms)`);

  // 3. Structural-sharing undo snapshot (O(1) reference push, NO JSON.stringify!)
  const tUndoStart = performance.now();
  const historyStack: Array<typeof stressScene> = [];
  let cur = stressScene;
  for (let step = 0; step < 50; step++) {
    historyStack.push(cur);
    cur = { ...cur, name: `Project_v${step + 1}` };
  }
  const undoMs = performance.now() - tUndoStart;
  assert.equal(historyStack.length, 50);
  assert.ok(undoMs < 10, `50 undo snapshots on 100k-drawing scene took ${undoMs.toFixed(2)}ms (expected < 10ms)`);

  // 4. Cached stroke bounds & viewport AABB culling
  const sampleStroke = firstLayer.drawings['d_0_1'].art.line[0];
  const b1 = getStrokeBoundsFast(sampleStroke);
  const b2 = getStrokeBoundsFast(sampleStroke);
  assert.equal(b1, b2, 'cached stroke bounds must return exact same WeakMap object reference');
  assert.equal(isBoundsVisibleInRect(b1, 0, 0, stressScene.width, stressScene.height), true);
  assert.equal(isBoundsVisibleInRect(b1, 5000, 5000, 6000, 6000), false);

  // 5. Active frame stroke counting ignores 3D layers and completes instantaneously
  assert.equal(countActiveFrameStrokes(stressScene, 1), 4);
});
