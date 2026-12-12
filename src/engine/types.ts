export type ArtSubLayerId = 'overlay' | 'line' | 'colour' | 'underlay';

export type WorkspaceView = 'camera' | 'drawing' | 'node' | 'xsheet';

export type ToolId =
  | 'select'
  | 'contour'
  | 'centerline'
  | 'brush'
  | 'pencil'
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
  | 'hand'
  | 'zoom'
  | 'rotateView';

export type BrushTextureId =
  | 'solid'
  | 'pencilGrain'
  | 'charcoal'
  | 'dryBristle'
  | 'watercolor'
  | 'airbrush'
  | 'calligraphy'
  | 'gpen';

export type PaintBucketMode = 'paint' | 'paintUnpainted' | 'repaint' | 'unpaint';
export type CloseGapLevel = 'none' | 'small' | 'medium' | 'large';
export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay' | 'lighter';
export type LayerType = 'drawing' | 'peg' | 'camera' | 'effect' | 'audio';
export type EffectType = 'blur' | 'shadow' | 'glow' | 'colorScale' | 'transparency';

export interface Point2D {
  x: number;
  y: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number; // 0.05 .. 1.0
  timestamp?: number;
  // Optional Bezier handles for Contour Editor / Pencil curves
  inHandle?: Point2D;
  outHandle?: Point2D;
}

export interface ColourPot {
  id: string;
  name: string;
  type: 'solid' | 'linearGradient' | 'radialGradient';
  color: string; // hex #RRGGBB
  alpha: number; // 0..1
  gradientEndColor?: string;
  gradientAngle?: number; // degrees
}

export interface VectorStroke {
  id: string;
  kind: 'brush' | 'pencil' | 'fill' | 'shape' | 'text' | 'gapCloser';
  colorId: string; // Linked to ColourPot.id (Harmony live palette linking!)
  fillColorId?: string; // Optional fill pot for closed shapes
  points: StrokePoint[];
  closed?: boolean;
  size: number;
  minSizeRatio: number; // 0..1 taper
  opacity: number; // 0..1
  texture: BrushTextureId;
  hardness: number; // 0..1
  calligraphyAngle?: number; // degrees
  lineCap?: 'round' | 'butt' | 'square';
  lineJoin?: 'round' | 'miter' | 'bevel';
  // Text specific fields
  text?: string;
  fontFamily?: string;
  fontWeight?: number;
  // Cached bounding box (optional)
  groupId?: string;
}

export interface DrawingArtLayers {
  overlay: VectorStroke[];
  line: VectorStroke[];
  colour: VectorStroke[];
  underlay: VectorStroke[];
}

export interface DrawingCell {
  id: string; // e.g., "1", "2", "mouth_A"
  name: string;
  art: DrawingArtLayers;
}

export interface Transform2D {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees
  skewX: number; // degrees
  pivotX: number;
  pivotY: number;
  opacity: number; // 0..1
}

export interface EasingCurve {
  type: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'step' | 'custom';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Keyframe {
  frame: number;
  transform: Transform2D;
  easing: EasingCurve;
  boneAngles?: Record<string, number>; // boneId -> animated angle delta (degrees)
}

export interface BoneNode {
  id: string;
  name: string;
  parentId: string | null;
  x: number; // rest pose root X in stage coordinates
  y: number; // rest pose root Y in stage coordinates
  endX: number; // rest pose tip X
  endY: number; // rest pose tip Y
  radius: number; // influence falloff radius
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
}

export interface StudioLayer {
  id: string;
  name: string;
  type: LayerType;
  parentId: string | null; // Peg hierarchy parent
  visible: boolean;
  locked: boolean;
  solo: boolean;
  collapsed?: boolean;
  colorTag: string;
  blendMode: BlendMode;
  // Exposure map: frameNumber (1-based) -> DrawingCell.id (or null for blank)
  exposures: Record<number, string>;
  // Drawing library for this layer (Drawing Substitution!)
  drawings: Record<string, DrawingCell>;
  // Keyframe animation track
  keyframes: Keyframe[];
  // Optional bone deformer chain
  bones: BoneNode[];
  // Optional effect config (if type === 'effect' or attached layer FX)
  effect?: LayerEffectConfig;
  // Optional audio data (if type === 'audio')
  audioDataUrl?: string;
  audioName?: string;
  audioPeaks?: number[];
  // Node view coordinates
  nodePos: Point2D;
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
  texture: BrushTextureId;
  size: number;
  minSizeRatio: number;
  smoothing: number; // 0..1
  opacity: number;
  hardness: number;
  calligraphyAngle: number;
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
  opacity: number;
  hardness: number;
  texture: BrushTextureId;
  calligraphyAngle: number;
  usePressure: boolean;
  autoFlatten: boolean;
  pencilSize: number;
  pencilCap: 'round' | 'butt' | 'square';
  shapeFillEnabled: boolean;
  paintMode: PaintBucketMode;
  closeGapLevel: CloseGapLevel;
  paintUsesLineArt: boolean;
  eraserSize: number;
  textContent: string;
  textFontSize: number;
  boneMode: 'setup' | 'pose';
}

export interface StageViewSettings {
  zoom: number;
  panX: number;
  panY: number;
  rotation: number; // desk rotation in degrees
  showGrid: boolean;
  showSafeAreas: boolean;
  showStrokes: boolean; // Harmony 'K' hotkey (reveals invisible strokes & gap closers)
  lightTable: boolean; // dims non-active layers
  cameraMask: boolean;
  checkerboardBg: boolean;
  renderAntialiasing: boolean;
}

export interface LibraryTemplate {
  id: string;
  name: string;
  category: 'Character' | 'Mouth' | 'Prop' | 'FX';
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
}

export const DEFAULT_TRANSFORM: Transform2D = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  skewX: 0,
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
    id: 'rough-pencil',
    name: '2B Rough Pencil',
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
    id: 'watercolor-wash',
    name: 'Watercolor Wash',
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
    id: 'soft-airbrush',
    name: 'Soft Airbrush',
    texture: 'airbrush',
    size: 36,
    minSizeRatio: 0.6,
    smoothing: 0.5,
    opacity: 0.38,
    hardness: 0.15,
    calligraphyAngle: 0,
    usePressure: true,
  },
  {
    id: 'flat-calligraphy',
    name: 'Calligraphy Chisel',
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
