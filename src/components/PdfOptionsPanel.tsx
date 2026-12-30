import React, { useState } from 'react';
import type { PdfToImagesOptions } from '../engines/pdfEngine';

interface PdfOptionsPanelProps {
  isBusy: boolean;
  onExportImages: (opts: PdfToImagesOptions) => void;
  onStripMetadata: () => void;
  onPdfToMarkdown: () => void;
}

export const PdfOptionsPanel: React.FC<PdfOptionsPanelProps> = ({
  isBusy,
  onExportImages,
  onStripMetadata,
  onPdfToMarkdown,
}) => {
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [dpi, setDpi] = useState<number>(120);
  const [quality, setQuality] = useState<number>(88);

  return (
    <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-outline-subtle">
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-full bg-coral-tint/60 border border-coral-tangerine/30 px-2 py-1">
        <select
          value={format}
          onChange={(e) => setFormat(e.target.value as 'png' | 'jpeg' | 'webp')}
          aria-label="PDF export image format"
          className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-0.5 font-mono text-[11px] text-on-surface"
        >
          <option value="png">PNG</option>
          <option value="jpeg">JPG</option>
          <option value="webp">WebP</option>
        </select>
        <select
          value={dpi}
          onChange={(e) => setDpi(Number(e.target.value))}
          aria-label="PDF export image DPI"
          className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-0.5 font-mono text-[11px] text-on-surface"
        >
          <option value={72}>72 DPI</option>
          <option value={120}>120 DPI</option>
          <option value={150}>150 DPI</option>
          <option value={200}>200 DPI</option>
        </select>
        {format !== 'png' && (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-on-surface px-1">
            <input
              type="range"
              min={45}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              aria-label="PDF image export quality"
              className="w-14 accent-coral-tangerine"
            />
            {quality}%
          </span>
        )}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onExportImages({ format, dpi, quality: quality / 100 })}
          className="px-3 py-1 rounded-full bg-coral-tangerine text-white font-label text-[11px] hover:opacity-90 disabled:opacity-50"
        >
          Export Pages ZIP
        </button>
      </div>

      <button
        type="button"
        disabled={isBusy}
        onClick={onStripMetadata}
        title="Removes PDF Title, Author, Subject, Keywords, Creator, and Producer fields"
        className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-amber-tint disabled:opacity-50"
      >
        Strip Metadata
      </button>

      <button
        type="button"
        disabled={isBusy}
        onClick={onPdfToMarkdown}
        title="Extracts PDF text headings and paragraphs as clean Markdown (.md)"
        className="px-3 py-1.5 rounded-full bg-teal-tint text-on-teal-tint border border-teal-data/40 font-label text-label-sm hover:opacity-85 disabled:opacity-50"
      >
        PDF → Markdown
      </button>
    </div>
  );
};
