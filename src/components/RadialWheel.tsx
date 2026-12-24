import React, { useState } from 'react';
import { CATEGORY_THEME, type PopFile, type WheelSlice } from '../types/popdrop';
import { formatBytes, formatDuration, getWheelSlices } from '../engines/fileClassifier';
import { playWheelTick } from '../utils/soundFx';

interface RadialWheelProps {
  file: PopFile;
  multiCount?: number;
  onSelectAction: (action: string) => void;
  onOpenEditor: () => void;
  onPinToShelf: () => void;
  onBackToDrop: () => void;
}

const SLICE_PATHS = [
  'M 210 210 L 122 58 A 175 175 0 0 1 298 58 Z', // 0: Top
  'M 210 210 L 298 58 A 175 175 0 0 1 385 210 Z', // 1: Top-Right
  'M 210 210 L 385 210 A 175 175 0 0 1 298 362 Z', // 2: Bottom-Right
  'M 210 210 L 298 362 A 175 175 0 0 1 122 362 Z', // 3: Bottom
  'M 210 210 L 122 362 A 175 175 0 0 1 35 210 Z', // 4: Bottom-Left
  'M 210 210 L 35 210 A 175 175 0 0 1 122 58 Z', // 5: Top-Left
];

const SLICE_HOVER_OFFSET = [
  'translate(0px, -8px) scale(1.03)',
  'translate(7px, -4px) scale(1.03)',
  'translate(8px, 5px) scale(1.03)',
  'translate(0px, 8px) scale(1.03)',
  'translate(-7px, 4px) scale(1.03)',
  'translate(-7px, -4px) scale(1.03)',
];

const LABEL_POSITIONS = [
  'top-[13%] left-1/2 -translate-x-1/2',
  'top-[27%] right-[10%]',
  'bottom-[27%] right-[10%]',
  'bottom-[13%] left-1/2 -translate-x-1/2',
  'bottom-[27%] left-[10%]',
  'top-[27%] left-[10%]',
];

const ACCENT_STYLES: Record<
  WheelSlice['accent'],
  { fill: string; stroke: string; textClass: string }
> = {
  coral: { fill: '#FFF0EC', stroke: '#FF6B4A', textClass: 'text-[#8C1900]' },
  violet: { fill: '#F3EFFE', stroke: '#8B5CF6', textClass: 'text-[#4C1D95]' },
  mint: { fill: '#D1FAE5', stroke: '#047857', textClass: 'text-[#065F46]' },
  cobalt: { fill: '#F0F9FF', stroke: '#0EA5E9', textClass: 'text-[#075985]' },
  amber: { fill: '#FFFBEB', stroke: '#F59E0B', textClass: 'text-[#92400E]' },
  teal: { fill: '#F0FDFA', stroke: '#14B8A6', textClass: 'text-[#115E59]' },
  rose: { fill: '#FFF1F2', stroke: '#F43F5E', textClass: 'text-[#9F1239]' },
  indigo: { fill: '#EEF2FF', stroke: '#6366F1', textClass: 'text-[#3730A3]' },
  cyan: { fill: '#ECFEFF', stroke: '#06B6D4', textClass: 'text-[#155E75]' },
  neutral: { fill: '#FFFFFF', stroke: '#CBD5E1', textClass: 'text-[#111827]' },
};

export const RadialWheel: React.FC<RadialWheelProps> = ({
  file,
  multiCount = 1,
  onSelectAction,
  onOpenEditor,
  onPinToShelf,
  onBackToDrop,
}) => {
  const effectiveCategory = multiCount > 1 ? 'multi' : file.category;
  const slices = getWheelSlices(effectiveCategory, file.size);
  const [hoveredIdx, setHoveredIdx] = useState<number>(2); // Default highlight Compress/slice 3 like Stitch design
  const theme = CATEGORY_THEME[effectiveCategory];
  const activeSlice = slices[hoveredIdx];

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col items-center">
      {/* Active File Pill Header */}
      <div className="mb-gutter-lg flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-full bg-surface-card/90 backdrop-blur-md border border-outline-subtle shadow-sm">
        <span className={`w-2.5 h-2.5 rounded-full ${theme.dotClass}`} aria-hidden="true" />
        <span className="font-title text-title-md text-on-surface max-w-[220px] truncate">
          {multiCount > 1 ? `${multiCount} files selected` : file.name}
        </span>
        <span className={`font-mono text-mono-sm ${theme.tintBg} ${theme.tintText} px-2.5 py-0.5 rounded-full tabular-nums`}>
          {formatBytes(file.size)}
        </span>
        {file.width && file.height && (
          <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
            {file.width} × {file.height}
          </span>
        )}
        {file.duration !== undefined && (
          <span className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
            {formatDuration(file.duration)}
          </span>
        )}
        <div className="flex items-center gap-1.5 ml-1">
          <button
            type="button"
            onClick={onPinToShelf}
            className="px-2.5 py-1 rounded-full bg-surface-muted hover:bg-outline-subtle text-on-surface font-label text-label-sm transition-colors"
            title="Pin to Float Shelf"
          >
            + Shelf
          </button>
          <button
            type="button"
            onClick={onOpenEditor}
            className="px-2.5 py-1 rounded-full bg-coral-tint text-on-coral-tint hover:opacity-85 font-label text-label-sm transition-opacity"
          >
            Quick Editor
          </button>
          <button
            type="button"
            onClick={onBackToDrop}
            aria-label="Close radial wheel"
            className="w-7 h-7 rounded-full bg-surface-muted hover:bg-outline-subtle flex items-center justify-center text-on-surface-variant"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>

      {/* Dropped File Backdrop with Translucent Radial Wheel Hovering Over It */}
      <div className="relative w-full max-w-4xl rounded-xl bg-surface-card/70 backdrop-blur-md border border-outline-subtle p-4 md:p-6 shadow-[0_20px_56px_-12px_rgba(17,24,39,0.12)] flex items-center justify-center">
        {/* Softened Backdrop */}
        <div className="relative w-full h-[460px] rounded-lg overflow-hidden border border-outline-subtle bg-surface-muted flex items-center justify-center">
          {file.category === 'image' ? (
            <img
              src={file.url}
              alt={file.name}
              className="w-full h-full object-cover opacity-35 blur-[2px] scale-105"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 opacity-35">
              <span className="material-symbols-outlined text-[88px] text-on-surface-variant">
                {file.category === 'video'
                  ? 'movie'
                  : file.category === 'audio'
                    ? 'graphic_eq'
                    : file.category === 'pdf'
                      ? 'picture_as_pdf'
                      : 'folder_zip'}
              </span>
              <span className="font-mono text-title-md text-on-surface-variant">{file.name}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-surface/55 backdrop-blur-sm" />
        </div>

        {/* Translucent Radial Action Wheel (Centered Overlay) */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative w-[340px] h-[340px] sm:w-[420px] sm:h-[420px] flex items-center justify-center">
            <svg
              viewBox="0 0 420 420"
              className="absolute inset-0 w-full h-full drop-shadow-[0_20px_48px_rgba(17,24,39,0.14)]"
              aria-hidden="true"
            >
              {slices.map((slice, idx) => {
                const style = ACCENT_STYLES[slice.accent];
                const isActive = hoveredIdx === idx;
                return (
                  <g
                    key={slice.id}
                    style={{
                      transformOrigin: '210px 210px',
                      transform: isActive ? SLICE_HOVER_OFFSET[idx] : 'none',
                      transition: 'transform 140ms cubic-bezier(0.2, 0, 0, 1)',
                    }}
                  >
                    <path
                      d={SLICE_PATHS[idx]}
                      fill={style.fill}
                      fillOpacity={isActive ? 0.99 : 0.95}
                      stroke={style.stroke}
                      strokeWidth={isActive ? 2.5 : 1.5}
                      className="cursor-pointer"
                      onMouseEnter={() => {
                        if (hoveredIdx !== idx) playWheelTick();
                        setHoveredIdx(idx);
                      }}
                      onClick={() => onSelectAction(slice.action)}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Interactive Accessible Slice Buttons */}
            {slices.map((slice, idx) => {
              const style = ACCENT_STYLES[slice.accent];
              const isActive = hoveredIdx === idx;
              return (
                <button
                  key={slice.id}
                  type="button"
                  onMouseEnter={() => {
                    if (hoveredIdx !== idx) playWheelTick();
                    setHoveredIdx(idx);
                  }}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => onSelectAction(slice.action)}
                  className={`absolute ${LABEL_POSITIONS[idx]} flex flex-col items-center gap-0.5 text-center transition-transform duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg px-2 py-1 ${
                    isActive ? 'scale-105' : ''
                  }`}
                >
                  <span className={`material-symbols-outlined text-title-lg ${style.textClass}`} aria-hidden="true">
                    {slice.icon}
                  </span>
                  <span className={`font-label text-label-md ${style.textClass}`}>
                    {slice.label}
                  </span>
                  {slice.sublabel && (
                    <span className={`hidden sm:inline font-mono text-[11px] opacity-80 ${style.textClass}`}>
                      {slice.sublabel}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Central File Thumbnail Hub */}
            <button
              type="button"
              onClick={onOpenEditor}
              title="Open Quick Editor"
              className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1.5 bg-surface-card border-2 ${theme.borderClass} shadow-[0_12px_32px_rgba(17,24,39,0.16)] flex items-center justify-center overflow-hidden hover:scale-105 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
            >
              {file.category === 'image' ? (
                <img
                  src={file.url}
                  alt={file.name}
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <div className={`w-full h-full rounded-full ${theme.tintBg} ${theme.tintText} flex flex-col items-center justify-center`}>
                  <span className="material-symbols-outlined text-3xl" aria-hidden="true">
                    {file.category === 'video'
                      ? 'movie'
                      : file.category === 'audio'
                        ? 'music_note'
                        : file.category === 'pdf'
                          ? 'picture_as_pdf'
                          : 'folder_zip'}
                  </span>
                </div>
              )}
            </button>

            {/* Floating Live Size Reduction Pill */}
            {activeSlice?.liveEstimate && (
              <div className="hidden md:flex absolute -right-52 bottom-16 z-20 items-center gap-2.5 px-4 py-2.5 rounded-full bg-surface-card/95 backdrop-blur-md border border-mint-green shadow-[0_12px_32px_-6px_rgba(16,185,129,0.28)] pointer-events-none whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-mint-green" aria-hidden="true" />
                <span className="font-mono text-mono-md text-on-surface tabular-nums">
                  {activeSlice.liveEstimate}
                </span>
                {activeSlice.liveReduction && (
                  <span className="font-mono text-mono-sm text-on-success-tint bg-success-tint px-2.5 py-0.5 rounded-full tabular-nums">
                    {activeSlice.liveReduction}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
