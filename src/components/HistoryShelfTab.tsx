import React, { useMemo, useState } from 'react';
import { CATEGORY_THEME, type FileCategory, type HistoryEntry } from '../types/popdrop';
import { formatBytes } from '../engines/fileClassifier';

interface HistoryShelfTabProps {
  entries: HistoryEntry[];
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  onDownload: (entry: HistoryEntry) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export const HistoryShelfTab: React.FC<HistoryShelfTabProps> = ({
  entries,
  searchInputRef,
  onDownload,
  onDelete,
  onClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [filterCat, setFilterCat] = useState<FileCategory | 'all'>('all');

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filterCat !== 'all' && e.category !== filterCat) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          e.outputName.toLowerCase().includes(q) ||
          e.originalName.toLowerCase().includes(q) ||
          e.outputFormat.toLowerCase().includes(q) ||
          e.summary.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [entries, filterCat, query]);

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-gutter-md">
      <div className="bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-sm flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">
              History Shelf
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Last 50 exports persisted locally in IndexedDB.
            </p>
          </div>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-4 py-2 rounded-full bg-surface-muted hover:bg-coral-tint hover:text-on-coral-tint font-label text-label-md text-on-surface-variant transition-colors"
            >
              Clear History
            </button>
          )}
        </div>

        {/* Search & Format Filter Pills */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px] flex items-center gap-2 px-4 py-2 rounded-full bg-surface border border-outline-subtle">
            <span className="material-symbols-outlined text-title-md text-on-surface-variant">
              search
            </span>
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search exports by name or format (Ctrl+F)..."
              aria-label="Search history shelf"
              className="flex-1 bg-transparent border-none text-body-md text-on-surface focus:ring-0 p-0"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'image', 'video', 'audio', 'pdf', 'office', 'data', 'text', 'archive'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`px-3 py-1.5 rounded-full font-label text-label-sm capitalize transition-colors ${
                  filterCat === cat
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-muted text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Entries List */}
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-on-surface-variant font-body text-body-lg">
            {entries.length === 0
              ? 'No exports yet. Drop a file to start popping!'
              : 'No matching exports found.'}
          </div>
        ) : (
          <ul className="divide-y divide-outline-subtle">
            {filtered.map((entry) => {
              const theme = CATEGORY_THEME[entry.category];
              const saved =
                entry.originalSize > 0
                  ? Math.round(((entry.originalSize - entry.outputSize) / entry.originalSize) * 100)
                  : 0;
              return (
                <li
                  key={entry.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${theme.dotClass}`} />
                    <div className="min-w-0">
                      <p className="font-title text-title-md text-on-surface truncate">
                        {entry.outputName}
                      </p>
                      <p className="font-mono text-mono-sm text-on-surface-variant">
                        {entry.summary} • {formatBytes(entry.outputSize)}
                        {saved > 0 ? ` (-${saved}%)` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDownload(entry)}
                      className="px-4 py-1.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-md hover:opacity-85"
                    >
                      Re-download
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(entry.id)}
                      aria-label={`Delete ${entry.outputName}`}
                      className="p-1.5 rounded-full text-on-surface-variant hover:text-error"
                    >
                      <span className="material-symbols-outlined text-title-md">delete</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
