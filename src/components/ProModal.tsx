import React, { useEffect, useRef, useState } from 'react';
import {
  activateProLicense,
  clearProLicense,
  MONETIZATION_CONFIG,
  type ProLicenseState,
} from '../config/monetization';

interface ProModalProps {
  open: boolean;
  license: ProLicenseState | null;
  reason?: string | null;
  onClose: () => void;
  onLicenseChange: (next: ProLicenseState | null) => void;
}

export const ProModal: React.FC<ProModalProps> = ({
  open,
  license,
  reason,
  onClose,
  onLicenseChange,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      setError(null);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await activateProLicense(keyInput);
    setBusy(false);
    if (res.ok && res.license) {
      onLicenseChange(res.license);
      setKeyInput('');
      onClose();
    } else {
      setError(res.error || 'Activation failed.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="pro-dialog-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-6 max-w-md w-[92vw]"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-md bg-coral-tint text-on-coral-tint flex items-center justify-center">
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              workspace_premium
            </span>
          </span>
          <div>
            <h1 id="pro-dialog-title" className="font-headline text-headline-md text-on-surface">
              PopDrop Pro
            </h1>
            <p className="font-mono text-mono-sm text-primary">
              {MONETIZATION_CONFIG.proPriceLabel} • Local-First Forever
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PopDrop Pro dialog"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      {reason && !license?.active && (
        <div className="mb-4 rounded-lg bg-amber-tint/70 border border-sunny-amber/40 px-3.5 py-2.5 text-on-amber-tint font-body text-body-md">
          {reason}
        </div>
      )}

      <ul className="flex flex-col gap-2 mb-5 text-body-md text-on-surface">
        <li className="flex items-center gap-2">
          <span className="material-symbols-outlined text-mint-green text-title-md">check_circle</span>
          <span>Batch-process 4+ files simultaneously in Float Shelf</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="material-symbols-outlined text-mint-green text-title-md">check_circle</span>
          <span>4x AI Image Upscaling (2x stays free forever)</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="material-symbols-outlined text-mint-green text-title-md">check_circle</span>
          <span>High-accuracy <code className="font-mono text-mono-sm">whisper-base</code> transcription</span>
        </li>
        <li className="flex items-center gap-2">
          <span className="material-symbols-outlined text-mint-green text-title-md">check_circle</span>
          <span>Unlimited custom Quick Recipes</span>
        </li>
      </ul>

      {license?.active ? (
        <div className="rounded-lg bg-success-tint/80 border border-mint-green/40 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="font-title text-title-md text-on-success-tint">
              Pro Unlocked ({license.mode === 'demo' ? 'Demo' : 'Licensed'})
            </span>
            <span className="font-mono text-mono-sm text-on-success-tint">{license.key}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              clearProLicense();
              onLicenseChange(null);
            }}
            className="self-start px-3.5 py-1.5 rounded-full bg-surface-card text-on-surface border border-outline-subtle font-label text-label-sm hover:text-error"
          >
            Deactivate License
          </button>
        </div>
      ) : (
        <form onSubmit={handleActivate} className="flex flex-col gap-3">
          {error && (
            <div role="alert" className="rounded-lg bg-error/10 border border-error/30 px-3 py-2 text-error text-body-md">
              {error}
            </div>
          )}
          <input
            type="text"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Enter license key (or POPDROP-PRO-DEMO)"
            aria-label="PopDrop Pro license key"
            className="w-full rounded-full bg-surface border border-outline-subtle px-4 py-2.5 font-mono text-mono-sm text-on-surface"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy || !keyInput.trim()}
              className="flex-1 py-2.5 rounded-full bg-primary text-on-primary font-label text-label-lg disabled:opacity-50"
            >
              {busy ? 'Activating...' : 'Activate Key'}
            </button>
            <a
              href={MONETIZATION_CONFIG.checkoutUrl}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 rounded-full bg-surface-muted hover:bg-outline-subtle text-on-surface font-label text-label-md"
            >
              Get Pro ({MONETIZATION_CONFIG.proPriceLabel})
            </a>
          </div>
        </form>
      )}
    </dialog>
  );
};
