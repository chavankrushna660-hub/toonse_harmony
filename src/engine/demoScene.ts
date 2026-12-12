import {
  AnimationScene,
  ColourPot,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  DrawingCell,
  LibraryTemplate,
  StrokePoint,
  StudioLayer,
  VectorStroke,
} from './types';

function makeEllipsePoints(cx: number, cy: number, rx: number, ry: number, segments = 28): StrokePoint[] {
  const pts: StrokePoint[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(a) * rx,
      y: cy + Math.sin(a) * ry,
      pressure: 0.75 + Math.sin(a * 2) * 0.15,
    });
  }
  return pts;
}

function makeArcPoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  segments = 16
): StrokePoint[] {
  const pts: StrokePoint[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const rad = ((startDeg + (endDeg - startDeg) * t) * Math.PI) / 180;
    pts.push({
      x: cx + Math.cos(rad) * rx,
      y: cy + Math.sin(rad) * ry,
      pressure: 0.35 + Math.sin(t * Math.PI) * 0.65,
    });
  }
  return pts;
}

function buildFoxBodyCell(id: string, name: string, scaleX: number, scaleY: number): DrawingCell {
  const cx = 640;
  const cy = 415;

  const sx = (dx: number) => cx + dx * scaleX;
  const sy = (dy: number) => cy + dy * scaleY;

  // Torso fill + ink outline
  const torsoPts = makeEllipsePoints(cx, sy(42), 74 * scaleX, 66 * scaleY, 32);
  const bellyPts = makeEllipsePoints(cx, sy(52), 44 * scaleX, 42 * scaleY, 24);
  const headPts = makeEllipsePoints(cx, sy(-52), 82 * scaleX, 68 * scaleY, 32);

  // Left & right fox ears
  const leftEar: StrokePoint[] = [
    { x: sx(-66), y: sy(-86), pressure: 0.8 },
    { x: sx(-88), y: sy(-165), pressure: 0.95 },
    { x: sx(-18), y: sy(-112), pressure: 0.8 },
  ];
  const rightEar: StrokePoint[] = [
    { x: sx(18), y: sy(-112), pressure: 0.8 },
    { x: sx(88), y: sy(-165), pressure: 0.95 },
    { x: sx(66), y: sy(-86), pressure: 0.8 },
  ];

  // Scarf wrap
  const scarfPts: StrokePoint[] = [
    { x: sx(-62), y: sy(6), pressure: 0.8 },
    { x: sx(0), y: sy(22), pressure: 1 },
    { x: sx(62), y: sy(6), pressure: 0.8 },
    { x: sx(56), y: sy(26), pressure: 0.8 },
    { x: sx(0), y: sy(40), pressure: 1 },
    { x: sx(-56), y: sy(26), pressure: 0.8 },
  ];

  const leftEye = makeEllipsePoints(sx(-28), sy(-56), 9 * scaleX, 12 * scaleY, 16);
  const rightEye = makeEllipsePoints(sx(28), sy(-56), 9 * scaleX, 12 * scaleY, 16);
  const leftHighlight = makeEllipsePoints(sx(-31), sy(-60), 3.5 * scaleX, 4 * scaleY, 10);
  const rightHighlight = makeEllipsePoints(sx(25), sy(-60), 3.5 * scaleX, 4 * scaleY, 10);
  const nosePts = makeEllipsePoints(sx(0), sy(-36), 9 * scaleX, 6 * scaleY, 14);
  const smilePts = makeArcPoints(sx(0), sy(-32), 20 * scaleX, 14 * scaleY, 20, 160, 14);
  const leftBlush = makeEllipsePoints(sx(-46), sy(-38), 11 * scaleX, 6 * scaleY, 12);
  const rightBlush = makeEllipsePoints(sx(46), sy(-38), 11 * scaleX, 6 * scaleY, 12);

  const colourStrokes: VectorStroke[] = [
    {
      id: `torso_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-tangerine',
      points: torsoPts,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `belly_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-cream',
      points: bellyPts,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `left_ear_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-tangerine',
      points: leftEar,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `right_ear_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-tangerine',
      points: rightEar,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `head_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-tangerine',
      points: headPts,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `scarf_fill_${id}`,
      kind: 'fill',
      colorId: 'pot-teal',
      points: scarfPts,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `blush_l_${id}`,
      kind: 'fill',
      colorId: 'pot-blush',
      points: leftBlush,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 0.72,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `blush_r_${id}`,
      kind: 'fill',
      colorId: 'pot-blush',
      points: rightBlush,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 0.72,
      texture: 'solid',
      hardness: 1,
    },
  ];

  const torsoInkArc = makeArcPoints(cx, sy(42), 74 * scaleX, 66 * scaleY, -18, 198, 24);
  const lineStrokes: VectorStroke[] = [
    {
      id: `torso_ink_${id}`,
      kind: 'brush',
      colorId: 'pot-ink',
      points: torsoInkArc,
      size: 7.5,
      minSizeRatio: 0.35,
      opacity: 1,
      texture: 'gpen',
      hardness: 1,
    },
    {
      id: `left_ear_ink_${id}`,
      kind: 'brush',
      colorId: 'pot-ink',
      points: [...leftEar, leftEar[0]],
      size: 7,
      minSizeRatio: 0.3,
      opacity: 1,
      texture: 'gpen',
      hardness: 1,
    },
    {
      id: `right_ear_ink_${id}`,
      kind: 'brush',
      colorId: 'pot-ink',
      points: [...rightEar, rightEar[0]],
      size: 7,
      minSizeRatio: 0.3,
      opacity: 1,
      texture: 'gpen',
      hardness: 1,
    },
    {
      id: `head_ink_${id}`,
      kind: 'brush',
      colorId: 'pot-ink',
      points: headPts,
      closed: true,
      size: 8,
      minSizeRatio: 0.3,
      opacity: 1,
      texture: 'gpen',
      hardness: 1,
    },
    {
      id: `scarf_ink_${id}`,
      kind: 'pencil',
      colorId: 'pot-ink',
      points: [...scarfPts, scarfPts[0]],
      size: 5.5,
      minSizeRatio: 0.5,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
      lineCap: 'round',
      lineJoin: 'round',
    },
    {
      id: `eye_l_${id}`,
      kind: 'fill',
      colorId: 'pot-ink',
      points: leftEye,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `eye_r_${id}`,
      kind: 'fill',
      colorId: 'pot-ink',
      points: rightEye,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `nose_${id}`,
      kind: 'fill',
      colorId: 'pot-ink',
      points: nosePts,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `smile_${id}`,
      kind: 'brush',
      colorId: 'pot-ink',
      points: smilePts,
      size: 5,
      minSizeRatio: 0.25,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
  ];

  const overlayStrokes: VectorStroke[] = [
    {
      id: `eye_hl_l_${id}`,
      kind: 'fill',
      colorId: 'pot-white',
      points: leftHighlight,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
    {
      id: `eye_hl_r_${id}`,
      kind: 'fill',
      colorId: 'pot-white',
      points: rightHighlight,
      closed: true,
      size: 1,
      minSizeRatio: 1,
      opacity: 1,
      texture: 'solid',
      hardness: 1,
    },
  ];

  return {
    id,
    name,
    art: {
      overlay: overlayStrokes,
      line: lineStrokes,
      colour: colourStrokes,
      underlay: [],
    },
  };
}

function buildTailCell(): DrawingCell {
  const tailOutline: StrokePoint[] = [
    { x: 696, y: 468, pressure: 0.7 },
    { x: 760, y: 448, pressure: 0.9 },
    { x: 822, y: 405, pressure: 1.0 },
    { x: 868, y: 342, pressure: 0.9 },
    { x: 838, y: 334, pressure: 0.8 },
    { x: 780, y: 365, pressure: 0.9 },
    { x: 726, y: 418, pressure: 0.8 },
    { x: 696, y: 468, pressure: 0.7 },
  ];
  const tipFill: StrokePoint[] = [
    { x: 816, y: 356, pressure: 0.8 },
    { x: 868, y: 342, pressure: 0.9 },
    { x: 842, y: 392, pressure: 0.8 },
  ];
  return {
    id: '1',
    name: 'Tail_1',
    art: {
      overlay: [],
      line: [
        {
          id: 'tail_ink_1',
          kind: 'brush',
          colorId: 'pot-ink',
          points: tailOutline,
          closed: true,
          size: 7.5,
          minSizeRatio: 0.25,
          opacity: 1,
          texture: 'gpen',
          hardness: 1,
        },
      ],
      colour: [
        {
          id: 'tail_fill_1',
          kind: 'fill',
          colorId: 'pot-tangerine',
          points: tailOutline,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
        },
        {
          id: 'tail_tip_fill_1',
          kind: 'fill',
          colorId: 'pot-cream',
          points: tipFill,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
        },
      ],
      underlay: [],
    },
  };
}

function buildGroundShadowCell(): DrawingCell {
  const shadowPts = makeEllipsePoints(640, 540, 96, 22, 24);
  return {
    id: '1',
    name: 'Shadow_1',
    art: {
      overlay: [],
      line: [],
      colour: [
        {
          id: 'shadow_fill_1',
          kind: 'fill',
          colorId: 'pot-shadow',
          points: shadowPts,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 0.55,
          texture: 'solid',
          hardness: 1,
        },
      ],
      underlay: [],
    },
  };
}

function buildStageBackdropCell(): DrawingCell {
  const horizon: StrokePoint[] = [
    { x: 0, y: 525, pressure: 1 },
    { x: 1280, y: 525, pressure: 1 },
    { x: 1280, y: 720, pressure: 1 },
    { x: 0, y: 720, pressure: 1 },
  ];
  const sky: StrokePoint[] = [
    { x: 0, y: 0, pressure: 1 },
    { x: 1280, y: 0, pressure: 1 },
    { x: 1280, y: 525, pressure: 1 },
    { x: 0, y: 525, pressure: 1 },
  ];
  return {
    id: '1',
    name: 'BG_1',
    art: {
      overlay: [],
      line: [
        {
          id: 'bg_horizon_line',
          kind: 'pencil',
          colorId: 'pot-slate',
          points: [
            { x: 0, y: 525, pressure: 0.8 },
            { x: 1280, y: 525, pressure: 0.8 },
          ],
          size: 3,
          minSizeRatio: 1,
          opacity: 0.4,
          texture: 'solid',
          hardness: 1,
        },
      ],
      colour: [
        {
          id: 'bg_sky_fill',
          kind: 'fill',
          colorId: 'pot-sky',
          points: sky,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
        },
        {
          id: 'bg_ground_fill',
          kind: 'fill',
          colorId: 'pot-ground',
          points: horizon,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 1,
          texture: 'solid',
          hardness: 1,
        },
      ],
      underlay: [],
    },
  };
}

function buildForegroundFoliageCell(): DrawingCell {
  const leftBush = makeEllipsePoints(125, 675, 165, 86, 22);
  const rightBush = makeEllipsePoints(1155, 682, 175, 92, 22);
  const leftBlade: StrokePoint[] = [
    { x: 185, y: 710, pressure: 0.7 },
    { x: 215, y: 590, pressure: 0.9 },
    { x: 245, y: 710, pressure: 0.7 },
  ];
  const rightBlade: StrokePoint[] = [
    { x: 1035, y: 712, pressure: 0.7 },
    { x: 1068, y: 585, pressure: 0.9 },
    { x: 1098, y: 712, pressure: 0.7 },
  ];
  return {
    id: '1',
    name: 'FG_Foliage_1',
    art: {
      overlay: [],
      line: [
        {
          id: 'fg_blade_l_ink',
          kind: 'brush',
          colorId: 'pot-ink',
          points: leftBlade,
          size: 5,
          minSizeRatio: 0.25,
          opacity: 0.85,
          texture: 'gpen',
          hardness: 1,
        },
        {
          id: 'fg_blade_r_ink',
          kind: 'brush',
          colorId: 'pot-ink',
          points: rightBlade,
          size: 5,
          minSizeRatio: 0.25,
          opacity: 0.85,
          texture: 'gpen',
          hardness: 1,
        },
      ],
      colour: [
        {
          id: 'fg_bush_l_fill',
          kind: 'fill',
          colorId: 'pot-emerald',
          points: leftBush,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 0.9,
          texture: 'solid',
          hardness: 1,
        },
        {
          id: 'fg_bush_r_fill',
          kind: 'fill',
          colorId: 'pot-emerald',
          points: rightBush,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 0.9,
          texture: 'solid',
          hardness: 1,
        },
        {
          id: 'fg_blade_l_fill',
          kind: 'fill',
          colorId: 'pot-teal',
          points: leftBlade,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 0.9,
          texture: 'solid',
          hardness: 1,
        },
        {
          id: 'fg_blade_r_fill',
          kind: 'fill',
          colorId: 'pot-teal',
          points: rightBlade,
          closed: true,
          size: 1,
          minSizeRatio: 1,
          opacity: 0.9,
          texture: 'solid',
          hardness: 1,
        },
      ],
      underlay: [],
    },
  };
}

export const DEFAULT_PALETTE: ColourPot[] = [
  { id: 'pot-ink', name: 'Ink Line', type: 'solid', color: '#1E1B24', alpha: 1 },
  {
    id: 'pot-tangerine',
    name: 'Fox Coat',
    type: 'linearGradient',
    color: '#F26B2E',
    gradientEndColor: '#D94A1E',
    gradientAngle: 125,
    alpha: 1,
  },
  { id: 'pot-cream', name: 'Warm Cream', type: 'solid', color: '#FDF3E3', alpha: 1 },
  { id: 'pot-teal', name: 'Scarf Teal', type: 'solid', color: '#1F9D8F', alpha: 1 },
  { id: 'pot-blush', name: 'Cheek Rose', type: 'solid', color: '#F472B6', alpha: 0.85 },
  { id: 'pot-white', name: 'Pure White', type: 'solid', color: '#FFFFFF', alpha: 1 },
  { id: 'pot-gold', name: 'Sun Amber', type: 'solid', color: '#F59E0B', alpha: 1 },
  { id: 'pot-cobalt', name: 'Studio Blue', type: 'solid', color: '#2563EB', alpha: 1 },
  { id: 'pot-emerald', name: 'Leaf Green', type: 'solid', color: '#16A34A', alpha: 1 },
  {
    id: 'pot-sky',
    name: 'Studio Sky',
    type: 'linearGradient',
    color: '#EFF6FF',
    gradientEndColor: '#DBEAFE',
    gradientAngle: 90,
    alpha: 1,
  },
  { id: 'pot-ground', name: 'Studio Floor', type: 'solid', color: '#F4F4F5', alpha: 1 },
  { id: 'pot-shadow', name: 'Cast Shadow', type: 'solid', color: '#3F3F46', alpha: 0.45 },
  { id: 'pot-slate', name: 'Sketch Slate', type: 'solid', color: '#71717A', alpha: 1 },
];

export const DEFAULT_LIBRARY_TEMPLATES: LibraryTemplate[] = [
  {
    id: 'tpl-mouth-a',
    name: 'Phoneme A (Open)',
    category: 'Mouth',
    phoneme: 'A',
    strokes: [
      {
        id: 'tpl_mouth_a',
        kind: 'fill',
        colorId: 'pot-blush',
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: makeEllipsePoints(640, 388, 22, 16, 18),
      },
      {
        id: 'tpl_mouth_a_line',
        kind: 'brush',
        colorId: 'pot-ink',
        closed: true,
        size: 5,
        minSizeRatio: 0.4,
        opacity: 1,
        texture: 'gpen',
        hardness: 1,
        points: makeEllipsePoints(640, 388, 22, 16, 18),
      },
    ],
  },
  {
    id: 'tpl-mouth-e',
    name: 'Phoneme E (Wide)',
    category: 'Mouth',
    phoneme: 'E',
    strokes: [
      {
        id: 'tpl_mouth_e_fill',
        kind: 'fill',
        colorId: 'pot-white',
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: makeEllipsePoints(640, 388, 26, 9, 18),
      },
      {
        id: 'tpl_mouth_e_line',
        kind: 'brush',
        colorId: 'pot-ink',
        closed: true,
        size: 5,
        minSizeRatio: 0.4,
        opacity: 1,
        texture: 'gpen',
        hardness: 1,
        points: makeEllipsePoints(640, 388, 26, 9, 18),
      },
    ],
  },
  {
    id: 'tpl-mouth-o',
    name: 'Phoneme O (Round)',
    category: 'Mouth',
    phoneme: 'O',
    strokes: [
      {
        id: 'tpl_mouth_o_fill',
        kind: 'fill',
        colorId: 'pot-blush',
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: makeEllipsePoints(640, 390, 12, 15, 18),
      },
      {
        id: 'tpl_mouth_o_line',
        kind: 'brush',
        colorId: 'pot-ink',
        closed: true,
        size: 5,
        minSizeRatio: 0.4,
        opacity: 1,
        texture: 'gpen',
        hardness: 1,
        points: makeEllipsePoints(640, 390, 12, 15, 18),
      },
    ],
  },
  {
    id: 'tpl-mouth-m',
    name: 'Phoneme M (Closed)',
    category: 'Mouth',
    phoneme: 'M',
    strokes: [
      {
        id: 'tpl_mouth_m_line',
        kind: 'brush',
        colorId: 'pot-ink',
        size: 5.5,
        minSizeRatio: 0.35,
        opacity: 1,
        texture: 'gpen',
        hardness: 1,
        points: makeArcPoints(640, 386, 20, 6, 12, 168, 12),
      },
    ],
  },
  {
    id: 'tpl-star',
    name: 'Action Spark',
    category: 'FX',
    strokes: [
      {
        id: 'tpl_star_1',
        kind: 'fill',
        colorId: 'pot-gold',
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: [
          { x: 640, y: 210, pressure: 1 },
          { x: 654, y: 245, pressure: 1 },
          { x: 690, y: 256, pressure: 1 },
          { x: 654, y: 268, pressure: 1 },
          { x: 640, y: 304, pressure: 1 },
          { x: 626, y: 268, pressure: 1 },
          { x: 590, y: 256, pressure: 1 },
          { x: 626, y: 245, pressure: 1 },
        ],
      },
    ],
  },
  {
    id: 'tpl-speech',
    name: 'Speech Bubble',
    category: 'Prop',
    strokes: [
      {
        id: 'tpl_bubble_fill',
        kind: 'fill',
        colorId: 'pot-white',
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: makeEllipsePoints(820, 220, 95, 52, 24),
      },
      {
        id: 'tpl_bubble_ink',
        kind: 'brush',
        colorId: 'pot-ink',
        closed: true,
        size: 6,
        minSizeRatio: 0.35,
        opacity: 1,
        texture: 'solid',
        hardness: 1,
        points: makeEllipsePoints(820, 220, 95, 52, 24),
      },
    ],
  },
];

function fillExposures(total: number, mapFn: (frame: number) => string): Record<number, string> {
  const out: Record<number, string> = {};
  for (let f = 1; f <= total; f++) {
    out[f] = mapFn(f);
  }
  return out;
}

export function createDemoScene(): AnimationScene {
  const totalFrames = 24;

  const foxNeutral = buildFoxBodyCell('1', 'Neutral', 1.0, 1.0);
  const foxSquash = buildFoxBodyCell('2', 'Squash', 1.12, 0.88);
  const foxStretch = buildFoxBodyCell('3', 'Stretch', 0.92, 1.1);

  const fgFoliageLayer: StudioLayer = {
    id: 'layer-fg-foliage',
    name: 'FG_Foliage_3D',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    enable3D: true,
    colorTag: '#10B981',
    blendMode: 'source-over',
    exposures: fillExposures(totalFrames, () => '1'),
    drawings: { '1': buildForegroundFoliageCell() },
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, z: -150 }, easing: { ...DEFAULT_EASING } },
    ],
    bones: [],
    nodePos: { x: 40, y: 185 },
  };

  const masterPeg: StudioLayer = {
    id: 'layer-peg-master',
    name: 'Fox_Master-P',
    type: 'peg',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    collapsed: false,
    enable3D: true,
    colorTag: '#22C55E',
    blendMode: 'source-over',
    exposures: {},
    drawings: {},
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, x: 0, y: 12, z: 0, pivotX: 640, pivotY: 460 }, easing: { ...DEFAULT_EASING } },
      { frame: 5, transform: { ...DEFAULT_TRANSFORM, x: 0, y: 26, z: 0, pivotX: 640, pivotY: 460 }, easing: { type: 'easeOut', x1: 0, y1: 0, x2: 0.58, y2: 1 } },
      { frame: 12, transform: { ...DEFAULT_TRANSFORM, x: 0, y: -62, z: -20, rotation: -3, pivotX: 640, pivotY: 460 }, easing: { type: 'easeIn', x1: 0.42, y1: 0, x2: 1, y2: 1 } },
      { frame: 19, transform: { ...DEFAULT_TRANSFORM, x: 0, y: 26, z: 0, pivotX: 640, pivotY: 460 }, easing: { ...DEFAULT_EASING } },
      { frame: 24, transform: { ...DEFAULT_TRANSFORM, x: 0, y: 12, z: 0, pivotX: 640, pivotY: 460 }, easing: { ...DEFAULT_EASING } },
    ],
    bones: [],
    nodePos: { x: 240, y: 60 },
  };

  const bodyLayer: StudioLayer = {
    id: 'layer-fox-body',
    name: 'Fox_Character',
    type: 'drawing',
    parentId: 'layer-peg-master',
    visible: true,
    locked: false,
    solo: false,
    enable3D: true,
    colorTag: '#3B82F6',
    blendMode: 'source-over',
    exposures: fillExposures(totalFrames, (f) => {
      if (f >= 4 && f <= 6) return '2';
      if (f >= 9 && f <= 15) return '3';
      if (f >= 18 && f <= 20) return '2';
      return '1';
    }),
    drawings: {
      '1': foxNeutral,
      '2': foxSquash,
      '3': foxStretch,
    },
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM, z: 0 }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 185, y: 185 },
  };

  const tailLayer: StudioLayer = {
    id: 'layer-fox-tail',
    name: 'Fox_Tail_Rig',
    type: 'drawing',
    parentId: 'layer-peg-master',
    visible: true,
    locked: false,
    solo: false,
    enable3D: true,
    deformerMode: 'shapeAware',
    colorTag: '#F59E0B',
    blendMode: 'source-over',
    exposures: fillExposures(totalFrames, () => '1'),
    drawings: { '1': buildTailCell() },
    bones: [
      { id: 'bone-tail-root', name: 'Tail_Root', parentId: null, x: 702, y: 458, endX: 785, endY: 405, radius: 130, boneKind: 'shapeAware' },
      { id: 'bone-tail-tip', name: 'Tail_Tip', parentId: 'bone-tail-root', x: 785, y: 405, endX: 858, endY: 344, radius: 110, boneKind: 'shapeAware' },
    ],
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, z: 6 }, easing: { ...DEFAULT_EASING }, boneAngles: { 'bone-tail-root': -8, 'bone-tail-tip': -10 } },
      { frame: 12, transform: { ...DEFAULT_TRANSFORM, z: 6 }, easing: { ...DEFAULT_EASING }, boneAngles: { 'bone-tail-root': 16, 'bone-tail-tip': 20 } },
      { frame: 24, transform: { ...DEFAULT_TRANSFORM, z: 6 }, easing: { ...DEFAULT_EASING }, boneAngles: { 'bone-tail-root': -8, 'bone-tail-tip': -10 } },
    ],
    nodePos: { x: 365, y: 185 },
  };

  const shadowLayer: StudioLayer = {
    id: 'layer-shadow',
    name: 'Ground_Shadow',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    enable3D: true,
    colorTag: '#A855F7',
    blendMode: 'multiply',
    exposures: fillExposures(totalFrames, () => '1'),
    drawings: { '1': buildGroundShadowCell() },
    effect: {
      type: 'blur',
      enabled: true,
      blurRadius: 5,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowColor: 'rgba(0,0,0,0.4)',
      glowColor: '#F59E0B',
      glowStrength: 8,
      redScale: 1,
      greenScale: 1,
      blueScale: 1,
      alphaScale: 0.7,
    },
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, z: 24, scaleX: 1, scaleY: 1, pivotX: 640, pivotY: 540 }, easing: { ...DEFAULT_EASING } },
      { frame: 12, transform: { ...DEFAULT_TRANSFORM, z: 24, scaleX: 0.68, scaleY: 0.68, opacity: 0.55, pivotX: 640, pivotY: 540 }, easing: { ...DEFAULT_EASING } },
      { frame: 24, transform: { ...DEFAULT_TRANSFORM, z: 24, scaleX: 1, scaleY: 1, pivotX: 640, pivotY: 540 }, easing: { ...DEFAULT_EASING } },
    ],
    bones: [],
    nodePos: { x: 560, y: 185 },
  };

  const backdropLayer: StudioLayer = {
    id: 'layer-bg',
    name: 'Studio_Backdrop',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: true,
    solo: false,
    enable3D: true,
    colorTag: '#64748B',
    blendMode: 'source-over',
    exposures: fillExposures(totalFrames, () => '1'),
    drawings: { '1': buildStageBackdropCell() },
    keyframes: [
      { frame: 1, transform: { ...DEFAULT_TRANSFORM, z: 320, scaleX: 1.38, scaleY: 1.38 }, easing: { ...DEFAULT_EASING } },
    ],
    bones: [],
    nodePos: { x: 750, y: 185 },
  };

  const cameraLayer: StudioLayer = {
    id: 'layer-camera',
    name: 'Camera',
    type: 'camera',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#06B6D4',
    blendMode: 'source-over',
    exposures: {},
    drawings: {},
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 50, y: 310 },
  };

  return {
    id: 'scene-demo-fox',
    name: 'Fox_Bounce_Rig.toonse',
    width: 1280,
    height: 720,
    fps: 12,
    totalFrames,
    backgroundColor: '#FFFFFF',
    palette: DEFAULT_PALETTE,
    layers: [fgFoliageLayer, masterPeg, bodyLayer, tailLayer, shadowLayer, backdropLayer, cameraLayer],
    systemNodes: [
      { id: 'sys-composite', kind: 'composite', name: 'Composite', pos: { x: 430, y: 340 } },
      { id: 'sys-display', kind: 'display', name: 'Display', pos: { x: 330, y: 455 } },
      { id: 'sys-write', kind: 'write', name: 'Write', pos: { x: 540, y: 455 } },
    ],
    connections: [
      { id: 'c0', fromNodeId: 'layer-fg-foliage', toNodeId: 'sys-composite', portIndex: 0 },
      { id: 'c1', fromNodeId: 'layer-peg-master', toNodeId: 'layer-fox-body', portIndex: 0 },
      { id: 'c2', fromNodeId: 'layer-peg-master', toNodeId: 'layer-fox-tail', portIndex: 0 },
      { id: 'c3', fromNodeId: 'layer-fox-body', toNodeId: 'sys-composite', portIndex: 1 },
      { id: 'c4', fromNodeId: 'layer-fox-tail', toNodeId: 'sys-composite', portIndex: 2 },
      { id: 'c5', fromNodeId: 'layer-shadow', toNodeId: 'sys-composite', portIndex: 3 },
      { id: 'c6', fromNodeId: 'layer-bg', toNodeId: 'sys-composite', portIndex: 4 },
      { id: 'c7', fromNodeId: 'sys-composite', toNodeId: 'sys-display', portIndex: 0 },
      { id: 'c8', fromNodeId: 'sys-composite', toNodeId: 'sys-write', portIndex: 0 },
    ],
    library: DEFAULT_LIBRARY_TEMPLATES,
    masterController: {
      enabled: false,
      name: 'Fox_Rig_XY',
      targetLayerId: 'layer-fox-tail',
      x: 0,
      y: 0,
      screenPos: { x: 14, y: 14 },
    },
  };
}

export function createBlankScene(): AnimationScene {
  const totalFrames = 24;
  const blankCell: DrawingCell = {
    id: '1',
    name: 'Drawing_1',
    art: { overlay: [], line: [], colour: [], underlay: [] },
  };
  const drawingLayer: StudioLayer = {
    id: `layer-${Date.now().toString(36)}`,
    name: 'Drawing_1',
    type: 'drawing',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#3B82F6',
    blendMode: 'source-over',
    exposures: fillExposures(totalFrames, () => '1'),
    drawings: { '1': blankCell },
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 260, y: 160 },
  };
  const cameraLayer: StudioLayer = {
    id: 'layer-camera',
    name: 'Camera',
    type: 'camera',
    parentId: null,
    visible: true,
    locked: false,
    solo: false,
    colorTag: '#06B6D4',
    blendMode: 'source-over',
    exposures: {},
    drawings: {},
    keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM }, easing: { ...DEFAULT_EASING } }],
    bones: [],
    nodePos: { x: 80, y: 280 },
  };
  return {
    id: `scene-${Date.now().toString(36)}`,
    name: 'Untitled_Scene.toonse',
    width: 1280,
    height: 720,
    fps: 24,
    totalFrames,
    backgroundColor: '#FFFFFF',
    palette: DEFAULT_PALETTE,
    layers: [drawingLayer, cameraLayer],
    systemNodes: [
      { id: 'sys-composite', kind: 'composite', name: 'Composite', pos: { x: 300, y: 320 } },
      { id: 'sys-display', kind: 'display', name: 'Display', pos: { x: 210, y: 440 } },
      { id: 'sys-write', kind: 'write', name: 'Write', pos: { x: 400, y: 440 } },
    ],
    connections: [
      { id: 'c-init-1', fromNodeId: drawingLayer.id, toNodeId: 'sys-composite', portIndex: 0 },
      { id: 'c-init-2', fromNodeId: 'sys-composite', toNodeId: 'sys-display', portIndex: 0 },
      { id: 'c-init-3', fromNodeId: 'sys-composite', toNodeId: 'sys-write', portIndex: 0 },
    ],
    library: DEFAULT_LIBRARY_TEMPLATES,
  };
}
