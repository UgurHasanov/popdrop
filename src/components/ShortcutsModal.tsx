import React, { useEffect, useMemo, useRef } from 'react';
import {
  detectShortcutConflicts,
  formatShortcut,
  SHORTCUT_REGISTRY,
  type ShortcutScope,
} from '../config/shortcuts';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SCOPE_LABELS: Record<ShortcutScope, string> = {
  global: 'Global',
  wheel: 'Radial Wheel',
  editor: 'Quick Editor',
  trimmer: 'Media Trimmer',
};

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const conflicts = useMemo(() => detectShortcutConflicts(SHORTCUT_REGISTRY), []);

  const grouped = useMemo(() => {
    const order: ShortcutScope[] = ['global', 'wheel', 'editor', 'trimmer'];
    return order.map((scope) => ({
      scope,
      label: SCOPE_LABELS[scope],
      items: SHORTCUT_REGISTRY.filter((s) => s.scope === scope),
    }));
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="shortcuts-dialog-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-6 max-w-lg w-[92vw] max-h-[85vh] overflow-y-auto"
    >
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-md bg-violet-tint text-on-violet-tint flex items-center justify-center">
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              keyboard
            </span>
          </span>
          <h1 id="shortcuts-dialog-title" className="font-headline text-headline-md text-on-surface">
            Keyboard Shortcuts
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close shortcuts dialog"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      {conflicts.length > 0 && (
        <div role="alert" className="mb-3 rounded-lg bg-error/10 border border-error/30 px-3 py-2 text-error font-mono text-mono-sm">
          Shortcut conflict detected: {conflicts.map((c) => `${c.scope}:${c.combo}`).join(', ')}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {grouped.map((group) => (
          <section key={group.scope}>
            <h2 className="font-mono text-[11px] uppercase tracking-wider text-on-surface-variant mb-1.5">
              {group.label}
            </h2>
            <ul className="divide-y divide-outline-subtle rounded-lg border border-outline-subtle px-3">
              {group.items.map((s) => (
                <li key={s.id} className="py-2 flex items-center justify-between gap-3">
                  <span className="font-body text-body-md text-on-surface">{s.label}</span>
                  <kbd className="font-mono text-mono-sm text-on-surface-muted bg-surface-muted px-2.5 py-0.5 rounded-sm shrink-0">
                    {formatShortcut(s.combo)}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  );
};
