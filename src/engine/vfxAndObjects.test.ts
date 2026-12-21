import assert from 'node:assert/strict';
import test from 'node:test';
import { createBlankScene } from './demoScene';
import { applyAllDeformersToStrokePoints, interpolateDeformerKeyframes } from './deformers';
import { evaluateWorldTransform, getStrokesBounds, solveBoneChain } from './math';
import { DEFAULT_EASING, DEFAULT_TRANSFORM, StudioLayer, VectorStroke } from './types';
import { hexToHsv, hsvToHex, normalizeHex, shadeHexColor } from './colorUtils';
import {
  buildClosedGapFillStrokes,
  extractSelectedDrawingFor3DSpace,
  mergeLassoSelectedIntoSingleObject,
  returnLayerToFlat2D,
} from './vfxAndObjects';

function makeRectStroke(id: string, x0: number, y0: number, x1: number, y1: number): VectorStroke {
  return {
    id,
    kind: 'brush',
    colorId: 'pot-ink',
    points: [
      { x: x0, y: y0, pressure: 1 },
      { x: x1, y: y0, pressure: 1 },
      { x: x1, y: y1, pressure: 1 },
      { x: x0, y: y1, pressure: 1 },
    ],
    closed: true,
    size: 8,
    minSizeRatio: 0.5,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
}

test('extractSelectedDrawingFor3DSpace strictly isolates ONLY the selected strokes into 3D Space', () => {
  const scene = createBlankScene();
  const baseLayer = scene.layers.find((l) => l.type === 'drawing')!;
  const s1 = makeRectStroke('s-keep-2d', 100, 100, 200, 200);
  const s2 = makeRectStroke('s-send-3d', 400, 200, 520, 320);
  baseLayer.drawings['1'].art.line = [s1, s2];

  const res = extractSelectedDrawingFor3DSpace(scene, baseLayer.id, 1, ['s-send-3d']);
  assert.ok(res, 'should return extraction result');
  assert.equal(res.extracted, true, 'should extract partial selection into dedicated 3D layer');

  const layer3D = res.scene.layers.find((l) => l.id === res.targetLayerId)!;
  const origLayer = res.scene.layers.find((l) => l.id === baseLayer.id)!;

  assert.equal(layer3D.in3DSpace, true, 'extracted layer must have in3DSpace=true');
  assert.equal(origLayer.in3DSpace, undefined, 'unselected original layer must NOT be in 3D Space');
  assert.deepEqual(
    layer3D.drawings['1'].art.line.map((s) => s.id),
    ['s-send-3d'],
    'ONLY selected stroke must move into 3D layer'
  );
  assert.deepEqual(
    origLayer.drawings['1'].art.line.map((s) => s.id),
    ['s-keep-2d'],
    'unselected stroke must remain untouched on original 2D layer'
  );
});

test('mergeLassoSelectedIntoSingleObject merges multiple drawings across layers into ONE unified object with ONE bounding box', () => {
  const scene = createBlankScene();
  const layerA = scene.layers.find((l) => l.type === 'drawing')!;
  layerA.drawings['1'].art.line = [
    makeRectStroke('head', 300, 150, 380, 230),
    makeRectStroke('far-bg-prop', 900, 500, 980, 580),
  ];

  const layerB: StudioLayer = {
    ...JSON.parse(JSON.stringify(layerA)),
    id: 'layer-body-2',
    name: 'Body_Part',
    drawings: {
      '1': {
        id: '1',
        name: 'Body_Part',
        art: {
          overlay: [],
          line: [makeRectStroke('torso', 310, 240, 370, 360)],
          colour: [],
          underlay: [],
        },
      },
    },
    keyframes: [
      {
        frame: 1,
        transform: { ...DEFAULT_TRANSFORM, x: 10, y: 0 },
        easing: { ...DEFAULT_EASING },
      },
    ],
  };
  scene.layers = [layerB, ...scene.layers];

  // Lasso polygon covering head + torso, excluding far-bg-prop
  const lassoPoly = [
    { x: 260, y: 120 },
    { x: 430, y: 120 },
    { x: 430, y: 400 },
    { x: 260, y: 400 },
  ];

  const merged = mergeLassoSelectedIntoSingleObject(scene, layerB.id, 1, lassoPoly, []);
  assert.ok(merged, 'merge should succeed');
  assert.equal(merged.mergedCount, 2, 'should merge both head and torso strokes');
  assert.equal(merged.unifiedLayer.isUnifiedObject, true, 'unified object flag must be set');
  assert.equal(merged.unifiedLayer.isSmartObject, true, 'smart object flag must be set');

  const mergedStrokes = merged.unifiedLayer.drawings['1'].art.line;
  assert.equal(mergedStrokes.length, 2);

  // Verify torso's +10 x offset from layerB was baked accurately into stage space
  const torsoBaked = mergedStrokes.find((s) => s.id === 'torso')!;
  assert.equal(Math.round(torsoBaked.points[0].x), 320);

  // Verify ONE single bounding box wraps both merged drawings (accounting for half stroke size = 4px)
  const singleBox = getStrokesBounds(mergedStrokes)!;
  assert.equal(Math.round(singleBox.minX), 296);
  assert.equal(Math.round(singleBox.minY), 146);
  assert.equal(Math.round(singleBox.maxY), 364);

  // Verify far-bg-prop remained untouched on layerA
  const updatedA = merged.scene.layers.find((l) => l.id === layerA.id)!;
  assert.deepEqual(
    updatedA.drawings['1'].art.line.map((s) => s.id),
    ['far-bg-prop']
  );

  // Verify Bone Rigging + Curve Deformer + 3D Keyframe Interpolation work on the Unified Single Object
  merged.unifiedLayer.bones = [
    { id: 'b1', name: 'Spine', parentId: null, x: 340, y: 360, endX: 340, endY: 160, radius: 180 },
  ];
  const posedBones = solveBoneChain(merged.unifiedLayer.bones, { b1: 25 });
  assert.equal(posedBones.length, 1);

  merged.unifiedLayer.curveDeformer = {
    id: 'crv1',
    restP0: { x: 340, y: 360 },
    restC0: { x: 340, y: 290 },
    restC1: { x: 340, y: 220 },
    restP1: { x: 340, y: 150 },
    radius: 220,
  };
  merged.unifiedLayer.keyframes.push({
    frame: 12,
    transform: { ...DEFAULT_TRANSFORM, x: 80, y: -30, z: -120, rotateY: 35, scaleZ: 1.5 },
    easing: { ...DEFAULT_EASING },
    boneAngles: { b1: 25 },
    curvePose: {
      p0: { x: 340, y: 360 },
      c0: { x: 390, y: 290 },
      c1: { x: 390, y: 220 },
      p1: { x: 375, y: 150 },
    },
  });

  const midWorld = evaluateWorldTransform(merged.unifiedLayer, merged.scene.layers, 6);
  assert.ok(midWorld.localTransform.x > 10 && midWorld.localTransform.x < 75);
  assert.ok(midWorld.localTransform.z < -20);
  assert.ok((midWorld.localTransform.scaleZ ?? 1) > 1.1);

  const deformState = interpolateDeformerKeyframes(merged.unifiedLayer, 12, midWorld.boneAngles);
  assert.ok(deformState.posedBones.length === 1);
  const deformedPts = applyAllDeformersToStrokePoints(torsoBaked.points, deformState);
  assert.notEqual(
    Math.round(deformedPts[0].x),
    Math.round(torsoBaked.points[0].x),
    'bone & curve deformers must deform unified object strokes at once'
  );
});

test('extractSelectedDrawingFor3DSpace preserves exact stroke & fill colors flat without any VFX', () => {
  const scene = createBlankScene();
  const baseLayer = scene.layers.find((l) => l.type === 'drawing')!;
  const coloredFill: VectorStroke = {
    ...makeRectStroke('fill-1', 200, 200, 320, 320),
    kind: 'fill',
    customColor: '#22C55E',
  };
  const outline: VectorStroke = {
    ...makeRectStroke('line-1', 200, 200, 320, 320),
    customColor: '#1E293B',
  };
  baseLayer.drawings['1'].art.colour = [coloredFill];
  baseLayer.drawings['1'].art.line = [outline];

  const res = extractSelectedDrawingFor3DSpace(scene, baseLayer.id, 1, []);
  assert.ok(res);
  const layer3D = res.scene.layers.find((l) => l.id === res.targetLayerId)!;
  assert.equal(layer3D.in3DSpace, true);
  assert.equal(layer3D.drawings['1'].art.colour[0].customColor, '#22C55E');
  assert.equal(layer3D.drawings['1'].art.line[0].customColor, '#1E293B');
  assert.equal('vfx3D' in layer3D && (layer3D as Record<string, unknown>).vfx3D !== undefined, false);
});

test('colorUtils converts Hex <-> HSV accurately and shades colors cleanly', () => {
  const original = '#3B82F6';
  const hsv = hexToHsv(original);
  const roundTripped = hsvToHex(hsv.h, hsv.s, hsv.v);
  assert.ok(/^#[0-9A-F]{6}$/.test(roundTripped));
  const origRgb = [
    parseInt(original.slice(1, 3), 16),
    parseInt(original.slice(3, 5), 16),
    parseInt(original.slice(5, 7), 16),
  ];
  const rtRgb = [
    parseInt(roundTripped.slice(1, 3), 16),
    parseInt(roundTripped.slice(3, 5), 16),
    parseInt(roundTripped.slice(5, 7), 16),
  ];
  assert.ok(Math.abs(origRgb[0] - rtRgb[0]) <= 3 && Math.abs(origRgb[1] - rtRgb[1]) <= 3 && Math.abs(origRgb[2] - rtRgb[2]) <= 3);
  assert.equal(normalizeHex('f0a'), '#FF00AA');
  assert.equal(normalizeHex('invalid', '#123456'), '#123456');

  const darker = shadeHexColor('#808080', 0.5);
  const lighter = shadeHexColor('#808080', 1.5);
  assert.equal(darker, '#404040');
  assert.equal(lighter, '#C0C0C0');
});

test('extractSelectedDrawingFor3DSpace refuses locked layers and returnLayerToFlat2D restores flat 2D state', () => {
  const scene = createBlankScene();
  const baseLayer = scene.layers.find((l) => l.type === 'drawing')!;
  baseLayer.drawings['1'].art.line = [makeRectStroke('s1', 100, 100, 260, 260)];
  baseLayer.locked = true;

  const blocked = extractSelectedDrawingFor3DSpace(scene, baseLayer.id, 1, ['s1']);
  assert.equal(blocked, null, 'locked layer must not be extracted or modified');

  baseLayer.locked = false;
  const extracted = extractSelectedDrawingFor3DSpace(scene, baseLayer.id, 1, ['s1'])!;
  assert.ok(extracted);
  const l3d = extracted.scene.layers.find((l) => l.id === extracted.targetLayerId)!;
  assert.equal(l3d.in3DSpace, true);
  assert.equal(l3d.enable3D, true);

  // Tilt layer in 3D and then return it to flat 2D
  l3d.keyframes[0].transform.rotateY = 38;
  l3d.keyframes[0].transform.rotateX = -15;
  l3d.keyframes[0].transform.z = -90;

  const flatScene = returnLayerToFlat2D(extracted.scene, l3d.id);
  const flatLayer = flatScene.layers.find((l) => l.id === l3d.id)!;
  assert.equal(flatLayer.in3DSpace, false);
  assert.equal(flatLayer.enable3D, false);
  assert.equal(flatLayer.keyframes[0].transform.rotateX, 0);
  assert.equal(flatLayer.keyframes[0].transform.rotateY, 0);
  assert.equal(flatLayer.keyframes[0].transform.z, 0);
});

test('buildClosedGapFillStrokes fills both closed and near-closed vector loops cleanly', () => {
  const closedRect = makeRectStroke('closed-1', 120, 120, 280, 280);
  const nearClosedLoop: VectorStroke = {
    id: 'gapped-loop',
    kind: 'brush',
    colorId: 'pot-ink',
    points: [
      { x: 400, y: 120, pressure: 1 },
      { x: 540, y: 120, pressure: 1 },
      { x: 540, y: 260, pressure: 1 },
      { x: 400, y: 260, pressure: 1 },
      { x: 404, y: 138, pressure: 1 }, // small 18px gap at closure
    ],
    closed: false,
    size: 6,
    minSizeRatio: 0.5,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };

  const fills = buildClosedGapFillStrokes([closedRect, nearClosedLoop], '#EF4444', 'pot-ink');
  assert.equal(fills.length, 2, 'should build solid closed-gap fill strokes for both loops');
  assert.equal(fills[0].kind, 'fill');
  assert.equal(fills[0].customColor, '#EF4444');
  assert.equal(fills[1].closed, true);
});

