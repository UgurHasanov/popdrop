import React, { useState } from 'react';
import { CATEGORY_THEME, type PopFile } from '../types/popdrop';
import { formatBytes } from '../engines/fileClassifier';
import { MONETIZATION_CONFIG } from '../config/monetization';

interface FloatShelfProps {
  items: PopFile[];
  isPro: boolean;
  onRequirePro: (reason: string) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onClear: () => void;
  onBatchAction: (action: string) => void;
  onSelectSingle: (file: PopFile) => void;
}

export const FloatShelf: React.FC<FloatShelfProps> = ({
  items,
  isPro,
  onRequirePro,
  onRemove,
  onMove,
  onClear,
  onBatchAction,
  onSelectSingle,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return null;

  const hasImages = items.filter((i) => i.category === 'image').length >= 2;
  const hasPdfs = items.filter((i) => i.category === 'pdf').length >= 2;
  const overFreeLimit =
    MONETIZATION_CONFIG.enableProGate &&
    !isPro &&
    items.length > MONETIZATION_CONFIG.freeLimits.maxBatchFiles;

  const triggerBatch = (action: string) => {
    if (overFreeLimit) {
      onRequirePro(
        `Batch-processing ${items.length} files simultaneously requires PopDrop Pro (${MONETIZATION_CONFIG.proPriceLabel}). Up to ${MONETIZATION_CONFIG.freeLimits.maxBatchFiles} files are free.`
      );
      return;
    }
    onBatchAction(action);
  };

  return (
    <aside
      aria-label="Float Shelf multi-file dock"
      className="fixed bottom-5 md:bottom-24 right-5 z-40 max-w-xs w-full sm:w-80"
    >
      <div className="bg-surface-card/95 backdrop-blur-md border border-outline-subtle rounded-xl shadow-[0_20px_48px_rgba(17,24,39,0.18)] overflow-hidden">
        {/* Header / Collapsed Pill */}
        <div className="px-4 py-3 flex items-center justify-between gap-2 bg-surface-muted/60 border-b border-outline-subtle">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-2 text-left flex-1 focus-visible:outline-none"
          >
            <span className="w-7 h-7 rounded-full bg-electric-violet text-white flex items-center justify-center font-mono text-mono-sm">
              {items.length}
            </span>
            <div>
              <p className="font-title text-label-lg text-on-surface">Float Shelf</p>
              <p className="font-mono text-[11px] text-on-surface-variant">
                {expanded ? 'Click to collapse' : 'Click to batch or reorder'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse Float Shelf' : 'Expand Float Shelf'}
            className="w-8 h-8 rounded-full hover:bg-surface-muted flex items-center justify-center text-on-surface-variant"
          >
            <span className="material-symbols-outlined text-title-md">
              {expanded ? 'expand_more' : 'expand_less'}
            </span>
          </button>
        </div>

        {expanded && (
          <div className="p-3 flex flex-col gap-3">
            <ul className="max-h-48 overflow-y-auto flex flex-col gap-1.5">
              {items.map((item, idx) => {
                const theme = CATEGORY_THEME[item.category];
                return (
                  <li
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'DownloadURL',
                        `${item.type}:${item.name}:${item.url}`
                      );
                    }}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-surface border border-outline-subtle"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSingle(item)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${theme.dotClass}`} />
                      <div className="min-w-0">
                        <p className="font-label text-label-md text-on-surface truncate">
                          {item.name}
                        </p>
                        <p className="font-mono text-[11px] text-on-surface-variant">
                          {formatBytes(item.size)}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMove(item.id, -1)}
                        aria-label="Move up"
                        className="p-1 rounded hover:bg-surface-muted disabled:opacity-30"
                      >
                        <span className="material-symbols-outlined text-sm">arrow_upward</span>
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => onMove(item.id, 1)}
                        aria-label="Move down"
                        className="p-1 rounded hover:bg-surface-muted disabled:opacity-30"
                      >
                        <span className="material-symbols-outlined text-sm">arrow_downward</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemove(item.id)}
                        aria-label="Remove from shelf"
                        className="p-1 rounded hover:bg-coral-tint text-error"
                      >
                        <span className="material-symbols-outlined text-sm">close</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Batch Actions */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => triggerBatch('batch-zip')}
                className="px-3 py-1.5 rounded-full bg-amber-tint text-on-amber-tint font-label text-label-sm hover:opacity-85"
              >
                Zip All {overFreeLimit ? '• Pro' : ''}
              </button>
              {hasImages && (
                <>
                  <button
                    type="button"
                    onClick={() => triggerBatch('batch-images-pdf')}
                    className="px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-sm hover:opacity-85"
                  >
                    Images → PDF {overFreeLimit ? '• Pro' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerBatch('batch-collage')}
                    className="px-3 py-1.5 rounded-full bg-mint-tint text-on-mint-tint font-label text-label-sm hover:opacity-85"
                  >
                    Collage {overFreeLimit ? '• Pro' : ''}
                  </button>
                </>
              )}
              {hasPdfs && (
                <button
                  type="button"
                  onClick={() => triggerBatch('batch-merge-pdf')}
                  className="px-3 py-1.5 rounded-full bg-violet-tint text-on-violet-tint font-label text-label-sm hover:opacity-85"
                >
                  Merge PDFs {overFreeLimit ? '• Pro' : ''}
                </button>
              )}
              <button
                type="button"
                onClick={onClear}
                className="ml-auto px-2.5 py-1.5 rounded-full text-on-surface-variant hover:text-error font-label text-label-sm"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
