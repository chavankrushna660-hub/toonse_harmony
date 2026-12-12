import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMatrix,
  buildVariableWidthOutline,
  cutStrokesByLasso,
  deformPointWithBones,
  eraseStrokeWithCircle,
  evaluateEasing,
  evaluateLayerStateAtFrame,
  evaluateWorldTransform,
  invertMatrix,
  pointInPolygon,
  simplifyStrokePoints,
  smoothStrokePoints,
  solveBoneChain,
  transformToMatrix,
} from './math';
import { createDemoScene } from './demoScene';
import { BoneNode, DEFAULT_TRANSFORM, Keyframe, VectorStroke } from './types';

test('transformToMatrix and invertMatrix round-trip coordinates accurately', () => {
  const m = transformToMatrix({
    ...DEFAULT_TRANSFORM,
    x: 45,
    y: -30,
    scaleX: 1.5,
    scaleY: 0.8,
    rotation: 37,
    pivotX: 100,
    pivotY: 100,
  });
  const inv = invertMatrix(m);
  const original = { x: 240, y: 180 };
  const transformed = applyMatrix(m, original);
  const restored = applyMatrix(inv, transformed);
  assert.ok(Math.abs(restored.x - original.x) < 1e-4);
  assert.ok(Math.abs(restored.y - original.y) < 1e-4);
});

test('evaluateEasing handles step, linear, easeIn, easeOut, and easeInOut', () => {
  assert.equal(evaluateEasing({ type: 'step', x1: 0, y1: 0, x2: 1, y2: 1 }, 0.5), 0);
  assert.equal(evaluateEasing({ type: 'step', x1: 0, y1: 0, x2: 1, y2: 1 }, 1), 1);
  assert.equal(evaluateEasing({ type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 }, 0.5), 0.5);
  const inVal = evaluateEasing({ type: 'easeIn', x1: 0.42, y1: 0, x2: 1, y2: 1 }, 0.5);
  const outVal = evaluateEasing({ type: 'easeOut', x1: 0, y1: 0, x2: 0.58, y2: 1 }, 0.5);
  assert.ok(inVal < 0.5, 'easeIn at t=0.5 should be below 0.5');
  assert.ok(outVal > 0.5, 'easeOut at t=0.5 should be above 0.5');
});

test('keyframe interpolation blends transform and bone angles across frames', () => {
  const keyframes: Keyframe[] = [
    {
      frame: 1,
      transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0 },
      easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 },
      boneAngles: { b1: 0 },
    },
    {
      frame: 11,
      transform: { ...DEFAULT_TRANSFORM, x: 100, y: 50 },
      easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 },
      boneAngles: { b1: 40 },
    },
  ];
  const mid = evaluateLayerStateAtFrame(keyframes, 6);
  assert.ok(Math.abs(mid.transform.x - 50) < 1e-4);
  assert.ok(Math.abs(mid.transform.y - 25) < 1e-4);
  assert.ok(Math.abs((mid.boneAngles.b1 ?? 0) - 20) < 1e-4);
});

test('variable width outline produces closed non-degenerate polygon', () => {
  const pts = [
    { x: 0, y: 0, pressure: 0.2 },
    { x: 50, y: 10, pressure: 1.0 },
    { x: 100, y: 0, pressure: 0.3 },
  ];
  const poly = buildVariableWidthOutline(pts, 16, 0.2);
  assert.ok(poly.length >= 12);
  assert.equal(pointInPolygon({ x: 50, y: 10 }, poly), true);
});

test('stroke smoothing and simplification reduce jitter cleanly', () => {
  const pts = [
    { x: 0, y: 0, pressure: 1 },
    { x: 10, y: 0.2, pressure: 1 },
    { x: 20, y: 0, pressure: 1 },
    { x: 30, y: 15, pressure: 1 },
  ];
  const simplified = simplifyStrokePoints(pts, 1.0);
  assert.equal(simplified.length, 3);
  const smoothed = smoothStrokePoints(simplified, 1, false);
  assert.ok(smoothed.length > simplified.length);
});

test('bone deformer LBS rotates child bone and warps points accurately', () => {
  const bones: BoneNode[] = [
    { id: 'root', name: 'Root', parentId: null, x: 0, y: 0, endX: 100, endY: 0, radius: 120 },
    { id: 'tip', name: 'Tip', parentId: 'root', x: 100, y: 0, endX: 200, endY: 0, radius: 120 },
  ];
  const posed = solveBoneChain(bones, { root: 90, tip: 0 });
  // After 90 deg rotation around (0,0), (100,0) -> (0, 100)
  assert.ok(Math.abs(posed[0].posedEnd.x) < 1e-3);
  assert.ok(Math.abs(posed[0].posedEnd.y - 100) < 1e-3);
  const warped = deformPointWithBones({ x: 50, y: 0 }, posed);
  assert.ok(Math.abs(warped.x) < 1e-2);
  assert.ok(Math.abs(warped.y - 50) < 1e-2);
});

test('vector eraser splits a stroke into two segments cleanly', () => {
  const stroke: VectorStroke = {
    id: 's1',
    kind: 'brush',
    colorId: 'pot-ink',
    size: 4,
    minSizeRatio: 1,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: 0, pressure: 1 })),
  };
  const parts = eraseStrokeWithCircle(stroke, { x: 100, y: 0 }, 22);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].points.length >= 2);
  assert.ok(parts[1].points.length >= 2);
});

test('lasso cutter partitions stroke into inside and outside pieces', () => {
  const stroke: VectorStroke = {
    id: 's2',
    kind: 'pencil',
    colorId: 'pot-ink',
    size: 4,
    minSizeRatio: 1,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: Array.from({ length: 11 }, (_, i) => ({ x: i * 20, y: 50, pressure: 1 })),
  };
  const lasso = [
    { x: 50, y: 0 },
    { x: 150, y: 0 },
    { x: 150, y: 100 },
    { x: 50, y: 100 },
  ];
  const result = cutStrokesByLasso([stroke], lasso);
  assert.equal(result.inside.length, 1);
  assert.equal(result.outside.length, 2);
});

test('demo scene evaluates Peg hierarchy and exposures across all 24 frames', () => {
  const scene = createDemoScene();
  assert.equal(scene.totalFrames, 24);
  const body = scene.layers.find((l) => l.id === 'layer-fox-body')!;
  const worldF1 = evaluateWorldTransform(body, scene.layers, 1);
  const worldF12 = evaluateWorldTransform(body, scene.layers, 12);
  // At frame 12, master Peg lifts the character up (smaller y)
  assert.ok(worldF12.matrix.f < worldF1.matrix.f);
});
