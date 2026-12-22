import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Layers,
  Palette,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import { ExportModal } from './components/ExportModal';
import { GraphEditorView } from './components/GraphEditorView';
import { MWPTransformHud } from './components/MWPTransformHud';
import { NodeView } from './components/NodeView';
import { ProStudioPanel } from './components/ProStudioPanel';
import { InspectorTab, RightInspector } from './components/RightInspector';
import { SceneSettingsModal } from './components/SceneSettingsModal';
import { Stage3DView } from './components/Stage3DView';
import { StageCanvas } from './components/StageCanvas';
import { TimelinePanel } from './components/TimelinePanel';
import { ToolDock } from './components/ToolDock';
import { TopBar } from './components/TopBar';
import { XsheetView } from './components/XsheetView';
import { findClosestView360 } from './engine/animstudio/math';
import {
  applyMWPToVectorStrokes,
  initialMWPState,
  MeshWarpPuppetState,
} from './engine/animstudio/meshPuppetWrapEngine';
import { computeVectorBoolean } from './engine/booleanEngine';
import {
  computeBreakdownKeyframe,
  createEnvelopeFromBounds,
  createMeshWarpGrid,
} from './engine/deformers';
import { createBlankScene, createDemoScene } from './engine/demoScene';
import { bakeSecondaryMotionKeyframes } from './engine/ikSolver';
import { upsertLayerKeyframe } from './engine/keyframeEngine';
import {
  cutStrokesByLasso,
  evaluateLayerStateAtFrame,
  getExposedDrawingId,
  getStrokesBounds,
} from './engine/math';
import { computeVectorPaintFill } from './engine/paintBucket';
import {
  applyGroupToDrawingStrokes,
  linkFillWithNearbyOutlines,
} from './engine/selectionCohesion';
import { ArcDeformConfig } from './engine/types';
import { separateRasterLayerByMask } from './engine/proCanvasActions';
import {
  applyLayerCompToScene,
  buildClippingMaskEyeballRigLayers,
  buildPrestonBlairMouthCells,
  convertStrokesToSmartObjectLayer,
  createLayerCompSnapshot,
  cropSceneAndLayers,
  mapAudioPeaksToPhonemes,
  mapTextToPhonemeTimeline,
} from './engine/proToolsEngine';
import { loadSceneAsync, saveSceneAsync } from './engine/projectStore';
import { getCachedImage, PixelSelectionMask } from './engine/rasterEngine';
import {
  exportCurrentFramePng,
  exportSceneJson,
  exportSceneVideo,
  exportSpriteSheetPng,
  loadSceneFromLocalStorage,
} from './engine/storage';
import {
  AdjustmentKind,
  AdjustmentLayerConfig,
  AnimationScene,
  BlendMode,
  BoneNode,
  BooleanOpType,
  BrushPreset,
  ColourPot,
  CurveDeformerPose,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  DeformerType,
  DrawingCell,
  EasingCurve,
  LayerCompPreset,
  LibraryTemplate,
  MasterControllerState,
  OnionSkinConfig,
  Point2D,
  PuppetPin,
  STUDIO_BRUSH_PRESETS,
  StageViewSettings,
  StudioLayer,
  ToolConfig,
  ToolId,
  Transform2D,
  VectorStroke,
  WorkspaceView,
} from './engine/types';
import {
  buildClosedGapFillStrokes,
  extractSelectedDrawingFor3DSpace,
  mergeLassoSelectedIntoSingleObject,
  returnLayerToFlat2D,
} from './engine/vfxAndObjects';

type MobileSheet = null | 'tools' | 'tool' | 'colour' | 'timeline' | 'layer' | 'proStudio';

const MAX_HISTORY = 50;

export default function App() {
  const [scene, setScene] = useState<AnimationScene>(() => {
    if (typeof window !== 'undefined') {
      const saved = loadSceneFromLocalStorage();
      if (saved) return saved;
    }
    return createDemoScene();
  });

  const [historyPast, setHistoryPast] = useState<AnimationScene[]>([]);
  const [historyFuture, setHistoryFuture] = useState<AnimationScene[]>([]);

  const [currentFrame, setCurrentFrame] = useState<number>(1);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('camera');
  const [activeLayerId, setActiveLayerId] = useState<string>(() => {
    const foxBody = scene.layers.find((l) => l.id === 'layer-fox-body');
    if (foxBody) return foxBody.id;
    const firstDrawing = scene.layers.find((l) => l.type === 'drawing');
    return firstDrawing?.id ?? scene.layers[0]?.id ?? '';
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [loopPlayback, setLoopPlayback] = useState(true);
  const [autoRecordMode, setAutoRecordMode] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('tool');
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    try {
      return window.localStorage.getItem('toonse_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }
    try {
      window.localStorage.setItem('toonse_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedBoneId, setSelectedBoneId] = useState<string | null>(null);
  // === Strictly Additive Pro Studio States ===
  const [proStudioOpen, setProStudioOpen] = useState(false);
  const [activeSelectionMask, setActiveSelectionMask] = useState<PixelSelectionMask | null>(null);
  const [activeSelectionMaskUrl, setActiveSelectionMaskUrl] = useState<string | null>(null);
  const [activeSelectionPolygon, setActiveSelectionPolygon] = useState<Point2D[]>([]);
  const [cropBox, setCropBox] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [mwpState2D, setMwpState2D] = useState<MeshWarpPuppetState>(initialMWPState);
  const mwpBaseline2DRef = useRef<{
    layerId: string;
    frame: number;
    cellId: string;
    art: DrawingCell['art'];
  } | null>(null);

  const [toolConfig, setToolConfig] = useState<ToolConfig>(() => {
    const preset = STUDIO_BRUSH_PRESETS[1]; // G-Pen Taper default
    return {
      activeTool: 'brush',
      activeSubLayer: 'line',
      activeColorId: scene.palette[0]?.id ?? 'pot-ink',
      brushPresetId: preset.id,
      brushSize: preset.size,
      minSizeRatio: preset.minSizeRatio,
      smoothing: preset.smoothing,
      stabilizer: 0.25,
      opacity: preset.opacity,
      hardness: preset.hardness,
      texture: preset.texture,
      calligraphyAngle: preset.calligraphyAngle,
      scatter: preset.scatter ?? 0.5,
      usePressure: true,
      autoFlatten: false,
      symmetry: 'off',
      pencilSize: 5,
      pencilCap: 'round',
      shapeFillEnabled: false,
      paintMode: 'paint',
      closeGapLevel: 'medium',
      paintUsesLineArt: true,
      eraserSize: 22,
      liquifyMode: 'push',
      liquifyRadius: 75,
      liquifyStrength: 0.65,
      textContent: 'ToonSe',
      textFontSize: 42,
      boneMode: 'pose',
      boneKind: 'shapeAware',
      puppetMode: 'addPin',
      autoSelectOnDraw: true,
    };
  });

  const [viewSettings, setViewSettings] = useState<StageViewSettings>({
    zoom: 0.65,
    panX: 0,
    panY: 0,
    rotation: 0,
    showGrid: false,
    showSafeAreas: false,
    showStrokes: false,
    lightTable: false,
    cameraMask: true,
    checkerboardBg: false,
    renderAntialiasing: true,
    focalLength: 900,
  });

  const [onionSkin, setOnionSkin] = useState<OnionSkinConfig>({
    enabled: false,
    prevFrames: 2,
    nextFrames: 2,
    opacity: 0.35,
    tintMode: 'redGreen',
    shiftAndTraceEnabled: false,
    shiftOffsetX: 0,
    shiftOffsetY: 0,
    shiftRotation: 0,
  });

  const toastTimerRef = useRef<number | null>(null);
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const lastRiggedRef = useRef<{ layerId: string; boneId: string } | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 2400);
  }, []);

  // Async IndexedDB hydration for large projects (supports 100k+ drawings without blocking startup)
  useEffect(() => {
    let cancelled = false;
    void loadSceneAsync().then((stored) => {
      if (!cancelled && stored) {
        setScene(stored);
        const first2D = stored.layers.find((l) => l.type === 'drawing' && !l.in3DSpace);
        if (first2D) setActiveLayerId(first2D.id);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced non-blocking IndexedDB autosave (zero main-thread jank on massive scenes)
  useEffect(() => {
    const id = window.setTimeout(() => {
      void saveSceneAsync(scene);
    }, 900);
    return () => window.clearTimeout(id);
  }, [scene]);

  // O(1) structural-sharing undoable scene mutation (zero deep JSON clone overhead — scales to 100k drawings!)
  const commitSceneChange = useCallback(
    (updater: (prev: AnimationScene) => AnimationScene, recordHistory = true) => {
      setScene((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordHistory) {
          setHistoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), prev]);
          setHistoryFuture([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setScene((cur) => {
        setHistoryFuture((f) => [cur, ...f.slice(0, MAX_HISTORY - 1)]);
        return previous;
      });
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setScene((cur) => {
        setHistoryPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cur]);
        return next;
      });
      return future.slice(1);
    });
  }, []);

  // Strict 2D <-> 3D Workspace Switching: NEVER link 2D canvas and 3D Space layers!
  const handleChangeWorkspaceView = useCallback(
    (nextView: WorkspaceView) => {
      setWorkspaceView(nextView);
      if (nextView === 'camera' || nextView === 'drawing') {
        const cur = scene.layers.find((l) => l.id === activeLayerId);
        if (!cur || cur.in3DSpace) {
          const fallback2D =
            scene.layers.find((l) => l.type === 'drawing' && !l.in3DSpace) ??
            scene.layers.find((l) => !l.in3DSpace);
          if (fallback2D) {
            setActiveLayerId(fallback2D.id);
            setSelectedStrokeIds([]);
          }
        }
      } else if (nextView === 'stage3d') {
        const cur = scene.layers.find((l) => l.id === activeLayerId);
        if (!cur || !cur.in3DSpace) {
          const first3D = scene.layers.find(
            (l) => (l.type === 'drawing' || l.type === 'image') && l.in3DSpace
          );
          if (first3D) {
            setActiveLayerId(first3D.id);
            setSelectedStrokeIds([]);
          }
        }
      }
    },
    [activeLayerId, scene.layers]
  );

  // Playback loop + Audio sync
  useEffect(() => {
    if (!isPlaying) {
      audioElementsRef.current.forEach((a) => a.pause());
      return;
    }

    // Start any audio layers synced to currentFrame
    scene.layers
      .filter((l) => l.type === 'audio' && l.visible && l.audioDataUrl)
      .forEach((l) => {
        let el = audioElementsRef.current.get(l.id);
        if (!el) {
          el = new Audio(l.audioDataUrl);
          audioElementsRef.current.set(l.id, el);
        }
        el.currentTime = Math.max(0, (currentFrame - 1) / scene.fps);
        el.play().catch(() => {});
      });

    const intervalMs = Math.max(16, Math.round(1000 / scene.fps));
    const timer = window.setInterval(() => {
      setCurrentFrame((prev) => {
        if (prev >= scene.totalFrames) {
          if (loopPlayback) return 1;
          setIsPlaying(false);
          return scene.totalFrames;
        }
        return prev + 1;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, scene.fps, scene.totalFrames, loopPlayback]);

  const activeLayer = useMemo(
    () => scene.layers.find((l) => l.id === activeLayerId) ?? scene.layers[0],
    [scene.layers, activeLayerId]
  );

  const activeColorHex = useMemo(
    () => scene.palette.find((p) => p.id === toolConfig.activeColorId)?.color ?? '#3B82F6',
    [scene.palette, toolConfig.activeColorId]
  );

  // Ensure drawing cell exists on (layerId, frame) and apply mutation
  const handleCommitDrawingMutation = useCallback(
    (layerId: string, frame: number, mutator: (cell: DrawingCell) => DrawingCell) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.type !== 'drawing' || layer.locked) return layer;
          let cellId = getExposedDrawingId(layer, frame);
          let drawings = { ...layer.drawings };
          let exposures = { ...layer.exposures };

          if (!cellId || !drawings[cellId]) {
            cellId = String(Object.keys(drawings).length + 1);
            drawings[cellId] = {
              id: cellId,
              name: `Drawing_${cellId}`,
              art: { overlay: [], line: [], colour: [], underlay: [] },
            };
            exposures[frame] = cellId;
          }

          drawings[cellId] = mutator(drawings[cellId]);
          return { ...layer, drawings, exposures };
        }),
      }));
    },
    [commitSceneChange]
  );

  // Upsert keyframe transform or bone angles at current frame (always auto-anchors Frame 1 so animation visibly plays!)
  const handleUpdateLayerKeyframe = useCallback(
    (
      layerId: string,
      frame: number,
      updater: (prevTransform: Transform2D, prevBones: Record<string, number>) => {
        transform?: Partial<Transform2D>;
        boneAngles?: Record<string, number>;
      }
    ) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.locked) return layer;
          const evaluated = evaluateLayerStateAtFrame(layer.keyframes, frame);
          const patch = updater(evaluated.transform, evaluated.boneAngles);
          return upsertLayerKeyframe(layer, frame, patch, { anchorFrameOne: true });
        }),
      }), false);
    },
    [commitSceneChange]
  );

  // Record / Add full keyframe at currentFrame (captures transform + bones + all deformers, auto-anchors Frame 1!)
  const handleInsertKeyframe = useCallback(() => {
    if (!activeLayer || activeLayer.locked) return;
    let totalKfs = activeLayer.keyframes.length;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        const nextLayer = upsertLayerKeyframe(
          layer,
          currentFrame,
          {},
          { anchorFrameOne: true, snapshotDeformers: true }
        );
        totalKfs = nextLayer.keyframes.length;
        return nextLayer;
      }),
    }));
    showToast(`Recorded keyframe at Frame ${currentFrame} (${totalKfs} KFs)`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  // Auto-Record Mode helper: record current frame's keyframe and jump +6 frames ready for the next pose!
  const handleRecordKeyframeAndStep = useCallback(() => {
    if (!activeLayer || activeLayer.locked) return;
    const step = 6;
    const nextFrame = currentFrame + step;
    commitSceneChange((prev) => ({
      ...prev,
      totalFrames: Math.max(prev.totalFrames, nextFrame),
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        return upsertLayerKeyframe(
          layer,
          currentFrame,
          {},
          { anchorFrameOne: true, snapshotDeformers: true }
        );
      }),
    }));
    setCurrentFrame(nextFrame);
    showToast(`Recorded KF at F${currentFrame} → moved to F${nextFrame} (move/pose to animate)`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleToggleStopMotionKeyframe = useCallback(() => {
    if (!activeLayer || activeLayer.locked) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        const idx = layer.keyframes.findIndex((k) => k.frame === currentFrame);
        const evalState = evaluateLayerStateAtFrame(layer.keyframes, currentFrame);
        const nextKfs = [...layer.keyframes];
        if (idx >= 0) {
          const isStep = nextKfs[idx].easing.type === 'step';
          nextKfs[idx] = {
            ...nextKfs[idx],
            easing: isStep ? { ...DEFAULT_EASING } : { type: 'step', x1: 0, y1: 0, x2: 1, y2: 1 },
          };
        } else {
          nextKfs.push({
            frame: currentFrame,
            transform: evalState.transform,
            boneAngles: evalState.boneAngles,
            easing: { type: 'step', x1: 0, y1: 0, x2: 1, y2: 1 },
          });
          nextKfs.sort((a, b) => a.frame - b.frame);
        }
        return { ...layer, keyframes: nextKfs };
      }),
    }));
    showToast('Toggled Stop-Motion / Motion Keyframe');
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleToggleShapeTween = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        const idx = layer.keyframes.findIndex((k) => k.frame === currentFrame);
        const evalState = evaluateLayerStateAtFrame(layer.keyframes, currentFrame);
        const nextKfs = [...layer.keyframes];
        if (idx >= 0) {
          nextKfs[idx] = { ...nextKfs[idx], shapeTween: !nextKfs[idx].shapeTween };
        } else {
          nextKfs.push({
            frame: currentFrame,
            transform: evalState.transform,
            boneAngles: evalState.boneAngles,
            easing: { ...DEFAULT_EASING },
            shapeTween: true,
          });
          nextKfs.sort((a, b) => a.frame - b.frame);
        }
        return { ...layer, keyframes: nextKfs };
      }),
    }));
    showToast(`Toggled Shape Morph Tween on Frame ${currentFrame}`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleUpdateDeformerKeyframe = useCallback(
    (
      layerId: string,
      frame: number,
      patch: {
        curvePose?: CurveDeformerPose;
        envelopePoints?: Point2D[];
        meshVertices?: Point2D[];
        puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
      }
    ) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.locked) return layer;
          return upsertLayerKeyframe(layer, frame, patch, { anchorFrameOne: true });
        }),
      }), false);
    },
    [commitSceneChange]
  );

  const handleInitLayerDeformer = useCallback(
    (layerId: string, kind: 'curve' | 'envelope' | 'mesh', gridSize = 3) => {
      const targetIds = selectedStrokeIds.length > 0 ? [...selectedStrokeIds] : null;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.locked || (layer.type !== 'drawing' && layer.type !== 'image')) return layer;
          const cellId = getExposedDrawingId(layer, currentFrame);
          const cell = cellId ? layer.drawings[cellId] : undefined;
          const allStrokes = cell
            ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
            : [];
          const scopedStrokes =
            targetIds && targetIds.length > 0
              ? allStrokes.filter((s) => targetIds.includes(s.id))
              : allStrokes;
          const boundsSource = scopedStrokes.length > 0 ? scopedStrokes : allStrokes;
          const bounds =
            layer.type === 'image'
              ? {
                  minX: 0,
                  minY: 0,
                  maxX: layer.imageWidth || prev.width,
                  maxY: layer.imageHeight || prev.height,
                  width: layer.imageWidth || prev.width,
                  height: layer.imageHeight || prev.height,
                  cx: (layer.imageWidth || prev.width) * 0.5,
                  cy: (layer.imageHeight || prev.height) * 0.5,
                }
              : getStrokesBounds(boundsSource) ?? {
                  minX: prev.width * 0.35,
                  minY: prev.height * 0.25,
                  maxX: prev.width * 0.65,
                  maxY: prev.height * 0.75,
                  width: prev.width * 0.3,
                  height: prev.height * 0.5,
                  cx: prev.width * 0.5,
                  cy: prev.height * 0.5,
                };

          const deformerTargetStrokeIds =
            layer.type === 'drawing' && scopedStrokes.length > 0 && targetIds ? targetIds : null;

          if (kind === 'curve') {
            const p0 = { x: bounds.cx, y: bounds.maxY };
            const p1 = { x: bounds.cx, y: bounds.minY };
            const c0 = { x: bounds.cx, y: bounds.maxY - (bounds.maxY - bounds.minY) * 0.33 };
            const c1 = { x: bounds.cx, y: bounds.minY + (bounds.maxY - bounds.minY) * 0.33 };
            return {
              ...layer,
              deformerMode: 'curve',
              deformerTargetStrokeIds,
              curveDeformer: {
                id: `curve_${Date.now().toString(36)}`,
                restP0: p0,
                restC0: c0,
                restC1: c1,
                restP1: p1,
                radius: Math.max(120, Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.75),
              },
              keyframes: layer.keyframes.map((k) => ({ ...k, curvePose: undefined })),
            };
          }
          if (kind === 'envelope') {
            return {
              ...layer,
              deformerMode: 'envelope',
              deformerTargetStrokeIds,
              envelopeDeformer: createEnvelopeFromBounds(bounds),
              keyframes: layer.keyframes.map((k) => ({ ...k, envelopePoints: undefined })),
            };
          }
          return {
            ...layer,
            deformerMode: 'meshWarp',
            deformerTargetStrokeIds,
            meshWarp: createMeshWarpGrid(bounds, gridSize, gridSize),
            keyframes: layer.keyframes.map((k) => ({ ...k, meshVertices: undefined })),
          };
        }),
      }));
    },
    [commitSceneChange, currentFrame, selectedStrokeIds]
  );

  // === CROSS-DRAWING PERMANENT BONE RIGGING (Parent -> Child That Cannot Detach) ===
  const handlePlaceRigBone = useCallback(
    (layerId: string, bone: BoneNode, selStrokeIds: string[]) => {
      const targetLayer = scene.layers.find((l) => l.id === layerId);
      if (!targetLayer || targetLayer.locked) return;

      // Helper to verify adding parentId won't create a cycle
      const isAncestor = (candidateAncestorId: string, childId: string): boolean => {
        let cur: string | null = candidateAncestorId;
        const seen = new Set<string>();
        while (cur && !seen.has(cur)) {
          if (cur === childId) return true;
          seen.add(cur);
          cur = scene.layers.find((l) => l.id === cur)?.parentId ?? null;
        }
        return false;
      };

      // Case A: Active drawing already has bones AND user selected newly drawn strokes alongside other strokes ->
      // automatically separate the newly drawn part into a permanently-rigged child Drawing layer!
      if (targetLayer.type === 'drawing' && targetLayer.bones.length > 0 && selStrokeIds.length > 0) {
        const cellId = getExposedDrawingId(targetLayer, currentFrame);
        const cell = cellId ? targetLayer.drawings[cellId] : undefined;
        if (cell) {
          const allStrokes = [
            ...cell.art.underlay,
            ...cell.art.colour,
            ...cell.art.line,
            ...cell.art.overlay,
          ];
          const selSet = new Set(selStrokeIds);
          const selectedCount = allStrokes.filter((s) => selSet.has(s.id)).length;
          if (selectedCount > 0 && selectedCount < allStrokes.length) {
            const childId = `layer_rig_${Date.now().toString(36)}`;
            const partNum = scene.layers.filter((l) => l.type === 'drawing').length + 1;
            const parentBoneId =
              lastRiggedRef.current?.layerId === layerId
                ? lastRiggedRef.current.boneId
                : targetLayer.bones[targetLayer.bones.length - 1].id;
            const childArt = {
              overlay: cell.art.overlay.filter((s) => selSet.has(s.id)),
              line: cell.art.line.filter((s) => selSet.has(s.id)),
              colour: cell.art.colour.filter((s) => selSet.has(s.id)),
              underlay: cell.art.underlay.filter((s) => selSet.has(s.id)),
            };
            const childExposures: Record<number, string> = {};
            for (let f = 1; f <= scene.totalFrames; f++) childExposures[f] = '1';

            const childLayer: StudioLayer = {
              id: childId,
              name: `Drawing_Part_${partNum}`,
              type: 'drawing',
              parentId: targetLayer.id,
              rigParentBoneId: parentBoneId,
              rigLocked: true,
              rigJointLocal: { x: bone.x, y: bone.y },
              visible: true,
              locked: false,
              solo: false,
              colorTag: '#F59E0B',
              blendMode: 'source-over',
              exposures: childExposures,
              drawings: {
                '1': { id: '1', name: `Drawing_Part_${partNum}`, art: childArt },
              },
              keyframes: [
                {
                  frame: 1,
                  transform: { ...DEFAULT_TRANSFORM, pivotX: bone.x, pivotY: bone.y },
                  easing: { ...DEFAULT_EASING },
                },
              ],
              bones: [{ ...bone, parentId: null }],
              nodePos: { x: targetLayer.nodePos.x + 170, y: targetLayer.nodePos.y + 40 },
            };

            commitSceneChange((prev) => ({
              ...prev,
              layers: [
                childLayer,
                ...prev.layers.map((l) => {
                  if (l.id !== layerId || !cellId || !l.drawings[cellId]) return l;
                  const c = l.drawings[cellId];
                  return {
                    ...l,
                    drawings: {
                      ...l.drawings,
                      [cellId]: {
                        ...c,
                        art: {
                          overlay: c.art.overlay.filter((s) => !selSet.has(s.id)),
                          line: c.art.line.filter((s) => !selSet.has(s.id)),
                          colour: c.art.colour.filter((s) => !selSet.has(s.id)),
                          underlay: c.art.underlay.filter((s) => !selSet.has(s.id)),
                        },
                      },
                    },
                  };
                }),
              ],
              connections: [
                ...prev.connections,
                {
                  id: `conn_rig_${Date.now().toString(36)}`,
                  fromNodeId: targetLayer.id,
                  toNodeId: childId,
                  portIndex: 0,
                },
              ],
            }));
            lastRiggedRef.current = { layerId: childId, boneId: bone.id };
            setActiveLayerId(childId);
            setSelectedStrokeIds([]);
            showToast(`Rigged ${childLayer.name} permanently to ${targetLayer.name} (Child-Parent Locked)`);
            return;
          }
        }
      }

      // Case B: User placed a bone on Drawing B after previously placing a bone on Drawing A ->
      // instantly rig Drawing B as a permanently-attached child of Drawing A's bone!
      const prevRig = lastRiggedRef.current;
      const prevRigLayer =
        prevRig && prevRig.layerId !== layerId
          ? scene.layers.find((l) => l.id === prevRig.layerId && l.bones.length > 0)
          : undefined;

      if (prevRig && prevRigLayer && !isAncestor(prevRigLayer.id, layerId)) {
        const parentBoneId = prevRigLayer.bones.some((b) => b.id === prevRig.boneId)
          ? prevRig.boneId
          : prevRigLayer.bones[prevRigLayer.bones.length - 1].id;

        commitSceneChange((prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== layerId) return l;
            const nextKfs =
              l.keyframes.length > 0
                ? l.keyframes.map((k, idx) =>
                    idx === 0
                      ? { ...k, transform: { ...k.transform, pivotX: bone.x, pivotY: bone.y } }
                      : k
                  )
                : [
                    {
                      frame: 1,
                      transform: { ...DEFAULT_TRANSFORM, pivotX: bone.x, pivotY: bone.y },
                      easing: { ...DEFAULT_EASING },
                    },
                  ];
            return {
              ...l,
              parentId: prevRigLayer.id,
              rigParentBoneId: parentBoneId,
              rigLocked: true,
              rigJointLocal: { x: bone.x, y: bone.y },
              bones: [...l.bones, { ...bone, parentId: l.bones.length === 0 ? null : bone.parentId }],
              keyframes: nextKfs,
            };
          }),
          connections: prev.connections.some(
            (c) => c.fromNodeId === prevRigLayer.id && c.toNodeId === layerId
          )
            ? prev.connections
            : [
                ...prev.connections,
                {
                  id: `conn_rig_${Date.now().toString(36)}`,
                  fromNodeId: prevRigLayer.id,
                  toNodeId: layerId,
                  portIndex: 0,
                },
              ],
        }));
        lastRiggedRef.current = { layerId, boneId: bone.id };
        showToast(
          `Rigged "${targetLayer.name}" as permanent child of "${prevRigLayer.name}" — cannot detach!`
        );
        return;
      }

      // Case C: First bone on a drawing (or extending bone chain on the same drawing)
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === layerId ? { ...l, bones: [...l.bones, bone] } : l
        ),
      }));
      lastRiggedRef.current = { layerId, boneId: bone.id };
      showToast(
        `Placed ${bone.name} on "${targetLayer.name}" — select another drawing & tap to rig permanently!`
      );
    },
    [commitSceneChange, currentFrame, scene.layers, scene.totalFrames, showToast]
  );

  // === ONE-TAP COLOR FILL TO CLOSED/GAPPED SHAPE ===
  const handleOneTapFillSelected = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) {
      showToast(activeLayer?.locked ? 'Layer is locked' : 'Select a Drawing layer to fill');
      return;
    }
    const cellId = getExposedDrawingId(activeLayer, currentFrame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;
    if (!cell) {
      showToast('Draw a shape first to 1-Tap Fill');
      return;
    }
    const allStrokes = [
      ...cell.art.underlay,
      ...cell.art.colour,
      ...cell.art.line,
      ...cell.art.overlay,
    ];
    const targetStrokes =
      selectedStrokeIds.length > 0
        ? allStrokes.filter((s) => selectedStrokeIds.includes(s.id))
        : allStrokes;
    const bounds = getStrokesBounds(targetStrokes.length > 0 ? targetStrokes : allStrokes);
    if (!bounds) {
      showToast('Draw a shape first to 1-Tap Fill');
      return;
    }

    const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
    const closeLevel = toolConfig.closeGapLevel === 'none' ? 'medium' : toolConfig.closeGapLevel;
    // Try center first, then a few interior offsets in case a stroke crosses exact center
    const candidates: Point2D[] = [
      { x: bounds.cx, y: bounds.cy },
      { x: bounds.cx + bounds.width * 0.14, y: bounds.cy },
      { x: bounds.cx - bounds.width * 0.14, y: bounds.cy },
      { x: bounds.cx, y: bounds.cy + bounds.height * 0.14 },
      { x: bounds.cx, y: bounds.cy - bounds.height * 0.14 },
    ];

    let fillStroke: VectorStroke | null = null;
    for (const pt of candidates) {
      fillStroke = computeVectorPaintFill({
        sceneWidth: scene.width,
        sceneHeight: scene.height,
        clickPoint: pt,
        drawing: cell,
        paletteMap,
        fillColorId: toolConfig.activeColorId,
        closeGapLevel: closeLevel,
        includeLineArt: true,
        activeSubLayer: 'colour',
      });
      if (fillStroke) break;
    }

    if (fillStroke) {
      handleCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
        ...c,
        art: { ...c.art, colour: [...c.art.colour, fillStroke!] },
      }));
      showToast('1-Tap Filled closed/gapped region on Colour Art');
    } else {
      showToast('Shape is wide open — draw a closer loop or raise Close Gap');
    }
  }, [
    activeLayer,
    currentFrame,
    handleCommitDrawingMutation,
    scene.height,
    scene.palette,
    scene.width,
    selectedStrokeIds,
    showToast,
    toolConfig.activeColorId,
    toolConfig.closeGapLevel,
  ]);

  const handleRenameLayer = useCallback(
    (layerId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, name: clean } : l)),
      }), false);
    },
    [commitSceneChange]
  );

  const handleRenameDrawingCell = useCallback(
    (layerId: string, drawingId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      commitSceneChange(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== layerId || !l.drawings[drawingId]) return l;
            return {
              ...l,
              drawings: {
                ...l.drawings,
                [drawingId]: { ...l.drawings[drawingId], name: clean },
              },
            };
          }),
        }),
        false
      );
      showToast(`Renamed drawing to "${clean}"`);
    },
    [commitSceneChange, showToast]
  );

  const handleResetLayerTransform = useCallback(() => {
    if (!activeLayer || activeLayer.locked) return;
    handleUpdateLayerKeyframe(activeLayer.id, currentFrame, (prevT) => ({
      transform: {
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        rotateX: 0,
        rotateY: 0,
        scaleX: 1,
        scaleY: 1,
        skewX: 0,
        skewY: 0,
        perspectiveX: 0,
        perspectiveY: 0,
        pivotX: prevT.pivotX,
        pivotY: prevT.pivotY,
      },
    }));
    showToast(`Reset transform on "${activeLayer.name}"`);
  }, [activeLayer, currentFrame, handleUpdateLayerKeyframe, showToast]);

  const handleAddPuppetPin = useCallback(
    (layerId: string, pin: PuppetPin) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === layerId && !l.locked
            ? { ...l, deformerMode: 'puppetWarp', puppetPins: [...(l.puppetPins ?? []), pin] }
            : l
        ),
      }));
    },
    [commitSceneChange]
  );

  const handleResetLayerDeformerPose = useCallback(
    (kind: 'curve' | 'envelope' | 'mesh' | 'puppet') => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id || l.locked) return l;
          return {
            ...l,
            keyframes: l.keyframes.map((k) => {
              if (k.frame !== currentFrame) return k;
              if (kind === 'curve') return { ...k, curvePose: undefined };
              if (kind === 'envelope') return { ...k, envelopePoints: undefined };
              if (kind === 'mesh') return { ...k, meshVertices: undefined };
              return { ...k, puppetPinOffsets: {} };
            }),
          };
        }),
      }));
      showToast(`Reset ${kind} deformer pose`);
    },
    [activeLayer, commitSceneChange, currentFrame, showToast]
  );

  const handleRemoveLayerDeformer = useCallback(
    (kind: 'curve' | 'envelope' | 'mesh' | 'puppet') => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id || l.locked) return l;
          if (kind === 'curve') return { ...l, curveDeformer: null };
          if (kind === 'envelope') return { ...l, envelopeDeformer: null };
          if (kind === 'mesh') return { ...l, meshWarp: null };
          return { ...l, puppetPins: [] };
        }),
      }));
      showToast(`Removed ${kind} deformer`);
    },
    [activeLayer, commitSceneChange, showToast]
  );

  const handleApplyBreakdownPose = useCallback(
    (biasWeight: number) => {
      if (!activeLayer || activeLayer.locked) return;
      const breakdownKf = computeBreakdownKeyframe(activeLayer.keyframes, currentFrame, biasWeight);
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id || l.locked) return l;
          const filtered = l.keyframes.filter((k) => k.frame !== currentFrame);
          return {
            ...l,
            keyframes: [...filtered, breakdownKf].sort((a, b) => a.frame - b.frame),
          };
        }),
      }));
      showToast(`Applied ${Math.round(biasWeight * 100)}% breakdown pose on F${currentFrame}`);
    },
    [activeLayer, commitSceneChange, currentFrame, showToast]
  );

  const handleUpdateMasterController = useCallback((patch: Partial<MasterControllerState>) => {
    setScene((prev) => ({
      ...prev,
      masterController: {
        enabled: prev.masterController?.enabled ?? false,
        name: prev.masterController?.name ?? 'Rig_XY',
        targetLayerId: prev.masterController?.targetLayerId ?? prev.layers[0]?.id ?? '',
        x: prev.masterController?.x ?? 0,
        y: prev.masterController?.y ?? 0,
        screenPos: prev.masterController?.screenPos ?? { x: 14, y: 14 },
        ...patch,
      },
    }));
  }, []);

  const handleCreateBlankDrawing = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        const nextNum = Object.keys(layer.drawings).length + 1;
        const id = String(nextNum);
        const newCell: DrawingCell = {
          id,
          name: `Drawing_${id}`,
          art: { overlay: [], line: [], colour: [], underlay: [] },
        };
        return {
          ...layer,
          drawings: { ...layer.drawings, [id]: newCell },
          exposures: { ...layer.exposures, [currentFrame]: id },
        };
      }),
    }));
    showToast(`Created blank drawing on Frame ${currentFrame}`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleDuplicateDrawing = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        const srcId = getExposedDrawingId(layer, currentFrame);
        const srcCell = srcId ? layer.drawings[srcId] : undefined;
        const nextId = String(Object.keys(layer.drawings).length + 1);
        const clonedArt = srcCell
          ? JSON.parse(JSON.stringify(srcCell.art))
          : { overlay: [], line: [], colour: [], underlay: [] };
        return {
          ...layer,
          drawings: {
            ...layer.drawings,
            [nextId]: { id: nextId, name: `Drawing_${nextId}`, art: clonedArt },
          },
          exposures: { ...layer.exposures, [currentFrame]: nextId },
        };
      }),
    }));
    showToast(`Duplicated drawing cell on Frame ${currentFrame}`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleExtendExposure = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id || layer.locked) return layer;
        // Find latest exposed drawing before currentFrame
        let sourceId: string | null = null;
        for (let f = currentFrame; f >= 1; f--) {
          if (layer.exposures[f]) {
            sourceId = layer.exposures[f];
            break;
          }
        }
        if (!sourceId) return layer;
        const nextExp = { ...layer.exposures };
        for (let f = 1; f <= currentFrame; f++) {
          if (!nextExp[f]) nextExp[f] = sourceId;
        }
        nextExp[currentFrame] = sourceId;
        return { ...layer, exposures: nextExp };
      }),
    }));
    showToast(`Extended exposure to Frame ${currentFrame}`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleCreateColourArtFromLineArt = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
    handleCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => {
      const gapLines: VectorStroke[] = cell.art.line
        .filter((s) => s.kind !== 'fill' && s.kind !== 'text')
        .map((s, idx) => ({
          ...s,
          id: `ca_src_${Date.now().toString(36)}_${idx}`,
          kind: 'gapCloser',
          size: 2,
        }));
      return {
        ...cell,
        art: {
          ...cell.art,
          colour: [...cell.art.colour, ...gapLines],
        },
      };
    });
    setToolConfig((c) => ({ ...c, activeSubLayer: 'colour' }));
    showToast('Generated Colour Art strokes from Line Art');
  }, [activeLayer, currentFrame, handleCommitDrawingMutation, showToast]);

  const handleAddDrawingLayer = useCallback(() => {
    const newId = `layer_draw_${Date.now().toString(36)}`;
    const count = scene.layers.filter((l) => l.type === 'drawing').length + 1;
    const exposures: Record<number, string> = {};
    for (let f = 1; f <= scene.totalFrames; f++) exposures[f] = '1';

    const newLayer: StudioLayer = {
      id: newId,
      name: `Drawing_${count}`,
      type: 'drawing',
      parentId: null,
      visible: true,
      locked: false,
      solo: false,
      colorTag: '#3B82F6',
      blendMode: 'source-over',
      exposures,
      drawings: {
        '1': { id: '1', name: 'Drawing_1', art: { overlay: [], line: [], colour: [], underlay: [] } },
      },
      keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM }, easing: { ...DEFAULT_EASING } }],
      bones: [],
      nodePos: { x: 160 + (count % 4) * 175, y: 120 },
    };

    commitSceneChange((prev) => ({
      ...prev,
      layers: [newLayer, ...prev.layers],
      connections: [
        ...prev.connections,
        {
          id: `conn_${Date.now().toString(36)}`,
          fromNodeId: newId,
          toNodeId: 'sys-composite',
          portIndex: prev.connections.length,
        },
      ],
    }));
    setActiveLayerId(newId);
    showToast(`Added ${newLayer.name}`);
  }, [commitSceneChange, scene.layers, scene.totalFrames, showToast]);

  const handleAddPegForLayer = useCallback(() => {
    const pegId = `layer_peg_${Date.now().toString(36)}`;
    const target = activeLayer;
    const pegName = target ? `${target.name}-P` : `Peg_${scene.layers.length}`;
    const newPeg: StudioLayer = {
      id: pegId,
      name: pegName,
      type: 'peg',
      parentId: target?.parentId ?? null,
      visible: true,
      locked: false,
      solo: false,
      colorTag: '#22C55E',
      blendMode: 'source-over',
      exposures: {},
      drawings: {},
      keyframes: [
        {
          frame: 1,
          transform: { ...DEFAULT_TRANSFORM, pivotX: scene.width * 0.5, pivotY: scene.height * 0.5 },
          easing: { ...DEFAULT_EASING },
        },
      ],
      bones: [],
      nodePos: target ? { x: target.nodePos.x, y: Math.max(20, target.nodePos.y - 85) } : { x: 240, y: 40 },
    };

    commitSceneChange((prev) => {
      const idx = target ? prev.layers.findIndex((l) => l.id === target.id) : 0;
      const updatedLayers = prev.layers.map((l) =>
        target && l.id === target.id ? { ...l, parentId: pegId } : l
      );
      updatedLayers.splice(Math.max(0, idx), 0, newPeg);
      const nextConns = target
        ? [
            ...prev.connections,
            { id: `conn_peg_${Date.now().toString(36)}`, fromNodeId: pegId, toNodeId: target.id, portIndex: 0 },
          ]
        : prev.connections;
      return { ...prev, layers: updatedLayers, connections: nextConns };
    });
    setActiveLayerId(pegId);
    showToast(`Created Peg ${pegName}`);
  }, [activeLayer, commitSceneChange, scene.height, scene.layers.length, scene.width, showToast]);

  const handleImportAudioLayer = useCallback(
    async (file: File) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        let peaks: number[] = Array.from({ length: 48 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.7)) * 0.6);
        try {
          const buf = await file.arrayBuffer();
          const audioCtx = new AudioContext();
          const decoded = await audioCtx.decodeAudioData(buf);
          const channel = decoded.getChannelData(0);
          const buckets = Math.max(24, scene.totalFrames * 2);
          const block = Math.max(1, Math.floor(channel.length / buckets));
          const computed: number[] = [];
          for (let b = 0; b < buckets; b++) {
            let maxVal = 0;
            const start = b * block;
            const end = Math.min(channel.length, start + block);
            for (let i = start; i < end; i++) {
              const v = Math.abs(channel[i]);
              if (v > maxVal) maxVal = v;
            }
            computed.push(maxVal);
          }
          peaks = computed;
          audioCtx.close();
        } catch {
          // Keep fallback waveform bars if audio decode is unavailable
        }

        const audioLayer: StudioLayer = {
          id: `layer_audio_${Date.now().toString(36)}`,
          name: file.name.replace(/\.[^.]+$/, ''),
          type: 'audio',
          parentId: null,
          visible: true,
          locked: false,
          solo: false,
          colorTag: '#F59E0B',
          blendMode: 'source-over',
          exposures: {},
          drawings: {},
          keyframes: [],
          bones: [],
          audioDataUrl: dataUrl,
          audioName: file.name,
          audioPeaks: peaks,
          nodePos: { x: 80, y: 400 },
        };
        commitSceneChange((prev) => ({
          ...prev,
          layers: [...prev.layers, audioLayer],
        }));
        showToast(`Imported audio "${audioLayer.name}"`);
      };
      reader.readAsDataURL(file);
    },
    [commitSceneChange, scene.totalFrames, showToast]
  );

  // Selected strokes actions
  const handleDeleteSelectedStrokes = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked || selectedStrokeIds.length === 0) return;
    handleCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => ({
      ...cell,
      art: {
        ...cell.art,
        [toolConfig.activeSubLayer]: cell.art[toolConfig.activeSubLayer].filter(
          (s) => !selectedStrokeIds.includes(s.id)
        ),
      },
    }));
    setSelectedStrokeIds([]);
    showToast('Deleted selected vector objects');
  }, [activeLayer, currentFrame, handleCommitDrawingMutation, selectedStrokeIds, showToast, toolConfig.activeSubLayer]);

  const handleDuplicateSelectedStrokes = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked || selectedStrokeIds.length === 0) return;
    const newIds: string[] = [];
    handleCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => {
      const sub = cell.art[toolConfig.activeSubLayer];
      const dupes = sub
        .filter((s) => selectedStrokeIds.includes(s.id))
        .map((s, idx) => {
          const id = `${s.id}_dup_${Date.now().toString(36)}_${idx}`;
          newIds.push(id);
          return {
            ...s,
            id,
            points: s.points.map((p) => ({ ...p, x: p.x + 24, y: p.y + 24 })),
          };
        });
      return {
        ...cell,
        art: { ...cell.art, [toolConfig.activeSubLayer]: [...sub, ...dupes] },
      };
    });
    setSelectedStrokeIds(newIds);
    showToast('Duplicated selected artwork');
  }, [activeLayer, currentFrame, handleCommitDrawingMutation, selectedStrokeIds, showToast, toolConfig.activeSubLayer]);

  // ==================== STRICTLY ADDITIVE PRO STUDIO HANDLERS ====================
  const handleClearSelection = useCallback(() => {
    setActiveSelectionMask(null);
    setActiveSelectionMaskUrl(null);
    setActiveSelectionPolygon([]);
    showToast('Cleared active selection');
  }, [showToast]);

  const handleUpdateLayerImage = useCallback(
    (layerId: string, imageDataUrl: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId && !l.locked ? { ...l, imageDataUrl } : l)),
      }));
    },
    [commitSceneChange]
  );

  const handleUpdateLayerFreezeMask = useCallback(
    (layerId: string, freezeUrl: string | null) => {
      setScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId && !l.locked ? { ...l, freezeMaskDataUrl: freezeUrl } : l)),
      }));
    },
    []
  );

  const handleImportPngLayer = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
          // Fit imported PNG onto scene dimensions cleanly
          const scale = Math.min(1, scene.width / Math.max(1, img.naturalWidth), scene.height / Math.max(1, img.naturalHeight));
          const drawW = Math.round(img.naturalWidth * scale);
          const drawH = Math.round(img.naturalHeight * scale);
          const off = document.createElement('canvas');
          off.width = scene.width;
          off.height = scene.height;
          const ctx = off.getContext('2d');
          let normalizedUrl = dataUrl;
          if (ctx) {
            const ox = Math.round((scene.width - drawW) * 0.5);
            const oy = Math.round((scene.height - drawH) * 0.5);
            ctx.drawImage(img, ox, oy, drawW, drawH);
            normalizedUrl = off.toDataURL('image/png');
          }
          const newId = `layer_img_${Date.now().toString(36)}`;
          const newLayer: StudioLayer = {
            id: newId,
            name: file.name.replace(/\.[^.]+$/, '') || 'PNG_Image',
            type: 'image',
            parentId: null,
            visible: true,
            locked: false,
            solo: false,
            colorTag: '#0284C7',
            blendMode: 'source-over',
            exposures: {},
            drawings: {},
            keyframes: [
              {
                frame: 1,
                transform: { ...DEFAULT_TRANSFORM, pivotX: scene.width * 0.5, pivotY: scene.height * 0.5 },
                easing: { ...DEFAULT_EASING },
              },
            ],
            bones: [],
            imageDataUrl: normalizedUrl,
            imageWidth: scene.width,
            imageHeight: scene.height,
            nodePos: { x: 220, y: 120 },
          };
          commitSceneChange((prev) => ({
            ...prev,
            layers: [newLayer, ...prev.layers],
            connections: [
              ...prev.connections,
              { id: `conn_${Date.now().toString(36)}`, fromNodeId: newId, toNodeId: 'sys-composite', portIndex: prev.connections.length },
            ],
          }));
          setActiveLayerId(newId);
          showToast(`Imported PNG layer "${newLayer.name}"`);
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [commitSceneChange, scene.height, scene.width, showToast]
  );

  const handleAddAdjustmentLayer = useCallback(
    (kind: AdjustmentKind, fromSelection: boolean) => {
      const newId = `layer_adj_${Date.now().toString(36)}`;
      const activePot = scene.palette.find((p) => p.id === toolConfig.activeColorId);
      const adjLayer: StudioLayer = {
        id: newId,
        name: kind === 'hueSat' ? 'Hue/Sat Adjustment' : kind === 'solidColor' ? 'Solid Recolor' : 'Brightness/Contrast',
        type: 'adjustment',
        parentId: null,
        visible: true,
        locked: false,
        solo: false,
        colorTag: '#F59E0B',
        blendMode: 'source-over',
        exposures: {},
        drawings: {},
        keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM }, easing: { ...DEFAULT_EASING } }],
        bones: [],
        maskDataUrl: fromSelection && activeSelectionMaskUrl ? activeSelectionMaskUrl : null,
        adjustment: {
          kind,
          hue: kind === 'hueSat' ? 25 : 0,
          saturation: kind === 'hueSat' ? 15 : 0,
          lightness: 0,
          brightness: 0,
          contrast: 0,
          solidColor: activePot?.color ?? '#38BDF8',
          opacity: kind === 'solidColor' ? 0.85 : 1,
        },
        nodePos: { x: 260, y: 90 },
      };
      commitSceneChange((prev) => ({ ...prev, layers: [adjLayer, ...prev.layers] }));
      setActiveLayerId(newId);
      showToast(
        fromSelection && activeSelectionMaskUrl
          ? `Added Masked ${adjLayer.name} (Non-Destructive)`
          : `Added ${adjLayer.name} (Non-Destructive)`
      );
    },
    [activeSelectionMaskUrl, commitSceneChange, scene.palette, showToast, toolConfig.activeColorId]
  );

  const handleUpdateAdjustmentConfig = useCallback(
    (layerId: string, patch: Partial<AdjustmentLayerConfig>) => {
      setScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === layerId && l.adjustment ? { ...l, adjustment: { ...l.adjustment, ...patch } } : l
        ),
      }));
    },
    []
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const src = scene.layers.find((l) => l.id === layerId);
      if (!src) return;
      const copy: StudioLayer = {
        ...JSON.parse(JSON.stringify(src)),
        id: `${src.id}_copy_${Date.now().toString(36)}`,
        name: `${src.name} Copy`,
      };
      commitSceneChange((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        const next = [...prev.layers];
        next.splice(Math.max(0, idx), 0, copy);
        return { ...prev, layers: next };
      });
      setActiveLayerId(copy.id);
      showToast(`Duplicated layer "${src.name}"`);
    },
    [commitSceneChange, scene.layers, showToast]
  );

  const handleMoveLayerOrder = useCallback(
    (layerId: string, direction: 'up' | 'down') => {
      commitSceneChange((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        if (idx < 0) return prev;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= prev.layers.length) return prev;
        const next = [...prev.layers];
        const [item] = next.splice(idx, 1);
        next.splice(targetIdx, 0, item);
        return { ...prev, layers: next };
      });
    },
    [commitSceneChange]
  );

  const handleToggleClippingMask = useCallback(
    (layerId: string) => {
      commitSceneChange((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === layerId);
        if (idx < 0) return prev;
        const cur = prev.layers[idx];
        if (cur.clippedToLayerId) {
          return {
            ...prev,
            layers: prev.layers.map((l) => (l.id === layerId ? { ...l, clippedToLayerId: null } : l)),
          };
        }
        const baseBelow = prev.layers
          .slice(idx + 1)
          .find((l) => l.type === 'drawing' || l.type === 'image');
        if (!baseBelow) return prev;
        return {
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === layerId ? { ...l, clippedToLayerId: baseBelow.id } : l
          ),
        };
      });
      showToast('Toggled Clipping Mask (Ctrl+Alt+G)');
    },
    [commitSceneChange, showToast]
  );

  const handleToggleSmartObject = useCallback(
    (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === layerId ? { ...l, isSmartObject: !l.isSmartObject } : l
        ),
      }));
      showToast('Toggled Smart Object wrapper');
    },
    [commitSceneChange, showToast]
  );

  const handleAddEyeballClippingRig = useCallback(() => {
    const rigLayers = buildClippingMaskEyeballRigLayers(scene, scene.width * 0.5, scene.height * 0.5);
    commitSceneChange((prev) => ({
      ...prev,
      layers: [...rigLayers, ...prev.layers],
    }));
    // Select middle clipped Iris layer so user can drag it immediately with Free Transform!
    setActiveLayerId(rigLayers[1].id);
    setToolConfig((c) => ({ ...c, activeTool: 'freeTransform' }));
    showToast('Added 3-layer Clipping-Mask Eyeball Rig — drag Iris cleanly inside Sclera!');
  }, [commitSceneChange, scene, showToast]);

  const handleConvertSelectionToObject = useCallback(() => {
    if (!activeLayer) return;
    if (activeLayer.type === 'image') {
      if (activeSelectionMask) {
        const split = separateRasterLayerByMask(activeLayer, activeSelectionMask, scene, currentFrame, false);
        if (split) {
          const objId = `obj_png_${Date.now().toString(36)}`;
          const b = activeSelectionMask.bounds;
          const objLayer: StudioLayer = {
            id: objId,
            name: `${activeLayer.name}_Object`,
            type: 'image',
            parentId: null,
            visible: true,
            locked: false,
            solo: false,
            isSmartObject: true,
            colorTag: '#A855F7',
            blendMode: 'source-over',
            exposures: {},
            drawings: {},
            keyframes: [
              {
                frame: 1,
                transform: {
                  ...DEFAULT_TRANSFORM,
                  pivotX: b ? (b.minX + b.maxX) * 0.5 : scene.width * 0.5,
                  pivotY: b ? (b.minY + b.maxY) * 0.5 : scene.height * 0.5,
                },
                easing: { ...DEFAULT_EASING },
              },
            ],
            bones: [],
            imageDataUrl: split.cutoutUrl,
            imageWidth: scene.width,
            imageHeight: scene.height,
            nodePos: { x: 240, y: 110 },
          };
          commitSceneChange((prev) => ({
            ...prev,
            layers: [objLayer, ...prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, imageDataUrl: split.remainingUrl } : l))],
          }));
          setActiveLayerId(objId);
          setActiveSelectionMask(null);
          setActiveSelectionMaskUrl(null);
          setActiveSelectionPolygon([]);
          setToolConfig((c) => ({ ...c, activeTool: 'freeTransform' }));
          showToast(`Converted PNG selection to Smart Object "${objLayer.name}"`);
          return;
        }
      }
      handleToggleSmartObject(activeLayer.id);
      return;
    }

    if (activeLayer.type !== 'drawing') {
      showToast('Select a Drawing or PNG layer to Convert to Object');
      return;
    }

    const cellId = getExposedDrawingId(activeLayer, currentFrame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;
    if (!cell) return;
    const sub = toolConfig.activeSubLayer;
    const subStrokes = cell.art[sub];

    let targetStrokes: VectorStroke[] = [];
    let remainingStrokes: VectorStroke[] = subStrokes;

    if (selectedStrokeIds.length > 0) {
      targetStrokes = subStrokes.filter((s) => selectedStrokeIds.includes(s.id));
      remainingStrokes = subStrokes.filter((s) => !selectedStrokeIds.includes(s.id));
    } else if (activeSelectionPolygon.length >= 3) {
      const cut = cutStrokesByLasso(subStrokes, activeSelectionPolygon);
      targetStrokes = cut.inside;
      remainingStrokes = cut.outside;
    } else {
      // Convert entire current drawing sub-layer artwork into an independent Smart Object!
      targetStrokes = [...cell.art.colour, ...cell.art.line, ...cell.art.overlay];
      remainingStrokes = [];
    }

    if (targetStrokes.length === 0) {
      showToast('Draw or select strokes first to Convert to Object');
      return;
    }

    const objCount = scene.layers.filter((l) => l.isSmartObject).length + 1;
    const objLayer = convertStrokesToSmartObjectLayer(
      targetStrokes,
      scene,
      `Object_${objCount}`,
      sub
    );

    commitSceneChange((prev) => ({
      ...prev,
      layers: [
        objLayer,
        ...prev.layers.map((l) => {
          if (l.id !== activeLayer.id || !cellId || !l.drawings[cellId]) return l;
          const prevCell = l.drawings[cellId];
          const nextArt =
            selectedStrokeIds.length > 0 || activeSelectionPolygon.length >= 3
              ? { ...prevCell.art, [sub]: remainingStrokes }
              : { overlay: [], line: [], colour: [], underlay: prevCell.art.underlay };
          return {
            ...l,
            drawings: { ...l.drawings, [cellId]: { ...prevCell, art: nextArt } },
          };
        }),
      ],
    }));
    setActiveLayerId(objLayer.id);
    setSelectedStrokeIds([]);
    setActiveSelectionMask(null);
    setActiveSelectionMaskUrl(null);
    setActiveSelectionPolygon([]);
    setToolConfig((c) => ({ ...c, activeTool: 'freeTransform' }));
    showToast(`Converted drawing to reusable Object "${objLayer.name}" (F8)`);
  }, [
    activeLayer,
    activeSelectionMask,
    activeSelectionPolygon,
    commitSceneChange,
    currentFrame,
    handleToggleSmartObject,
    scene,
    selectedStrokeIds,
    showToast,
    toolConfig.activeSubLayer,
  ]);

  const handleAddSelectedTo3DSpace = useCallback(() => {
    const res = extractSelectedDrawingFor3DSpace(
      scene,
      activeLayerId,
      currentFrame,
      selectedStrokeIds
    );
    if (!res) {
      showToast('Draw or select a drawing first to add it to 3D Space');
      return;
    }
    commitSceneChange(() => res.scene);
    setActiveLayerId(res.targetLayerId);
    setSelectedStrokeIds([]);
    setWorkspaceView('stage3d');
    showToast(
      res.extracted
        ? 'Added ONLY your selected drawing to 3D Space'
        : 'Added selected drawing to 3D Space'
    );
  }, [activeLayerId, commitSceneChange, currentFrame, scene, selectedStrokeIds, showToast]);

  const handleConvertLassoToSingleObject = useCallback(() => {
    const res = mergeLassoSelectedIntoSingleObject(
      scene,
      activeLayerId,
      currentFrame,
      activeSelectionPolygon,
      selectedStrokeIds
    );
    if (!res) {
      showToast('Select multiple drawings with Lasso first to convert into 1 Single Object');
      return;
    }
    commitSceneChange(() => res.scene);
    setActiveLayerId(res.unifiedLayer.id);
    setSelectedStrokeIds(res.mergedStrokeIds);
    setActiveSelectionMask(null);
    setActiveSelectionMaskUrl(null);
    setActiveSelectionPolygon([]);
    setToolConfig((c) => ({ ...c, activeTool: 'select' }));
    showToast(
      `Merged ${res.mergedCount} strokes into 1 Single Object "${res.unifiedLayer.name}"`
    );
  }, [
    activeLayerId,
    activeSelectionPolygon,
    commitSceneChange,
    currentFrame,
    scene,
    selectedStrokeIds,
    showToast,
  ]);

  // === 2D AnimStudio Mesh Warp Puppet Wrap (MWP) Handlers ===
  const applyMwp2DPreview = useCallback(
    (nextMwp: MeshWarpPuppetState) => {
      const target = scene.layers.find((l) => l.id === activeLayerId);
      if (!target || target.type !== 'drawing' || target.locked || target.in3DSpace) return;
      const cellId = getExposedDrawingId(target, currentFrame);
      const cell = cellId ? target.drawings[cellId] : undefined;
      if (!cell || !cellId) return;

      if (
        !mwpBaseline2DRef.current ||
        mwpBaseline2DRef.current.layerId !== target.id ||
        mwpBaseline2DRef.current.frame !== currentFrame ||
        mwpBaseline2DRef.current.cellId !== cellId
      ) {
        mwpBaseline2DRef.current = {
          layerId: target.id,
          frame: currentFrame,
          cellId,
          art: JSON.parse(JSON.stringify(cell.art)) as DrawingCell['art'],
        };
      }

      const base = mwpBaseline2DRef.current.art;
      const netVal = nextMwp.hudIncrementValue - nextMwp.hudDecrementValue;
      const ptsWithRadius = nextMwp.transformPoints.map((p) => ({
        ...p,
        radius: nextMwp.influenceRadius,
      }));
      const warpSub = (strokes: VectorStroke[]): VectorStroke[] => {
        if (ptsWithRadius.length === 0 || netVal === 0) return strokes;
        if (selectedStrokeIds.length === 0) {
          return applyMWPToVectorStrokes(
            strokes,
            ptsWithRadius,
            nextMwp.hudTransformProperty,
            netVal,
            nextMwp.hudAxis,
            scene.width,
            scene.height
          );
        }
        const selSet = new Set(selectedStrokeIds);
        return strokes.map((s) =>
          selSet.has(s.id)
            ? applyMWPToVectorStrokes(
                [s],
                ptsWithRadius,
                nextMwp.hudTransformProperty,
                netVal,
                nextMwp.hudAxis,
                scene.width,
                scene.height
              )[0]
            : s
        );
      };
      const warpedArt: DrawingCell['art'] = {
        overlay: warpSub(base.overlay),
        line: warpSub(base.line),
        colour: warpSub(base.colour),
        underlay: warpSub(base.underlay),
      };

      setScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === target.id && l.drawings[cellId]
            ? {
                ...l,
                drawings: {
                  ...l.drawings,
                  [cellId]: { ...l.drawings[cellId], art: warpedArt },
                },
              }
            : l
        ),
      }));
    },
    [activeLayerId, currentFrame, scene.height, scene.layers, scene.width, selectedStrokeIds]
  );

  const handlePatchMwp2D = useCallback(
    (patch: Partial<MeshWarpPuppetState>) => {
      setMwpState2D((prev) => {
        const next: MeshWarpPuppetState = { ...prev, ...patch };
        if (next.transformPoints.length > 0) {
          applyMwp2DPreview(next);
        }
        return next;
      });
    },
    [applyMwp2DPreview]
  );

  const handleAddMwp2DPoint = useCallback(
    (pt: Point2D) => {
      setMwpState2D((prev) => {
        if (prev.isDeleteMode) {
          let bestIdx = -1;
          let bestD = 32;
          prev.transformPoints.forEach((p, idx) => {
            const d = Math.hypot(p.x - pt.x, p.y - pt.y);
            if (d < bestD) {
              bestD = d;
              bestIdx = idx;
            }
          });
          if (bestIdx < 0) return prev;
          const next = {
            ...prev,
            transformPoints: prev.transformPoints.filter((_, idx) => idx !== bestIdx),
          };
          applyMwp2DPreview(next);
          return next;
        }
        const next: MeshWarpPuppetState = {
          ...prev,
          transformPoints: [
            ...prev.transformPoints,
            {
              id: `mwp2d_${Date.now().toString(36)}_${prev.transformPoints.length}`,
              x: pt.x,
              y: pt.y,
              radius: prev.influenceRadius,
            },
          ],
        };
        if (next.hudIncrementValue - next.hudDecrementValue !== 0) {
          applyMwp2DPreview(next);
        }
        return next;
      });
      showToast('Updated Mesh Warp (MWP) control point — use sliders to deform');
    },
    [applyMwp2DPreview, showToast]
  );

  const handleDeleteMwp2DPointAt = useCallback(
    (pt: Point2D) => {
      setMwpState2D((prev) => {
        if (prev.transformPoints.length === 0) return prev;
        let bestIdx = -1;
        let bestD = 32;
        prev.transformPoints.forEach((p, idx) => {
          const d = Math.hypot(p.x - pt.x, p.y - pt.y);
          if (d < bestD) {
            bestD = d;
            bestIdx = idx;
          }
        });
        if (bestIdx < 0) return prev;
        const next: MeshWarpPuppetState = {
          ...prev,
          transformPoints: prev.transformPoints.filter((_, idx) => idx !== bestIdx),
        };
        applyMwp2DPreview(next);
        return next;
      });
    },
    [applyMwp2DPreview]
  );

  const handleResetMwp2D = useCallback(() => {
    const base = mwpBaseline2DRef.current;
    if (base) {
      setScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === base.layerId && l.drawings[base.cellId]
            ? {
                ...l,
                drawings: {
                  ...l.drawings,
                  [base.cellId]: {
                    ...l.drawings[base.cellId],
                    art: JSON.parse(JSON.stringify(base.art)) as DrawingCell['art'],
                  },
                },
              }
            : l
        ),
      }));
    }
    setMwpState2D((prev) => ({ ...prev, hudIncrementValue: 0, hudDecrementValue: 0 }));
    showToast('Reset Mesh Warp sliders');
  }, [showToast]);

  const handleClearMwp2D = useCallback(() => {
    const base = mwpBaseline2DRef.current;
    if (base) {
      setScene((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === base.layerId && l.drawings[base.cellId]
            ? {
                ...l,
                drawings: {
                  ...l.drawings,
                  [base.cellId]: {
                    ...l.drawings[base.cellId],
                    art: JSON.parse(JSON.stringify(base.art)) as DrawingCell['art'],
                  },
                },
              }
            : l
        ),
      }));
    }
    mwpBaseline2DRef.current = null;
    setMwpState2D(initialMWPState);
    showToast('Cleared Mesh Warp control points');
  }, [showToast]);

  const handleBakeMwp2D = useCallback(() => {
    if (mwpState2D.transformPoints.length === 0) return;
    const base = mwpBaseline2DRef.current;
    if (base) {
      const target = scene.layers.find((l) => l.id === base.layerId);
      const cell = target?.drawings[base.cellId];
      if (cell) {
        const finalArt = JSON.parse(JSON.stringify(cell.art)) as DrawingCell['art'];
        commitSceneChange((prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === base.layerId && l.drawings[base.cellId]
              ? {
                  ...l,
                  drawings: {
                    ...l.drawings,
                    [base.cellId]: { ...l.drawings[base.cellId], art: finalArt },
                  },
                }
              : l
          ),
        }));
      }
    }
    mwpBaseline2DRef.current = null;
    setMwpState2D((prev) => ({ ...prev, hudIncrementValue: 0, hudDecrementValue: 0 }));
    showToast('Baked Mesh Warp deformation into drawing');
  }, [commitSceneChange, mwpState2D.transformPoints.length, scene.layers, showToast]);

  // === AnimStudio Pivot Anchor & 360° Studio Handlers ===
  const handleSetLayerPivot = useCallback(
    (x: number, y: number) => {
      if (!activeLayer || activeLayer.locked || activeLayer.rigLocked) return;
      handleUpdateLayerKeyframe(activeLayer.id, currentFrame, () => ({
        transform: { pivotX: x, pivotY: y },
      }));
    },
    [activeLayer, currentFrame, handleUpdateLayerKeyframe]
  );

  const handleCenterPivot = useCallback(() => {
    if (!activeLayer || activeLayer.locked || activeLayer.rigLocked) return;
    const cellId = getExposedDrawingId(activeLayer, currentFrame);
    const cell = cellId ? activeLayer.drawings[cellId] : undefined;
    const allStrokes = cell
      ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
      : [];
    const bounds = getStrokesBounds(allStrokes);
    const cx = Number((bounds?.cx ?? scene.width * 0.5).toFixed(1));
    const cy = Number((bounds?.cy ?? scene.height * 0.5).toFixed(1));
    handleSetLayerPivot(cx, cy);
    showToast(`Centered pivot anchor at (${Math.round(cx)}, ${Math.round(cy)})`);
  }, [activeLayer, currentFrame, handleSetLayerPivot, scene.height, scene.width, showToast]);

  const handleRegister360Angle = useCallback(
    (angle: number, label: string) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) {
        showToast('Select an unlocked Drawing layer to bind a 360° angle');
        return;
      }
      const normAngle = ((angle % 360) + 360) % 360;
      const cellId = getExposedDrawingId(activeLayer, currentFrame) ?? '1';
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
          const prevSlots = (l.views360 ?? []).filter((v) => v.angle !== normAngle);
          return {
            ...l,
            currentAngle360: normAngle,
            views360: [
              ...prevSlots,
              { id: `v360_${normAngle}`, angle: normAngle, label, drawingId: cellId },
            ].sort((a, b) => a.angle - b.angle),
          };
        }),
      }));
      showToast(`Bound Drawing #${cellId} to ${normAngle}° (${label})`);
    },
    [activeLayer, commitSceneChange, currentFrame, showToast]
  );

  const handleSet360Angle = useCallback(
    (angle: number) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
      const normAngle = ((angle % 360) + 360) % 360;
      const closest = findClosestView360(activeLayer.views360 ?? [], normAngle);
      commitSceneChange(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== activeLayer.id) return l;
            return {
              ...l,
              currentAngle360: normAngle,
              exposures: closest
                ? { ...l.exposures, [currentFrame]: closest.drawingId }
                : l.exposures,
            };
          }),
        }),
        false
      );
    },
    [activeLayer, commitSceneChange, currentFrame]
  );

  // === 3D Space Direct Tool, Deformer, Boolean & 3D Props Handlers ===
  const handleUpdateLayer3DDirect = useCallback(
    (layerId: string, updater: (layer: StudioLayer) => StudioLayer) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId && !l.locked ? updater(l) : l)),
      }));
    },
    [commitSceneChange]
  );

  const handleUpdateLayerKeyframe3D = useCallback(
    (
      layerId: string,
      updater: (layer: StudioLayer) => {
        transform?: Partial<Transform2D>;
        boneAngles?: Record<string, number>;
        curvePose?: CurveDeformerPose;
        envelopePoints?: Point2D[];
        meshVertices?: Point2D[];
        puppetPinOffsets?: Record<string, { dx: number; dy: number; rot?: number }>;
        arcDeformPose?: ArcDeformConfig;
      }
    ) => {
      commitSceneChange(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((layer) => {
            if (layer.id !== layerId || layer.locked) return layer;
            const patch = updater(layer);
            return upsertLayerKeyframe(layer, currentFrame, patch, { anchorFrameOne: true });
          }),
        }),
        false
      );
    },
    [commitSceneChange, currentFrame]
  );

  const handleRunBooleanOp3D = useCallback(
    (layerId: string, op: BooleanOpType) => {
      const target = scene.layers.find((l) => l.id === layerId);
      if (!target || target.type !== 'drawing' || target.locked) return;
      const cellId = getExposedDrawingId(target, currentFrame);
      const cell = cellId ? target.drawings[cellId] : null;
      const strokes = cell ? cell.art.line : [];
      const pair = strokes.slice(-2);
      if (pair.length < 2) {
        showToast('Draw at least 2 shapes on this 3D Space card for Booleans');
        return;
      }
      const [strokeA, strokeB] = pair;
      const res = computeVectorBoolean(strokeA, strokeB, op, scene.width, scene.height);
      if (!res || res.strokes.length === 0) {
        showToast(`Boolean ${op} produced an empty region — overlap 2 shapes`);
        return;
      }
      const removeSet = new Set([strokeA.id, strokeB.id]);
      handleCommitDrawingMutation(target.id, currentFrame, (c) => ({
        ...c,
        art: {
          ...c.art,
          line: [...c.art.line.filter((s) => !removeSet.has(s.id)), ...res.strokes],
        },
      }));
      showToast(`Applied Boolean ${op.toUpperCase()} in 3D Space`);
    },
    [currentFrame, handleCommitDrawingMutation, scene.height, scene.layers, scene.width, showToast]
  );

  const handleColorFill3DLayer = useCallback(
    (layerId: string, hexColor: string, recolorExistingFills: boolean) => {
      const target = scene.layers.find((l) => l.id === layerId);
      if (!target || target.type !== 'drawing') {
        showToast('Select a 3D drawing layer to fill and color');
        return;
      }
      if (target.locked) {
        showToast('Layer is locked — unlock to color');
        return;
      }
      const cellId = getExposedDrawingId(target, currentFrame);
      const cell = cellId ? target.drawings[cellId] : undefined;
      if (!cell || !cellId) {
        showToast('No drawing on current frame to fill');
        return;
      }

      const outlineStrokes = [
        ...cell.art.underlay,
        ...cell.art.line,
        ...cell.art.overlay,
      ].filter((s) => s.kind !== 'fill' && s.kind !== 'text');

      let generatedFills = buildClosedGapFillStrokes(
        outlineStrokes,
        hexColor,
        toolConfig.activeColorId
      );

      // Fallback to raster-assisted vector flood fill when outline is composed of separate strokes
      if (generatedFills.length === 0) {
        const bounds = getStrokesBounds(outlineStrokes);
        if (bounds) {
          const paletteMap = new Map<string, ColourPot>(scene.palette.map((p) => [p.id, p]));
          const candidates: Point2D[] = [
            { x: bounds.cx, y: bounds.cy },
            { x: bounds.cx + bounds.width * 0.14, y: bounds.cy },
            { x: bounds.cx - bounds.width * 0.14, y: bounds.cy },
            { x: bounds.cx, y: bounds.cy + bounds.height * 0.14 },
            { x: bounds.cx, y: bounds.cy - bounds.height * 0.14 },
          ];
          for (const pt of candidates) {
            const flood = computeVectorPaintFill({
              sceneWidth: scene.width,
              sceneHeight: scene.height,
              clickPoint: pt,
              drawing: cell,
              paletteMap,
              fillColorId: toolConfig.activeColorId,
              closeGapLevel: 'large',
              includeLineArt: true,
              activeSubLayer: 'colour',
            });
            if (flood) {
              generatedFills = [{ ...flood, id: `fill3d_${Date.now().toString(36)}`, customColor: hexColor }];
              break;
            }
          }
        }
      }

      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== layerId || l.locked || !l.drawings[cellId]) return l;
          const prevCell = l.drawings[cellId];
          const recolor = (arr: VectorStroke[]) =>
            recolorExistingFills
              ? arr.map((s) => (s.kind === 'fill' ? { ...s, customColor: hexColor } : s))
              : arr;

          const baseColour = recolor(
            prevCell.art.colour.filter((s) => !s.id.startsWith('fill3d_'))
          );
          let nextCell = {
            ...prevCell,
            art: {
              overlay: recolor(prevCell.art.overlay),
              line: recolor(prevCell.art.line),
              underlay: recolor(prevCell.art.underlay),
              colour: baseColour,
            },
          };
          // Strictly link generated fills to their enclosing outlines with a shared groupId and locked exact color
          for (const gf of generatedFills) {
            const lockedFill: VectorStroke = { ...gf, customColor: hexColor };
            const { groupId, linkedStrokeIds } = linkFillWithNearbyOutlines(nextCell, lockedFill);
            nextCell = applyGroupToDrawingStrokes(nextCell, linkedStrokeIds, groupId, {
              sub: 'colour',
              fill: lockedFill,
            });
          }
          return {
            ...l,
            drawings: {
              ...l.drawings,
              [cellId]: nextCell,
            },
          };
        }),
      }));

      showToast(
        generatedFills.length > 0
          ? `Filled ${generatedFills.length} closed region${generatedFills.length > 1 ? 's' : ''} & colored 3D object`
          : `Updated 3D object fill color to ${hexColor.toUpperCase()}`
      );
    },
    [commitSceneChange, currentFrame, scene.height, scene.layers, scene.palette, scene.width, showToast, toolConfig.activeColorId]
  );

  const handleReturnToFlat2D = useCallback(
    (layerId: string) => {
      commitSceneChange((prev) => returnLayerToFlat2D(prev, layerId));
      setWorkspaceView('drawing');
      showToast('Returned object to Flat 2D Drawing view');
    },
    [commitSceneChange, showToast]
  );

  const handleRemoveFrom3DSpace = useCallback(
    (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, in3DSpace: false } : l)),
      }));
      showToast('Removed drawing from 3D Space view');
    },
    [commitSceneChange, showToast]
  );

  const handleSeparateSelectionToLayer = useCallback(
    (fillHole: boolean) => {
      if (!activeLayer) return;
      if (activeLayer.type === 'image') {
        if (!activeSelectionMask) {
          showToast('Use Lasso, Object Select, or Magic Wand first before Separate (Ctrl+J)');
          return;
        }
        const split = separateRasterLayerByMask(activeLayer, activeSelectionMask, scene, currentFrame, fillHole);
        if (!split) return;
        const b = activeSelectionMask.bounds;
        const partId = `part_${Date.now().toString(36)}`;
        const partLayer: StudioLayer = {
          id: partId,
          name: `${activeLayer.name}_Part`,
          type: 'image',
          parentId: null,
          visible: true,
          locked: false,
          solo: false,
          colorTag: '#38BDF8',
          blendMode: 'source-over',
          exposures: {},
          drawings: {},
          keyframes: [
            {
              frame: 1,
              transform: {
                ...DEFAULT_TRANSFORM,
                pivotX: b ? (b.minX + b.maxX) * 0.5 : scene.width * 0.5,
                pivotY: b ? (b.minY + b.maxY) * 0.5 : scene.height * 0.5,
              },
              easing: { ...DEFAULT_EASING },
            },
          ],
          bones: [],
          imageDataUrl: split.cutoutUrl,
          imageWidth: scene.width,
          imageHeight: scene.height,
          nodePos: { x: 240, y: 120 },
        };
        commitSceneChange((prev) => ({
          ...prev,
          layers: [
            partLayer,
            ...prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, imageDataUrl: split.remainingUrl } : l)),
          ],
        }));
        setActiveLayerId(partId);
        setActiveSelectionMask(null);
        setActiveSelectionMaskUrl(null);
        setActiveSelectionPolygon([]);
        setToolConfig((c) => ({ ...c, activeTool: 'freeTransform' }));
        showToast(fillHole ? 'Separated part + Content-Aware Filled hole behind!' : 'Separated part onto its own layer (Ctrl+J)');
        return;
      }

      if (activeLayer.type === 'drawing') {
        handleConvertSelectionToObject();
      }
    },
    [activeLayer, activeSelectionMask, commitSceneChange, currentFrame, handleConvertSelectionToObject, scene, showToast]
  );

  const handleApplySelectionAsLayerMask = useCallback(() => {
    if (!activeLayer || !activeSelectionMaskUrl) {
      showToast('Make a selection first with Lasso, Magic Wand, or Object Select');
      return;
    }
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((l) =>
        l.id === activeLayer.id ? { ...l, maskDataUrl: activeSelectionMaskUrl } : l
      ),
    }));
    showToast(`Applied Layer Mask to "${activeLayer.name}"`);
  }, [activeLayer, activeSelectionMaskUrl, commitSceneChange, showToast]);

  const handleClearLayerMask = useCallback(
    (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, maskDataUrl: null } : l)),
      }));
      showToast('Removed Layer Mask');
    },
    [commitSceneChange, showToast]
  );

  const handleInvertLayerMask = useCallback(
    (layerId: string) => {
      const target = scene.layers.find((l) => l.id === layerId);
      if (!target?.maskDataUrl) return;
      const img = getCachedImage(target.maskDataUrl);
      if (!img) return;
      const c = document.createElement('canvas');
      c.width = scene.width;
      c.height = scene.height;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, scene.width, scene.height);
      const idata = ctx.getImageData(0, 0, scene.width, scene.height);
      for (let i = 0; i < idata.data.length; i += 4) {
        idata.data[i] = 255;
        idata.data[i + 1] = 255;
        idata.data[i + 2] = 255;
        idata.data[i + 3] = 255 - idata.data[i + 3];
      }
      ctx.putImageData(idata, 0, 0);
      const invertedUrl = c.toDataURL('image/png');
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, maskDataUrl: invertedUrl } : l)),
      }));
      showToast('Inverted Layer Mask');
    },
    [commitSceneChange, scene.height, scene.layers, scene.width, showToast]
  );

  const handleInitPerspectiveWarp = useCallback(
    (targetLayerId?: string) => {
      const lid = targetLayerId ?? activeLayer?.id;
      if (!lid) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== lid || layer.locked) return layer;
          const cellId = getExposedDrawingId(layer, currentFrame);
          const cell = cellId ? layer.drawings[cellId] : undefined;
          const strokes = cell ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay] : [];
          const b =
            layer.type === 'image'
              ? { minX: 40, minY: 40, maxX: (layer.imageWidth || prev.width) - 40, maxY: (layer.imageHeight || prev.height) - 40 }
              : getStrokesBounds(strokes) ?? {
                  minX: prev.width * 0.25,
                  minY: prev.height * 0.2,
                  maxX: prev.width * 0.75,
                  maxY: prev.height * 0.8,
                };
          const restCorners: [Point2D, Point2D, Point2D, Point2D] = [
            { x: b.minX, y: b.minY },
            { x: b.maxX, y: b.minY },
            { x: b.maxX, y: b.maxY },
            { x: b.minX, y: b.maxY },
          ];
          return {
            ...layer,
            perspectiveWarp: { id: `persp_${Date.now().toString(36)}`, restCorners },
            keyframes: layer.keyframes.map((k) => ({ ...k, perspectiveCorners: undefined })),
          };
        }),
      }));
      showToast('Initialized 4-corner Perspective Warp');
    },
    [activeLayer?.id, commitSceneChange, currentFrame, showToast]
  );

  const handleUpdatePerspectiveCorners = useCallback(
    (layerId: string, frame: number, corners: [Point2D, Point2D, Point2D, Point2D]) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.locked) return layer;
          const evaluated = evaluateLayerStateAtFrame(layer.keyframes, frame);
          const idx = layer.keyframes.findIndex((k) => k.frame === frame);
          const nextKfs = [...layer.keyframes];
          if (idx >= 0) {
            nextKfs[idx] = { ...nextKfs[idx], perspectiveCorners: corners };
          } else {
            nextKfs.push({
              frame,
              transform: evaluated.transform,
              boneAngles: evaluated.boneAngles,
              easing: { ...DEFAULT_EASING },
              perspectiveCorners: corners,
            });
            nextKfs.sort((a, b) => a.frame - b.frame);
          }
          return { ...layer, keyframes: nextKfs };
        }),
      }), false);
    },
    [commitSceneChange]
  );

  const handleResetPerspectiveWarp = useCallback(() => {
    if (!activeLayer) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((l) =>
        l.id === activeLayer.id
          ? { ...l, keyframes: l.keyframes.map((k) => (k.frame === currentFrame ? { ...k, perspectiveCorners: undefined } : k)) }
          : l
      ),
    }));
    showToast('Reset Perspective Warp corners');
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleRemovePerspectiveWarp = useCallback(() => {
    if (!activeLayer) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, perspectiveWarp: null } : l)),
    }));
    showToast('Removed Perspective Warp');
  }, [activeLayer, commitSceneChange, showToast]);

  const handleBakeSpringPhysics = useCallback(
    (stiffness: number, damping: number) => {
      if (!activeLayer) return;
      const baked = bakeSecondaryMotionKeyframes(activeLayer.keyframes, activeLayer.bones, scene.totalFrames, {
        stiffness,
        damping,
      });
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, keyframes: baked } : l)),
      }));
      showToast(`Baked secondary spring physics (${baked.length} keyframes) on "${activeLayer.name}"`);
    },
    [activeLayer, commitSceneChange, scene.totalFrames, showToast]
  );

  const handleGenerateAutoLipSync = useCallback(
    (dialogueText: string, useAudioLayerId?: string) => {
      const audioLayer = useAudioLayerId ? scene.layers.find((l) => l.id === useAudioLayerId) : undefined;
      const exposures =
        audioLayer?.audioPeaks && audioLayer.audioPeaks.length > 0
          ? mapAudioPeaksToPhonemes(audioLayer.audioPeaks, scene.totalFrames)
          : mapTextToPhonemeTimeline(dialogueText, currentFrame, scene.totalFrames);

      const inkPot = scene.palette[0]?.id ?? 'pot-ink';
      const fillPot = scene.palette.find((p) => p.id.includes('nose') || p.id.includes('orange'))?.id ?? scene.palette[1]?.id ?? inkPot;
      const mouthCells = buildPrestonBlairMouthCells(scene.width * 0.5, scene.height * 0.56, inkPot, fillPot);
      const mouthId = `lipsync_${Date.now().toString(36)}`;
      const mouthLayer: StudioLayer = {
        id: mouthId,
        name: 'LipSync_Mouth',
        type: 'drawing',
        parentId: null,
        visible: true,
        locked: false,
        solo: false,
        isSmartObject: true,
        colorTag: '#F472B6',
        blendMode: 'source-over',
        exposures,
        drawings: mouthCells,
        keyframes: [{ frame: 1, transform: { ...DEFAULT_TRANSFORM, pivotX: scene.width * 0.5, pivotY: scene.height * 0.56 }, easing: { ...DEFAULT_EASING } }],
        bones: [],
        nodePos: { x: 200, y: 80 },
      };
      commitSceneChange((prev) => ({
        ...prev,
        layers: [mouthLayer, ...prev.layers],
      }));
      setActiveLayerId(mouthId);
      showToast('Generated 8-Phoneme Auto Lip-Sync Mouth Symbol! Press Play to watch');
    },
    [commitSceneChange, currentFrame, scene.height, scene.layers, scene.palette, scene.totalFrames, scene.width, showToast]
  );

  const handleApply25DParallaxTurn = useCallback(
    (turnAmount: number) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer, idx) => {
          if (layer.type !== 'drawing' && layer.type !== 'image') return layer;
          const evalState = evaluateLayerStateAtFrame(layer.keyframes, currentFrame);
          // Depth factor: front layers shift opposite to back layers for genuine 2.5D head/body parallax!
          const depthFactor = evalState.transform.z !== 0 ? evalState.transform.z * 0.15 : (idx - prev.layers.length * 0.4) * -6;
          const nextTransform: Transform2D = {
            ...evalState.transform,
            x: Number((depthFactor * turnAmount * 2.4).toFixed(1)),
            rotateY: Number((turnAmount * 28).toFixed(1)),
            scaleX: Number(Math.max(0.55, 1 - Math.abs(turnAmount) * 0.18).toFixed(2)),
          };
          const kIdx = layer.keyframes.findIndex((k) => k.frame === currentFrame);
          const nextKfs = [...layer.keyframes];
          if (kIdx >= 0) nextKfs[kIdx] = { ...nextKfs[kIdx], transform: nextTransform };
          else {
            nextKfs.push({ frame: currentFrame, transform: nextTransform, boneAngles: evalState.boneAngles, easing: { ...DEFAULT_EASING } });
            nextKfs.sort((a, b) => a.frame - b.frame);
          }
          return { ...layer, keyframes: nextKfs };
        }),
      }), false);
    },
    [commitSceneChange, currentFrame]
  );

  const handleAssignTurnaroundAngle = useCallback(
    (angleSlot: string) => {
      if (!activeLayer || activeLayer.type !== 'drawing') return;
      const exposed = getExposedDrawingId(activeLayer, currentFrame);
      if (!exposed) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id
            ? { ...l, turnaroundAngles: { ...(l.turnaroundAngles ?? {}), [angleSlot]: exposed } }
            : l
        ),
      }));
      showToast(`Assigned Drawing #${exposed} to "${angleSlot}" turnaround angle`);
    },
    [activeLayer, commitSceneChange, currentFrame, showToast]
  );

  const handleJumpTurnaroundAngle = useCallback(
    (angleSlot: string) => {
      if (!activeLayer || activeLayer.type !== 'drawing') return;
      const mappedId = activeLayer.turnaroundAngles?.[angleSlot];
      if (!mappedId) {
        showToast(`No drawing saved for "${angleSlot}" yet — click Save "${angleSlot}"`);
        return;
      }
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id ? { ...l, exposures: { ...l.exposures, [currentFrame]: mappedId } } : l
        ),
      }));
      showToast(`Switched to "${angleSlot}" turnaround view`);
    },
    [activeLayer, commitSceneChange, currentFrame, showToast]
  );

  const handleSaveLayerComp = useCallback(
    (name: string) => {
      const comp = createLayerCompSnapshot(scene, currentFrame, name);
      commitSceneChange((prev) => ({
        ...prev,
        layerComps: [comp, ...(prev.layerComps ?? [])],
      }));
      showToast(`Saved Layer Comp "${comp.name}"`);
    },
    [commitSceneChange, currentFrame, scene, showToast]
  );

  const handleApplyLayerComp = useCallback(
    (comp: LayerCompPreset) => {
      commitSceneChange((prev) => applyLayerCompToScene(prev, comp, currentFrame));
      showToast(`Applied Layer Comp "${comp.name}" on Frame ${currentFrame}`);
    },
    [commitSceneChange, currentFrame, showToast]
  );

  const handleDeleteLayerComp = useCallback(
    (compId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layerComps: (prev.layerComps ?? []).filter((c) => c.id !== compId),
      }));
    },
    [commitSceneChange]
  );

  const handleSetCropAspect = useCallback(
    (ratio: '16:9' | '9:16' | '1:1' | '4:3' | 'full') => {
      if (ratio === 'full') {
        setCropBox(null);
        return;
      }
      const target =
        ratio === '16:9' ? 16 / 9 : ratio === '9:16' ? 9 / 16 : ratio === '1:1' ? 1 : 4 / 3;
      let w = scene.width;
      let h = Math.round(w / target);
      if (h > scene.height) {
        h = scene.height;
        w = Math.round(h * target);
      }
      setCropBox({
        x: Math.round((scene.width - w) * 0.5),
        y: Math.round((scene.height - h) * 0.5),
        width: w,
        height: h,
      });
      setToolConfig((c) => ({ ...c, activeTool: 'cropTool' }));
    },
    [scene.height, scene.width]
  );

  const handleApplyCrop = useCallback(() => {
    if (!cropBox) {
      showToast('Drag a crop box on stage or pick an aspect ratio first');
      return;
    }
    commitSceneChange((prev) => cropSceneAndLayers(prev, cropBox));
    setCropBox(null);
    showToast(`Cropped canvas to ${Math.round(cropBox.width)}×${Math.round(cropBox.height)}`);
  }, [commitSceneChange, cropBox, showToast]);

  const handleAddGradientFillStroke = useCallback(
    (start: Point2D, end: Point2D) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
      const startPot = scene.palette.find((p) => p.id === toolConfig.activeColorId);
      const gradId = `pot_grad_${Date.now().toString(36)}`;
      const angleDeg = Math.round((Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI);
      const gradPot: ColourPot = {
        id: gradId,
        name: `Grad_${scene.palette.length + 1}`,
        type: toolConfig.gradientType === 'radial' ? 'radialGradient' : 'linearGradient',
        color: startPot?.color ?? '#3B82F6',
        gradientEndColor: toolConfig.gradientEndColor ?? '#38BDF8',
        gradientAngle: angleDeg,
        alpha: toolConfig.opacity,
      };
      const poly =
        activeSelectionPolygon.length >= 3
          ? activeSelectionPolygon.map((p) => ({ x: p.x, y: p.y, pressure: 1 }))
          : [
              { x: 0, y: 0, pressure: 1 },
              { x: scene.width, y: 0, pressure: 1 },
              { x: scene.width, y: scene.height, pressure: 1 },
              { x: 0, y: scene.height, pressure: 1 },
            ];
      const fillStroke: VectorStroke = {
        id: `gfill_${Date.now().toString(36)}`,
        kind: 'fill',
        colorId: gradId,
        fillColorId: gradId,
        points: poly,
        closed: true,
        size: 1,
        minSizeRatio: 1,
        opacity: toolConfig.opacity,
        texture: 'solid',
        hardness: 1,
      };
      commitSceneChange((prev) => ({
        ...prev,
        palette: [...prev.palette, gradPot],
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
          const cellId = getExposedDrawingId(l, currentFrame) ?? '1';
          const prevCell = l.drawings[cellId] ?? {
            id: cellId,
            name: `Drawing_${cellId}`,
            art: { overlay: [], line: [], colour: [], underlay: [] },
          };
          return {
            ...l,
            exposures: { ...l.exposures, [currentFrame]: cellId },
            drawings: {
              ...l.drawings,
              [cellId]: {
                ...prevCell,
                art: { ...prevCell.art, colour: [...prevCell.art.colour, fillStroke] },
              },
            },
          };
        }),
      }));
      showToast('Applied smooth Gradient fill to Colour Art');
    },
    [
      activeLayer,
      activeSelectionPolygon,
      commitSceneChange,
      currentFrame,
      scene.height,
      scene.palette,
      scene.width,
      showToast,
      toolConfig.activeColorId,
      toolConfig.gradientEndColor,
      toolConfig.gradientType,
      toolConfig.opacity,
    ]
  );

  // Harmony Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const inputType = tag === 'INPUT' ? (targetEl as HTMLInputElement).type : '';
      if (
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && inputType !== 'range' && inputType !== 'checkbox' && inputType !== 'button')
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }
      if (e.key === ',') {
        setCurrentFrame((f) => Math.max(1, f - 1));
        return;
      }
      if (e.key === '.') {
        setCurrentFrame((f) => Math.min(scene.totalFrames, f + 1));
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        handleExtendExposure();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        handleInsertKeyframe();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelectedStrokes();
        return;
      }

      if (e.shiftKey && e.key.toLowerCase() === 't') {
        setToolConfig((c) => ({ ...c, activeTool: 'transform' }));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'c') {
        setToolConfig((c) => ({ ...c, activeTool: 'curveDeform' }));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'e') {
        setToolConfig((c) => ({ ...c, activeTool: 'envelopeDeform' }));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'p') {
        setToolConfig((c) => ({ ...c, activeTool: 'puppetWarp' }));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'm') {
        setToolConfig((c) => ({ ...c, activeTool: 'mwpWarp' }));
        return;
      }
      if (e.shiftKey && (e.key === '3' || e.key === '#')) {
        setToolConfig((c) => ({ ...c, activeTool: 'studio360' }));
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'k') {
        setViewSettings((v) => ({ ...v, showStrokes: !v.showStrokes }));
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        handleSeparateSelectionToLayer(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleClearSelection();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setToolConfig((c) => ({ ...c, activeTool: 'freeTransform' }));
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        handleConvertSelectionToObject();
        return;
      }

      const keyMap: Record<string, ToolId> = {
        v: 'select',
        a: 'contour',
        w: 'centerline',
        b: 'brush',
        p: 'pencil',
        q: 'liquify',
        e: 'eraser',
        t: 'text',
        l: 'line',
        u: 'rectangle',
        o: 'ellipse',
        '4': 'polyline',
        '5': 'shapeStar',
        y: 'pivot',
        k: 'paint',
        c: 'closeGap',
        x: 'cutter',
        i: 'dropper',
        d: 'bone',
        m: 'meshWarp',
        h: 'hand',
        z: 'zoom',
        r: 'rotateView',
        j: 'spotHeal',
        s: 'cloneStamp',
        g: 'gradientTool',
        f: 'freezeMask',
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setToolConfig((c) => ({ ...c, activeTool: mapped }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleClearSelection,
    handleConvertSelectionToObject,
    handleDeleteSelectedStrokes,
    handleExtendExposure,
    handleInsertKeyframe,
    handleRedo,
    handleSeparateSelectionToLayer,
    handleUndo,
    scene.totalFrames,
  ]);

  // Colour Pot operations (Linked Harmony Palette!)
  const handleUpdateColourPot = useCallback(
    (potId: string, patch: Partial<ColourPot>) => {
      setScene((prev) => ({
        ...prev,
        palette: prev.palette.map((p) => (p.id === potId ? { ...p, ...patch } : p)),
      }));
    },
    []
  );

  const handleAddColourPot = useCallback(() => {
    const id = `pot_${Date.now().toString(36)}`;
    const newPot: ColourPot = {
      id,
      name: `Swatch ${scene.palette.length + 1}`,
      type: 'solid',
      color: '#3B82F6',
      alpha: 1,
    };
    commitSceneChange((prev) => ({
      ...prev,
      palette: [...prev.palette, newPot],
    }));
    setToolConfig((c) => ({ ...c, activeColorId: id }));
    showToast('Added linked Colour Pot');
  }, [commitSceneChange, scene.palette.length, showToast]);

  const handlePickColorFromCanvas = useCallback(
    (hex: string) => {
      const existing = scene.palette.find(
        (p) => p.type === 'solid' && p.color.toUpperCase() === hex.toUpperCase()
      );
      if (existing) {
        setToolConfig((c) => ({ ...c, activeColorId: existing.id }));
        return;
      }
      const id = `pot_pick_${Date.now().toString(36)}`;
      commitSceneChange((prev) => ({
        ...prev,
        palette: [...prev.palette, { id, name: `Sample ${hex}`, type: 'solid', color: hex, alpha: 1 }],
      }));
      setToolConfig((c) => ({ ...c, activeColorId: id }));
    },
    [commitSceneChange, scene.palette]
  );

  const handleExportWebm = async () => {
    setIsPlaying(false);
    setExportProgress(0);
    const res = await exportSceneVideo(scene, (pct) => setExportProgress(pct), {
      preferMp4: false,
      download: true,
    });
    setExportProgress(null);
    if (res.ok) {
      const kb = Math.max(1, Math.round(res.size / 1024));
      showToast(`Exported real video ${res.filename} (${kb} KB)`);
    } else {
      showToast(res.error || 'Video export unavailable in this browser');
    }
  };

  const handleImportJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AnimationScene;
        if (parsed && Array.isArray(parsed.layers) && Array.isArray(parsed.palette)) {
          setScene(parsed);
          setCurrentFrame(1);
          const firstDraw = parsed.layers.find((l) => l.type === 'drawing');
          setActiveLayerId(firstDraw?.id ?? parsed.layers[0]?.id ?? '');
          showToast(`Opened "${parsed.name}"`);
        }
      } catch {
        showToast('Invalid .toonse.json file');
      }
    };
    reader.readAsText(file);
  };

  const inspectorProps = {
    scene,
    currentFrame,
    activeLayer,
    activeTab: inspectorTab,
    toolConfig,
    selectedStrokeCount: selectedStrokeIds.length,
    onChangeTab: setInspectorTab,
    onChangeToolConfig: (patch: Partial<ToolConfig>) =>
      setToolConfig((c) => ({ ...c, ...patch })),
    onSelectBrushPreset: (preset: BrushPreset) =>
      setToolConfig((c) => ({
        ...c,
        activeTool: 'brush',
        brushPresetId: preset.id,
        brushSize: preset.size,
        minSizeRatio: preset.minSizeRatio,
        smoothing: preset.smoothing,
        opacity: preset.opacity,
        hardness: preset.hardness,
        texture: preset.texture,
        calligraphyAngle: preset.calligraphyAngle,
        usePressure: preset.usePressure,
      })),
    onUpdateColourPot: handleUpdateColourPot,
    onAddColourPot: handleAddColourPot,
    onDeleteColourPot: (potId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        palette: prev.palette.filter((p) => p.id !== potId),
      }));
      if (toolConfig.activeColorId === potId) {
        setToolConfig((c) => ({ ...c, activeColorId: scene.palette[0]?.id ?? 'pot-ink' }));
      }
    },
    onSelectLayer: (id: string) => {
      setActiveLayerId(id);
      setSelectedStrokeIds([]);
    },
    onRenameLayer: handleRenameLayer,
    onRenameDrawingCell: handleRenameDrawingCell,
    onDuplicateLayer: handleDuplicateLayer,
    onDeleteLayer: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers
          .filter((l) => l.id !== layerId)
          .map((l) => (l.parentId === layerId ? { ...l, parentId: null, rigParentBoneId: null, rigLocked: false } : l)),
        connections: prev.connections.filter(
          (c) => c.fromNodeId !== layerId && c.toNodeId !== layerId
        ),
      }));
      if (activeLayerId === layerId) {
        const fallback = scene.layers.find((l) => l.id !== layerId);
        if (fallback) setActiveLayerId(fallback.id);
      }
      setSelectedStrokeIds([]);
      showToast('Deleted drawing layer');
    },
    onAddDrawingLayer: handleAddDrawingLayer,
    onResetLayerTransform: handleResetLayerTransform,
    onOneTapFillSelected: handleOneTapFillSelected,
    onDuplicateSelectedStrokes: handleDuplicateSelectedStrokes,
    onDeleteSelectedStrokes: handleDeleteSelectedStrokes,
    onUpdateLayerTransform: (patch: Partial<Transform2D>) => {
      if (!activeLayer || activeLayer.locked) return;
      const safePatch = activeLayer.rigLocked ? { ...patch, x: 0, y: 0 } : patch;
      handleUpdateLayerKeyframe(activeLayer.id, currentFrame, () => ({ transform: safePatch }));
    },
    onUpdateLayerBlendMode: (blendMode: BlendMode) => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id && !l.locked ? { ...l, blendMode } : l)),
      }));
    },
    onUpdateLayerEasing: (easing: EasingCurve) => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id || l.locked) return l;
          const idx = l.keyframes.findIndex((k) => k.frame === currentFrame);
          const nextKfs = [...l.keyframes];
          if (idx >= 0) {
            nextKfs[idx] = { ...nextKfs[idx], easing };
          } else {
            const evalS = evaluateLayerStateAtFrame(l.keyframes, currentFrame);
            nextKfs.push({
              frame: currentFrame,
              transform: evalS.transform,
              boneAngles: evalS.boneAngles,
              easing,
            });
            nextKfs.sort((a, b) => a.frame - b.frame);
          }
          return { ...l, keyframes: nextKfs };
        }),
      }));
    },
    onDeleteBone: (boneId: string) => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id && !l.locked
            ? { ...l, bones: l.bones.filter((b) => b.id !== boneId) }
            : l
        ),
      }));
    },
    onUpdateBoneAngle: (boneId: string, angle: number) => {
      if (!activeLayer || activeLayer.locked) return;
      handleUpdateLayerKeyframe(activeLayer.id, currentFrame, (_t, prevBones) => ({
        boneAngles: { ...prevBones, [boneId]: angle },
      }));
    },
    onSetLayerDeformerMode: (mode: DeformerType) => {
      if (!activeLayer || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id && !l.locked ? { ...l, deformerMode: mode } : l)),
      }));
      showToast(`Switched deformer mode to ${mode}`);
    },
    onInitLayerDeformer: handleInitLayerDeformer,
    onResetLayerDeformerPose: handleResetLayerDeformerPose,
    onRemoveLayerDeformer: handleRemoveLayerDeformer,
    onUpdateArcDeform: (layerId: string, config: ArcDeformConfig | null) => {
      commitSceneChange(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== layerId || l.locked) return l;
            if (!config) {
              return {
                ...l,
                arcDeform: null,
                keyframes: l.keyframes.map((k) => ({ ...k, arcDeformPose: undefined })),
              };
            }
            const withBase: StudioLayer = {
              ...l,
              arcDeform: l.arcDeform ?? config,
              deformerMode: 'arcDeform',
            };
            return upsertLayerKeyframe(
              withBase,
              currentFrame,
              { arcDeformPose: config },
              { anchorFrameOne: true }
            );
          }),
        }),
        false
      );
    },
    onApplyBreakdownPose: handleApplyBreakdownPose,
    onToggleShapeTween: handleToggleShapeTween,
    onUpdateMasterController: handleUpdateMasterController,
    onSubstituteDrawing: (drawingId: string) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id && !l.locked
            ? { ...l, exposures: { ...l.exposures, [currentFrame]: drawingId } }
            : l
        ),
      }));
    },
    onDuplicateDrawing: handleDuplicateDrawing,
    onCreateBlankDrawing: handleCreateBlankDrawing,
    onStampTemplate: (tpl: LibraryTemplate) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked) {
        showToast(activeLayer?.locked ? 'Layer is locked' : 'Select a Drawing layer to insert library artwork');
        return;
      }
      handleCommitDrawingMutation(activeLayer.id, currentFrame, (cell) => {
        const stamped = tpl.strokes.map((s, idx) => ({
          ...JSON.parse(JSON.stringify(s)),
          id: `tpl_${Date.now().toString(36)}_${idx}`,
        }));
        const lineStrokes = stamped.filter((s: VectorStroke) => s.kind !== 'fill');
        const fillStrokes = stamped.filter((s: VectorStroke) => s.kind === 'fill');
        return {
          ...cell,
          art: {
            ...cell.art,
            line: [...cell.art.line, ...lineStrokes],
            colour: [...cell.art.colour, ...fillStrokes],
          },
        };
      });
      showToast(`Inserted "${tpl.name}"`);
    },
    onSaveCurrentToLibrary: () => {
      if (!activeLayer || activeLayer.type !== 'drawing') return;
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : null;
      if (!cell) return;
      const combined = [...cell.art.colour, ...cell.art.line, ...cell.art.overlay];
      if (combined.length === 0) return;
      const newTpl: LibraryTemplate = {
        id: `tpl_custom_${Date.now().toString(36)}`,
        name: `${activeLayer.name}_F${currentFrame}`,
        category: 'Character',
        strokes: JSON.parse(JSON.stringify(combined)),
      };
      commitSceneChange((prev) => ({
        ...prev,
        library: [newTpl, ...prev.library],
      }));
      showToast(`Saved "${newTpl.name}" to Library`);
    },
    hasLassoSelection: activeSelectionPolygon.length >= 3,
    onAddSelectedTo3DSpace: handleAddSelectedTo3DSpace,
    onConvertLassoToSingleObject: handleConvertLassoToSingleObject,
    onInsertKeyframe: handleInsertKeyframe,
    autoRecordMode,
    onToggleAutoRecordMode: () => {
      setAutoRecordMode((v) => {
        showToast(!v ? 'Auto-Record Mode ON — every move records animated keyframes!' : 'Auto-Record Mode OFF');
        return !v;
      });
    },
    onRecordKeyframeAndStep: handleRecordKeyframeAndStep,
    onOpenExportStudio: () => setExportModalOpen(true),
    mwpPointCount: mwpState2D.transformPoints.length,
    onClearMwpPoints: handleClearMwp2D,
    onRegister360Angle: handleRegister360Angle,
    onSet360Angle: handleSet360Angle,
    onCenterPivot: handleCenterPivot,
    onRunBooleanOp: (op: BooleanOpType) => {
      if (!activeLayer || activeLayer.type !== 'drawing' || activeLayer.locked || activeLayer.in3DSpace) {
        showToast('Select an unlocked 2D drawing layer for Vector Booleans');
        return;
      }
      const cellId = getExposedDrawingId(activeLayer, currentFrame);
      const cell = cellId ? activeLayer.drawings[cellId] : null;
      const sub = toolConfig.activeSubLayer;
      const strokes = cell ? cell.art[sub] : [];
      const selected = strokes.filter((s) => selectedStrokeIds.includes(s.id));
      const pair = selected.length >= 2 ? selected.slice(-2) : strokes.slice(-2);
      if (pair.length < 2) {
        showToast('Draw or select at least 2 strokes on this sub-layer first');
        return;
      }
      const [strokeA, strokeB] = pair;
      const res = computeVectorBoolean(strokeA, strokeB, op, scene.width, scene.height);
      if (!res || res.strokes.length === 0) {
        showToast(`Boolean ${op} produced an empty region — make sure the 2 shapes overlap`);
        return;
      }
      const removeSet = new Set([strokeA.id, strokeB.id]);
      handleCommitDrawingMutation(activeLayer.id, currentFrame, (c) => ({
        ...c,
        art: {
          ...c.art,
          [sub]: [...c.art[sub].filter((s) => !removeSet.has(s.id)), ...res.strokes],
        },
      }));
      setSelectedStrokeIds(res.strokes.map((s) => s.id));
      showToast(`Applied Vector Boolean ${op.toUpperCase()} (${res.strokes.length} contour${res.strokes.length > 1 ? 's' : ''})`);
    },
  };

  const timelineProps = {
    scene,
    currentFrame,
    activeLayerId,
    isPlaying,
    loopPlayback,
    onionSkin,
    onSetFrame: (f: number) => setCurrentFrame(Math.max(1, Math.min(scene.totalFrames, f))),
    onSelectLayer: (id: string) => {
      const target = scene.layers.find((l) => l.id === id);
      if (target?.in3DSpace && (workspaceView === 'camera' || workspaceView === 'drawing')) {
        setWorkspaceView('stage3d');
      } else if (target && !target.in3DSpace && workspaceView === 'stage3d') {
        setWorkspaceView('camera');
      }
      setActiveLayerId(id);
      setSelectedStrokeIds([]);
    },
    onTogglePlay: () => setIsPlaying((p) => !p),
    onToggleLoop: () => setLoopPlayback((l) => !l),
    onChangeFps: (fps: number) => commitSceneChange((prev) => ({ ...prev, fps })),
    onChangeTotalFrames: (totalFrames: number) =>
      commitSceneChange((prev) => ({ ...prev, totalFrames })),
    onChangeOnionSkin: (patch: Partial<OnionSkinConfig>) =>
      setOnionSkin((o) => ({ ...o, ...patch })),
    onAddDrawingLayer: handleAddDrawingLayer,
    onAddPegForLayer: handleAddPegForLayer,
    onImportAudioLayer: handleImportAudioLayer,
    onDeleteLayer: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers
          .filter((l) => l.id !== layerId)
          .map((l) => (l.parentId === layerId ? { ...l, parentId: null } : l)),
        connections: prev.connections.filter(
          (c) => c.fromNodeId !== layerId && c.toNodeId !== layerId
        ),
      }));
      if (activeLayerId === layerId) {
        const fallback = scene.layers.find((l) => l.id !== layerId);
        if (fallback) setActiveLayerId(fallback.id);
      }
    },
    onToggleLayerVisible: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l)),
      }));
    },
    onRenameLayer: handleRenameLayer,
    onToggleLayerLock: (layerId: string) => {
      const target = scene.layers.find((l) => l.id === layerId);
      const willLock = target ? !target.locked : true;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
      }));
      if (willLock && layerId === activeLayerId) {
        setSelectedStrokeIds([]);
        setSelectedBoneId(null);
        setActiveSelectionPolygon([]);
        setActiveSelectionMask(null);
        setActiveSelectionMaskUrl(null);
      }
      if (target) {
        showToast(willLock ? `Locked "${target.name}"` : `Unlocked "${target.name}"`);
      }
    },
    onToggleLayerSolo: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, solo: !l.solo } : l)),
      }));
    },
    onInsertKeyframe: handleInsertKeyframe,
    autoRecordMode,
    onToggleAutoRecordMode: () => {
      setAutoRecordMode((v) => {
        showToast(!v ? 'Auto-Record Mode ON — every move records animated keyframes!' : 'Auto-Record Mode OFF');
        return !v;
      });
    },
    onRecordKeyframeAndStep: handleRecordKeyframeAndStep,
    onToggleStopMotionKeyframe: handleToggleStopMotionKeyframe,
    onToggleShapeTween: handleToggleShapeTween,
    onCreateBlankDrawing: handleCreateBlankDrawing,
    onDuplicateDrawing: handleDuplicateDrawing,
    onExtendExposure: handleExtendExposure,
  };

  return (
    <div
      data-testid="toonse-studio-root"
      data-frame={currentFrame}
      data-tool={toolConfig.activeTool}
      data-view={workspaceView}
      data-theme={theme}
      className="h-[100dvh] w-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col overflow-hidden"
    >
      {/* Top Studio Bar */}
      <TopBar
        sceneName={scene.name}
        workspaceView={workspaceView}
        isPlaying={isPlaying}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        exportProgress={exportProgress}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onChangeView={handleChangeWorkspaceView}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onNewScene={() => {
          const blank = createBlankScene();
          setScene(blank);
          setActiveLayerId(blank.layers[0].id);
          setCurrentFrame(1);
          setHistoryPast([]);
          setHistoryFuture([]);
          showToast('Created new blank scene');
        }}
        onLoadDemo={() => {
          const demo = createDemoScene();
          setScene(demo);
          setActiveLayerId('layer-fox-body');
          setCurrentFrame(1);
          setHistoryPast([]);
          setHistoryFuture([]);
          showToast('Loaded Fox_Bounce_Rig demo');
        }}
        onSaveJson={() => {
          exportSceneJson(scene);
          showToast('Saved .toonse.json project');
        }}
        onImportJson={handleImportJson}
        onExportPng={() => {
          exportCurrentFramePng(scene, currentFrame);
          showToast(`Exported Frame ${currentFrame} PNG`);
        }}
        onExportSpriteSheet={() => {
          exportSpriteSheetPng(scene);
          showToast('Exported Sprite Sheet PNG');
        }}
        onExportWebm={handleExportWebm}
        onOpenExportStudio={() => setExportModalOpen(true)}
        onOpenSceneSettings={() => setSettingsOpen(true)}
        proStudioOpen={proStudioOpen || mobileSheet === 'proStudio'}
        onToggleProStudio={() => {
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setMobileSheet((prev) => (prev === 'proStudio' ? null : 'proStudio'));
          } else {
            setProStudioOpen((o) => !o);
          }
        }}
      />

      {/* Middle Studio Workspace: Left Tool Dock + Center Viewport + Right Docked Inspector */}
      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Desktop Left Tool Dock */}
        <div className="hidden md:flex">
          <ToolDock
            activeTool={toolConfig.activeTool}
            onSelectTool={(t) => setToolConfig((c) => ({ ...c, activeTool: t }))}
          />
        </div>

        {/* Center Viewport: Camera / Drawing / 3D Space / Node View / Xsheet */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative">
          {(workspaceView === 'camera' || workspaceView === 'drawing') && (
            <StageCanvas
              scene={scene}
              currentFrame={currentFrame}
              workspaceView={workspaceView}
              activeLayerId={activeLayerId}
              toolConfig={toolConfig}
              viewSettings={viewSettings}
              onionSkin={onionSkin}
              theme={theme}
              selectedStrokeIds={selectedStrokeIds}
              selectedBoneId={selectedBoneId}
              onSelectStrokes={setSelectedStrokeIds}
              onSelectBone={setSelectedBoneId}
              onSelectLayer={(id: string) => {
                setActiveLayerId(id);
                setSelectedStrokeIds([]);
              }}
              onChangeViewSettings={(patch) => setViewSettings((v) => ({ ...v, ...patch }))}
              onChangeToolConfig={(patch) => setToolConfig((c) => ({ ...c, ...patch }))}
              onCommitDrawingMutation={handleCommitDrawingMutation}
              onUpdateLayerKeyframe={handleUpdateLayerKeyframe}
              onAddBoneToLayer={(layerId: string, bone: BoneNode) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.map((l) =>
                    l.id === layerId && !l.locked ? { ...l, bones: [...l.bones, bone] } : l
                  ),
                }));
              }}
              onPlaceRigBone={handlePlaceRigBone}
              onUpdateDeformerKeyframe={handleUpdateDeformerKeyframe}
              onInitLayerDeformer={handleInitLayerDeformer}
              onAddPuppetPin={handleAddPuppetPin}
              onUpdateMasterController={handleUpdateMasterController}
              onPickColorFromCanvas={handlePickColorFromCanvas}
              onCreateColourArtFromLineArt={handleCreateColourArtFromLineArt}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onStatusMessage={showToast}
              activeSelectionMask={activeSelectionMask}
              activeSelectionMaskUrl={activeSelectionMaskUrl}
              activeSelectionPolygon={activeSelectionPolygon}
              cropBox={cropBox}
              onUpdateSelection={(mask, maskUrl, poly) => {
                setActiveSelectionMask(mask);
                setActiveSelectionMaskUrl(maskUrl);
                setActiveSelectionPolygon(poly);
              }}
              onUpdateCropBox={setCropBox}
              onUpdateLayerImage={handleUpdateLayerImage}
              onUpdateLayerFreezeMask={handleUpdateLayerFreezeMask}
              onInitPerspectiveWarp={handleInitPerspectiveWarp}
              onUpdatePerspectiveCorners={handleUpdatePerspectiveCorners}
              onAddGradientFillStroke={handleAddGradientFillStroke}
              onAddSelectedTo3DSpace={handleAddSelectedTo3DSpace}
              onConvertLassoToSingleObject={handleConvertLassoToSingleObject}
              mwpPoints={toolConfig.activeTool === 'mwpWarp' ? mwpState2D.transformPoints : []}
              onAddMwpPoint={handleAddMwp2DPoint}
              onDeleteMwpPointAt={handleDeleteMwp2DPointAt}
              onSetLayerPivot={handleSetLayerPivot}
              autoRecordMode={autoRecordMode}
            />
          )}

          {(workspaceView === 'camera' || workspaceView === 'drawing') &&
            toolConfig.activeTool === 'mwpWarp' &&
            mwpState2D.transformPoints.length > 0 && (
              <MWPTransformHud
                property={mwpState2D.hudTransformProperty}
                onPropertyChange={(p) => handlePatchMwp2D({ hudTransformProperty: p })}
                incrementValue={mwpState2D.hudIncrementValue}
                onIncrementChange={(v) => handlePatchMwp2D({ hudIncrementValue: v })}
                decrementValue={mwpState2D.hudDecrementValue}
                onDecrementChange={(v) => handlePatchMwp2D({ hudDecrementValue: v })}
                axis={mwpState2D.hudAxis}
                onAxisChange={(ax) => handlePatchMwp2D({ hudAxis: ax })}
                pointCount={mwpState2D.transformPoints.length}
                influenceRadius={mwpState2D.influenceRadius}
                onInfluenceRadiusChange={(r) => handlePatchMwp2D({ influenceRadius: r })}
                isDeleteMode={mwpState2D.isDeleteMode}
                onToggleDeleteMode={() =>
                  setMwpState2D((prev) => ({ ...prev, isDeleteMode: !prev.isDeleteMode }))
                }
                onApplyAndCommit={handleBakeMwp2D}
                onClearAllPoints={handleClearMwp2D}
                onReset={handleResetMwp2D}
                onClose={() => setToolConfig((c) => ({ ...c, activeTool: 'select' }))}
              />
            )}

          {workspaceView === 'stage3d' && (
            <Stage3DView
              scene={scene}
              currentFrame={currentFrame}
              activeLayerId={activeLayerId}
              activeColorId={toolConfig.activeColorId}
              theme={theme}
              activeColorHex={activeColorHex}
              autoRecordMode={autoRecordMode}
              onToggleAutoRecordMode={() => {
                setAutoRecordMode((v) => {
                  showToast(!v ? 'Auto-Record Mode ON' : 'Auto-Record Mode OFF');
                  return !v;
                });
              }}
              onRecordKeyframeAndStep={handleRecordKeyframeAndStep}
              onSelectLayer={setActiveLayerId}
              onUpdateLayer3DTransform={(layerId, patch) =>
                handleUpdateLayerKeyframe(layerId, currentFrame, () => ({ transform: patch }))
              }
              onUpdateLayer3DDirect={handleUpdateLayer3DDirect}
              onUpdateLayerKeyframe3D={handleUpdateLayerKeyframe3D}
              onColorFill3DLayer={handleColorFill3DLayer}
              onRunBooleanOp3D={handleRunBooleanOp3D}
              onDelete3DLayer={(layerId) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.filter((l) => l.id !== layerId),
                  connections: prev.connections.filter(
                    (c) => c.fromNodeId !== layerId && c.toNodeId !== layerId
                  ),
                }));
                const next3D = scene.layers.find((l) => l.id !== layerId && l.in3DSpace);
                if (next3D) setActiveLayerId(next3D.id);
                showToast('Removed 3D object from 3D Space');
              }}
              onRecord3DKeyframe={(layerId) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.map((layer) =>
                    layer.id === layerId && !layer.locked
                      ? upsertLayerKeyframe(layer, currentFrame, {}, {
                          anchorFrameOne: true,
                          snapshotDeformers: true,
                        })
                      : layer
                  ),
                }));
                showToast(`Recorded 3D keyframe at Frame ${currentFrame}`);
              }}
              onAddActiveTo3DSpace={handleAddSelectedTo3DSpace}
              onBackToCamera={() => handleChangeWorkspaceView('camera')}
              onStatusMessage={showToast}
            />
          )}

          {workspaceView === 'graph' && (
            <GraphEditorView
              scene={scene}
              currentFrame={currentFrame}
              activeLayerId={activeLayerId}
              onSetFrame={(f) => setCurrentFrame(Math.max(1, Math.min(scene.totalFrames, f)))}
              onSelectLayer={setActiveLayerId}
              onUpdateLayerEasing={inspectorProps.onUpdateLayerEasing}
              onUpdateLayerTransform={inspectorProps.onUpdateLayerTransform}
            />
          )}

          {workspaceView === 'node' && (
            <NodeView
              scene={scene}
              activeLayerId={activeLayerId}
              onSelectLayer={setActiveLayerId}
              onMoveNode={(nodeId: string, pos: Point2D, isSystem: boolean) => {
                setScene((prev) =>
                  isSystem
                    ? {
                        ...prev,
                        systemNodes: prev.systemNodes.map((n) =>
                          n.id === nodeId ? { ...n, pos } : n
                        ),
                      }
                    : {
                        ...prev,
                        layers: prev.layers.map((l) =>
                          l.id === nodeId ? { ...l, nodePos: pos } : l
                        ),
                      }
                );
              }}
              onConnectNodes={(fromId: string, toId: string) => {
                commitSceneChange((prev) => {
                  const fromLayer = prev.layers.find((l) => l.id === fromId);
                  const toLayer = prev.layers.find((l) => l.id === toId);
                  // If connecting a Peg to a Drawing/Peg, establish parent hierarchy!
                  const nextLayers =
                    fromLayer?.type === 'peg' && toLayer
                      ? prev.layers.map((l) => (l.id === toId ? { ...l, parentId: fromId } : l))
                      : prev.layers;
                  return {
                    ...prev,
                    layers: nextLayers,
                    connections: [
                      ...prev.connections,
                      {
                        id: `conn_${Date.now().toString(36)}`,
                        fromNodeId: fromId,
                        toNodeId: toId,
                        portIndex: 0,
                      },
                    ],
                  };
                });
                showToast('Connected node cable');
              }}
              onDeleteConnection={(connectionId: string) => {
                const targetConn = scene.connections.find((c) => c.id === connectionId);
                const childLayer = targetConn
                  ? scene.layers.find((l) => l.id === targetConn.toNodeId)
                  : undefined;
                if (childLayer?.rigLocked && childLayer.parentId === targetConn?.fromNodeId) {
                  showToast('Rigged child is permanently attached to parent — cannot detach!');
                  return;
                }
                commitSceneChange((prev) => {
                  const conn = prev.connections.find((c) => c.id === connectionId);
                  const nextLayers = conn
                    ? prev.layers.map((l) =>
                        l.id === conn.toNodeId && l.parentId === conn.fromNodeId && !l.rigLocked
                          ? { ...l, parentId: null }
                          : l
                      )
                    : prev.layers;
                  return {
                    ...prev,
                    layers: nextLayers,
                    connections: prev.connections.filter((c) => c.id !== connectionId),
                  };
                });
                showToast('Disconnected node cable');
              }}
              onToggleLayerVisible={timelineProps.onToggleLayerVisible}
              onAddDrawingLayer={handleAddDrawingLayer}
              onAddPegForLayer={handleAddPegForLayer}
            />
          )}

          {workspaceView === 'xsheet' && (
            <XsheetView
              scene={scene}
              currentFrame={currentFrame}
              activeLayerId={activeLayerId}
              onSetFrame={(f) => setCurrentFrame(f)}
              onSelectLayer={setActiveLayerId}
              onSetCellExposure={(layerId: string, frame: number, drawingId: string) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.map((l) => {
                    if (l.id !== layerId || l.locked) return l;
                    const clean = drawingId.trim();
                    const nextExp = { ...l.exposures };
                    const nextDrawings = { ...l.drawings };
                    if (!clean) {
                      delete nextExp[frame];
                    } else {
                      nextExp[frame] = clean;
                      if (!nextDrawings[clean]) {
                        nextDrawings[clean] = {
                          id: clean,
                          name: `Drawing_${clean}`,
                          art: { overlay: [], line: [], colour: [], underlay: [] },
                        };
                      }
                    }
                    return { ...l, exposures: nextExp, drawings: nextDrawings };
                  }),
                }));
              }}
            />
          )}

          {/* Subtle Action Toast */}
          {statusToast && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute bottom-12 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-md bg-[var(--bg-elevated)]/95 border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-lg max-w-[calc(100%-24px)] truncate text-center"
            >
              {statusToast}
            </div>
          )}
        </div>

        {/* Desktop Photoshop & Animate Pro Studio Drawer (Toggleable via TopBar PS Studio button) */}
        {proStudioOpen && (
          <div className="hidden md:flex shrink-0">
            <ProStudioPanel
              scene={scene}
              currentFrame={currentFrame}
              activeLayer={activeLayer}
              toolConfig={toolConfig}
              hasActiveSelection={Boolean(activeSelectionMaskUrl || activeSelectionPolygon.length >= 3)}
              selectedStrokeCount={selectedStrokeIds.length}
              cropBox={cropBox}
              onClose={() => setProStudioOpen(false)}
              onChangeToolConfig={(patch) => setToolConfig((c) => ({ ...c, ...patch }))}
              onSelectTool={(t) => setToolConfig((c) => ({ ...c, activeTool: t }))}
              onSelectLayer={timelineProps.onSelectLayer}
              onRenameLayer={handleRenameLayer}
              onToggleLayerLock={timelineProps.onToggleLayerLock}
              onAddDrawingLayer={handleAddDrawingLayer}
              onImportPngLayer={handleImportPngLayer}
              onAddAdjustmentLayer={handleAddAdjustmentLayer}
              onUpdateAdjustmentConfig={handleUpdateAdjustmentConfig}
              onDuplicateLayer={handleDuplicateLayer}
              onDeleteLayer={timelineProps.onDeleteLayer}
              onMoveLayerOrder={handleMoveLayerOrder}
              onToggleLayerVisible={timelineProps.onToggleLayerVisible}
              onToggleClippingMask={handleToggleClippingMask}
              onToggleSmartObject={handleToggleSmartObject}
              onAddEyeballClippingRig={handleAddEyeballClippingRig}
              onConvertSelectionToObject={handleConvertSelectionToObject}
              onSeparateSelectionToLayer={handleSeparateSelectionToLayer}
              onApplySelectionAsLayerMask={handleApplySelectionAsLayerMask}
              onClearLayerMask={handleClearLayerMask}
              onInvertLayerMask={handleInvertLayerMask}
              onClearSelection={handleClearSelection}
              onInitPerspectiveWarp={() => handleInitPerspectiveWarp()}
              onResetPerspectiveWarp={handleResetPerspectiveWarp}
              onRemovePerspectiveWarp={handleRemovePerspectiveWarp}
              onClearFreezeMask={() => activeLayer && handleUpdateLayerFreezeMask(activeLayer.id, null)}
              onBakeSpringPhysics={handleBakeSpringPhysics}
              onSetCropAspect={handleSetCropAspect}
              onApplyCrop={handleApplyCrop}
              onSubstituteDrawing={inspectorProps.onSubstituteDrawing}
              onDuplicateDrawing={handleDuplicateDrawing}
              onCreateBlankDrawing={handleCreateBlankDrawing}
              onGenerateAutoLipSync={handleGenerateAutoLipSync}
              onApply25DParallaxTurn={handleApply25DParallaxTurn}
              onAssignTurnaroundAngle={handleAssignTurnaroundAngle}
              onJumpTurnaroundAngle={handleJumpTurnaroundAngle}
              onSaveLayerComp={handleSaveLayerComp}
              onApplyLayerComp={handleApplyLayerComp}
              onDeleteLayerComp={handleDeleteLayerComp}
            />
          </div>
        )}

        {/* Desktop Right Docked Inspector (284px) */}
        <div className="hidden md:flex w-[284px] shrink-0">
          <RightInspector {...inspectorProps} />
        </div>
      </main>

      {/* Desktop Docked Bottom Timeline */}
      <div className="hidden md:block shrink-0">
        <TimelinePanel {...timelineProps} />
      </div>

      {/* === ANDROID MOBILE BOTTOM THUMB BAR (< 768px) === */}
      <nav
        aria-label="Mobile Studio Dock"
        className="md:hidden h-[52px] bg-[var(--bg-toolbar)] border-t border-[var(--border-subtle)] grid grid-cols-5 items-center shrink-0 z-30 px-1"
      >
        {(
          [
            { id: 'tools', label: 'Tools', icon: Wrench },
            { id: 'tool', label: 'Brush', icon: Sliders },
            { id: 'colour', label: 'Colour', icon: Palette },
            { id: 'timeline', label: `F${currentFrame}`, icon: Clock },
            { id: 'layer', label: 'Layers', icon: Layers },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const isOpen = mobileSheet === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'tool' || item.id === 'colour' || item.id === 'layer') {
                  setInspectorTab(item.id);
                }
                setMobileSheet((prev) => (prev === item.id ? null : item.id));
              }}
              aria-label={`Open ${item.label} panel`}
              aria-expanded={isOpen}
              className={`min-h-[44px] rounded-md flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                isOpen ? 'bg-[var(--accent-blue)]/20 text-[var(--accent-blue)]' : 'text-[var(--text-secondary)] active:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="font-mono leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* === ANDROID MOBILE SLIDE-UP BOTTOM SHEET === */}
      {mobileSheet && (
        <div className="md:hidden fixed inset-0 z-40 flex flex-col justify-end">
          <div
            className="flex-1 bg-black/45"
            onClick={() => setMobileSheet(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Mobile Studio Drawer"
            className="h-[58dvh] bg-[var(--bg-panel)] border-t border-[var(--border-strong)] rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 pt-2 pb-2 bg-[var(--bg-panel-alt)] border-b border-[var(--border-subtle)] flex flex-col gap-1.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto" aria-hidden="true" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)] capitalize">
                  {mobileSheet === 'tool'
                    ? 'Tool Properties'
                    : mobileSheet === 'proStudio'
                      ? 'Layers, Masks & Symbols'
                      : mobileSheet}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheet(null)}
                  aria-label="Close drawer"
                  className="w-8 h-8 rounded-md hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-secondary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto">
              {mobileSheet === 'tools' && (
                <ToolDock
                  mobileCompact
                  activeTool={toolConfig.activeTool}
                  onSelectTool={(t) => {
                    setToolConfig((c) => ({ ...c, activeTool: t }));
                    setMobileSheet(null);
                  }}
                />
              )}
              {(mobileSheet === 'tool' || mobileSheet === 'colour' || mobileSheet === 'layer') && (
                <RightInspector {...inspectorProps} />
              )}
              {mobileSheet === 'timeline' && <TimelinePanel {...timelineProps} compactMobile />}
              {mobileSheet === 'proStudio' && (
                <ProStudioPanel
                  scene={scene}
                  currentFrame={currentFrame}
                  activeLayer={activeLayer}
                  toolConfig={toolConfig}
                  hasActiveSelection={Boolean(activeSelectionMaskUrl || activeSelectionPolygon.length >= 3)}
                  selectedStrokeCount={selectedStrokeIds.length}
                  cropBox={cropBox}
                  hideHeader
                  onChangeToolConfig={(patch) => setToolConfig((c) => ({ ...c, ...patch }))}
                  onSelectTool={(t) => {
                    setToolConfig((c) => ({ ...c, activeTool: t }));
                    setMobileSheet(null);
                  }}
                  onSelectLayer={timelineProps.onSelectLayer}
                  onRenameLayer={handleRenameLayer}
                  onToggleLayerLock={timelineProps.onToggleLayerLock}
                  onAddDrawingLayer={handleAddDrawingLayer}
                  onImportPngLayer={handleImportPngLayer}
                  onAddAdjustmentLayer={handleAddAdjustmentLayer}
                  onUpdateAdjustmentConfig={handleUpdateAdjustmentConfig}
                  onDuplicateLayer={handleDuplicateLayer}
                  onDeleteLayer={timelineProps.onDeleteLayer}
                  onMoveLayerOrder={handleMoveLayerOrder}
                  onToggleLayerVisible={timelineProps.onToggleLayerVisible}
                  onToggleClippingMask={handleToggleClippingMask}
                  onToggleSmartObject={handleToggleSmartObject}
                  onAddEyeballClippingRig={handleAddEyeballClippingRig}
                  onConvertSelectionToObject={handleConvertSelectionToObject}
                  onSeparateSelectionToLayer={handleSeparateSelectionToLayer}
                  onApplySelectionAsLayerMask={handleApplySelectionAsLayerMask}
                  onClearLayerMask={handleClearLayerMask}
                  onInvertLayerMask={handleInvertLayerMask}
                  onClearSelection={handleClearSelection}
                  onInitPerspectiveWarp={() => handleInitPerspectiveWarp()}
                  onResetPerspectiveWarp={handleResetPerspectiveWarp}
                  onRemovePerspectiveWarp={handleRemovePerspectiveWarp}
                  onClearFreezeMask={() => activeLayer && handleUpdateLayerFreezeMask(activeLayer.id, null)}
                  onBakeSpringPhysics={handleBakeSpringPhysics}
                  onSetCropAspect={handleSetCropAspect}
                  onApplyCrop={handleApplyCrop}
                  onSubstituteDrawing={inspectorProps.onSubstituteDrawing}
                  onDuplicateDrawing={handleDuplicateDrawing}
                  onCreateBlankDrawing={handleCreateBlankDrawing}
                  onGenerateAutoLipSync={handleGenerateAutoLipSync}
                  onApply25DParallaxTurn={handleApply25DParallaxTurn}
                  onAssignTurnaroundAngle={handleAssignTurnaroundAngle}
                  onJumpTurnaroundAngle={handleJumpTurnaroundAngle}
                  onSaveLayerComp={handleSaveLayerComp}
                  onApplyLayerComp={handleApplyLayerComp}
                  onDeleteLayerComp={handleDeleteLayerComp}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Export Studio Modal */}
      {exportModalOpen && (
        <ExportModal
          open={exportModalOpen}
          scene={scene}
          currentFrame={currentFrame}
          onClose={() => setExportModalOpen(false)}
          onStatusMessage={showToast}
        />
      )}

      {/* Scene Settings Modal */}
      {settingsOpen && (
        <SceneSettingsModal
          scene={scene}
          onClose={() => setSettingsOpen(false)}
          onApply={(patch) => {
            commitSceneChange((prev) => ({ ...prev, ...patch }));
            showToast('Updated Scene Settings');
          }}
        />
      )}
    </div>
  );
}
