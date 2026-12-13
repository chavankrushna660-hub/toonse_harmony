import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ToolId } from '../engine/types';

interface ToolDockProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  mobileCompact?: boolean;
}

type ToolGroupId = 'select' | 'draw' | 'shape' | 'deform' | 'warp' | 'view';

interface ToolItem {
  id: ToolId;
  label: string;
  shortLabel: string;
  hotkey: string;
  group: ToolGroupId;
  accent?: string;
}

const GROUP_LABELS: Record<ToolGroupId, string> = {
  select: 'Select & Lasso',
  draw: 'Draw & Paint',
  shape: 'Vector Shapes',
  deform: 'Rig & Deformers',
  warp: 'Transform & Retouch',
  view: 'Stage Navigation',
};

const TOOL_ITEMS: ToolItem[] = [
  // Selection & Lasso
  { id: 'select', label: 'Select Object', shortLabel: 'Sel', hotkey: 'V', group: 'select' },
  { id: 'cutter', label: 'Lasso Select (Merge)', shortLabel: 'Lasso', hotkey: 'L', group: 'select', accent: '#38BDF8' },
  { id: 'polyLasso', label: 'Polygonal Lasso', shortLabel: 'PolyL', hotkey: 'Shift+L', group: 'select' },
  { id: 'objectSelect', label: 'Subject Select', shortLabel: 'Subj', hotkey: 'W', group: 'select' },
  { id: 'magicWand', label: 'Color Range Select', shortLabel: 'Color', hotkey: 'Shift+W', group: 'select' },
  { id: 'contour', label: 'Contour Editor', shortLabel: 'Cont', hotkey: 'A', group: 'select' },
  { id: 'centerline', label: 'Centerline Editor', shortLabel: 'Cent', hotkey: 'Shift+A', group: 'select' },
  { id: 'penBezier', label: 'Bezier Pen', shortLabel: 'Pen', hotkey: 'P', group: 'select' },
  { id: 'curvePull', label: 'Direct Curve Pull', shortLabel: 'Pull', hotkey: 'Shift+P', group: 'select' },

  // Draw & Paint
  { id: 'brush', label: 'Vector Brush', shortLabel: 'Brush', hotkey: 'B', group: 'draw', accent: '#60A5FA' },
  { id: 'pencil', label: 'Pencil Line', shortLabel: 'Pncl', hotkey: 'N', group: 'draw' },
  { id: 'mixerBrush', label: 'Wet Mixer Brush', shortLabel: 'Mix', hotkey: 'Shift+B', group: 'draw' },
  { id: 'paint', label: '1-Tap Paint Bucket', shortLabel: 'Fill', hotkey: 'G', group: 'draw', accent: '#34D399' },
  { id: 'gradientTool', label: 'Gradient Fill', shortLabel: 'Grad', hotkey: 'Shift+G', group: 'draw' },
  { id: 'closeGap', label: 'Close Gap Stroke', shortLabel: 'Gap', hotkey: 'C', group: 'draw' },
  { id: 'eraser', label: 'Vector Eraser', shortLabel: 'Erase', hotkey: 'E', group: 'draw' },
  { id: 'dropper', label: 'Color Eyedropper', shortLabel: 'Pick', hotkey: 'I', group: 'draw' },
  { id: 'text', label: 'Text Tool', shortLabel: 'Text', hotkey: 'T', group: 'draw' },

  // Vector Shapes
  { id: 'line', label: 'Line Tool', shortLabel: 'Line', hotkey: '1', group: 'shape' },
  { id: 'rectangle', label: 'Rectangle', shortLabel: 'Rect', hotkey: '2', group: 'shape' },
  { id: 'ellipse', label: 'Ellipse', shortLabel: 'Oval', hotkey: '3', group: 'shape' },
  { id: 'polyline', label: 'Polyline', shortLabel: 'Poly', hotkey: '4', group: 'shape' },

  // Rig & Deformers
  { id: 'bone', label: 'Bone Rig Tool', shortLabel: 'Bone', hotkey: 'X', group: 'deform', accent: '#FACC15' },
  { id: 'ikBone', label: 'IK Joint Pose', shortLabel: 'IK', hotkey: 'Shift+X', group: 'deform', accent: '#FACC15' },
  { id: 'curveDeform', label: 'Curve Deformer', shortLabel: 'Curve', hotkey: 'D', group: 'deform', accent: '#C084FC' },
  { id: 'envelopeDeform', label: 'Envelope Deformer', shortLabel: 'Env', hotkey: 'Shift+D', group: 'deform', accent: '#C084FC' },
  { id: 'meshWarp', label: 'Mesh Warp Grid', shortLabel: 'Mesh', hotkey: 'M', group: 'deform', accent: '#C084FC' },
  { id: 'puppetWarp', label: 'Puppet Pin Warp', shortLabel: 'Pup', hotkey: 'U', group: 'deform', accent: '#C084FC' },
  { id: 'liquify', label: 'Liquify Sculpt', shortLabel: 'Liq', hotkey: 'Q', group: 'deform', accent: '#FB923C' },
  { id: 'freezeMask', label: 'Liquify Freeze Mask', shortLabel: 'Frz', hotkey: 'Shift+F', group: 'deform' },

  // Transform & Retouch
  { id: 'transform', label: 'Stage Transform', shortLabel: 'Trns', hotkey: 'Shift+T', group: 'warp' },
  { id: 'freeTransform', label: 'Free Transform', shortLabel: 'FreeT', hotkey: 'Ctrl+T', group: 'warp' },
  { id: 'perspectiveWarp', label: 'Perspective Warp', shortLabel: 'Persp', hotkey: 'Shift+V', group: 'warp' },
  { id: 'smudge', label: 'Smudge Blend', shortLabel: 'Smdg', hotkey: 'Shift+S', group: 'warp' },
  { id: 'cloneStamp', label: 'Clone Stamp', shortLabel: 'Clone', hotkey: 'S', group: 'warp' },
  { id: 'spotHeal', label: 'Spot Heal / Clean', shortLabel: 'Heal', hotkey: 'J', group: 'warp' },
  { id: 'contentAwareMove', label: 'Patch Move', shortLabel: 'Move', hotkey: 'Shift+J', group: 'warp' },
  { id: 'cropTool', label: 'Crop / Artboard', shortLabel: 'Crop', hotkey: 'Shift+C', group: 'warp' },

  // Viewport
  { id: 'hand', label: 'Hand Pan', shortLabel: 'Pan', hotkey: 'H', group: 'view' },
  { id: 'zoom', label: 'Zoom View', shortLabel: 'Zoom', hotkey: 'Z', group: 'view' },
  { id: 'rotateView', label: 'Rotate Desk', shortLabel: 'Rot', hotkey: 'R', group: 'view' },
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
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF] px-1">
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
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2 text-left transition-colors ${
                        isActive
                          ? 'bg-[#2563EB] border-[#60A5FA] text-white font-semibold'
                          : 'bg-[#2A2A30] border-[#383842] text-[#E4E4E7] hover:bg-[#34343C]'
                      }`}
                    >
                      <span className="text-[11px] leading-tight truncate">{tool.label}</span>
                      <span className="text-[9px] font-mono text-[#A1A1AA] shrink-0">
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
        expanded ? 'w-[224px]' : 'w-[58px]'
      } bg-[#242428] border-r border-[#161618] flex flex-col shrink-0 select-none transition-[width] duration-150 overflow-hidden`}
    >
      {/* Expand / Collapse Tool Names Toggle */}
      <div className="p-1.5 border-b border-[#18181C] shrink-0">
        <button
          type="button"
          data-testid="tool-dock-expand-btn"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse Tool Names' : 'Expand Tool Names'}
          title={expanded ? 'Collapse tool dock' : 'Expand dock to view full tool names'}
          onClick={() => setExpanded((v) => !v)}
          className="w-full h-8 px-2 rounded bg-[#2E2E35] hover:bg-[#3B3B45] border border-[#3F3F4A] text-[#F4F4F5] flex items-center justify-between gap-1 text-[11px] font-medium transition-colors"
        >
          {expanded ? (
            <>
              <span className="truncate">Tool Names</span>
              <ChevronLeft className="w-3.5 h-3.5 shrink-0 text-[#9CA3AF]" />
            </>
          ) : (
            <span className="w-full flex items-center justify-center gap-0.5 text-[10px]">
              <span>Tools</span>
              <ChevronRight className="w-3 h-3 shrink-0 text-[#9CA3AF]" />
            </span>
          )}
        </button>
      </div>

      {/* Scrollable Tool List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1.5 py-2 space-y-2.5">
        {GROUP_ORDER.map((groupId, gIdx) => {
          const items = TOOL_ITEMS.filter((t) => t.group === groupId);
          return (
            <div key={groupId} className="space-y-1">
              {expanded ? (
                <div className="px-1.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8E8E98]">
                  {GROUP_LABELS[groupId]}
                </div>
              ) : (
                gIdx > 0 && <div className="w-7 h-px bg-[#383842] mx-auto my-1" aria-hidden="true" />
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
                    className={`w-full rounded transition-colors flex items-center ${
                      expanded
                        ? 'h-8 px-2 justify-between gap-2 text-left'
                        : 'h-8 px-1 justify-center text-center'
                    } ${
                      isActive
                        ? 'bg-[#2563EB] text-white font-semibold'
                        : 'text-[#D4D4D8] hover:bg-[#32323A] hover:text-white'
                    }`}
                  >
                    {expanded ? (
                      <>
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: isActive ? '#FFFFFF' : tool.accent || '#6B7280',
                            }}
                          />
                          <span className="text-[11px] truncate">{tool.label}</span>
                        </span>
                        <span
                          className={`text-[9px] font-mono shrink-0 ${
                            isActive ? 'text-blue-100' : 'text-[#8E8E98]'
                          }`}
                        >
                          {tool.hotkey}
                        </span>
                      </>
                    ) : (
                      <span className="text-[10px] font-medium tracking-tight leading-none truncate">
                        {tool.shortLabel}
                      </span>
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
