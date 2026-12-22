import React, { useRef, useState } from 'react';
import {
  Download,
  FilePlus,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Pause,
  Play,
  Redo2,
  Save,
  Settings2,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { WorkspaceView } from '../engine/types';
import { ThemeMoonIcon, ThemeSunIcon } from './ToolIcons';

interface TopBarProps {
  sceneName: string;
  workspaceView: WorkspaceView;
  isPlaying: boolean;
  canUndo: boolean;
  canRedo: boolean;
  exportProgress: number | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onChangeView: (view: WorkspaceView) => void;
  onTogglePlay: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onNewScene: () => void;
  onLoadDemo: () => void;
  onSaveJson: () => void;
  onImportJson: (file: File) => void;
  onExportPng: () => void;
  onExportSpriteSheet: () => void;
  onExportWebm: () => void;
  onOpenExportStudio: () => void;
  onOpenSceneSettings: () => void;
  proStudioOpen?: boolean;
  onToggleProStudio?: () => void;
}

const VIEWS: Array<{ id: WorkspaceView; label: string; shortLabel: string }> = [
  { id: 'camera', label: 'Camera', shortLabel: 'Cam' },
  { id: 'drawing', label: 'Drawing', shortLabel: 'Draw' },
  { id: 'stage3d', label: '3D Space', shortLabel: '3D' },
  { id: 'graph', label: 'Graph', shortLabel: 'Grp' },
  { id: 'node', label: 'Node View', shortLabel: 'Node' },
  { id: 'xsheet', label: 'Xsheet', shortLabel: 'Sheet' },
];

export const TopBar: React.FC<TopBarProps> = ({
  sceneName,
  workspaceView,
  isPlaying,
  canUndo,
  canRedo,
  exportProgress,
  theme,
  onToggleTheme,
  onChangeView,
  onTogglePlay,
  onUndo,
  onRedo,
  onNewScene,
  onLoadDemo,
  onSaveJson,
  onImportJson,
  onExportPng,
  onExportSpriteSheet,
  onExportWebm,
  onOpenExportStudio,
  onOpenSceneSettings,
  proStudioOpen,
  onToggleProStudio,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="h-11 bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] px-1.5 sm:px-2.5 flex items-center justify-between gap-1 sm:gap-3 shrink-0 z-30 select-none">
      {/* Zone 1: Brand Wordmark + File Menu */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="ToonSe Project Menu"
          aria-expanded={menuOpen}
          className="h-8 px-2 sm:px-2.5 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] flex items-center gap-0.5 text-xs sm:text-sm font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 transition-colors"
        >
          <span className="text-[var(--accent)]">Toon</span>
          <span>Se</span>
        </button>

        <span className="hidden lg:inline text-xs text-[var(--text-muted)] truncate max-w-[160px] font-mono">
          {sceneName}
        </span>

        {menuOpen && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
            <div
              role="menu"
              aria-label="Scene File Actions"
              className="absolute left-0 top-10 w-56 bg-[var(--bg-elevated)] border border-[var(--border-strong)] rounded-lg shadow-xl py-1.5 z-50 text-xs"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onNewScene();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <FilePlus className="w-3.5 h-3.5" />
                <span>New Blank Scene</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onLoadDemo();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Load Demo Rig (Fox)</span>
              </button>
              <div className="h-px bg-[var(--border-subtle)] my-1" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  fileInputRef.current?.click();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Open .toonse.json</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onSaveJson();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Project (.json)</span>
              </button>
              <div className="h-px bg-[var(--border-subtle)] my-1" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExportPng();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Export Frame (PNG)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExportSpriteSheet();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Export Sprite Sheet</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenExportStudio();
                }}
                className="w-full px-3 py-2 text-left text-[var(--accent)] font-medium hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Studio (GIF / ZIP / SVG / Video)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onExportWebm();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Film className="w-3.5 h-3.5" />
                <span>Quick Render Movie (.webm)</span>
              </button>
              <div className="h-px bg-[var(--border-subtle)] my-1" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSceneSettings();
                }}
                className="w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] flex items-center gap-2.5"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Scene Settings (FPS / Size)</span>
              </button>
            </div>
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.toonse.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportJson(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* Zone 2: Harmony Workspace View Tabs */}
      <nav
        aria-label="Workspace Views"
        className="flex items-center bg-[var(--bg-input)] p-0.5 rounded-md border border-[var(--border-strong)] min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {VIEWS.map((v) => {
          const active = workspaceView === v.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onChangeView(v.id)}
              aria-label={v.label}
              aria-pressed={active}
              className={`h-7 px-2 sm:px-2.5 rounded text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="sm:hidden">{v.shortLabel}</span>
              <span className="hidden sm:inline">{v.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Undo/Redo + Theme Toggle + Play + Studio + Export CTA */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          className="w-7 h-8 sm:w-8 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition-colors shrink-0"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Y)"
          className="w-7 h-8 sm:w-8 rounded flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 transition-colors shrink-0"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        {/* Light / Dark Theme Toggle */}
        <button
          type="button"
          data-testid="theme-toggle-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="w-8 h-8 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] transition-colors shrink-0"
        >
          {theme === 'dark' ? <ThemeSunIcon /> : <ThemeMoonIcon />}
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause Playback' : 'Play Animation'}
          title="Play / Pause (Space)"
          className={`h-8 px-2 sm:px-2.5 rounded flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
            isPlaying
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
          }`}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{isPlaying ? 'Stop' : 'Play'}</span>
        </button>

        {onToggleProStudio && (
          <button
            type="button"
            onClick={onToggleProStudio}
            aria-label="Toggle Layers and Studio Panel"
            aria-pressed={Boolean(proStudioOpen)}
            title="Layers, Masks, Symbols, Perspective & Lip-Sync Panel"
            className={`h-8 px-2.5 rounded flex items-center gap-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
              proStudioOpen
                ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border-[var(--border-strong)] text-[var(--text-primary)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Studio</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenExportStudio}
          disabled={exportProgress !== null}
          aria-label="Open Export Studio"
          className="hidden sm:flex h-8 px-3 rounded bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-medium items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exportProgress !== null ? `${exportProgress}%` : 'Export'}</span>
        </button>
      </div>
    </header>
  );
};
