import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyLiquifyToStrokes } from './liquify';
import {
  applyMatrix,
  computePerspectiveQuadFromTilt,
  evaluateWorldTransform,
  invertMatrix,
  solveBoneChain,
  transformToMatrix,
} from './math';
import { floodFillBinaryMaskWithGapClose } from './paintBucket';
import { computeHomography3x3, applyHomographyToPoint } from './rasterEngine';
import {
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  StudioLayer,
  VectorStroke,
} from './types';

function makeRigLayer(
  id: string,
  name: string,
  parentId: string | null,
  rigParentBoneId: string | null,
  bone: { id: string; x: number; y: number; endX: number; endY: number },
  transformPatch: Partial<typeof DEFAULT_TRANSFORM> = {},
  boneAngles: Record<string, number> = {}
): StudioLayer {
  return {
    id,
    name,
    type: 'drawing',
    parentId,
    rigParentBoneId,
    rigLocked: Boolean(parentId && rigParentBoneId),
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#3B82F6',
    blendMode: 'source-over',
    exposures: { 1: '1' },
    drawings: {
      '1': { id: '1', name: 'Drawing_1', art: { overlay: [], line: [], colour: [], underlay: [] } },
    },
    keyframes: [
      {
        frame: 1,
        transform: { ...DEFAULT_TRANSFORM, ...transformPatch },
        easing: { ...DEFAULT_EASING },
        boneAngles,
      },
    ],
    bones: [
      {
        id: bone.id,
        name: bone.id,
        parentId: null,
        x: bone.x,
        y: bone.y,
        endX: bone.endX,
        endY: bone.endY,
        radius: 100,
        boneKind: 'bone',
      },
    ],
    nodePos: { x: 0, y: 0 },
  };
}

describe('ToonSe Instant Selection, Transform Sliders, Multi-Drawing Rig Lock & 1-Tap Fill', () => {
  it('transformToMatrix applies both skewX and skewY and round-trips cleanly with invertMatrix', () => {
    const m = transformToMatrix({
      ...DEFAULT_TRANSFORM,
      x: 45,
      y: -30,
      scaleX: 1.4,
      scaleY: 0.85,
      rotation: 27,
      skewX: 18,
      skewY: -12,
      pivotX: 300,
      pivotY: 220,
    });
    const inv = invertMatrix(m);
    const p = { x: 412, y: 185 };
    const forward = applyMatrix(m, p);
    const back = applyMatrix(inv, forward);
    assert.ok(Math.abs(back.x - p.x) < 1e-4);
    assert.ok(Math.abs(back.y - p.y) < 1e-4);
  });

  it('3-drawing permanent bone rig (Torso -> UpperArm -> Forearm) stays strictly attached with 0 detachment when parent moves and bones pose', () => {
    const torso = makeRigLayer(
      'torso',
      'Torso',
      null,
      null,
      { id: 'b_torso', x: 500, y: 400, endX: 500, endY: 280 },
      { x: 60, y: -25, rotation: 15, pivotX: 500, pivotY: 400 },
      { b_torso: 35 }
    );
    const upperArm = makeRigLayer(
      'upperArm',
      'UpperArm',
      'torso',
      'b_torso',
      { id: 'b_arm', x: 500, y: 280, endX: 620, endY: 280 },
      { x: 0, y: 0, rotation: 0, pivotX: 500, pivotY: 280 },
      { b_arm: -45 }
    );
    const forearm = makeRigLayer(
      'forearm',
      'Forearm',
      'upperArm',
      'b_arm',
      { id: 'b_forearm', x: 620, y: 280, endX: 720, endY: 280 },
      { x: 0, y: 0, rotation: 0, pivotX: 620, pivotY: 280 },
      {}
    );

    const all = [torso, upperArm, forearm];
    const wTorso = evaluateWorldTransform(torso, all, 1);
    const wArm = evaluateWorldTransform(upperArm, all, 1);
    const wForearm = evaluateWorldTransform(forearm, all, 1);

    // Shoulder joint: Torso's bone tip in world space MUST equal UpperArm's bone root in world space!
    const torsoPosed = solveBoneChain(torso.bones, wTorso.boneAngles)[0];
    const shoulderOnTorso = applyMatrix(wTorso.matrix, torsoPosed.posedEnd);
    const shoulderOnArm = applyMatrix(wArm.matrix, { x: 500, y: 280 });
    assert.ok(
      Math.hypot(shoulderOnTorso.x - shoulderOnArm.x, shoulderOnTorso.y - shoulderOnArm.y) < 1e-3,
      'UpperArm must stay welded to Torso bone tip with zero detachment'
    );

    // Elbow joint: UpperArm's posed bone tip in world space MUST equal Forearm's bone root in world space!
    const armPosed = solveBoneChain(upperArm.bones, wArm.boneAngles)[0];
    const elbowOnArm = applyMatrix(wArm.matrix, armPosed.posedEnd);
    const elbowOnForearm = applyMatrix(wForearm.matrix, { x: 620, y: 280 });
    assert.ok(
      Math.hypot(elbowOnArm.x - elbowOnForearm.x, elbowOnArm.y - elbowOnForearm.y) < 1e-3,
      'Forearm must stay welded to UpperArm bone tip with zero detachment'
    );
  });

  it('computePerspectiveQuadFromTilt produces valid projective homography mapping', () => {
    const bounds = { minX: 100, minY: 100, maxX: 300, maxY: 260 };
    const { restCorners, posedCorners } = computePerspectiveQuadFromTilt(bounds, 50, 40);
    const H = computeHomography3x3(restCorners, posedCorners);
    assert.ok(H, 'Homography should solve cleanly');
    const mappedTL = applyHomographyToPoint(H!, restCorners[0]);
    assert.ok(Math.abs(mappedTL.x - posedCorners[0].x) < 1e-2);
    assert.ok(Math.abs(mappedTL.y - posedCorners[0].y) < 1e-2);
  });

  it('Liquify strictly scopes to selectedStrokeIds and leaves unselected drawings untouched', () => {
    const selectedStroke: VectorStroke = {
      id: 'stroke_selected',
      kind: 'brush',
      colorId: 'pot-ink',
      points: [
        { x: 100, y: 100, pressure: 1 },
        { x: 120, y: 100, pressure: 1 },
        { x: 140, y: 100, pressure: 1 },
      ],
      size: 6,
      minSizeRatio: 0.5,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    };
    const unselectedStroke: VectorStroke = {
      ...selectedStroke,
      id: 'stroke_unselected',
      points: [
        { x: 100, y: 105, pressure: 1 },
        { x: 120, y: 105, pressure: 1 },
        { x: 140, y: 105, pressure: 1 },
      ],
    };

    const result = applyLiquifyToStrokes(
      [selectedStroke, unselectedStroke],
      { x: 120, y: 102 },
      { x: 0, y: -30 },
      80,
      0.9,
      'push',
      undefined,
      ['stroke_selected']
    );

    // Selected stroke moved upward
    assert.ok(result[0].points[1].y < 95, 'Selected stroke should be deformed by Liquify');
    // Unselected stroke is 100% untouched
    assert.deepEqual(result[1].points, unselectedStroke.points);
  });

  it('One-tap Paint Bucket auto-closes a gapped hand-drawn loop and fills its interior cleanly', () => {
    const w = 120;
    const h = 120;
    const barrier = new Uint8Array(w * h);
    // Draw a circle of radius 35 centered at (60, 60) WITH an intentional 12px gap on the right side!
    for (let deg = 22; deg < 360; deg += 1) {
      const rad = (deg * Math.PI) / 180;
      const x = Math.round(60 + Math.cos(rad) * 35);
      const y = Math.round(60 + Math.sin(rad) * 35);
      if (x >= 0 && x < w && y >= 0 && y < h) {
        barrier[y * w + x] = 1;
      }
    }

    // One-tap at center (60, 60) with initial gapRadius=2 should automatically escalate and close the gap!
    const fillResult = floodFillBinaryMaskWithGapClose(barrier, w, h, 60, 60, 2);
    assert.ok(fillResult !== null, 'Gapped circle should fill on one tap');
    assert.ok(fillResult!.filledCount > 1500 && fillResult!.filledCount < 5000);
    // Exterior corner (2, 2) must remain completely unfilled!
    assert.equal(fillResult!.filled[2 * w + 2], 0);
  });
});
