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
import {
  buildCurveFrameTable,
  computeBreakdownKeyframe,
  createEnvelopeFromBounds,
  createMeshWarpGrid,
  deformPointWithBoneSuite,
  deformPointWithCurve,
  deformPointWithEnvelope,
  deformPointWithMeshGrid,
  deformPointWithPuppetMLS,
  morphVectorStrokes,
} from './deformers';
import { createDemoScene } from './demoScene';
import { buildSceneFrameSvg, buildZipArchive, encodeAnimatedGif } from './exporters';
import { applyLiquifyToStrokes } from './liquify';
import { projectWorldPoint3D, transformToMat4, applyMat4ToPoint3D } from './projection3d';
import { BoneNode, DEFAULT_TRANSFORM, Keyframe, PuppetPin, VectorStroke } from './types';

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
      transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0, z: 0 },
      easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 },
      boneAngles: { b1: 0 },
    },
    {
      frame: 11,
      transform: { ...DEFAULT_TRANSFORM, x: 100, y: 50, z: 200 },
      easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 },
      boneAngles: { b1: 40 },
    },
  ];
  const mid = evaluateLayerStateAtFrame(keyframes, 6);
  assert.ok(Math.abs(mid.transform.x - 50) < 1e-4);
  assert.ok(Math.abs(mid.transform.y - 25) < 1e-4);
  assert.ok(Math.abs(mid.transform.z - 100) < 1e-4);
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

test('bone deformer LBS, Game Bone, and Harmony 25 Shape-Aware deformers work accurately', () => {
  const bones: BoneNode[] = [
    { id: 'root', name: 'Root', parentId: null, x: 0, y: 0, endX: 100, endY: 0, radius: 120 },
    { id: 'tip', name: 'Tip', parentId: 'root', x: 100, y: 0, endX: 200, endY: 0, radius: 120 },
  ];
  const posed = solveBoneChain(bones, { root: 90, tip: 0 });
  assert.ok(Math.abs(posed[0].posedEnd.x) < 1e-3);
  assert.ok(Math.abs(posed[0].posedEnd.y - 100) < 1e-3);

  const lbs = deformPointWithBones({ x: 50, y: 0 }, posed);
  assert.ok(Math.abs(lbs.x) < 1e-2);
  assert.ok(Math.abs(lbs.y - 50) < 1e-2);

  // Game bone rigid 1-bone binding
  const rigid = deformPointWithBoneSuite({ x: 50, y: 10 }, posed, { root: 90, tip: 0 }, 'gameBone');
  assert.ok(Math.abs(rigid.x - -10) < 1e-2);
  assert.ok(Math.abs(rigid.y - 50) < 1e-2);

  // Shape-Aware anti-pinch bulge adds radial volume preservation near bent joint
  const baseNearJoint = deformPointWithBoneSuite({ x: 20, y: 15 }, posed, { root: 90, tip: 0 }, 'bone');
  const shapeAware = deformPointWithBoneSuite({ x: 20, y: 15 }, posed, { root: 90, tip: 0 }, 'shapeAware');
  const baseRadius = Math.hypot(baseNearJoint.x, baseNearJoint.y);
  const awareRadius = Math.hypot(shapeAware.x, shapeAware.y);
  assert.ok(awareRadius > baseRadius, 'Shape-Aware should preserve joint volume via radial bulge');
});

test('Curve, Envelope, Mesh Warp, and Puppet Warp MLS deformers warp coordinates accurately', () => {
  // Curve Deformer
  const restCurve = buildCurveFrameTable({ x: 0, y: 0 }, { x: 33, y: 0 }, { x: 66, y: 0 }, { x: 100, y: 0 }, 24);
  const bentCurve = buildCurveFrameTable({ x: 0, y: 0 }, { x: 33, y: 40 }, { x: 66, y: 40 }, { x: 100, y: 0 }, 24);
  const curvedPt = deformPointWithCurve({ x: 50, y: 0 }, restCurve, bentCurve, 120);
  assert.ok(curvedPt.y > 20, 'Curve deformer should lift midpoint along bent Bezier');

  // Envelope Deformer
  const env = createEnvelopeFromBounds({ minX: 0, minY: 0, maxX: 100, maxY: 100 });
  const shiftedCage = env.restPoints.map((p) => ({ x: p.x + 25, y: p.y - 10 }));
  const envPt = deformPointWithEnvelope({ x: 50, y: 50 }, env.restPoints, shiftedCage, env.falloff);
  assert.ok(Math.abs(envPt.x - 75) < 1e-2);
  assert.ok(Math.abs(envPt.y - 40) < 1e-2);

  // Mesh Warp Grid
  const mesh = createMeshWarpGrid({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, 2, 2);
  const shiftedMesh = mesh.restVertices.map((v) => ({ x: v.x + 15, y: v.y + 30 }));
  const meshPt = deformPointWithMeshGrid({ x: 50, y: 50 }, mesh, shiftedMesh);
  assert.ok(Math.abs(meshPt.x - 65) < 1e-2);
  assert.ok(Math.abs(meshPt.y - 80) < 1e-2);

  // Puppet Warp MLS (2-pin uniform translation preserves rigid translation)
  const pins: PuppetPin[] = [
    { id: 'p1', name: 'Pin1', restX: 0, restY: 0, radius: 150, stiffness: 1.25 },
    { id: 'p2', name: 'Pin2', restX: 100, restY: 0, radius: 150, stiffness: 1.25 },
  ];
  const puppetPt = deformPointWithPuppetMLS(
    { x: 50, y: 20 },
    pins,
    { p1: { dx: 10, dy: 20 }, p2: { dx: 10, dy: 20 } }
  );
  assert.ok(Math.abs(puppetPt.x - 60) < 1e-2);
  assert.ok(Math.abs(puppetPt.y - 40) < 1e-2);
});

test('3D Multiplane perspective projection scales foreground larger than background and foreshortens Yaw', () => {
  const nearM = transformToMat4({ ...DEFAULT_TRANSFORM, z: -200 }, 1280, 720);
  const farM = transformToMat4({ ...DEFAULT_TRANSFORM, z: 300 }, 1280, 720);
  const pNear = projectWorldPoint3D(applyMat4ToPoint3D(nearM, { x: 740, y: 360, z: 0 }), DEFAULT_TRANSFORM, 1280, 720, 900);
  const pFar = projectWorldPoint3D(applyMat4ToPoint3D(farM, { x: 740, y: 360, z: 0 }), DEFAULT_TRANSFORM, 1280, 720, 900);
  assert.ok(pNear.x > pFar.x, 'Closer Z layer should project farther from center (larger scale)');

  const yawM = transformToMat4({ ...DEFAULT_TRANSFORM, rotateY: 60 }, 1280, 720);
  const yawPt = projectWorldPoint3D(applyMat4ToPoint3D(yawM, { x: 740, y: 360, z: 0 }), DEFAULT_TRANSFORM, 1280, 720, 900);
  assert.ok(Math.abs(yawPt.x - 640) < 100, '60-degree Yaw rotation should foreshorten X offset');
});

test('Photoshop Liquify Brush subdivides edges and pushes/bloats vector points', () => {
  const stroke: VectorStroke = {
    id: 'liq1',
    kind: 'brush',
    colorId: 'pot-ink',
    size: 6,
    minSizeRatio: 0.5,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: [
      { x: 0, y: 0, pressure: 1 },
      { x: 100, y: 0, pressure: 1 },
    ],
  };
  const pushed = applyLiquifyToStrokes([stroke], { x: 50, y: 0 }, { x: 0, y: 30 }, 60, 1.0, 'push');
  assert.ok(pushed[0].points.length > 2, 'Liquify should adaptively subdivide sparse edges');
  const maxY = Math.max(...pushed[0].points.map((p) => p.y));
  assert.ok(maxY > 15, 'Push mode should displace center vertices along drag vector');
});

test('Harmony 25 Breakdown Pose Assistant and Adobe Animate Shape Morph Tweening work accurately', () => {
  const kfs: Keyframe[] = [
    { frame: 1, transform: { ...DEFAULT_TRANSFORM, x: 0 }, easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 }, boneAngles: { b: 0 } },
    { frame: 11, transform: { ...DEFAULT_TRANSFORM, x: 100 }, easing: { type: 'linear', x1: 0, y1: 0, x2: 1, y2: 1 }, boneAngles: { b: 50 } },
  ];
  const overshoot = computeBreakdownKeyframe(kfs, 6, 1.2);
  assert.ok(Math.abs(overshoot.transform.x - 120) < 1e-2);
  assert.ok(Math.abs((overshoot.boneAngles?.b ?? 0) - 60) < 1e-2);

  const sA: VectorStroke = {
    id: 'a',
    kind: 'brush',
    colorId: 'pot-ink',
    size: 4,
    minSizeRatio: 1,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: [{ x: 0, y: 0, pressure: 1 }, { x: 100, y: 0, pressure: 1 }],
  };
  const sB: VectorStroke = {
    ...sA,
    id: 'b',
    size: 12,
    points: [{ x: 0, y: 100, pressure: 1 }, { x: 100, y: 100, pressure: 1 }],
  };
  const morphed = morphVectorStrokes([sA], [sB], 0.5);
  assert.equal(morphed.length, 1);
  assert.ok(Math.abs(morphed[0].size - 8) < 1e-2);
  assert.ok(Math.abs(morphed[0].points[0].y - 50) < 1e-2);
});

test('real GIF89a, PKZIP archive, and SVG vector exporters produce valid binary/markup output', () => {
  // GIF89a binary check
  const frame1 = new Uint8ClampedArray(8 * 8 * 4).fill(255);
  const frame2 = new Uint8ClampedArray(8 * 8 * 4).fill(120);
  const gif = encodeAnimatedGif([frame1, frame2], 8, 8, 12);
  const header = new TextDecoder().decode(gif.slice(0, 6));
  assert.equal(header, 'GIF89a');
  assert.equal(gif[gif.length - 1], 0x3b, 'GIF must end with 0x3B trailer byte');

  // PKZIP archive check
  const zip = buildZipArchive([
    { name: 'hello.txt', data: new TextEncoder().encode('ToonSe Studio') },
  ]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, 'ZIP must start with local file header signature');
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50, 'ZIP must end with EOCD signature');

  // SVG vector frame export check
  const scene = createDemoScene();
  const svg = buildSceneFrameSvg(scene, 1);
  assert.ok(svg.includes('<svg ') && svg.includes('<path '), 'SVG export must contain vector paths');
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

test('demo scene evaluates Peg hierarchy and 3D multiplane layers across all 24 frames', () => {
  const scene = createDemoScene();
  assert.equal(scene.totalFrames, 24);
  const body = scene.layers.find((l) => l.id === 'layer-fox-body')!;
  const fg = scene.layers.find((l) => l.id === 'layer-fg-foliage')!;
  const bg = scene.layers.find((l) => l.id === 'layer-bg')!;
  assert.ok((fg.keyframes[0].transform.z ?? 0) < 0, 'FG foliage should sit in front of Z=0');
  assert.ok((bg.keyframes[0].transform.z ?? 0) > 0, 'Backdrop should sit behind Z=0');
  const worldF1 = evaluateWorldTransform(body, scene.layers, 1);
  const worldF12 = evaluateWorldTransform(body, scene.layers, 12);
  assert.ok(worldF12.matrix.f < worldF1.matrix.f);
});
