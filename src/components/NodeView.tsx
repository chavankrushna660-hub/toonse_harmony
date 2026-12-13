import React, { useRef, useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Link2,
  Monitor,
  Plus,
  SlidersHorizontal,
  Unlink2,
} from 'lucide-react';
import { AnimationScene, Point2D } from '../engine/types';

interface NodeViewProps {
  scene: AnimationScene;
  activeLayerId: string;
  onSelectLayer: (layerId: string) => void;
  onMoveNode: (nodeId: string, pos: Point2D, isSystem: boolean) => void;
  onConnectNodes: (fromId: string, toId: string) => void;
  onDeleteConnection: (connectionId: string) => void;
  onToggleLayerVisible: (layerId: string) => void;
  onAddDrawingLayer: () => void;
  onAddPegForLayer: () => void;
  onToggleEffectOnLayer: (layerId: string) => void;
}

const NODE_W = 152;
const NODE_H = 44;

export const NodeView: React.FC<NodeViewProps> = ({
  scene,
  activeLayerId,
  onSelectLayer,
  onMoveNode,
  onConnectNodes,
  onDeleteConnection,
  onToggleLayerVisible,
  onAddDrawingLayer,
  onAddPegForLayer,
  onToggleEffectOnLayer,
}) => {
  const [pan, setPan] = useState<Point2D>({ x: 30, y: 20 });
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const dragRef = useRef<
    | null
    | { kind: 'pan'; startX: number; startY: number; initPan: Point2D }
    | { kind: 'node'; nodeId: string; isSystem: boolean; startX: number; startY: number; initPos: Point2D }
  >(null);

  const getNodePos = (id: string): Point2D | null => {
    const layer = scene.layers.find((l) => l.id === id);
    if (layer) return layer.nodePos;
    const sys = scene.systemNodes.find((n) => n.id === id);
    if (sys) return sys.pos;
    return null;
  };

  const handleBgPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-node-card]')) return;
    setConnectingFrom(null);
    dragRef.current = {
      kind: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      initPan: { ...pan },
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const op = dragRef.current;
    if (!op) return;
    if (op.kind === 'pan') {
      setPan({
        x: op.initPan.x + (e.clientX - op.startX),
        y: op.initPan.y + (e.clientY - op.startY),
      });
    } else if (op.kind === 'node') {
      onMoveNode(
        op.nodeId,
        {
          x: Math.round(op.initPos.x + (e.clientX - op.startX)),
          y: Math.round(op.initPos.y + (e.clientY - op.startY)),
        },
        op.isSystem
      );
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleOutputClick = (nodeId: string) => {
    setConnectingFrom((prev) => (prev === nodeId ? null : nodeId));
  };

  const handleInputClick = (targetId: string) => {
    if (connectingFrom && connectingFrom !== targetId) {
      onConnectNodes(connectingFrom, targetId);
      setConnectingFrom(null);
    }
  };

  return (
    <div
      data-testid="toonse-node-view"
      onPointerDown={handleBgPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="relative flex-1 min-w-0 min-h-0 bg-[var(--bg-app)] overflow-hidden select-none"
      style={{
        backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.22) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
    >
      {/* Node View Top Action Strip */}
      <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5 bg-[var(--bg-panel)]/95 border border-[var(--border-strong)] rounded-md px-2 py-1.5 shadow-sm">
        <span className="text-xs font-semibold text-[var(--text-primary)] mr-1">Node View</span>
        <button
          type="button"
          onClick={onAddDrawingLayer}
          className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-primary)] flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5 text-[#3B82F6]" />
          <span>Drawing</span>
        </button>
        <button
          type="button"
          onClick={onAddPegForLayer}
          className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-primary)] flex items-center gap-1"
        >
          <GitBranch className="w-3.5 h-3.5 text-[#22C55E]" />
          <span>Peg</span>
        </button>
        <button
          type="button"
          onClick={() => onToggleEffectOnLayer(activeLayerId)}
          className="h-7 px-2 rounded bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-primary)] flex items-center gap-1"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#A855F7]" />
          <span>Toggle FX</span>
        </button>
        {connectingFrom && (
          <span className="text-[11px] text-[#F59E0B] font-medium pl-1">
            Tap any top port to connect cable
          </span>
        )}
      </div>

      {/* Node Graph World Container */}
      <div
        className="absolute inset-0"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
      >
        {/* SVG Cables Layer */}
        <svg className="absolute inset-0 w-[2400px] h-[1600px] overflow-visible pointer-events-none">
          {scene.connections.map((conn) => {
            const pFrom = getNodePos(conn.fromNodeId);
            const pTo = getNodePos(conn.toNodeId);
            if (!pFrom || !pTo) return null;
            const x1 = pFrom.x + NODE_W * 0.5;
            const y1 = pFrom.y + NODE_H;
            const x2 = pTo.x + NODE_W * 0.5;
            const y2 = pTo.y;
            const cy = (y1 + y2) * 0.5;
            const path = `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`;
            return (
              <g key={conn.id} className="pointer-events-auto cursor-pointer">
                <path
                  d={path}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth={2}
                  className="hover:stroke-[#EF4444] transition-colors"
                  onClick={() => onDeleteConnection(conn.id)}
                >
                  <title>Click cable to disconnect</title>
                </path>
              </g>
            );
          })}
        </svg>

        {/* Layer Nodes */}
        {scene.layers.map((layer) => {
          const isSelected = layer.id === activeLayerId;
          const accent =
            layer.type === 'peg'
              ? '#22C55E'
              : layer.type === 'camera'
                ? '#06B6D4'
                : layer.type === 'audio'
                  ? '#F59E0B'
                  : '#3B82F6';

          return (
            <div
              key={layer.id}
              data-node-card="true"
              style={{
                left: `${layer.nodePos.x}px`,
                top: `${layer.nodePos.y}px`,
                width: `${NODE_W}px`,
                height: `${NODE_H}px`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectLayer(layer.id);
                dragRef.current = {
                  kind: 'node',
                  nodeId: layer.id,
                  isSystem: false,
                  startX: e.clientX,
                  startY: e.clientY,
                  initPos: { ...layer.nodePos },
                };
              }}
              className={`absolute rounded-md border flex items-center justify-between px-2.5 cursor-grab active:cursor-grabbing shadow-md transition-colors ${
                isSelected
                  ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
                  : layer.visible
                    ? 'bg-[var(--bg-panel)] border-[var(--border-strong)] hover:border-[var(--accent)]/60'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] opacity-55'
              }`}
            >
              <button
                type="button"
                aria-label={`Connect to ${layer.name} input`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleInputClick(layer.id);
                }}
                className={`absolute -top-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border transition-transform ${
                  connectingFrom
                    ? 'bg-[#F59E0B] border-white scale-110'
                    : 'bg-[var(--bg-surface)] border-[#94A3B8] hover:bg-[#3B82F6]'
                }`}
              />

              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-5 rounded-xs shrink-0" style={{ backgroundColor: accent }} />
                {layer.type === 'peg' ? (
                  <GitBranch className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
                ) : layer.type === 'camera' ? (
                  <Camera className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
                ) : (
                  <Layers className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">{layer.name}</div>
                  <div className="text-[9px] text-[var(--text-muted)] truncate">
                    {layer.bones.length > 0
                      ? `Rig (${layer.bones.length}b)`
                      : layer.effect?.enabled
                        ? `FX: ${layer.effect.type}`
                        : layer.type}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label={`Toggle ${layer.name} node enabled`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLayerVisible(layer.id);
                }}
                className="w-6 h-6 rounded hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-secondary)] shrink-0"
              >
                {layer.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              </button>

              <button
                type="button"
                aria-label={`Start cable from ${layer.name} output`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleOutputClick(layer.id);
                }}
                className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border ${
                  connectingFrom === layer.id
                    ? 'bg-[#3B82F6] border-white'
                    : 'bg-[var(--bg-surface)] border-[#94A3B8] hover:bg-[#22C55E]'
                }`}
              />
            </div>
          );
        })}

        {/* System Nodes */}
        {scene.systemNodes.map((sys) => {
          const isComposite = sys.kind === 'composite';
          return (
            <div
              key={sys.id}
              data-node-card="true"
              style={{
                left: `${sys.pos.x}px`,
                top: `${sys.pos.y}px`,
                width: `${NODE_W}px`,
                height: `${NODE_H}px`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                dragRef.current = {
                  kind: 'node',
                  nodeId: sys.id,
                  isSystem: true,
                  startX: e.clientX,
                  startY: e.clientY,
                  initPos: { ...sys.pos },
                };
              }}
              className="absolute rounded-md border bg-[var(--bg-panel)] border-[#7C3AED]/70 px-3 flex items-center justify-between cursor-grab active:cursor-grabbing shadow-md"
            >
              <button
                type="button"
                aria-label={`Connect to ${sys.name} input`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleInputClick(sys.id);
                }}
                className={`absolute -top-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border ${
                  connectingFrom
                    ? 'bg-[#F59E0B] border-white'
                    : 'bg-[var(--bg-surface)] border-[#A78BFA] hover:bg-[#A855F7]'
                }`}
              />
              <div className="flex items-center gap-2">
                {isComposite ? (
                  <Link2 className="w-3.5 h-3.5 text-[#A78BFA]" />
                ) : sys.kind === 'display' ? (
                  <Monitor className="w-3.5 h-3.5 text-[#38BDF8]" />
                ) : (
                  <Unlink2 className="w-3.5 h-3.5 text-[#F472B6]" />
                )}
                <span className="text-xs font-semibold text-[var(--text-primary)]">{sys.name}</span>
              </div>
              {isComposite && (
                <button
                  type="button"
                  aria-label="Start cable from Composite"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOutputClick(sys.id);
                  }}
                  className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[var(--bg-surface)] border border-[#A78BFA] hover:bg-[#22C55E]"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
