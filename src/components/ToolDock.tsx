import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ToolId } from '../engine/types';
import { ToolSvgIcon } from './ToolIcons';

interface ToolDockProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  mobileCompact?: boolean;
}

type ToolGroupId = 'select' | 'draw' | 'shape' | 'deform' | 'warp' | 'view';

interface ToolItem {
  id: ToolId;
  label: string;
  hotkey: string;
  group: ToolGroupId;
}

const GROUP_LABELS: Record<ToolGroupId, string> = {
  select: 'Select & Vector Paths',
  draw: 'Draw & Paint',
  shape: 'Vector Shapes',
  deform: 'Rig & Deformers',
  warp: 'Transform & Retouch',
  view: 'Stage Navigation',
};

const TOOL_ITEMS: ToolItem[] = [
  // Selection & Lasso
  { id: 'select', label: 'Select Object', hotkey: 'V', group: 'select' },
  { id: 'cutter', label: 'Lasso Select (Merge)', hotkey: 'L', group: 'select' },
  { id: 'polyLasso', label: 'Polygonal Lasso', hotkey: 'Shift+L', group: 'select' },
  { id: 'objectSelect', label: 'Object Select', hotkey: 'W', group: 'select' },
  { id: 'magicWand', label: 'Color Range Select', hotkey: 'Shift+W', group: 'select' },
  { id: 'contour', label: 'Contour Editor', hotkey: 'A', group: 'select' },
  { id: 'centerline', label: 'Centerline Editor', hotkey: 'Shift+A', group: 'select' },
  { id: 'penBezier', label: 'Bezier Pen', hotkey: 'P', group: 'select' },
  { id: 'curvePull', label: 'Direct Curve Pull', hotkey: 'Shift+P', group: 'select' },

  // Draw & Paint
  { id: 'brush', label: 'Vector Brush', hotkey: 'B', group: 'draw' },
  { id: 'pencil', label: 'Pencil Line', hotkey: 'N', group: 'draw' },
  { id: 'mixerBrush', label: 'Wet Mixer Brush', hotkey: 'Shift+B', group: 'draw' },
  { id: 'paint', label: 'Paint Bucket (Close Gap)', hotkey: 'G', group: 'draw' },
  { id: 'gradientTool', label: 'Gradient Fill', hotkey: 'Shift+G', group: 'draw' },
  { id: 'closeGap', label: 'Close Gap Stroke', hotkey: 'C', group: 'draw' },
  { id: 'eraser', label: 'Vector Eraser', hotkey: 'E', group: 'draw' },
  { id: 'dropper', label: 'Color Eyedropper', hotkey: 'I', group: 'draw' },
  { id: 'text', label: 'Text Tool', hotkey: 'T', group: 'draw' },

  // Vector Shapes
  { id: 'line', label: 'Line Tool', hotkey: '1', group: 'shape' },
  { id: 'rectangle', label: 'Rectangle', hotkey: '2', group: 'shape' },
  { id: 'ellipse', label: 'Ellipse', hotkey: '3', group: 'shape' },
  { id: 'polyline', label: 'Polyline', hotkey: '4', group: 'shape' },
  { id: 'shapeStar', label: 'Shapes (Star / Poly)', hotkey: '5', group: 'shape' },

  // Rig & Deformers
  { id: 'pivot', label: 'Pivot Point', hotkey: 'Y', group: 'deform' },
  { id: 'bone', label: 'Bone Rig Tool', hotkey: 'X', group: 'deform' },
  { id: 'ikBone', label: 'IK Joint Pose', hotkey: 'Shift+X', group: 'deform' },
  { id: 'curveDeform', label: 'Curve Deformer', hotkey: 'D', group: 'deform' },
  { id: 'envelopeDeform', label: 'Envelope Deformer', hotkey: 'Shift+D', group: 'deform' },
  { id: 'meshWarp', label: 'Mesh Warp Grid', hotkey: 'M', group: 'deform' },
  { id: 'mwpWarp', label: 'Mesh Warp (MWP)', hotkey: 'Shift+M', group: 'deform' },
  { id: 'puppetWarp', label: 'Puppet Pin Warp', hotkey: 'U', group: 'deform' },
  { id: 'arcDeform', label: 'Bend, Twist & Wave', hotkey: 'Shift+U', group: 'deform' },
  { id: 'liquify', label: 'Liquify Sculpt', hotkey: 'Q', group: 'deform' },
  { id: 'freezeMask', label: 'Liquify Freeze Mask', hotkey: 'Shift+F', group: 'deform' },
  { id: 'studio360', label: '360° Studio', hotkey: 'Shift+3', group: 'deform' },

  // Transform & Retouch
  { id: 'transform', label: 'Stage Transform', hotkey: 'Shift+T', group: 'warp' },
  { id: 'freeTransform', label: 'Free Transform', hotkey: 'Ctrl+T', group: 'warp' },
  { id: 'perspectiveWarp', label: 'Perspective Warp', hotkey: 'Shift+V', group: 'warp' },
  { id: 'knife', label: 'Vector Knife Slice', hotkey: 'K', group: 'warp' },
  { id: 'smudge', label: 'Smudge Blend', hotkey: 'Shift+S', group: 'warp' },
  { id: 'cloneStamp', label: 'Clone Stamp', hotkey: 'S', group: 'warp' },
  { id: 'spotHeal', label: 'Spot Heal / Remove', hotkey: 'J', group: 'warp' },
  { id: 'contentAwareMove', label: 'Content-Aware Move', hotkey: 'Shift+J', group: 'warp' },
  { id: 'cropTool', label: 'Crop / Artboard', hotkey: 'Shift+C', group: 'warp' },

  // Viewport
  { id: 'hand', label: 'Hand Pan', hotkey: 'H', group: 'view' },
  { id: 'zoom', label: 'Zoom View', hotkey: 'Z', group: 'view' },
  { id: 'rotateView', label: 'Rotate Desk', hotkey: 'R', group: 'view' },
];

const GROUP_ORDER: ToolGroupId[] = ['select', 'draw', 'shape', 'deform', 'warp', 'view'];

export const ToolDock: React.FC<ToolDockProps> = ({
  activeTool,
  onSelectTool,
  mobileCompact = false,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (mobileCompact) {
    return (
      <div className="p-2.5 space-y-3">
        {GROUP_ORDER.map((groupId) => {
          const items = TOOL_ITEMS.filter((t) => t.group === groupId);
          return (
            <div key={groupId} className="space-y-1.5">
              <div className="text-[10px] font-semibold tracking-wide text-[var(--text-muted)] px-1">
                {GROUP_LABELS[groupId]}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {items.map((tool) => {
                  const isActive = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => onSelectTool(tool.id)}
                      aria-label={tool.label}
                      aria-pressed={isActive}
                      className={`min-h-[42px] px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2 text-left transition-colors ${
                        isActive
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <ToolSvgIcon toolId={tool.id} className="w-[17px] h-[17px] shrink-0" />
                        <span className="text-[11px] leading-tight truncate">{tool.label}</span>
                      </span>
                      <span
                        className={`text-[9px] font-mono shrink-0 ${
                          isActive ? 'text-[var(--accent-fg)]/75' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {tool.hotkey}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <aside
      aria-label="ToonSe Tool Dock"
      data-testid="toonse-tool-dock"
      data-expanded={expanded ? 'true' : 'false'}
      className={`${
        expanded ? 'w-[236px]' : 'w-[48px]'
      } bg-[var(--bg-panel)] border-r border-[var(--border-subtle)] flex flex-col shrink-0 select-none transition-[width] duration-150 overflow-hidden`}
    >
      {/* Expand / Collapse Tool Dock Toggle */}
      <div className="p-1.5 border-b border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          data-testid="tool-dock-expand-btn"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse Tool Names' : 'Expand Tool Names'}
          title={expanded ? 'Collapse to icons only' : 'Expand to show tool icons and names'}
          onClick={() => setExpanded((v) => !v)}
          className="w-full h-8 px-1.5 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] flex items-center justify-center gap-1.5 text-[11px] font-medium transition-colors"
        >
          {expanded ? (
            <>
              <span className="flex-1 text-left truncate pl-1">Tools</span>
              <ChevronLeft className="w-4 h-4 shrink-0 text-[var(--text-muted)]" />
            </>
          ) : (
            <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-primary)]" />
          )}
        </button>
      </div>

      {/* Scrollable Tool List: Icons ONLY when collapsed, Icon + Name + Hotkey when expanded */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1.5 py-2 space-y-2">
        {GROUP_ORDER.map((groupId, gIdx) => {
          const items = TOOL_ITEMS.filter((t) => t.group === groupId);
          return (
            <div key={groupId} className="space-y-1">
              {expanded ? (
                <div className="px-1.5 pt-1 text-[10px] font-semibold tracking-wide text-[var(--text-muted)]">
                  {GROUP_LABELS[groupId]}
                </div>
              ) : (
                gIdx > 0 && (
                  <div
                    className="w-6 h-px bg-[var(--border-strong)] mx-auto my-1.5"
                    aria-hidden="true"
                  />
                )
              )}

              {items.map((tool) => {
                const isActive = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    data-testid={`tool-btn-${tool.id}`}
                    onClick={() => onSelectTool(tool.id)}
                    aria-label={`${tool.label} (${tool.hotkey})`}
                    aria-pressed={isActive}
                    title={`${tool.label} (${tool.hotkey})`}
                    className={`w-full rounded-md transition-colors flex items-center ${
                      expanded
                        ? 'h-8 px-2 justify-between gap-2 text-left'
                        : 'h-8 justify-center'
                    } ${
                      isActive
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold shadow-xs'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {expanded ? (
                      <>
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ToolSvgIcon toolId={tool.id} className="w-[17px] h-[17px] shrink-0" />
                          <span className="text-[11px] truncate">{tool.label}</span>
                        </span>
                        <span
                          className={`text-[9px] font-mono shrink-0 ${
                            isActive ? 'text-[var(--accent-fg)]/75' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {tool.hotkey}
                        </span>
                      </>
                    ) : (
                      <ToolSvgIcon toolId={tool.id} className="w-[18px] h-[18px] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </aside>
  );
};
