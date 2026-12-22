import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clampNum, hexToHsv, hsvToHex, normalizeHex } from '../engine/colorUtils';

/* ============================================================================
 * 1. CUSTOM IN-APP STUDIO SLIDER (Zero native <input type="range">)
 * ============================================================================ */

export interface StudioSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  label?: string;
  formatValue?: (value: number) => string;
  ariaLabel?: string;
  testId?: string;
  className?: string;
  accentColor?: string;
}

export const StudioSlider: React.FC<StudioSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  disabled = false,
  onChange,
  label,
  formatValue,
  ariaLabel,
  testId,
  className = 'w-full',
  accentColor,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const safeMax = max === min ? min + 1 : max;
  const clamped = clampNum(value, min, safeMax);
  const pct = ((clamped - min) / (safeMax - min)) * 100;

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || disabled) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clampNum((clientX - rect.left) / rect.width, 0, 1);
    const raw = min + ratio * (safeMax - min);
    const stepped = step > 0 ? Math.round((raw - min) / step) * step + min : raw;
    const decimals = step < 1 ? Math.min(4, String(step).split('.')[1]?.length || 2) : 0;
    const finalVal = Number(clampNum(stepped, min, max).toFixed(decimals));
    onChange(finalVal);
  };

  const track = (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel || label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-disabled={disabled}
      data-testid={testId}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingRef.current = true;
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current || disabled) return;
        updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (draggingRef.current) {
          draggingRef.current = false;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const delta = e.shiftKey ? step * 10 : step;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(Number(clampNum(clamped + delta, min, max).toFixed(3)));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(Number(clampNum(clamped - delta, min, max).toFixed(3)));
        } else if (e.key === 'Home') {
          e.preventDefault();
          onChange(min);
        } else if (e.key === 'End') {
          e.preventDefault();
          onChange(max);
        }
      }}
      className={`relative h-5 flex items-center select-none touch-none outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] rounded ${
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      } ${label ? 'w-full' : className}`}
    >
      <div className="w-full h-1.5 rounded-full bg-[var(--bg-track)] border border-[var(--border-subtle)] overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            backgroundColor: accentColor || 'var(--accent)',
          }}
        />
      </div>
      <div
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-[4px] border border-[var(--bg-surface)] shadow-sm pointer-events-none"
        style={{
          left: `${pct}%`,
          backgroundColor: accentColor || 'var(--accent)',
        }}
      />
    </div>
  );

  if (!label) return track;

  return (
    <div className={`space-y-0.5 ${className}`}>
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="text-[var(--text-secondary)] truncate">{label}</span>
        <span className="font-mono tabular-nums text-[var(--text-primary)] shrink-0">
          {formatValue ? formatValue(clamped) : String(clamped)}
        </span>
      </div>
      {track}
    </div>
  );
};

/* ============================================================================
 * 2. CUSTOM IN-APP STUDIO TOGGLE SWITCH (Zero native <input type="checkbox">)
 * ============================================================================ */

export interface StudioToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  ariaLabel?: string;
  testId?: string;
  disabled?: boolean;
}

export const StudioToggle: React.FC<StudioToggleProps> = ({
  checked,
  onChange,
  label,
  ariaLabel,
  testId,
  disabled = false,
}) => {
  const toggleBtn = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel || label}
      data-testid={testId}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative w-8 h-4.5 rounded-full border transition-colors shrink-0 flex items-center px-0.5 ${
        checked
          ? 'bg-[var(--accent)] border-[var(--accent)]'
          : 'bg-[var(--bg-track)] border-[var(--border-strong)]'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span
        className={`w-3 h-3 rounded-full shadow transition-transform duration-150 ${
          checked
            ? 'bg-[var(--accent-fg)] translate-x-3.5'
            : 'bg-[var(--text-primary)] translate-x-0'
        }`}
      />
    </button>
  );

  if (!label) return toggleBtn;

  return (
    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
      <span className="truncate">{label}</span>
      {toggleBtn}
    </div>
  );
};

/* ============================================================================
 * 3. CUSTOM IN-APP STUDIO DROPDOWN (Zero native <select>)
 * ============================================================================ */

export interface StudioSelectOption {
  value: string;
  label: string;
}

export interface StudioSelectProps {
  value: string;
  options: StudioSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  testId?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
}

export const StudioSelect: React.FC<StudioSelectProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
  className = 'w-full',
  compact = false,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDocDown);
    return () => window.removeEventListener('pointerdown', onDocDown);
  }, [open]);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        data-testid={testId}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`w-full ${
          compact ? 'h-6 px-1.5 text-[10px]' : 'h-7 px-2 text-xs'
        } rounded bg-[var(--bg-input)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center justify-between gap-1.5 transition-colors disabled:opacity-40`}
      >
        <span className="truncate">{current?.label ?? value}</span>
        <svg
          viewBox="0 0 12 12"
          className={`w-3 h-3 shrink-0 text-[var(--text-muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 4.5L6 7.5L9 4.5" />
        </svg>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 min-w-[130px] mt-1 max-h-52 overflow-y-auto rounded-md bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-xl py-1 z-50"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between gap-2 transition-colors ${
                  selected
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-medium'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && (
                  <svg
                    viewBox="0 0 12 12"
                    className="w-3 h-3 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M2.5 6.2L5 8.7L9.5 3.6" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. CUSTOM IN-APP HSV COLOR WHEEL + SAT/VAL SQUARE + SWATCHES
 *    (Zero native <input type="color">)
 * ============================================================================ */

const STUDIO_QUICK_SWATCHES = [
  '#18181B',
  '#FFFFFF',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#22C55E',
  '#06B6D4',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#FDE68A',
  '#94A3B8',
];

export interface StudioColorWheelProps {
  value: string;
  onChange: (hex: string) => void;
  size?: number;
  testId?: string;
}

export const StudioColorWheel: React.FC<StudioColorWheelProps> = ({
  value,
  onChange,
  size = 168,
  testId,
}) => {
  const normalized = normalizeHex(value);
  const initialHsv = useMemo(() => hexToHsv(normalized), [normalized]);
  const [hue, setHue] = useState(initialHsv.h);
  const [sat, setSat] = useState(initialHsv.s);
  const [val, setVal] = useState(initialHsv.v);
  const [hexDraft, setHexDraft] = useState(normalized);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragModeRef = useRef<null | 'ring' | 'square'>(null);

  // Sync external color edits (e.g. switching colour pots) without losing hue when sat=0
  useEffect(() => {
    const nextHsv = hexToHsv(normalized);
    if (nextHsv.s > 2) setHue(nextHsv.h);
    setSat(nextHsv.s);
    setVal(nextHsv.v);
    setHexDraft(normalized);
  }, [normalized]);

  const outerR = size * 0.48;
  const ringThickness = Math.max(15, Math.round(size * 0.11));
  const innerR = outerR - ringThickness;
  const sqHalf = Math.floor(innerR * 0.67);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Render Hue Ring + SV Square onto HTML5 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * dpr) || canvas.height !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    // 1. 360-degree Hue Wheel Ring
    for (let deg = 0; deg < 360; deg += 1) {
      const a0 = ((deg - 1) * Math.PI) / 180;
      const a1 = ((deg + 1.2) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, (outerR + innerR) * 0.5, a0, a1);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = ringThickness;
      ctx.stroke();
    }

    // Subtle crisp borders around the ring
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Inner Saturation-Value Square
    const sx = cx - sqHalf;
    const sy = cy - sqHalf;
    const sw = sqHalf * 2;
    const sh = sqHalf * 2;

    ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;
    ctx.fillRect(sx, sy, sw, sh);

    const whiteGrad = ctx.createLinearGradient(sx, sy, sx + sw, sy);
    whiteGrad.addColorStop(0, '#FFFFFF');
    whiteGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = whiteGrad;
    ctx.fillRect(sx, sy, sw, sh);

    const blackGrad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
    blackGrad.addColorStop(0, 'rgba(0,0,0,0)');
    blackGrad.addColorStop(1, '#000000');
    ctx.fillStyle = blackGrad;
    ctx.fillRect(sx, sy, sw, sh);

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx, sy, sw, sh);

    // 3. Hue Ring Indicator Handle
    const hRad = (hue * Math.PI) / 180;
    const hx = cx + Math.cos(hRad) * ((outerR + innerR) * 0.5);
    const hy = cy + Math.sin(hRad) * ((outerR + innerR) * 0.5);
    ctx.beginPath();
    ctx.arc(hx, hy, ringThickness * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // 4. SV Square Indicator Handle
    const px = sx + (sat / 100) * sw;
    const py = sy + (1 - val / 100) * sh;
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = hsvToHex(hue, sat, val);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.stroke();

    ctx.restore();
  }, [hue, sat, val, size, cx, cy, outerR, innerR, ringThickness, sqHalf]);

  const applyWheelPointer = (clientX: number, clientY: number, startOnly: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * size;
    const y = ((clientY - rect.top) / rect.height) * size;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    if (startOnly) {
      if (dist >= innerR - 4 && dist <= outerR + 6) {
        dragModeRef.current = 'ring';
      } else {
        dragModeRef.current = 'square';
      }
    }

    if (dragModeRef.current === 'ring') {
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const nh = Math.round(deg) % 360;
      setHue(nh);
      const nextHex = hsvToHex(nh, sat, val);
      setHexDraft(nextHex);
      onChange(nextHex);
    } else if (dragModeRef.current === 'square') {
      const sx = cx - sqHalf;
      const sy = cy - sqHalf;
      const sw = sqHalf * 2;
      const ns = Math.round(clampNum(((x - sx) / sw) * 100, 0, 100));
      const nv = Math.round(clampNum((1 - (y - sy) / sw) * 100, 0, 100));
      setSat(ns);
      setVal(nv);
      const nextHex = hsvToHex(hue, ns, nv);
      setHexDraft(nextHex);
      onChange(nextHex);
    }
  };

  return (
    <div data-testid={testId} className="space-y-2.5 select-none">
      {/* Interactive Hue Color Wheel + SV Square */}
      <div className="flex justify-center">
        <canvas
          ref={canvasRef}
          width={size}
          height={size}
          style={{ width: `${size}px`, height: `${size}px` }}
          aria-label="In-App HSV Color Wheel"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            applyWheelPointer(e.clientX, e.clientY, true);
          }}
          onPointerMove={(e) => {
            if (!dragModeRef.current) return;
            applyWheelPointer(e.clientX, e.clientY, false);
          }}
          onPointerUp={() => {
            dragModeRef.current = null;
          }}
          className="cursor-crosshair touch-none block"
        />
      </div>

      {/* Direct HSV Sliders */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 text-[10px]">
          <span className="w-5 font-mono text-[var(--text-muted)]">H</span>
          <StudioSlider
            min={0}
            max={359}
            value={hue}
            ariaLabel="Hue"
            accentColor={`hsl(${hue}, 100%, 50%)`}
            onChange={(nh) => {
              setHue(nh);
              const nextHex = hsvToHex(nh, sat, val);
              setHexDraft(nextHex);
              onChange(nextHex);
            }}
          />
          <span className="w-7 text-right font-mono tabular-nums text-[var(--text-primary)]">
            {hue}°
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="w-5 font-mono text-[var(--text-muted)]">S</span>
          <StudioSlider
            min={0}
            max={100}
            value={sat}
            ariaLabel="Saturation"
            onChange={(ns) => {
              setSat(ns);
              const nextHex = hsvToHex(hue, ns, val);
              setHexDraft(nextHex);
              onChange(nextHex);
            }}
          />
          <span className="w-7 text-right font-mono tabular-nums text-[var(--text-primary)]">
            {sat}%
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="w-5 font-mono text-[var(--text-muted)]">V</span>
          <StudioSlider
            min={0}
            max={100}
            value={val}
            ariaLabel="Brightness"
            onChange={(nv) => {
              setVal(nv);
              const nextHex = hsvToHex(hue, sat, nv);
              setHexDraft(nextHex);
              onChange(nextHex);
            }}
          />
          <span className="w-7 text-right font-mono tabular-nums text-[var(--text-primary)]">
            {val}%
          </span>
        </div>
      </div>

      {/* Live Preview Swatch + Hex Input */}
      <div className="flex items-center gap-2">
        <span
          className="w-7 h-7 rounded border border-[var(--border-strong)] shrink-0"
          style={{ backgroundColor: normalized }}
        />
        <input
          type="text"
          aria-label="Hex Color Code"
          value={hexDraft}
          onChange={(e) => {
            const raw = e.target.value.toUpperCase();
            setHexDraft(raw);
            if (/^#?[0-9A-F]{6}$/.test(raw)) {
              onChange(normalizeHex(raw));
            }
          }}
          onBlur={() => setHexDraft(normalized)}
          className="flex-1 h-7 px-2 rounded bg-[var(--bg-input)] border border-[var(--border-strong)] text-[11px] font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />
      </div>

      {/* Quick Studio Swatches */}
      <div className="grid grid-cols-6 gap-1">
        {STUDIO_QUICK_SWATCHES.map((sw) => (
          <button
            key={sw}
            type="button"
            aria-label={`Swatch ${sw}`}
            onClick={() => onChange(sw)}
            className={`h-5 rounded border transition-transform hover:scale-105 ${
              normalized === sw
                ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                : 'border-[var(--border-strong)]'
            }`}
            style={{ backgroundColor: sw }}
          />
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. COMPACT COLOR BUTTON WITH IN-APP POPOVER COLOR WHEEL
 * ============================================================================ */

export interface StudioColorButtonProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  testId?: string;
  sizeClass?: string;
  popoverAlign?: 'left' | 'right';
  align?: 'left' | 'right';
}

export const StudioColorButton: React.FC<StudioColorButtonProps> = ({
  value,
  onChange,
  ariaLabel = 'Pick Color',
  testId,
  sizeClass = 'w-7 h-7',
  popoverAlign,
  align,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const normalized = normalizeHex(value);
  const resolvedAlign = align ?? popoverAlign ?? 'right';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        className={`${sizeClass} rounded border border-[var(--border-strong)] shadow-xs cursor-pointer transition-transform hover:scale-105`}
        style={{ backgroundColor: normalized }}
      />
      {open && (
        <div
          className={`absolute top-full mt-1.5 ${
            resolvedAlign === 'left' ? 'left-0' : 'right-0'
          } w-[212px] p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-strong)] shadow-2xl z-50`}
        >
          <StudioColorWheel value={normalized} onChange={onChange} size={152} />
        </div>
      )}
    </div>
  );
};
