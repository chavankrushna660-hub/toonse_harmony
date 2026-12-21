import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlankScene } from './demoScene';
import { shouldDragAnimateLayerTransform, upsertLayerKeyframe } from './keyframeEngine';
import { evaluateLayerStateAtFrame } from './math';
import { DEFAULT_TRANSFORM, StudioLayer } from './types';

function makeEmptyKeyframesLayer(): StudioLayer {
  const scene = createBlankScene();
  const base = scene.layers.find((l) => l.type === 'drawing')!;
  return {
    ...base,
    keyframes: [],
    exposures: { 1: '1' },
  };
}

test('upsertLayerKeyframe auto-anchors Frame 1 baseline when recording on Frame > 1 so animation visibly interpolates', () => {
  const layer = makeEmptyKeyframesLayer();

  // Move X to +240 and Rotate to 90 deg on Frame 11 without manually creating Frame 1 first
  const updated = upsertLayerKeyframe(layer, 11, {
    transform: { x: 240, rotation: 90 },
  });

  assert.equal(updated.keyframes.length, 2, 'Must auto-create Frame 1 baseline + Frame 11 keyframe');
  assert.equal(updated.keyframes[0].frame, 1);
  assert.equal(updated.keyframes[0].transform.x, 0);
  assert.equal(updated.keyframes[0].transform.rotation, 0);
  assert.equal(updated.keyframes[1].frame, 11);
  assert.equal(updated.keyframes[1].transform.x, 240);
  assert.equal(updated.keyframes[1].transform.rotation, 90);

  // Midpoint Frame 6 must visibly animate halfway between Frame 1 and Frame 11!
  const mid = evaluateLayerStateAtFrame(updated.keyframes, 6);
  assert.ok(
    mid.transform.x > 100 && mid.transform.x < 140,
    `Mid-frame X should animate smoothly (~120), got ${mid.transform.x}`
  );
  assert.ok(
    mid.transform.rotation > 35 && mid.transform.rotation < 55,
    `Mid-frame rotation should animate smoothly (~45), got ${mid.transform.rotation}`
  );

  // Exposure must also be preserved through Frame 11 so the drawing never disappears
  assert.equal(updated.exposures[6], '1');
  assert.equal(updated.exposures[11], '1');
});

test('upsertLayerKeyframe never silently skips existing frame and updates 3D Z & rotateY cleanly', () => {
  let layer = makeEmptyKeyframesLayer();
  layer = { ...layer, in3DSpace: true };

  // Record Frame 1 explicitly
  layer = upsertLayerKeyframe(
    layer,
    1,
    { transform: { ...DEFAULT_TRANSFORM, z: 0, rotateY: 0 } },
    { snapshotDeformers: true }
  );
  // Record Frame 13 with 3D motion
  layer = upsertLayerKeyframe(
    layer,
    13,
    { transform: { z: 180, rotateY: 60 } },
    { snapshotDeformers: true }
  );
  // Re-record Frame 13 with updated angle (must overwrite cleanly, never silently no-op)
  layer = upsertLayerKeyframe(
    layer,
    13,
    { transform: { rotateY: 120 } },
    { snapshotDeformers: true }
  );

  assert.equal(layer.keyframes.length, 2);
  assert.equal(layer.keyframes[1].transform.rotateY, 120);
  assert.equal(layer.keyframes[1].transform.z, 180);

  const mid = evaluateLayerStateAtFrame(layer.keyframes, 7);
  assert.ok(mid.transform.z > 70 && mid.transform.z < 110, `3D Z must animate smoothly, got ${mid.transform.z}`);
  assert.ok(mid.transform.rotateY > 45 && mid.transform.rotateY < 75, `3D rotateY must animate smoothly, got ${mid.transform.rotateY}`);
});

test('shouldDragAnimateLayerTransform switches bounding-box/select drags to keyframe animation on Frame > 1', () => {
  const layer = makeEmptyKeyframesLayer();
  assert.equal(shouldDragAnimateLayerTransform(layer, 1, false), false);
  assert.equal(shouldDragAnimateLayerTransform(layer, 1, true), false);
  assert.equal(shouldDragAnimateLayerTransform(layer, 8, true), true);

  const withF1 = upsertLayerKeyframe(layer, 1, { transform: { x: 0 } });
  assert.equal(shouldDragAnimateLayerTransform(withF1, 8, false), true);
  assert.equal(shouldDragAnimateLayerTransform({ ...withF1, locked: true }, 8, true), false);
});
