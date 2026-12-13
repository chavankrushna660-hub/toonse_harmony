import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeSecondaryMotionKeyframes, solveBoneChainIK } from './ikSolver';
import {
  applyCloneStampDab,
  applyContentAwareMove,
  applyHomographyToPoint,
  applyLiquifyToImageData,
  applyMixerBrushStroke,
  applySmudgeStroke,
  buildSelectionMaskFromPolygon,
  computeHomography3x3,
  extractCutoutFromRaster,
  floodFillMagicWand,
  inpaintMaskedRegion,
  refineSelectionMask,
  selectRasterObjectAtPoint,
} from './rasterEngine';
import {
  applyDirectCurvePull,
  applyLayerCompToScene,
  buildClippingMaskEyeballRigLayers,
  buildPrestonBlairMouthCells,
  convertStrokesToSmartObjectLayer,
  createLayerCompSnapshot,
  cropSceneAndLayers,
  mapAudioPeaksToPhonemes,
  mapTextToPhonemeTimeline,
  selectConnectedVectorObject,
} from './proToolsEngine';
import { createDemoScene } from './demoScene';
import { BoneNode, DEFAULT_EASING, DEFAULT_TRANSFORM, VectorStroke } from './types';

test('FABRIK 2D IK solver reaches reachable target accurately', () => {
  const bones: BoneNode[] = [
    { id: 'b1', name: 'UpperArm', parentId: null, x: 100, y: 100, endX: 200, endY: 100, radius: 60 },
    { id: 'b2', name: 'ForeArm', parentId: 'b1', x: 200, y: 100, endX: 300, endY: 100, radius: 60 },
  ];
  const target = { x: 200, y: 200 };
  const solved = solveBoneChainIK(bones, 'b2', target);
  const err = Math.hypot(solved.endEffector.x - target.x, solved.endEffector.y - target.y);
  assert.ok(err < 2.0, `Expected IK end effector within 2px, got ${err}`);
  assert.ok(typeof solved.boneAngles.b1 === 'number' && typeof solved.boneAngles.b2 === 'number');
});

test('Secondary spring physics baker generates smooth overlap keyframes', () => {
  const bones: BoneNode[] = [
    { id: 'tail1', name: 'Tail', parentId: null, x: 0, y: 0, endX: 50, endY: 0, radius: 40 },
  ];
  const kfs = [
    { frame: 1, transform: { ...DEFAULT_TRANSFORM, y: 0 }, easing: { ...DEFAULT_EASING } },
    { frame: 6, transform: { ...DEFAULT_TRANSFORM, y: -80 }, easing: { ...DEFAULT_EASING } },
    { frame: 12, transform: { ...DEFAULT_TRANSFORM, y: 0 }, easing: { ...DEFAULT_EASING } },
  ];
  const baked = bakeSecondaryMotionKeyframes(kfs, bones, 12);
  assert.ok(baked.length >= 6);
  const hasNonZeroSpring = baked.some((k) => Math.abs(k.boneAngles?.tail1 ?? 0) > 1);
  assert.ok(hasNonZeroSpring, 'Expected non-zero follow-through bone angles');
});

test('Magic Wand supports both Contiguous BFS and Global Color Range matching', () => {
  // 6x2 image: two red islands separated by blue pixels
  const w = 6;
  const h = 2;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isRed = x < 2 || x >= 4;
      rgba[i] = isRed ? 240 : 20;
      rgba[i + 1] = 20;
      rgba[i + 2] = isRed ? 20 : 240;
      rgba[i + 3] = 255;
    }
  }

  const contiguous = floodFillMagicWand(rgba, w, h, 0, 0, 5, true);
  assert.equal(contiguous.data[0], 255);
  assert.equal(contiguous.data[4], 0, 'Contiguous wand must not jump over blue pixels');

  const globalRange = floodFillMagicWand(rgba, w, h, 0, 0, 5, false);
  assert.equal(globalRange.data[0], 255);
  assert.equal(globalRange.data[4], 255, 'Color Range (non-contiguous) must select matching pixels globally');
  assert.equal(globalRange.data[2], 0, 'Blue separator must stay unselected');
});

test('Object Selection isolates connected opaque subject island on PNG', () => {
  const w = 8;
  const h = 4;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Paint two separate islands: (1,1)-(2,2) and (6,1)-(7,2)
  for (const [x, y] of [
    [1, 1], [2, 1], [1, 2], [2, 2],
    [6, 1], [7, 1], [6, 2], [7, 2],
  ]) {
    const i = (y * w + x) * 4;
    rgba[i] = 255;
    rgba[i + 3] = 255;
  }
  const sel = selectRasterObjectAtPoint(rgba, w, h, 1, 1);
  assert.equal(sel.data[1 * w + 2], 255);
  assert.equal(sel.data[1 * w + 6], 0);
});

test('Remove / Spot Healing Inpainting reconstructs masked region from surrounding pixels', () => {
  const w = 10;
  const h = 10;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const mask = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isBlemish = x >= 4 && x <= 5 && y >= 4 && y <= 5;
      // Green background with black blemish in center
      rgba[i] = isBlemish ? 0 : 40;
      rgba[i + 1] = isBlemish ? 0 : 200;
      rgba[i + 2] = isBlemish ? 0 : 60;
      rgba[i + 3] = 255;
      if (isBlemish) mask[y * w + x] = 255;
    }
  }
  const healed = inpaintMaskedRegion(rgba, mask, w, h, 20);
  const centerIdx = (4 * w + 4) * 4;
  assert.ok(healed[centerIdx + 1] > 170, `Expected green background reconstructed, got G=${healed[centerIdx + 1]}`);
});

test('Content-Aware Move shifts object and inpaints hole behind it', () => {
  const w = 12;
  const h = 8;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const mask = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const isObj = x >= 2 && x <= 3 && y >= 3 && y <= 4;
      rgba[i] = isObj ? 250 : 30;
      rgba[i + 1] = isObj ? 20 : 180;
      rgba[i + 2] = 30;
      rgba[i + 3] = 255;
      if (isObj) mask[y * w + x] = 255;
    }
  }
  const moved = applyContentAwareMove(rgba, mask, w, h, 5, 0);
  // Original spot (2,3) should now be green background, destination (7,3) should be red object
  assert.ok(moved[(3 * w + 2) * 4 + 1] > 140, 'Hole left behind should be filled with background');
  assert.ok(moved[(3 * w + 7) * 4] > 200, 'Moved object should appear at new destination');
});

test('Liquify Freeze Mask locks frozen pixels while warping unfrozen pixels', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const freeze = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = x * 16;
      rgba[i + 1] = y * 16;
      rgba[i + 3] = 255;
      if (x < 8) freeze[y * w + x] = 255; // Left half frozen!
    }
  }
  const warped = applyLiquifyToImageData(rgba, w, h, { x: 8, y: 8 }, { x: 11, y: 8 }, 'push', 7, 0.9, freeze);
  // Frozen pixel (4, 8) must remain untouched
  assert.equal(warped[(8 * w + 4) * 4], rgba[(8 * w + 4) * 4]);
  // Unfrozen pixel (10, 8) must shift
  assert.notEqual(warped[(8 * w + 10) * 4], rgba[(8 * w + 10) * 4]);
});

test('3x3 Projective Homography maps all 4 corners accurately for Perspective Warp', () => {
  const src = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 100 },
    { x: 0, y: 100 },
  ];
  const dst = [
    { x: 30, y: 10 },
    { x: 170, y: 20 },
    { x: 220, y: 130 },
    { x: -10, y: 110 },
  ];
  const H = computeHomography3x3(src, dst);
  for (let i = 0; i < 4; i++) {
    const mapped = applyHomographyToPoint(H, src[i]);
    assert.ok(Math.hypot(mapped.x - dst[i].x, mapped.y - dst[i].y) < 1e-3);
  }
});

test('Smudge, Clone Stamp, Mixer Brush, Select&Mask, and Ctrl+J Cutout operate cleanly', () => {
  const w = 12;
  const h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    rgba[p * 4] = p % w < 6 ? 255 : 0;
    rgba[p * 4 + 2] = p % w < 6 ? 0 : 255;
    rgba[p * 4 + 3] = 255;
  }
  const smudged = applySmudgeStroke(rgba, w, h, { x: 4, y: 6 }, { x: 8, y: 6 }, 3, 0.8);
  assert.ok(smudged[(6 * w + 7) * 4] > 0, 'Smudge should push red into blue side');

  const cloned = applyCloneStampDab(rgba, rgba, w, h, { x: 9, y: 6 }, -7, 0, 2, 1);
  assert.ok(cloned[(6 * w + 9) * 4] > 200, 'Clone stamp should copy red pixel into blue side');

  const mixed = applyMixerBrushStroke(rgba, w, h, { x: 2, y: 6 }, { x: 8, y: 6 }, '#00FF00', 3, 0.5, 0.8);
  assert.ok(mixed[(6 * w + 5) * 4 + 1] > 40, 'Mixer brush should blend green pigment');

  const polyMask = buildSelectionMaskFromPolygon(
    [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 6 }, { x: 2, y: 6 }],
    w,
    h
  );
  const refined = refineSelectionMask(polyMask, { featherRadius: 1, shiftEdge: 0, invert: false });
  assert.ok(refined.bounds !== null);

  const { cutout, remaining } = extractCutoutFromRaster(rgba, polyMask.data, w, h, true);
  assert.equal(cutout[(4 * w + 4) * 4 + 3], 255);
  assert.equal(cutout[(0 * w + 0) * 4 + 3], 0);
  assert.equal(remaining.length, rgba.length);
});

test('Direct Curve Pull, Vector Object Select, Convert to Object, Layer Comps, Lip-Sync, Eyeball Rig, and Crop', () => {
  const stroke: VectorStroke = {
    id: 's1',
    kind: 'brush',
    colorId: 'pot-ink',
    points: [
      { x: 0, y: 0, pressure: 1 },
      { x: 100, y: 0, pressure: 1 },
    ],
    size: 6,
    minSizeRatio: 0.5,
    opacity: 1,
    texture: 'solid',
    hardness: 1,
  };
  const bent = applyDirectCurvePull(stroke, 0.5, 0, 40);
  assert.ok(bent.points.length >= 9, '2-point line should auto-subdivide into smooth curve');
  const midY = bent.points[Math.floor(bent.points.length / 2)].y;
  assert.ok(midY > 25, `Expected curve midpoint pulled downward, got ${midY}`);

  const s2: VectorStroke = { ...stroke, id: 's2', points: [{ x: 105, y: 2, pressure: 1 }, { x: 140, y: 20, pressure: 1 }] };
  const sFar: VectorStroke = { ...stroke, id: 'sFar', points: [{ x: 500, y: 500, pressure: 1 }, { x: 520, y: 520, pressure: 1 }] };
  const objIds = selectConnectedVectorObject([stroke, s2, sFar], { x: 50, y: 0 });
  assert.deepEqual(objIds.sort(), ['s1', 's2']);

  const scene = createDemoScene();
  const smartObj = convertStrokesToSmartObjectLayer([stroke, s2], scene, 'My_Object');
  assert.equal(smartObj.isSmartObject, true);
  assert.equal(smartObj.drawings['1'].art.line.length, 2);

  const comp = createLayerCompSnapshot(scene, 1, 'Standing_Pose');
  const applied = applyLayerCompToScene(scene, comp, 5);
  assert.ok(applied.layers.length === scene.layers.length);

  const phonemes = mapTextToPhonemeTimeline('HELLO TOONSE', 1, 24);
  assert.equal(Object.keys(phonemes).length, 24);
  const audioPhonemes = mapAudioPeaksToPhonemes([0.02, 0.25, 0.6, 0.9], 12);
  assert.equal(audioPhonemes[1], 'X');
  assert.equal(audioPhonemes[12], 'D');

  const mouthCells = buildPrestonBlairMouthCells(640, 360, 'pot-ink', 'pot-fox-orange');
  assert.equal(Object.keys(mouthCells).length, 8);

  const eyeLayers = buildClippingMaskEyeballRigLayers(scene, 640, 360);
  assert.equal(eyeLayers.length, 3);
  assert.equal(eyeLayers[1].clippedToLayerId, eyeLayers[2].id, 'Iris must be clipped to Sclera');

  const cropped = cropSceneAndLayers(scene, { x: 100, y: 50, width: 800, height: 600 });
  assert.equal(cropped.width, 800);
  assert.equal(cropped.height, 600);
});
