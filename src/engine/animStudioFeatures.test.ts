import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVectorBoolean } from './booleanEngine';
import { sliceStrokesWithLine, sliceStrokeWithLine } from './knifeEngine';
import { SpatialQuadtree } from './spatialIndex';
import { DEFAULT_TRANSFORM, VectorStroke } from './types';
import {
  findClosestView360,
  localToWorld,
  rotatePoint,
  unifyStrokesToSinglePath,
  worldToLocal,
} from './animstudio/math';
import {
  applyMWPToVectorStrokes,
  applyStrictTransformByPoints,
  initialMWPState,
} from './animstudio/meshPuppetWrapEngine';
import {
  applyDirectStrokePullToStrokes,
  buildAnimStudioShapePoints,
  projectPoint3DOrbit,
  unprojectScreenToLayerPlane3D,
} from './animstudio/strokePullEngine';
import {
  interpolateStrokePointsAnimStudio,
  interpolateTransformAnimStudio,
} from './animstudio/interpolation';
import { applyMat4ToPoint3D, transformToMat4 } from './projection3d';

function makeRectStroke(id: string, x: number, y: number, w: number, h: number): VectorStroke {
  return {
    id,
    kind: 'shape',
    colorId: 'pot-ink',
    fillColorId: 'pot-fox-orange',
    closed: true,
    size: 4,
    minSizeRatio: 0.8,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: [
      { x, y, pressure: 1 },
      { x: x + w, y, pressure: 1 },
      { x: x + w, y: y + h, pressure: 1 },
      { x, y: y + h, pressure: 1 },
    ],
  };
}

function makeOpenLineStroke(id: string, x0: number, y0: number, x1: number, y1: number): VectorStroke {
  return {
    id,
    kind: 'brush',
    colorId: 'pot-ink',
    closed: false,
    size: 8,
    minSizeRatio: 0.3,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
    points: [
      { x: x0, y: y0, pressure: 0.8 },
      { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, pressure: 1.0 },
      { x: x1, y: y1, pressure: 0.6 },
    ],
  };
}

test('Knife Engine slices both closed polygons and open strokes cleanly within canvas bounds', () => {
  const rect = makeRectStroke('rect1', 200, 200, 200, 200);
  const pieces = sliceStrokeWithLine(rect, { x: 300, y: 100 }, { x: 300, y: 500 }, {
    keepSide: 'both',
    separateDistance: 16,
    sceneW: 1280,
    sceneH: 720,
  });
  assert.ok(pieces && pieces.length === 2, 'Closed rectangle must split into 2 closed halves');
  for (const piece of pieces) {
    assert.equal(piece.closed, true);
    assert.ok(piece.points.length >= 3);
    for (const p of piece.points) {
      assert.ok(p.x >= 0 && p.x <= 1280 && p.y >= 0 && p.y <= 720, 'Points stay strictly in canvas');
    }
  }

  const leftOnly = sliceStrokeWithLine(rect, { x: 300, y: 100 }, { x: 300, y: 500 }, {
    keepSide: 'left',
    separateDistance: 0,
    sceneW: 1280,
    sceneH: 720,
  });
  assert.ok(leftOnly && leftOnly.length === 1);

  const openLine = makeOpenLineStroke('open1', 400, 100, 400, 400);
  const batch = sliceStrokesWithLine([openLine], null, { x: 200, y: 250 }, { x: 600, y: 250 }, {
    keepSide: 'both',
    separateDistance: 12,
    sceneW: 1280,
    sceneH: 720,
  });
  assert.equal(batch.cutCount, 1);
  assert.equal(batch.nextStrokes.length, 2);
});

test('Vector Boolean Engine accurately computes Union, Subtract, Intersect, and Exclude', () => {
  const sqA = makeRectStroke('a', 100, 100, 100, 100);
  const sqB = makeRectStroke('b', 150, 100, 100, 100);

  const unionRes = computeVectorBoolean(sqA, sqB, 'union', 1280, 720);
  const subRes = computeVectorBoolean(sqA, sqB, 'subtract', 1280, 720);
  const interRes = computeVectorBoolean(sqA, sqB, 'intersect', 1280, 720);
  const xorRes = computeVectorBoolean(sqA, sqB, 'exclude', 1280, 720);

  assert.ok(unionRes && unionRes.strokes.length >= 1, 'Union must produce closed contour');
  assert.ok(subRes && subRes.strokes.length >= 1, 'Subtract must produce closed contour');
  assert.ok(interRes && interRes.strokes.length >= 1, 'Intersect must produce closed contour');
  assert.ok(xorRes && xorRes.strokes.length >= 2, 'XOR of two overlapping squares produces 2 islands');

  assert.ok(unionRes.gridAreaPx > xorRes.gridAreaPx, 'Union area > Exclude area');
  assert.ok(xorRes.gridAreaPx > interRes.gridAreaPx, 'Exclude area > Intersect area');
  assert.ok(
    Math.abs(subRes.gridAreaPx - interRes.gridAreaPx) < 1200,
    'Half-overlap Subtract and Intersect areas should be nearly equal'
  );
  for (const s of unionRes.strokes) {
    assert.equal(s.closed, true);
    for (const p of s.points) {
      assert.ok(p.x >= 0 && p.x <= 1280 && p.y >= 0 && p.y <= 720);
    }
  }
});

test('AnimStudio Math, 360° Lookup, MWP Warp, Stroke Pull, Interpolation & 3D Hand Pan/Depth Navigation work accurately', () => {
  // 1. Math: localToWorld <-> worldToLocal round-trip + 360° wrap-around lookup
  const tf = { x: 40, y: -25, rotation: 34, scaleX: 1.4, scaleY: 0.85 };
  const world = localToWorld({ x: 155, y: 190 }, tf);
  const back = worldToLocal(world, tf);
  assert.ok(Math.abs(back.x - 155) < 1e-6 && Math.abs(back.y - 190) < 1e-6);

  const rot90 = rotatePoint(10, 0, 90);
  assert.ok(Math.abs(rot90.x) < 1e-6 && Math.abs(rot90.y - 10) < 1e-6);

  const closestWrap = findClosestView360(
    [
      { id: 'v0', angle: 0, drawingId: 'front', label: 'Front' },
      { id: 'v90', angle: 90, drawingId: 'right', label: 'Right' },
      { id: 'v180', angle: 180, drawingId: 'back', label: 'Back' },
    ],
    356
  );
  assert.equal(closestWrap?.drawingId, 'front', '356° must wrap around cleanly to 0° Front view');

  const unified = unifyStrokesToSinglePath([
    [{ x: 10, y: 10 }, { x: 40, y: 10 }],
    [{ x: 42, y: 12 }, { x: 80, y: 12 }],
  ]);
  assert.equal(unified.length, 4);

  // 2. Exact AnimStudio Mesh Warp Puppet Wrap (MWP)
  const rect = makeRectStroke('mwp_rect', 300, 200, 120, 120);
  const ctrlPts = [{ id: 'cp1', x: 360, y: 260, radius: 240 }];
  const samePts = applyStrictTransformByPoints(rect.points, ctrlPts, 'scale', 0, 'all');
  assert.ok(Math.abs(samePts[0].x - rect.points[0].x) < 1e-6, 'Zero sliders must keep points exact');

  const warped = applyMWPToVectorStrokes([rect], ctrlPts, 'scale', 60, 'all', 1280, 720);
  assert.ok(
    warped[0].points[0].x < rect.points[0].x && warped[0].points[2].x > rect.points[2].x,
    'Positive MWP scale slider must expand points radially around control point'
  );
  assert.equal(initialMWPState.hudTransformProperty, 'scale');

  // 3. Exact AnimStudio Multi-Shape & Direct Stroke Pull
  const starBuilt = buildAnimStudioShapePoints('star', 100, 100, 260, 260);
  assert.equal(starBuilt.points.length, 11, '5-point closed star must have 11 vertices (10 + closing)');
  const pulled = applyDirectStrokePullToStrokes([rect], { x: 300, y: 200 }, { x: 25, y: -15 }, 100, 0.8, 'push');
  assert.ok(pulled[0].points[0].x > rect.points[0].x, 'Direct stroke pull push must move nearby vertex');

  // 4. Exact 3D Orbit Projection <-> Inverse Ray-Plane Unprojection with Hand Pan X/Y + Deep Zoom panZ
  const layerMat4 = transformToMat4(
    {
      ...DEFAULT_TRANSFORM,
      x: 45,
      y: -30,
      z: -80,
      rotation: 18,
      rotateX: -24,
      rotateY: 32,
      scaleX: 1.15,
      scaleY: 0.9,
      pivotX: 640,
      pivotY: 360,
    },
    1280,
    720
  );
  const orbitPannedAndZoomed = {
    yawDeg: -26,
    pitchDeg: 17,
    zoom: 2.35,
    panX: 145,
    panY: -82,
    panZ: -260,
    viewportW: 1024,
    viewportH: 640,
    sceneW: 1280,
    sceneH: 720,
  };
  const sampleLocal = { x: 512.5, y: 288.25 };
  const worldPt = applyMat4ToPoint3D(layerMat4, { x: sampleLocal.x, y: sampleLocal.y, z: 0 });
  const screenPt = projectPoint3DOrbit(worldPt, orbitPannedAndZoomed);
  const unproj = unprojectScreenToLayerPlane3D(
    screenPt.x,
    screenPt.y,
    layerMat4,
    orbitPannedAndZoomed
  );
  assert.ok(unproj, 'Unproject on panned & zoomed tilted 3D plane must succeed');
  assert.ok(
    Math.hypot(unproj.x - sampleLocal.x, unproj.y - sampleLocal.y) < 1e-3,
    `Exact ray-plane unprojection error with panX/panY/panZ must be < 0.001px, got ${Math.hypot(unproj.x - sampleLocal.x, unproj.y - sampleLocal.y)}`
  );

  // Verify moving hand right (+panX) moves projected screenX right by exact delta, and zooming deep inside (+panZ) increases scale
  const baseCam = { ...orbitPannedAndZoomed, panX: 0, panY: 0, panZ: 0 };
  const pBase = projectPoint3DOrbit(worldPt, baseCam);
  const pRight = projectPoint3DOrbit(worldPt, { ...baseCam, panX: 120 });
  const pInside = projectPoint3DOrbit(worldPt, { ...baseCam, panZ: 300 });
  assert.ok(Math.abs(pRight.x - pBase.x - 120) < 1e-6, 'Hand pan right must shift projected X by +120px');
  assert.ok(pInside.scale > pBase.scale, 'Dollying deep inside (+panZ) must enlarge perspective scale');

  // 5. Exact AnimStudio Interpolation
  const midTf = interpolateTransformAnimStudio(
    { ...DEFAULT_TRANSFORM, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
    { ...DEFAULT_TRANSFORM, x: 100, y: 200, rotation: 90, scaleX: 2, scaleY: 2 },
    0.5
  );
  assert.equal(midTf.x, 50);
  assert.equal(midTf.y, 100);
  const midPts = interpolateStrokePointsAnimStudio(
    [{ x: 0, y: 0, pressure: 1 }, { x: 100, y: 0, pressure: 1 }],
    [{ x: 0, y: 100, pressure: 0.5 }, { x: 100, y: 100, pressure: 0.5 }],
    0.5
  );
  assert.equal(midPts[0].y, 50);
});

test('SpatialQuadtree culls 10,000 objects in milliseconds', () => {
  const qt = new SpatialQuadtree<string>({ minX: 0, minY: 0, maxX: 10000, maxY: 10000 });
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) {
    const x = (i * 97) % 9900;
    const y = (i * 53) % 9900;
    qt.insert({ id: `s_${i}`, bounds: { minX: x, minY: y, maxX: x + 20, maxY: y + 20 } });
  }
  const hits = qt.query({ minX: 100, minY: 100, maxX: 300, maxY: 300 });
  const dt = performance.now() - t0;
  assert.ok(hits.length > 0 && hits.length < 1000, `Quadtree should cull most objects, got ${hits.length}`);
  assert.ok(dt < 500, `10k quadtree build+query should finish fast, took ${dt.toFixed(1)}ms`);
});
