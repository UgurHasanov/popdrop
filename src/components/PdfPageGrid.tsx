import React, { useEffect, useState } from 'react';
import {
  rebuildPdfFromGrid,
  renderPdfThumbnails,
  type PdfGridPageSpec,
} from '../engines/pdfEngine';

interface PdfPageGridProps {
  blob: Blob;
  fileName: string;
  onExported: (outBlob: Blob, summary: string) => void;
  onProcessingChange: (busy: boolean, msg?: string) => void;
}

export const PdfPageGrid: React.FC<PdfPageGridProps> = ({
  blob,
  fileName,
  onExported,
  onProcessingChange,
}) => {
  const [pages, setPages] = useState<PdfGridPageSpec[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [watermarkText, setWatermarkText] = useState('');
  const [addPageNumbers, setAddPageNumbers] = useState(false);
  const [password, setPassword] = useState('');
  const [loadingThumbs, setLoadingThumbs] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingThumbs(true);
    renderPdfThumbnails(blob)
      .then((list) => {
        if (!cancelled) setPages(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingThumbs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  const movePage = (from: number, to: number) => {
    if (to < 0 || to >= pages.length || from === to) return;
    setPages((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const rotatePage = (idx: number) => {
    setPages((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, rotationDeg: (p.rotationDeg + 90) % 360 } : p))
    );
  };

  const deletePage = (idx: number) => {
    if (pages.length <= 1) return;
    setPages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleInsertImages = async (files: FileList | null) => {
    if (!files) return;
    const newSpecs: PdfGridPageSpec[] = [];
    for (const f of Array.from(files)) {
      const url = URL.createObjectURL(f);
      newSpecs.push({
        id: `img-${Date.now()}-${Math.random()}`,
        sourceType: 'image',
        imageBlob: f,
        rotationDeg: 0,
        thumbUrl: url,
      });
    }
    setPages((prev) => [...prev, ...newSpecs]);
  };

  const handleBuildPdf = async () => {
    if (pages.length === 0) return;
    onProcessingChange(true, 'Rebuilding PDF...');
    try {
      const out = await rebuildPdfFromGrid(blob, pages, {
        watermarkText,
        addPageNumbers,
        password,
      });
      const tags: string[] = [`${pages.length} Pages`];
      if (watermarkText.trim()) tags.push('Watermarked');
      if (addPageNumbers) tags.push('Numbered');
      if (password.trim()) tags.push('Password-Protected');
      onExported(out, tags.join(' • '));
    } finally {
      onProcessingChange(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 bg-surface rounded-lg border border-outline-subtle p-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-title text-title-md text-on-surface">
          Visual Page Organizer ({pages.length} pages)
        </span>
        <label className="cursor-pointer px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-sm hover:opacity-85">
          + Insert Image Page
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              handleInsertImages(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {loadingThumbs ? (
        <div className="py-6 text-center font-mono text-mono-sm text-on-surface-variant">
          Rendering page thumbnails...
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-h-64 overflow-y-auto p-1">
          {pages.map((p, idx) => (
            <div
              key={p.id}
              draggable
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null) movePage(dragIdx, idx);
                setDragIdx(null);
              }}
              className="group relative rounded-lg bg-surface-card border border-outline-subtle p-2 flex flex-col items-center gap-1.5 cursor-grab active:cursor-grabbing shadow-sm"
            >
              <div className="w-full h-24 bg-surface-muted rounded overflow-hidden flex items-center justify-center">
                <img
                  src={p.thumbUrl}
                  alt={`${fileName} page ${idx + 1}`}
                  className="max-h-full max-w-full object-contain transition-transform"
                  style={{ transform: `rotate(${p.rotationDeg}deg)` }}
                />
              </div>
              <div className="w-full flex items-center justify-between gap-1">
                <span className="font-mono text-[11px] text-on-surface-variant">
                  #{idx + 1}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => movePage(idx, idx - 1)}
                    disabled={idx === 0}
                    aria-label={`Move page ${idx + 1} left`}
                    className="p-0.5 rounded hover:bg-surface-muted disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-sm">chevron_left</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => rotatePage(idx)}
                    aria-label={`Rotate page ${idx + 1}`}
                    className="p-0.5 rounded hover:bg-surface-muted"
                  >
                    <span className="material-symbols-outlined text-sm">rotate_right</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePage(idx)}
                    disabled={pages.length <= 1}
                    aria-label={`Delete page ${idx + 1}`}
                    className="p-0.5 rounded hover:bg-coral-tint text-error disabled:opacity-30"
                  >
                    <span className="material-symbols-outlined text-sm">delete</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Watermark, Page Numbers & Password Protect */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-outline-subtle">
        <input
          type="text"
          value={watermarkText}
          onChange={(e) => setWatermarkText(e.target.value)}
          placeholder="Watermark text..."
          aria-label="Watermark text"
          className="w-36 rounded-full bg-surface-card border border-outline-subtle px-3 py-1.5 text-body-md"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Set password..."
          aria-label="Set PDF password"
          className="w-36 rounded-full bg-surface-card border border-outline-subtle px-3 py-1.5 text-body-md"
        />
        <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
          <input
            type="checkbox"
            checked={addPageNumbers}
            onChange={(e) => setAddPageNumbers(e.target.checked)}
            className="rounded text-primary"
          />
          Page #
        </label>
        <button
          type="button"
          onClick={handleBuildPdf}
          className="ml-auto px-4 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90"
        >
          Export Organized PDF
        </button>
      </div>
    </div>
  );
};
