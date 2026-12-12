import React from 'react';
import {
  Activity,
  Bone,
  Brush,
  Circle,
  Eraser,
  Grid2X2,
  Hand,
  Hexagon,
  Lasso,
  Minus,
  MousePointer2,
  Move,
  PaintBucket,
  PenTool,
  Pencil,
  Pin,
  Pipette,
  RotateCw,
  Spline,
  Square,
  Type,
  Waves,
  Waypoints,
  Wrench,
  ZoomIn,
} from 'lucide-react';
import { ToolId } from '../engine/types';

interface ToolDockProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  mobileCompact?: boolean;
}

export interface ToolDescriptor {
  id: ToolId;
  label: string;
  shortLabel: string;
  hotkey: string;
  group: 'select' | 'draw' | 'shape' | 'paint' | 'rig' | 'view';
  icon: React.FC<{ className?: string }>;
}

export const HARMONY_TOOLS: ToolDescriptor[] = [
  { id: 'select', label: 'Select', shortLabel: 'Select', hotkey: 'V', group: 'select', icon: MousePointer2 },
  { id: 'contour', label: 'Contour Editor', shortLabel: 'Contour', hotkey: 'A', group: 'select', icon: Spline },
  { id: 'centerline', label: 'Centerline Editor', shortLabel: 'Center', hotkey: 'W', group: 'select', icon: Waypoints },
  { id: 'cutter', label: 'Cutter Lasso', shortLabel: 'Cutter', hotkey: 'X', group: 'select', icon: Lasso },

  { id: 'brush', label: 'Vector Brush', shortLabel: 'Brush', hotkey: 'B', group: 'draw', icon: Brush },
  { id: 'pencil', label: 'Pencil', shortLabel: 'Pencil', hotkey: 'P', group: 'draw', icon: Pencil },
  { id: 'liquify', label: 'Liquify Brush', shortLabel: 'Liquify', hotkey: 'Q', group: 'draw', icon: Waves },
  { id: 'eraser', label: 'Eraser', shortLabel: 'Eraser', hotkey: 'E', group: 'draw', icon: Eraser },
  { id: 'text', label: 'Text', shortLabel: 'Text', hotkey: 'T', group: 'draw', icon: Type },

  { id: 'line', label: 'Line', shortLabel: 'Line', hotkey: 'L', group: 'shape', icon: Minus },
  { id: 'rectangle', label: 'Rectangle', shortLabel: 'Rect', hotkey: 'U', group: 'shape', icon: Square },
  { id: 'ellipse', label: 'Ellipse', shortLabel: 'Ellipse', hotkey: 'O', group: 'shape', icon: Circle },
  { id: 'polyline', label: 'Polyline', shortLabel: 'Polyline', hotkey: 'Y', group: 'shape', icon: PenTool },

  { id: 'paint', label: 'Paint Bucket', shortLabel: 'Paint', hotkey: 'K', group: 'paint', icon: PaintBucket },
  { id: 'closeGap', label: 'Close Gap', shortLabel: 'Close Gap', hotkey: 'C', group: 'paint', icon: Wrench },
  { id: 'dropper', label: 'Dropper', shortLabel: 'Dropper', hotkey: 'I', group: 'paint', icon: Pipette },

  { id: 'transform', label: 'Transform Peg', shortLabel: 'Transform', hotkey: 'Shift+T', group: 'rig', icon: Move },
  { id: 'bone', label: 'Bone / Shape-Aware Rig', shortLabel: 'Bone Rig', hotkey: 'D', group: 'rig', icon: Bone },
  { id: 'curveDeform', label: 'Curve Deformer', shortLabel: 'Curve', hotkey: 'Shift+C', group: 'rig', icon: Activity },
  { id: 'envelopeDeform', label: 'Envelope Deformer', shortLabel: 'Envelope', hotkey: 'Shift+E', group: 'rig', icon: Hexagon },
  { id: 'meshWarp', label: 'Mesh Warp Grid', shortLabel: 'Mesh', hotkey: 'M', group: 'rig', icon: Grid2X2 },
  { id: 'puppetWarp', label: 'Puppet Warp Pins', shortLabel: 'Puppet', hotkey: 'Shift+P', group: 'rig', icon: Pin },

  { id: 'hand', label: 'Hand Pan', shortLabel: 'Hand', hotkey: 'H', group: 'view', icon: Hand },
  { id: 'zoom', label: 'Zoom View', shortLabel: 'Zoom', hotkey: 'Z', group: 'view', icon: ZoomIn },
  { id: 'rotateView', label: 'Rotate Desk', shortLabel: 'Rotate', hotkey: 'R', group: 'view', icon: RotateCw },
];

export const ToolDock: React.FC<ToolDockProps> = ({
  activeTool,
  onSelectTool,
  mobileCompact = false,
}) => {
  if (mobileCompact) {
    return (
      <div
        className="grid grid-cols-4 gap-2 p-3"
        role="toolbar"
        aria-label="Harmony Drawing Tools"
      >
        {HARMONY_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              aria-label={tool.label}
              aria-pressed={isActive}
              className={`min-h-[52px] rounded-lg px-2 py-2 flex flex-col items-center justify-center gap-1 border text-[11px] font-medium transition-colors ${
                isActive
                  ? 'bg-[#3B82F6] border-[#60A5FA] text-white'
                  : 'bg-[#2E2E32] border-[#3F3F46] text-[#D4D4D8] active:bg-[#3F3F46]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full leading-tight">{tool.shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  let prevGroup: string | null = null;

  return (
    <aside
      className="w-12 bg-[#262629] border-r border-[#1A1A1D] flex flex-col items-center py-1.5 gap-0.5 overflow-y-auto shrink-0 select-none"
      role="toolbar"
      aria-label="Harmony Tools Dock"
      aria-orientation="vertical"
    >
      {HARMONY_TOOLS.map((tool) => {
        const Icon = tool.icon;
        const isActive = activeTool === tool.id;
        const showDivider = prevGroup !== null && prevGroup !== tool.group;
        prevGroup = tool.group;

        return (
          <React.Fragment key={tool.id}>
            {showDivider && <div className="w-7 h-px bg-[#3F3F46] my-1 shrink-0" />}
            <button
              type="button"
              onClick={() => onSelectTool(tool.id)}
              aria-label={tool.label}
              aria-pressed={isActive}
              title={`${tool.label} (${tool.hotkey})`}
              className={`w-9 h-9 rounded flex items-center justify-center transition-colors shrink-0 ${
                isActive
                  ? 'bg-[#3B82F6] text-white shadow-sm'
                  : 'text-[#B4B4BC] hover:bg-[#38383E] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          </React.Fragment>
        );
      })}
    </aside>
  );
};
