import React, { useState } from 'react';
import type { WorkspaceTab } from '../types/popdrop';
import { formatShortcut } from '../config/shortcuts';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onLogoClick: () => void;
  onOpenCommandPalette: () => void;
  onOpenFeedback: () => void;
  isPro: boolean;
  onOpenProModal: () => void;
  historyCount: number;
}

const TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'drop-zone', label: 'Drop Zone' },
  { id: 'quick-recipes', label: 'Quick Recipes' },
  { id: 'history-shelf', label: 'History Shelf' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  isDark,
  onToggleTheme,
  isMuted,
  onToggleMute,
  onLogoClick,
  onOpenCommandPalette,
  onOpenFeedback,
  isPro,
  onOpenProModal,
  historyCount,
}) => {
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = TABS[(idx + 1) % TABS.length].id;
      onSelectTab(next);
      document.getElementById(`tab-${next}`)?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = TABS[(idx - 1 + TABS.length) % TABS.length].id;
      onSelectTab(prev);
      document.getElementById(`tab-${prev}`)?.focus();
    }
  };

  return (
    <header className="relative z-20 w-full max-w-6xl mx-auto px-4 md:px-gutter-xl pt-gutter-lg pb-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
      {/* App Logo */}
      <button
        type="button"
        onClick={onLogoClick}
        className="inline-flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full pr-2 text-left"
      >
        <span className="w-10 h-10 rounded-md bg-coral-tangerine text-on-primary flex items-center justify-center shadow-sm">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="#FFFFFF" strokeWidth="2.2" />
            <circle cx="12" cy="12" r="3.5" fill="#FFFFFF" />
            <path
              d="M12 3V7M21 12H17M12 21V17M3 12H7"
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="font-headline text-title-lg text-on-surface tracking-tight">
          PopDrop
        </span>
      </button>

      {/* Segmented Mode Switcher */}
      <div
        role="tablist"
        aria-label="PopDrop workspace modes"
        className="inline-flex items-center gap-1 p-1.5 rounded-full bg-surface-muted/90 backdrop-blur-md border border-outline-subtle shadow-sm"
      >
        {TABS.map((tab, idx) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`px-4 md:px-5 py-2 rounded-full transition-all duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary inline-flex items-center gap-2 ${
                selected
                  ? 'bg-surface-card text-on-surface shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="font-label text-label-lg">{tab.label}</span>
              {tab.id === 'history-shelf' && historyCount > 0 && (
                <span className="font-mono text-mono-sm px-1.5 py-0.5 rounded-full bg-coral-tint text-on-coral-tint tabular-nums">
                  {historyCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Keyboard Shortcut Hints, Privacy Proof, Sound & Theme Toggle */}
      <div className="relative flex items-center gap-gutter-sm">
        <div className="relative">
          <button
            type="button"
            onClick={() => setPrivacyOpen((v) => !v)}
            className="hidden xl:inline-flex items-center gap-1.5 px-3 h-10 rounded-full bg-success-tint text-on-success-tint border border-mint-green/35 shadow-sm hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-green"
          >
            <span className="w-2 h-2 rounded-full bg-mint-green" aria-hidden="true" />
            <span className="font-mono text-mono-sm">100% Local • 0 Bytes Uploaded</span>
          </button>

          {privacyOpen && (
            <div
              role="dialog"
              aria-label="Live Privacy Proof"
              className="absolute right-0 mt-2 w-72 rounded-xl bg-surface-card border border-outline-subtle shadow-xl p-4 z-50 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-title text-title-md text-on-surface">Live Privacy Proof</span>
                <button
                  type="button"
                  onClick={() => setPrivacyOpen(false)}
                  aria-label="Close privacy popover"
                  className="text-on-surface-variant hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-title-md">close</span>
                </button>
              </div>
              <div className="rounded-lg bg-surface-muted p-2.5 flex flex-col gap-1 font-mono text-mono-sm">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Engines:</span>
                  <span className="text-on-surface">WASM / WebGPU</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Local Exports:</span>
                  <span className="text-on-surface tabular-nums">{historyCount} files</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Uploaded:</span>
                  <span className="text-on-success-tint font-bold">0 KB</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open Command Palette (Ctrl+K)"
          title="Command Palette (Ctrl+K)"
          className="inline-flex items-center gap-1.5 px-3 h-10 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            search
          </span>
          <kbd className="font-mono text-mono-sm text-on-surface-muted">{formatShortcut('Mod+K')}</kbd>
        </button>

        <button
          type="button"
          onClick={onOpenProModal}
          className={`inline-flex items-center gap-1 px-3 h-10 rounded-full border shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            isPro
              ? 'bg-success-tint text-on-success-tint border-mint-green/40'
              : 'bg-coral-tint text-on-coral-tint border-coral-tangerine/30 hover:opacity-90'
          }`}
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            workspace_premium
          </span>
          <span className="font-label text-label-sm">{isPro ? 'PRO ✓' : 'Pro'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenFeedback}
          aria-label="Report Bug or Send Feedback"
          title="Report Bug / Feedback"
          className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            bug_report
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={isMuted ? 'Unmute UI micro-sounds' : 'Mute UI micro-sounds'}
          title={isMuted ? 'Unmute micro-sounds' : 'Mute micro-sounds'}
          className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            {isMuted ? 'volume_off' : 'volume_up'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
            {isDark ? 'dark_mode' : 'light_mode'}
          </span>
        </button>
      </div>
    </header>
  );
};
