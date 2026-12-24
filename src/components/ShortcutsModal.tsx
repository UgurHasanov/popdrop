import React, { useEffect, useRef } from 'react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Ctrl+V', desc: 'Paste file, clipboard image, URL, or raw text' },
  { keys: 'Ctrl+Space', desc: 'Toggle Radial Action Wheel' },
  { keys: 'Ctrl+K', desc: 'Open Command Spotlight & Multi-Hop Router' },
  { keys: 'I / O', desc: 'Set Timeline Trimmer In / Out handles' },
  { keys: 'Space', desc: 'Play / Pause audio or video preview' },
  { keys: '← / →', desc: 'Seek 1s backward / forward in Timeline Trimmer' },
  { keys: 'Ctrl+2 / Ctrl+F', desc: 'Open & search History Shelf' },
  { keys: '?', desc: 'Open this Keyboard Shortcut Cheat-Sheet' },
  { keys: 'Esc', desc: 'Close active modal or dialog' },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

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
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-6 max-w-md w-[92vw]"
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

      <ul className="divide-y divide-outline-subtle">
        {SHORTCUTS.map((s) => (
          <li key={s.keys} className="py-2.5 flex items-center justify-between gap-3">
            <span className="font-body text-body-md text-on-surface">{s.desc}</span>
            <kbd className="font-mono text-mono-sm text-on-surface-muted bg-surface-muted px-2.5 py-1 rounded-sm shrink-0">
              {s.keys}
            </kbd>
          </li>
        ))}
      </ul>
    </dialog>
  );
};
