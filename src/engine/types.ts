export type ArtSubLayerId = 'overlay' | 'line' | 'colour' | 'underlay';

export type WorkspaceView = 'camera' | 'drawing' | 'stage3d' | 'graph' | 'node' | 'xsheet';

export type ToolId =
  | 'select'
  | 'contour'
  | 'centerline'
  | 'brush'
  | 'pencil'
  | 'liquify'
  | 'text'
  | 'line'
  | 'rectangle'
  | 'ellipse'
  | 'polyline'
  | 'paint'
  | 'closeGap'
  | 'eraser'
  | 'cutter'
  | 'dropper'
  | 'transform'
  | 'bone'
  | 'curveDeform'
  | 'envelopeDeform'
  | 'meshWarp'
  | 'puppetWarp'
  | 'hand'
  | 'zoom'
  | 'rotateView'
  // === Strictly Additive Photoshop & Adobe Animate Pro Tools ===
  | 'freeTransform'
  | 'perspectiveWarp'
  | 'ikBone'
  | 'objectSelect'
  | 'magicWand'
  | 'polyLasso'
  | 'penBezier'
  | 'curvePull'
  | 'smudge'
  | 'cloneStamp'
  | 'spotHeal'
  | 'contentAwareMove'
  | 'mixerBrush'
  | 'gradientTool'
  | 'cropTool'
  | 'freezeMask'
  // === AnimStudio Exact Tools (Knife Slice, Pivot, MWP Warp, 360 Studio, Shapes) ===
  | 'knife'
  | 'pivot'
  | 'mwpWarp'
  | 'studio360'
  | 'shapeStar'
  // === Distinct Parametric Arc Bend, Twist, Wave & Taper Deformer ===
  | 'arcDeform';

export type KnifeKeepSide = 'both' | 'left' | 'right';
export type BooleanOpType = 'union' | 'subtract' | 'intersect' | 'exclude';

export interface View360Slot {
  id: string;
  angle: number;
  label: string;
  drawingId: string;
}

export type BrushTextureId =
  | 'solid'
  | 'pencilGrain'
  | 'charcoal'
  | 'dryBristle'
  | 'watercolor'
  | 'airbrush'
  | 'calligraphy'
  | 'gpen'
  | 'oilImpasto'
  | 'stippleSpray'
  | 'softRound'
  | 'technicalPen';

export type LiquifyMode = 'push' | 'twirlCW' | 'twirlCCW' | 'bloat' | 'pucker' | 'smooth' | 'freeze' | 'thaw';
export interface LiquifyFreezeZone {
  x: number;
  y: number;
  r: number;
}
export type SymmetryMode = 'off' | 'vertical' | 'horizontal' | 'quad' | 'radial6';
export type DeformerType =
  | 'bone'
  | 'gameBone'
  | 'shapeAware'
  | 'curve'
  | 'envelope'
  | 'meshWarp'
  | 'puppetWarp'
  | 'arcDeform';

export type PaintBucketMode = 'paint' | 'paintUnpainted' | 'repaint' | 'unpaint';
export type CloseGapLevel = 'none' | 'small' | 'medium' | 'large';
export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'lighter';
export type LayerType = 'drawing' | 'peg' | 'camera' | 'effect' | 'audio' | 'image' | 'adjustment';
export type EffectType = 'blur' | 'shadow' | 'glow' | 'colorScale' | 'transparency' | 'hueSat';
export type AdjustmentKind = 'hueSat' | 'solidColor' | 'brightnessContrast';

export interface AdjustmentLayerConfig {
  kind: AdjustmentKind;
  hue: number; // -180..180
  saturation: number; // -100..100
  lightness: number; // -100..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  solidColor: string;
  opacity: number; // 0..1
}

export interface PerspectiveWarpQuad {
  id?: string;
  restCorners: [Point2D, Point2D, Point2D, Point2D]; // TL, TR, BR, BL
}

export interface LayerCompPreset {
  id: string;
  name: string;
  layerStates: Record<
    string,
    {
      visible: boolean;
      transform: Transform2D;
      boneAngles: Record<string, number>;
      exposedDrawingId?: string;
    }
  >;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number; // 0.05 .. 1.0
  timestamp?: number;
  inHandle?: Point2D;
  outHandle?: Point2D;
}

export interface ColourPot {
  id: string;
  name: string;
  type: 'solid' | 'linearGradient' | 'radialGradient';
  color: string;
  alpha: number;
  gradientEndColor?: string;
  gradientAngle?: number;
}

export interface VectorStroke {
  id: string;
  kind: 'brush' | 'pencil' | 'fill' | 'shape' | 'text' | 'gapCloser';
  colorId: string;
  fillColorId?: string;
  points: StrokePoint[];
  closed?: boolean;
  size: number;
  minSizeRatio: number;
  opacity: number;
  texture: BrushTextureId;
  hardness: number;
  calligraphyAngle?: number;
  scatter?: number;
  lineCap?: 'round' | 'butt' | 'square';
  lineJoin?: 'round' | 'miter' | 'bevel';
  text?: string;
  fontFamily?: string;
  fontWeight?: number;
  groupId?: string;
  customColor?: string;
}

export interface DrawingArtLayers {
  overlay: VectorStroke[];
  line: VectorStroke[];
  colour: VectorStroke[];
  underlay: VectorStroke[];
}

export interface DrawingCell {
  id: string;
  name: string;
  art: DrawingArtLayers;
}

export interface Transform2D {
  x: number;
  y: number;
  z: number; // 3D Multiplane depth (-500 foreground .. +800 background)
  scaleX: number;
  scaleY: number;
  scaleZ?: number; // 3D depth extrusion thickness (0 .. 30)
  rotation: number; // Z-roll degrees
  rotateX: number; // 3D Pitch degrees
  rotateY: number; // 3D Yaw degrees
  skewX: number;
  skewY?: number; // Vertical shear degrees (-60..60)
  perspectiveX?: number; // Horizontal projective perspective tilt (-100..100)
  perspectiveY?: number; // Vertical projective perspective tilt (-100..100)
  pivotX: number;
  pivotY: number;
  opacity: number;
}

export interface EasingCurve {
  type: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'step' | 'custom';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CurveDeformerNode {
  id: string;
  restP0: Point2D;
  restC0: Point2D;
  restC1: Point2D;
  restP1: Point2D;
  radius: number;
}

export interface CurveDeformerPose {
  p0: Point2D;
  c0: Point2D;
  c1: Point2D;
  p1: Point2D;
}

export interface EnvelopeDeformer {
  id: string;
  restPoints: Point2D[];
  closed: boolean;
  falloff: number;
}

export interface MeshWarpGrid {
  id: string;
  cols: number;
  rows: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  restVertices: Point2D[]; // (rows+1) * (cols+1)
}

export interface PuppetPin {
  id: string;
  name: string;
  restX: number;
  restY: number;
  radius: number;
  stiffness: number; // 0.5 .. 3
}

export interface ArcDeformConfig {
  enabled: boolean;
  bendDeg: number; // -180 .. 180 circular arc bend
  twistDeg: number; // -180 .. 180 polar swirl twist
  waveAmp: number; // 0 .. 120 sinusoidal ripple amplitude
  waveFreq: number; // 1 .. 8 wave cycles along spine
  wavePhase: number; // -360 .. 360 wave phase shift degrees
  taper: number; // -0.8 .. 0.8 linear width taper
  bulge: number; // -0.8 .. 0.8 center bell bulge
  axis: 'vertical' | 'horizontal';
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface Keyframe {
  frame: number;
  transform: Transform2D;
  easing: EasingCurve;
  boneAngles?: Record<string, number>;
  curvePose?: CurveDeformerPose;
  envelopePoints?: Point2D[];
  meshVertices?: Point2D[];
  puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
  arcDeformPose?: ArcDeformConfig;
  shapeTween?: boolean; // Adobe Animate vector shape morphing to next drawing!
  perspectiveCorners?: [Point2D, Point2D, Point2D, Point2D]; // 4-corner projective warp pose
}

export interface BoneNode {
  id: string;
  name: string;
  parentId: string | null;
  x: number;
  y: number;
  endX: number;
  endY: number;
  radius: number;
  boneKind?: 'bone' | 'gameBone' | 'shapeAware';
}

export interface LayerEffectConfig {
  type: EffectType;
  enabled: boolean;
  blurRadius: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowColor: string;
  glowColor: string;
  glowStrength: number;
  redScale: number;
  greenScale: number;
  blueScale: number;
  alphaScale: number;
  hueRotate?: number; // -180..180
  saturate?: number; // 0..2
  contrast?: number; // 0.5..2
}

export interface MasterControllerState {
  enabled: boolean;
  name: string;
  targetLayerId: string;
  x: number; // -1 .. 1 (e.g. Head Turn Left/Right)
  y: number; // -1 .. 1 (e.g. Tilt / Squash-Stretch)
  screenPos: Point2D;
}

export interface StudioLayer {
  id: string;
  name: string;
  type: LayerType;
  parentId: string | null;
  visible: boolean;
  locked: boolean;
  solo: boolean;
  collapsed?: boolean;
  enable3D?: boolean;
  colorTag: string;
  blendMode: BlendMode;
  exposures: Record<number, string>;
  drawings: Record<string, DrawingCell>;
  keyframes: Keyframe[];
  // Harmony Complete Deformer Suite on this layer:
  deformerMode?: DeformerType;
  bones: BoneNode[];
  curveDeformer?: CurveDeformerNode | null;
  envelopeDeformer?: EnvelopeDeformer | null;
  meshWarp?: MeshWarpGrid | null;
  puppetPins?: PuppetPin[];
  arcDeform?: ArcDeformConfig | null;
  effect?: LayerEffectConfig;
  audioDataUrl?: string;
  audioName?: string;
  audioPeaks?: number[];
  nodePos: Point2D;
  // === Strictly Additive Photoshop & Animate Layer Extensions ===
  imageDataUrl?: string; // Raster PNG/Image layer pixel source
  imageWidth?: number;
  imageHeight?: number;
  clippedToLayerId?: string | null; // Photoshop Clipping Mask (Ctrl+Alt+G)
  maskDataUrl?: string | null; // Layer Mask / Select & Mask alpha PNG
  maskInverted?: boolean;
  isSmartObject?: boolean; // Non-destructive Smart Object / Graphic Symbol container
  adjustment?: AdjustmentLayerConfig; // Non-destructive Adjustment Layer
  perspectiveWarp?: PerspectiveWarpQuad | null; // 4-corner Homography Perspective Warp
  freezeMaskDataUrl?: string | null; // Liquify Freeze Mask (protects nose/chin)
  turnaroundAngles?: Record<string, string>; // 360° 5-angle slots (front, 3/4L, side, 3/4B, back) -> drawingId
  // === Cross-Drawing Permanent Bone Rigging & Selected-Only Deformer Scope ===
  rigParentBoneId?: string | null; // Parent layer's BoneNode id this drawing is permanently welded to
  rigLocked?: boolean; // When true, child drawing cannot detach from its parent bone joint
  rigJointLocal?: Point2D; // Local joint anchor point pinned to parent bone
  deformerTargetStrokeIds?: string[] | null; // When set, Curve/Envelope/Mesh/Puppet deformers apply strictly to these selected strokes
  // === 3D Space Flat-2D Scoping, AnimStudio 360° Views, & Lasso-Merged Single Unified Object ===
  in3DSpace?: boolean; // Strictly true only for flat 2D drawings explicitly added to 3D Space
  isUnifiedObject?: boolean; // True for Lasso-converted Single Unified Objects (always selects as 1 object with 1 bounding box)
  views360?: View360Slot[]; // AnimStudio 360° Turnaround angle views
  currentAngle360?: number; // Current 360° dial angle (0..359)
}

export interface NodeConnection {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  portIndex: number;
}

export interface SystemNode {
  id: string;
  kind: 'composite' | 'display' | 'write';
  name: string;
  pos: Point2D;
}

export interface OnionSkinConfig {
  enabled: boolean;
  prevFrames: number;
  nextFrames: number;
  opacity: number;
  tintMode: 'redGreen' | 'original';
  shiftAndTraceEnabled: boolean;
  shiftOffsetX: number;
  shiftOffsetY: number;
  shiftRotation: number;
}

export interface BrushPreset {
  id: string;
  name: string;
  category: 'Harmony' | 'Photoshop' | 'Animate';
  texture: BrushTextureId;
  size: number;
  minSizeRatio: number;
  smoothing: number;
  opacity: number;
  hardness: number;
  calligraphyAngle: number;
  scatter?: number;
  usePressure: boolean;
}

export interface ToolConfig {
  activeTool: ToolId;
  activeSubLayer: ArtSubLayerId;
  activeColorId: string;
  brushPresetId: string;
  brushSize: number;
  minSizeRatio: number;
  smoothing: number;
  stabilizer: number; // 0 .. 1 (Lazy Nezumi / Animate Pull-String rope stabilizer)
  opacity: number;
  hardness: number;
  texture: BrushTextureId;
  calligraphyAngle: number;
  scatter: number;
  usePressure: boolean;
  autoFlatten: boolean;
  symmetry: SymmetryMode;
  pencilSize: number;
  pencilCap: 'round' | 'butt' | 'square';
  shapeFillEnabled: boolean;
  paintMode: PaintBucketMode;
  closeGapLevel: CloseGapLevel;
  paintUsesLineArt: boolean;
  eraserSize: number;
  liquifyMode: LiquifyMode;
  liquifyRadius: number;
  liquifyStrength: number; // 0.05 .. 1.0
  textContent: string;
  textFontSize: number;
  boneMode: 'setup' | 'pose';
  boneKind: 'bone' | 'gameBone' | 'shapeAware';
  puppetMode: 'addPin' | 'posePin';
  // === Strictly Additive PS & Animate Pro Tool Configs ===
  wandTolerance?: number; // 0..120 (0-5 exact pixel match)
  wandContiguous?: boolean;
  selectFeather?: number; // 0..20px Select & Mask feather
  selectShiftEdge?: number; // -8..8px Select & Mask expand/contract
  healMode?: 'remove' | 'spotHeal' | 'patch';
  healSize?: number;
  smudgeSize?: number;
  smudgeStrength?: number; // 0.1..0.95
  cloneSize?: number;
  cloneSource?: Point2D | null;
  mixerSize?: number;
  mixerWetness?: number; // 0..1
  mixerMix?: number; // 0..1
  gradientType?: 'linear' | 'radial';
  gradientEndColor?: string;
  polyLassoMode?: 'polygonal' | 'freehand';
  freeTransformPivotVisible?: boolean;
  freeTransformDistortMode?: boolean;
  freezeBrushSize?: number;
  freezeEraseMode?: boolean;
  autoSelectOnDraw?: boolean; // Automatically select drawn artwork & show 8-handle bounding box
  knifeKeepSide?: KnifeKeepSide;
  knifeSeparatePx?: number;
  animShapeType?: 'rect' | 'circle' | 'triangle' | 'star' | 'polygon' | 'line';
}

export interface StageViewSettings {
  zoom: number;
  panX: number;
  panY: number;
  rotation: number;
  showGrid: boolean;
  showSafeAreas: boolean;
  showStrokes: boolean;
  lightTable: boolean;
  cameraMask: boolean;
  checkerboardBg: boolean;
  renderAntialiasing: boolean;
  focalLength: number; // 3D camera perspective focal length (px)
}

export interface LibraryTemplate {
  id: string;
  name: string;
  category: 'Character' | 'Mouth' | 'Prop';
  phoneme?: string;
  strokes: VectorStroke[];
}

export interface AnimationScene {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  backgroundColor: string;
  palette: ColourPot[];
  layers: StudioLayer[];
  systemNodes: SystemNode[];
  connections: NodeConnection[];
  library: LibraryTemplate[];
  masterController?: MasterControllerState;
  layerComps?: LayerCompPreset[];
}

export const DEFAULT_TRANSFORM: Transform2D = {
  x: 0,
  y: 0,
  z: 0,
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
  rotation: 0,
  rotateX: 0,
  rotateY: 0,
  skewX: 0,
  skewY: 0,
  perspectiveX: 0,
  perspectiveY: 0,
  pivotX: 0,
  pivotY: 0,
  opacity: 1,
};

export const DEFAULT_EASING: EasingCurve = {
  type: 'easeInOut',
  x1: 0.42,
  y1: 0,
  x2: 0.58,
  y2: 1,
};

export const STUDIO_BRUSH_PRESETS: BrushPreset[] = [
  {
    id: 'solid-ink',
    name: 'Solid Ink',
    category: 'Harmony',
    texture: 'solid',
    size: 8,
    minSizeRatio: 0.2,
    smoothing: 0.55,
    opacity: 1,
    hardness: 1,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'gpen-manga',
    name: 'G-Pen Taper',
    category: 'Harmony',
    texture: 'gpen',
    size: 10,
    minSizeRatio: 0.08,
    smoothing: 0.65,
    opacity: 1,
    hardness: 1,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'technical-pen',
    name: 'Fluid Cleanup Pen',
    category: 'Animate',
    texture: 'technicalPen',
    size: 6,
    minSizeRatio: 0.65,
    smoothing: 0.8,
    opacity: 1,
    hardness: 1,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'rough-pencil',
    name: '2B Rough Pencil',
    category: 'Harmony',
    texture: 'pencilGrain',
    size: 7,
    minSizeRatio: 0.35,
    smoothing: 0.3,
    opacity: 0.85,
    hardness: 0.8,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'charcoal-stick',
    name: 'Charcoal Grain',
    category: 'Harmony',
    texture: 'charcoal',
    size: 20,
    minSizeRatio: 0.45,
    smoothing: 0.25,
    opacity: 0.78,
    hardness: 0.6,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'dry-bristle',
    name: 'Dry Bristle',
    category: 'Photoshop',
    texture: 'dryBristle',
    size: 16,
    minSizeRatio: 0.25,
    smoothing: 0.35,
    opacity: 0.9,
    hardness: 0.85,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'oil-impasto',
    name: 'Oil Impasto Paint',
    category: 'Photoshop',
    texture: 'oilImpasto',
    size: 24,
    minSizeRatio: 0.4,
    smoothing: 0.4,
    opacity: 0.92,
    hardness: 0.75,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'watercolor-wash',
    name: 'Watercolor Wash',
    category: 'Photoshop',
    texture: 'watercolor',
    size: 28,
    minSizeRatio: 0.5,
    smoothing: 0.45,
    opacity: 0.42,
    hardness: 0.45,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'soft-round',
    name: 'PS Soft Round',
    category: 'Photoshop',
    texture: 'softRound',
    size: 32,
    minSizeRatio: 0.55,
    smoothing: 0.5,
    opacity: 0.55,
    hardness: 0.25,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'soft-airbrush',
    name: 'Soft Airbrush',
    category: 'Photoshop',
    texture: 'airbrush',
    size: 40,
    minSizeRatio: 0.6,
    smoothing: 0.5,
    opacity: 0.35,
    hardness: 0.12,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'stipple-spray',
    name: 'Stipple Scatter',
    category: 'Photoshop',
    texture: 'stippleSpray',
    size: 26,
    minSizeRatio: 0.5,
    smoothing: 0.3,
    opacity: 0.85,
    hardness: 0.9,
    calligraphyAngle: 0,
    scatter: 0.65,
    usePressure: true,
  },
  {
    id: 'flat-calligraphy',
    name: 'Calligraphy Chisel',
    category: 'Harmony',
    texture: 'calligraphy',
    size: 18,
    minSizeRatio: 0.18,
    smoothing: 0.6,
    opacity: 1,
    hardness: 1,
    calligraphyAngle: 35,
    usePressure: true,
  },
];
