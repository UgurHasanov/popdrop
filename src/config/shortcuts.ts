export type ShortcutScope = 'global' | 'wheel' | 'editor' | 'trimmer';

export interface ShortcutDef {
  id: string;
  /** Canonical key combo using 'Mod' for Cmd (macOS) / Ctrl (Windows/Linux) */
  combo: string;
  label: string;
  scope: ShortcutScope;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');
}

export function formatShortcut(combo: string, isMac = isMacPlatform()): string {
  return combo
    .split('+')
    .map((part) => {
      const p = part.trim();
      if (p === 'Mod') return isMac ? '⌘' : 'Ctrl';
      if (p === 'Shift') return isMac ? '⇧' : 'Shift';
      if (p === 'Alt') return isMac ? '⌥' : 'Alt';
      if (p === 'Space') return 'Space';
      if (p === 'ArrowLeft') return '←';
      if (p === 'ArrowRight') return '→';
      if (p === 'ArrowUp') return '↑';
      if (p === 'ArrowDown') return '↓';
      if (p === 'Escape') return 'Esc';
      return p;
    })
    .join(isMac ? '' : '+');
}

export const SHORTCUT_REGISTRY: ShortcutDef[] = [
  { id: 'paste-smart', combo: 'Mod+V', label: 'Smart paste file, screenshot, QR image, URL, or text', scope: 'global' },
  { id: 'command-palette', combo: 'Mod+K', label: 'Open Command Palette & tool switcher', scope: 'global' },
  { id: 'toggle-wheel', combo: 'Mod+Space', label: 'Open / toggle Radial Action Wheel', scope: 'global' },
  { id: 'history-tab', combo: 'Mod+2', label: 'Open History Shelf', scope: 'global' },
  { id: 'history-search', combo: 'Mod+F', label: 'Search History Shelf', scope: 'global' },
  { id: 'focus-url', combo: 'Mod+Shift+D', label: 'Focus public link / media downloader', scope: 'global' },
  { id: 'shortcuts-modal', combo: '?', label: 'Open Keyboard Shortcuts cheat-sheet', scope: 'global' },
  { id: 'close-overlay', combo: 'Escape', label: 'Close active modal, overlay, or wheel', scope: 'global' },
  { id: 'wheel-digit', combo: '1-8', label: 'Trigger radial wheel slice directly', scope: 'wheel' },
  { id: 'wheel-arrows', combo: 'ArrowLeft / ArrowRight', label: 'Highlight previous / next wheel slice', scope: 'wheel' },
  { id: 'wheel-confirm', combo: 'Enter', label: 'Run highlighted wheel slice', scope: 'wheel' },
  { id: 'editor-apply', combo: 'Mod+Enter', label: 'Run / export active editor action', scope: 'editor' },
  { id: 'editor-undo', combo: 'Mod+Z', label: 'Undo last annotation or edit', scope: 'editor' },
  { id: 'editor-redo', combo: 'Mod+Shift+Z', label: 'Redo undone annotation or edit', scope: 'editor' },
  { id: 'trim-play', combo: 'Space', label: 'Play / Pause media preview', scope: 'trimmer' },
  { id: 'trim-in', combo: 'I', label: 'Mark Trimmer In point at playhead', scope: 'trimmer' },
  { id: 'trim-out', combo: 'O', label: 'Mark Trimmer Out point at playhead', scope: 'trimmer' },
  { id: 'trim-step', combo: 'ArrowLeft / ArrowRight', label: 'Step backward / forward 1s (Shift for 5s)', scope: 'trimmer' },
];

export interface ShortcutConflict {
  scope: ShortcutScope;
  combo: string;
  ids: string[];
}

export function detectShortcutConflicts(defs: ShortcutDef[] = SHORTCUT_REGISTRY): ShortcutConflict[] {
  const map = new Map<string, string[]>();
  for (const def of defs) {
    const key = `${def.scope}::${def.combo.toLowerCase().trim()}`;
    const existing = map.get(key) || [];
    existing.push(def.id);
    map.set(key, existing);
  }
  const conflicts: ShortcutConflict[] = [];
  for (const [key, ids] of map.entries()) {
    if (ids.length > 1) {
      const [scope, combo] = key.split('::');
      conflicts.push({ scope: scope as ShortcutScope, combo, ids });
    }
  }
  return conflicts;
}
