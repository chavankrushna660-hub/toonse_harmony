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
      className="flex-1 min-w-0 min-h-0 bg-[var(--bg-panel)] flex flex-col overflow-hidden"
    >
      <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="text-xs font-semibold text-[var(--text-primary)]">
            Exposure Sheet (Xsheet)
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            Click any cell to select frame or type a Drawing ID (e.g. 1, 2, 3) to swap exposure.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
          {scene.totalFrames} frames · {scene.fps} fps
        </span>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs font-mono tabular-nums">
          <thead className="sticky top-0 z-10 bg-[var(--bg-surface)] text-[var(--text-secondary)]">
            <tr>
              <th className="w-14 px-2 py-2 border-b border-r border-[var(--border-subtle)] text-center font-semibold">
                Frame
              </th>
              {drawingLayers.map((layer) => (
                <th
                  key={layer.id}
                  onClick={() => onSelectLayer(layer.id)}
                  className={`min-w-[120px] px-3 py-2 border-b border-r border-[var(--border-subtle)] text-left cursor-pointer ${
                    layer.id === activeLayerId ? 'bg-[var(--accent)]/20 text-[var(--text-primary)]' : ''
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
                      ? 'bg-[#DC2626]/18'
                      : isBeat
                        ? 'bg-[var(--bg-surface)]'
                        : 'bg-[var(--bg-panel)]'
                  }`}
                >
                  <td
                    onClick={() => onSetFrame(frame)}
                    className={`px-2 py-1.5 border-b border-r border-[var(--border-subtle)] text-center cursor-pointer ${
                      isCurrent ? 'bg-[#DC2626] text-white font-bold' : 'text-[var(--text-muted)]'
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
                        className={`px-2 py-1 border-b border-r border-[var(--border-subtle)] ${
                          layer.id === activeLayerId ? 'bg-[var(--accent)]/8' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <input
                            type="text"
                            aria-label={`${layer.name} frame ${frame} cell`}
                            disabled={layer.locked}
                            value={exp}
                            onChange={(e) => onSetCellExposure(layer.id, frame, e.target.value)}
                            placeholder="—"
                            className={`w-16 bg-transparent px-1 py-0.5 rounded text-xs outline-none focus:bg-[var(--bg-input)] focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50 ${
                              isHold ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)] font-semibold'
                            }`}
                          />
                          {isHold && (
                            <span className="text-[10px] text-[var(--text-muted)]" aria-hidden="true">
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
