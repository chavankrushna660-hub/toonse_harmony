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
import { NodeView } from './components/NodeView';
import { InspectorTab, RightInspector } from './components/RightInspector';
import { SceneSettingsModal } from './components/SceneSettingsModal';
import { Stage3DView } from './components/Stage3DView';
import { StageCanvas } from './components/StageCanvas';
import { TimelinePanel } from './components/TimelinePanel';
import { ToolDock } from './components/ToolDock';
import { TopBar } from './components/TopBar';
import { XsheetView } from './components/XsheetView';
import {
  computeBreakdownKeyframe,
  createEnvelopeFromBounds,
  createMeshWarpGrid,
} from './engine/deformers';
import { createBlankScene, createDemoScene } from './engine/demoScene';
import { evaluateLayerStateAtFrame, getExposedDrawingId, getStrokesBounds } from './engine/math';
import {
  exportCurrentFramePng,
  exportSceneJson,
  exportSceneWebm,
  exportSpriteSheetPng,
  loadSceneFromLocalStorage,
  saveSceneToLocalStorage,
} from './engine/storage';
import {
  AnimationScene,
  BlendMode,
  BoneNode,
  BrushPreset,
  ColourPot,
  CurveDeformerPose,
  DEFAULT_EASING,
  DEFAULT_TRANSFORM,
  DeformerType,
  DrawingCell,
  EasingCurve,
  LayerEffectConfig,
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

type MobileSheet = null | 'tools' | 'tool' | 'colour' | 'timeline' | 'layer';

const MAX_HISTORY = 40;

function cloneScene(s: AnimationScene): AnimationScene {
  return JSON.parse(JSON.stringify(s));
}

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
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('tool');
  const [mobileSheet, setMobileSheet] = useState<MobileSheet>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedBoneId, setSelectedBoneId] = useState<string | null>(null);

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

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 2400);
  }, []);

  // Debounced localStorage autosave
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveSceneToLocalStorage(scene);
    }, 600);
    return () => window.clearTimeout(id);
  }, [scene]);

  // Helper to commit an undoable scene mutation
  const commitSceneChange = useCallback(
    (updater: (prev: AnimationScene) => AnimationScene, recordHistory = true) => {
      setScene((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setHistoryPast((past) => [...past.slice(-(MAX_HISTORY - 1)), cloneScene(prev)]);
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
        setHistoryFuture((f) => [cloneScene(cur), ...f.slice(0, MAX_HISTORY - 1)]);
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
        setHistoryPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneScene(cur)]);
        return next;
      });
      return future.slice(1);
    });
  }, []);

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

  // Ensure drawing cell exists on (layerId, frame) and apply mutation
  const handleCommitDrawingMutation = useCallback(
    (layerId: string, frame: number, mutator: (cell: DrawingCell) => DrawingCell) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.type !== 'drawing') return layer;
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

  // Upsert keyframe transform or bone angles at current frame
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
          if (layer.id !== layerId) return layer;
          const evaluated = evaluateLayerStateAtFrame(layer.keyframes, frame);
          const patch = updater(evaluated.transform, evaluated.boneAngles);
          const nextTransform: Transform2D = {
            ...evaluated.transform,
            ...(patch.transform ?? {}),
          };
          const nextBones: Record<string, number> = {
            ...evaluated.boneAngles,
            ...(patch.boneAngles ?? {}),
          };

          const existingIdx = layer.keyframes.findIndex((k) => k.frame === frame);
          const nextKfs = [...layer.keyframes];
          if (existingIdx >= 0) {
            nextKfs[existingIdx] = {
              ...nextKfs[existingIdx],
              transform: nextTransform,
              boneAngles: nextBones,
            };
          } else {
            nextKfs.push({
              frame,
              transform: nextTransform,
              easing: { ...DEFAULT_EASING },
              boneAngles: nextBones,
            });
            nextKfs.sort((a, b) => a.frame - b.frame);
          }
          return { ...layer, keyframes: nextKfs };
        }),
      }), false);
    },
    [commitSceneChange]
  );

  const handleInsertKeyframe = useCallback(() => {
    if (!activeLayer) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
        if (layer.keyframes.some((k) => k.frame === currentFrame)) return layer;
        const evalState = evaluateLayerStateAtFrame(layer.keyframes, currentFrame);
        return {
          ...layer,
          keyframes: [
            ...layer.keyframes,
            {
              frame: currentFrame,
              transform: evalState.transform,
              boneAngles: evalState.boneAngles,
              easing: { ...DEFAULT_EASING },
            },
          ].sort((a, b) => a.frame - b.frame),
        };
      }),
    }));
    showToast(`Inserted keyframe on Frame ${currentFrame}`);
  }, [activeLayer, commitSceneChange, currentFrame, showToast]);

  const handleToggleStopMotionKeyframe = useCallback(() => {
    if (!activeLayer) return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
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
    if (!activeLayer || activeLayer.type !== 'drawing') return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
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
          if (layer.id !== layerId) return layer;
          const evaluated = evaluateLayerStateAtFrame(layer.keyframes, frame);
          const idx = layer.keyframes.findIndex((k) => k.frame === frame);
          const nextKfs = [...layer.keyframes];
          if (idx >= 0) {
            nextKfs[idx] = { ...nextKfs[idx], ...patch };
          } else {
            nextKfs.push({
              frame,
              transform: evaluated.transform,
              boneAngles: evaluated.boneAngles,
              easing: { ...DEFAULT_EASING },
              ...patch,
            });
            nextKfs.sort((a, b) => a.frame - b.frame);
          }
          return { ...layer, keyframes: nextKfs };
        }),
      }), false);
    },
    [commitSceneChange]
  );

  const handleInitLayerDeformer = useCallback(
    (layerId: string, kind: 'curve' | 'envelope' | 'mesh', gridSize = 3) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((layer) => {
          if (layer.id !== layerId || layer.type !== 'drawing') return layer;
          const cellId = getExposedDrawingId(layer, currentFrame);
          const cell = cellId ? layer.drawings[cellId] : undefined;
          const allStrokes = cell
            ? [...cell.art.underlay, ...cell.art.colour, ...cell.art.line, ...cell.art.overlay]
            : [];
          const bounds = getStrokesBounds(allStrokes) ?? {
            minX: prev.width * 0.35,
            minY: prev.height * 0.25,
            maxX: prev.width * 0.65,
            maxY: prev.height * 0.75,
            width: prev.width * 0.3,
            height: prev.height * 0.5,
            cx: prev.width * 0.5,
            cy: prev.height * 0.5,
          };

          if (kind === 'curve') {
            const p0 = { x: bounds.cx, y: bounds.maxY };
            const p1 = { x: bounds.cx, y: bounds.minY };
            const c0 = { x: bounds.cx, y: bounds.maxY - (bounds.maxY - bounds.minY) * 0.33 };
            const c1 = { x: bounds.cx, y: bounds.minY + (bounds.maxY - bounds.minY) * 0.33 };
            return {
              ...layer,
              deformerMode: 'curve',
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
              envelopeDeformer: createEnvelopeFromBounds(bounds),
              keyframes: layer.keyframes.map((k) => ({ ...k, envelopePoints: undefined })),
            };
          }
          return {
            ...layer,
            deformerMode: 'meshWarp',
            meshWarp: createMeshWarpGrid(bounds, gridSize, gridSize),
            keyframes: layer.keyframes.map((k) => ({ ...k, meshVertices: undefined })),
          };
        }),
      }));
    },
    [commitSceneChange, currentFrame]
  );

  const handleAddPuppetPin = useCallback(
    (layerId: string, pin: PuppetPin) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === layerId
            ? { ...l, deformerMode: 'puppetWarp', puppetPins: [...(l.puppetPins ?? []), pin] }
            : l
        ),
      }));
    },
    [commitSceneChange]
  );

  const handleResetLayerDeformerPose = useCallback(
    (kind: 'curve' | 'envelope' | 'mesh' | 'puppet') => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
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
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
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
      if (!activeLayer) return;
      const breakdownKf = computeBreakdownKeyframe(activeLayer.keyframes, currentFrame, biasWeight);
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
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
    if (!activeLayer || activeLayer.type !== 'drawing') return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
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
    if (!activeLayer || activeLayer.type !== 'drawing') return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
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
    if (!activeLayer || activeLayer.type !== 'drawing') return;
    commitSceneChange((prev) => ({
      ...prev,
      layers: prev.layers.map((layer) => {
        if (layer.id !== activeLayer.id) return layer;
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
    if (!activeLayer || activeLayer.type !== 'drawing') return;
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
          const step = Math.max(1, Math.floor(channel.length / buckets));
          peaks = [];
          for (let i = 0; i < buckets; i++) {
            let max = 0;
            for (let j = 0; j < step; j++) {
              const v = Math.abs(channel[i * step + j] || 0);
              if (v > max) max = v;
            }
            peaks.push(max);
          }
          audioCtx.close();
        } catch {
          // Fallback waveform already set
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
        showToast(`Imported audio track "${audioLayer.name}"`);
      };
      reader.readAsDataURL(file);
    },
    [commitSceneChange, scene.totalFrames, showToast]
  );

  // Selected strokes actions
  const handleDeleteSelectedStrokes = useCallback(() => {
    if (!activeLayer || activeLayer.type !== 'drawing' || selectedStrokeIds.length === 0) return;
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
    if (!activeLayer || activeLayer.type !== 'drawing' || selectedStrokeIds.length === 0) return;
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

  // Harmony Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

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
      if (e.shiftKey && e.key.toLowerCase() === 'k') {
        setViewSettings((v) => ({ ...v, showStrokes: !v.showStrokes }));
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
        y: 'polyline',
        k: 'paint',
        c: 'closeGap',
        x: 'cutter',
        i: 'dropper',
        d: 'bone',
        m: 'meshWarp',
        h: 'hand',
        z: 'zoom',
        r: 'rotateView',
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) {
        setToolConfig((c) => ({ ...c, activeTool: mapped }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteSelectedStrokes,
    handleExtendExposure,
    handleInsertKeyframe,
    handleRedo,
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
    const ok = await exportSceneWebm(scene, (pct) => setExportProgress(pct));
    setExportProgress(null);
    showToast(ok ? 'Rendered animation movie (.webm)' : 'WebM export unavailable in this browser');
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
    onDuplicateSelectedStrokes: handleDuplicateSelectedStrokes,
    onDeleteSelectedStrokes: handleDeleteSelectedStrokes,
    onUpdateLayerTransform: (patch: Partial<Transform2D>) => {
      if (!activeLayer) return;
      handleUpdateLayerKeyframe(activeLayer.id, currentFrame, () => ({ transform: patch }));
    },
    onUpdateLayerBlendMode: (blendMode: BlendMode) => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, blendMode } : l)),
      }));
    },
    onUpdateLayerEasing: (easing: EasingCurve) => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.id !== activeLayer.id) return l;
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
    onUpdateLayerEffect: (effect: LayerEffectConfig) => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, effect } : l)),
      }));
    },
    onDeleteBone: (boneId: string) => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id
            ? { ...l, bones: l.bones.filter((b) => b.id !== boneId) }
            : l
        ),
      }));
    },
    onUpdateBoneAngle: (boneId: string, angle: number) => {
      if (!activeLayer) return;
      handleUpdateLayerKeyframe(activeLayer.id, currentFrame, (_t, prevBones) => ({
        boneAngles: { ...prevBones, [boneId]: angle },
      }));
    },
    onSetLayerDeformerMode: (mode: DeformerType) => {
      if (!activeLayer) return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === activeLayer.id ? { ...l, deformerMode: mode } : l)),
      }));
      showToast(`Switched deformer mode to ${mode}`);
    },
    onInitLayerDeformer: handleInitLayerDeformer,
    onResetLayerDeformerPose: handleResetLayerDeformerPose,
    onRemoveLayerDeformer: handleRemoveLayerDeformer,
    onApplyBreakdownPose: handleApplyBreakdownPose,
    onToggleShapeTween: handleToggleShapeTween,
    onUpdateMasterController: handleUpdateMasterController,
    onSubstituteDrawing: (drawingId: string) => {
      if (!activeLayer || activeLayer.type !== 'drawing') return;
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === activeLayer.id
            ? { ...l, exposures: { ...l.exposures, [currentFrame]: drawingId } }
            : l
        ),
      }));
    },
    onDuplicateDrawing: handleDuplicateDrawing,
    onCreateBlankDrawing: handleCreateBlankDrawing,
    onStampTemplate: (tpl: LibraryTemplate) => {
      if (!activeLayer || activeLayer.type !== 'drawing') {
        showToast('Select a Drawing layer to insert library artwork');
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
    onToggleLayerLock: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
      }));
    },
    onToggleLayerSolo: (layerId: string) => {
      commitSceneChange((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === layerId ? { ...l, solo: !l.solo } : l)),
      }));
    },
    onInsertKeyframe: handleInsertKeyframe,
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
      className="h-[100dvh] w-screen bg-[#232326] text-[#E4E4E7] flex flex-col overflow-hidden"
    >
      {/* Top Studio Bar */}
      <TopBar
        sceneName={scene.name}
        workspaceView={workspaceView}
        isPlaying={isPlaying}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        exportProgress={exportProgress}
        onChangeView={setWorkspaceView}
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
              selectedStrokeIds={selectedStrokeIds}
              selectedBoneId={selectedBoneId}
              onSelectStrokes={setSelectedStrokeIds}
              onSelectBone={setSelectedBoneId}
              onChangeViewSettings={(patch) => setViewSettings((v) => ({ ...v, ...patch }))}
              onChangeToolConfig={(patch) => setToolConfig((c) => ({ ...c, ...patch }))}
              onCommitDrawingMutation={handleCommitDrawingMutation}
              onUpdateLayerKeyframe={handleUpdateLayerKeyframe}
              onAddBoneToLayer={(layerId: string, bone: BoneNode) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.map((l) =>
                    l.id === layerId ? { ...l, bones: [...l.bones, bone] } : l
                  ),
                }));
              }}
              onUpdateDeformerKeyframe={handleUpdateDeformerKeyframe}
              onInitLayerDeformer={handleInitLayerDeformer}
              onAddPuppetPin={handleAddPuppetPin}
              onUpdateMasterController={handleUpdateMasterController}
              onPickColorFromCanvas={handlePickColorFromCanvas}
              onCreateColourArtFromLineArt={handleCreateColourArtFromLineArt}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onStatusMessage={showToast}
            />
          )}

          {workspaceView === 'stage3d' && (
            <Stage3DView
              scene={scene}
              currentFrame={currentFrame}
              activeLayerId={activeLayerId}
              onSelectLayer={setActiveLayerId}
              onUpdateLayerZ={(layerId, z) =>
                handleUpdateLayerKeyframe(layerId, currentFrame, () => ({ transform: { z } }))
              }
              onUpdateLayer3DRotation={(layerId, rotateX, rotateY) =>
                handleUpdateLayerKeyframe(layerId, currentFrame, () => ({
                  transform: { rotateX, rotateY },
                }))
              }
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
                commitSceneChange((prev) => {
                  const conn = prev.connections.find((c) => c.id === connectionId);
                  const nextLayers = conn
                    ? prev.layers.map((l) =>
                        l.id === conn.toNodeId && l.parentId === conn.fromNodeId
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
              onToggleEffectOnLayer={(layerId: string) => {
                commitSceneChange((prev) => ({
                  ...prev,
                  layers: prev.layers.map((l) => {
                    if (l.id !== layerId || l.type !== 'drawing') return l;
                    const cur = l.effect;
                    return {
                      ...l,
                      effect: cur
                        ? { ...cur, enabled: !cur.enabled }
                        : {
                            type: 'glow',
                            enabled: true,
                            blurRadius: 6,
                            shadowOffsetX: 5,
                            shadowOffsetY: 6,
                            shadowColor: '#000000',
                            glowColor: '#F59E0B',
                            glowStrength: 10,
                            redScale: 1,
                            greenScale: 1,
                            blueScale: 1,
                            alphaScale: 0.8,
                          },
                    };
                  }),
                }));
                showToast('Toggled Layer FX node');
              }}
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
                    if (l.id !== layerId) return l;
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
              className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-md bg-[#18181B]/92 border border-[#3F3F46] text-xs text-[#F4F4F5] shadow-lg whitespace-nowrap"
            >
              {statusToast}
            </div>
          )}
        </div>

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
        className="md:hidden h-[52px] bg-[#202024] border-t border-[#141416] grid grid-cols-5 items-center shrink-0 z-30 px-1"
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
                isOpen ? 'bg-[#3B82F6]/20 text-[#60A5FA]' : 'text-[#A1A1AA] active:text-white'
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
            className="h-[58dvh] bg-[#262629] border-t border-[#42424A] rounded-t-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 pt-2 pb-2 bg-[#222226] border-b border-[#34343B] flex flex-col gap-1.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-[#52525B] mx-auto" aria-hidden="true" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white capitalize">
                  {mobileSheet === 'tool' ? 'Tool Properties' : mobileSheet}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheet(null)}
                  aria-label="Close drawer"
                  className="w-8 h-8 rounded-md hover:bg-[#35353C] flex items-center justify-center text-[#D4D4D8]"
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
            </div>
          </div>
        </div>
      )}

      {/* Export Studio Modal */}
      {exportModalOpen && (
        <ExportModal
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
