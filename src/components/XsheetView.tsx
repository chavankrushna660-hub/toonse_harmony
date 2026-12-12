import React from 'react';
import { AnimationScene } from '../engine/types';

interface XsheetViewProps {
  scene: AnimationScene;
  currentFrame: number;
  activeLayerId: string;
  onSetFrame: (frame: number) => void;
  onSelectLayer: (layerId: string) => void;
  onSetCellExposure: (layerId: string, frame: number, drawingId: string) => void;
}

export const XsheetView: React.FC<XsheetViewProps> = ({
  scene,
  currentFrame,
  activeLayerId,
  onSetFrame,
  onSelectLayer,
  onSetCellExposure,
}) => {
  const drawingLayers = scene.layers.filter((l) => l.type === 'drawing');
  const frames = Array.from({ length: scene.totalFrames }, (_, i) => i + 1);

  return (
    <div
      data-testid="toonse-xsheet-view"
      className="flex-1 min-w-0 min-h-0 bg-[#252529] flex flex-col overflow-hidden"
    >
      <div className="px-3 py-2 bg-[#2B2B30] border-b border-[#18181B] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="text-xs font-semibold text-[#F4F4F5]">
            Exposure Sheet (Xsheet)
          </h2>
          <p className="text-[11px] text-[#A1A1AA]">
            Click any cell to select frame or type a Drawing ID (e.g. 1, 2, 3) to swap exposure.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#A1A1AA]">
          {scene.totalFrames} frames · {scene.fps} fps
        </span>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs font-mono tabular-nums">
          <thead className="sticky top-0 z-10 bg-[#2D2D33] text-[#D4D4D8]">
            <tr>
              <th className="w-14 px-2 py-2 border-b border-r border-[#1A1A1E] text-center font-semibold">
                Frame
              </th>
              {drawingLayers.map((layer) => (
                <th
                  key={layer.id}
                  onClick={() => onSelectLayer(layer.id)}
                  className={`min-w-[120px] px-3 py-2 border-b border-r border-[#1A1A1E] text-left cursor-pointer ${
                    layer.id === activeLayerId ? 'bg-[#3B82F6]/25 text-white' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: layer.colorTag }}
                    />
                    <span className="truncate font-sans font-semibold">{layer.name}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {frames.map((frame) => {
              const isCurrent = frame === currentFrame;
              const isBeat = frame % 4 === 1;
              return (
                <tr
                  key={frame}
                  className={`${
                    isCurrent
                      ? 'bg-[#DC2626]/20'
                      : isBeat
                        ? 'bg-[#29292E]'
                        : 'bg-[#232327]'
                  }`}
                >
                  <td
                    onClick={() => onSetFrame(frame)}
                    className={`px-2 py-1.5 border-b border-r border-[#1A1A1E] text-center cursor-pointer ${
                      isCurrent ? 'bg-[#DC2626] text-white font-bold' : 'text-[#A1A1AA]'
                    }`}
                  >
                    {frame}
                  </td>

                  {drawingLayers.map((layer) => {
                    const exp = layer.exposures[frame] || '';
                    const prevExp = layer.exposures[frame - 1] || '';
                    const isHold = exp !== '' && exp === prevExp;
                    const hasKf = layer.keyframes.some((k) => k.frame === frame);
                    return (
                      <td
                        key={layer.id}
                        onClick={() => {
                          onSelectLayer(layer.id);
                          onSetFrame(frame);
                        }}
                        className={`px-2 py-1 border-b border-r border-[#1A1A1E] ${
                          layer.id === activeLayerId ? 'bg-[#3B82F6]/8' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <input
                            type="text"
                            aria-label={`${layer.name} frame ${frame} cell`}
                            value={exp}
                            onChange={(e) => onSetCellExposure(layer.id, frame, e.target.value)}
                            placeholder="—"
                            className={`w-16 bg-transparent px-1 py-0.5 rounded text-xs outline-none focus:bg-[#1B1B1E] focus:ring-1 focus:ring-[#3B82F6] ${
                              isHold ? 'text-[#71717A]' : 'text-[#F4F4F5] font-semibold'
                            }`}
                          />
                          {isHold && (
                            <span className="text-[10px] text-[#52525B]" aria-hidden="true">
                              │
                            </span>
                          )}
                          {hasKf && (
                            <span
                              title="Keyframe"
                              className="w-2 h-2 rounded-full bg-[#F59E0B] shrink-0"
                            />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
