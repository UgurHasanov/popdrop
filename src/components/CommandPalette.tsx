import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Recipe } from '../types/popdrop';
import { COMMAND_ROUTES, type RouteAction } from '../engines/routerEngine';

interface CommandPaletteProps {
  open: boolean;
  recipes: Recipe[];
  hasActiveFile: boolean;
  onClose: () => void;
  onExecuteRoute: (route: RouteAction) => void;
  onRunRecipe: (recipe: Recipe) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  recipes,
  hasActiveFile,
  onClose,
  onExecuteRoute,
  onRunRecipe,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  const items = useMemo(() => {
    const recipeRoutes: (RouteAction & { recipe?: Recipe })[] = recipes.map((r) => ({
      id: `recipe-${r.id}`,
      label: `Recipe: ${r.name}`,
      description: r.description,
      keywords: [r.name.toLowerCase(), r.description.toLowerCase(), 'recipe'],
      category: 'recipe',
      recipe: r,
    }));

    const combined: (RouteAction & { recipe?: Recipe })[] = [...COMMAND_ROUTES, ...recipeRoutes];
    if (!query.trim()) return combined;
    const q = query.toLowerCase();
    return combined.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q))
    );
  }, [query, recipes]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const triggerItem = (item: RouteAction & { recipe?: Recipe }) => {
    onClose();
    if (item.recipe) {
      onRunRecipe(item.recipe);
    } else {
      onExecuteRoute(item);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[selectedIdx]) {
      e.preventDefault();
      triggerItem(items[selectedIdx]);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="cmd-palette-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-0 max-w-xl w-[92vw] overflow-hidden"
    >
      <div className="p-4 border-b border-outline-subtle flex items-center gap-3">
        <span className="material-symbols-outlined text-title-lg text-primary" aria-hidden="true">
          search
        </span>
        <input
          ref={inputRef}
          id="cmd-palette-title"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a tool, format route (e.g. Video → SRT), or recipe..."
          aria-label="Command palette search"
          className="flex-1 bg-transparent border-none text-body-lg text-on-surface placeholder:text-on-surface-variant focus:ring-0 p-0"
        />
        <kbd className="font-mono text-mono-sm text-on-surface-variant bg-surface-muted px-2 py-0.5 rounded-sm">
          Esc
        </kbd>
      </div>

      <ul className="max-h-80 overflow-y-auto divide-y divide-outline-subtle">
        {items.length === 0 ? (
          <li className="p-6 text-center text-on-surface-variant font-body text-body-md">
            No matching tools or routes.
          </li>
        ) : (
          items.map((item, idx) => {
            const active = idx === selectedIdx;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => triggerItem(item)}
                  className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors ${
                    active ? 'bg-coral-tint/60' : 'hover:bg-surface-muted/60'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-title text-title-md text-on-surface truncate">
                      {item.label}
                    </p>
                    <p className="font-body text-body-md text-on-surface-variant truncate">
                      {item.description}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded-full bg-surface-muted text-on-surface-variant shrink-0">
                    {item.multiHopRoute ? 'Multi-Hop' : item.category}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>

      <div className="px-4 py-2.5 bg-surface-muted/60 border-t border-outline-subtle flex items-center justify-between text-on-surface-variant font-mono text-[11px]">
        <span>
          {hasActiveFile ? 'Applies to active file' : 'Global tools & routes'}
        </span>
        <span>↑↓ Navigate • Enter Run</span>
      </div>
    </dialog>
  );
};
