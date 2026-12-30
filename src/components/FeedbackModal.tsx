import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildGitHubIssueUrl,
  buildSupportMailtoUrl,
  collectAnonymousDiagnostics,
  FEEDBACK_TOOLS,
  FEEDBACK_TYPES,
  formatDiagnosticsBlock,
  formatFeedbackReport,
  SUPPORT_CONFIG,
  type FeedbackType,
} from '../config/support';
import { openExternalUrl, openSupportEmail } from '../services/desktopBridge';

interface FeedbackModalProps {
  open: boolean;
  helperOnline: boolean;
  initialTool?: string;
  initialType?: FeedbackType;
  initialError?: string;
  onClose: () => void;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  helperOnline,
  initialTool,
  initialType = 'Bug Report',
  initialError,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<FeedbackType>(initialType);
  const [tool, setTool] = useState<string>(initialTool || FEEDBACK_TOOLS[0]);
  const [title, setTitle] = useState<string>('');
  const [details, setDetails] = useState<string>('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState<boolean>(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [emailHint, setEmailHint] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      setType(initialType);
      setTool(
        initialTool && FEEDBACK_TOOLS.includes(initialTool)
          ? initialTool
          : FEEDBACK_TOOLS[0]
      );
      if (initialError && !title) {
        setTitle(`${initialTool || 'Operation'} failed`);
      }
      setValidationError(null);
      setEmailHint(null);
      setCopied(false);
      d.showModal();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, initialType, initialTool, initialError]);

  const diagnostics = useMemo(
    () =>
      collectAnonymousDiagnostics({
        tool,
        helperOnline,
        errorText: initialError,
      }),
    [tool, helperOnline, initialError]
  );

  const reportBody = useMemo(
    () =>
      formatFeedbackReport({
        type,
        tool,
        title: title || '(Brief summary)',
        details: details || '(What happened, and what did you expect?)',
        includeDiagnostics,
        diagnostics,
      }),
    [type, tool, title, details, includeDiagnostics, diagnostics]
  );

  const validate = (): boolean => {
    if (title.trim().length < 3) {
      setValidationError('Please enter a short summary (at least 3 characters).');
      return false;
    }
    if (details.trim().length < 8) {
      setValidationError('Please add a brief description so we can reproduce or understand it.');
      return false;
    }
    setValidationError(null);
    return true;
  };

  const handleOpenGitHub = async () => {
    if (!validate()) return;
    const url = buildGitHubIssueUrl({
      type,
      title,
      body: reportBody,
    });
    await openExternalUrl(url);
  };

  const handleSendEmail = async () => {
    if (!validate()) return;
    const { url, truncated } = buildSupportMailtoUrl({
      type,
      title,
      body: reportBody,
    });
    if (truncated) {
      setEmailHint('Report was shortened to fit mailto: limits — use Copy Report to paste the full text.');
    } else {
      setEmailHint(`Opening your email app addressed to ${SUPPORT_CONFIG.supportEmail}`);
    }
    await openSupportEmail(url);
  };

  const handleCopyReport = async () => {
    if (!validate()) return;
    try {
      await navigator.clipboard.writeText(reportBody);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setValidationError('Could not access clipboard. Select the text manually to copy.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onCancel={(e) => {
        e.stopPropagation();
        onClose();
      }}
      aria-labelledby="feedback-modal-title"
      className="rounded-2xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-0 max-w-xl w-[94vw] overflow-hidden backdrop:bg-black/45"
    >
      <div className="p-5 border-b border-outline-subtle bg-surface flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-title-lg text-primary" aria-hidden="true">
              bug_report
            </span>
            <h1 id="feedback-modal-title" className="font-headline text-headline-md text-on-surface">
              Report Bug or Send Feedback
            </h1>
          </div>
          <p className="font-body text-xs text-on-surface-variant mt-0.5">
            Send reports directly via GitHub Issues or Email — no account tracking inside PopDrop.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Feedback Modal"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      <div className="p-5 flex flex-col gap-3.5 max-h-[75vh] overflow-y-auto">
        {/* Report Type Pills */}
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Feedback type">
          {FEEDBACK_TYPES.map((item) => {
            const active = type === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setType(item.id)}
                className={`px-3 py-1.5 rounded-full font-label text-label-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  active
                    ? 'bg-coral-tint text-on-coral-tint border-coral-tangerine/40'
                    : 'bg-surface text-on-surface-variant border-outline-subtle hover:text-on-surface'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Tool selector */}
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface">Tool / Area</span>
          <select
            value={tool}
            onChange={(e) => setTool(e.target.value)}
            aria-label="Tool or area"
            className="w-full rounded-xl bg-surface border border-outline-subtle px-3 py-2 font-body text-sm text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {FEEDBACK_TOOLS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        {/* Title */}
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface">Short Summary</span>
          <input
            type="text"
            value={title}
            maxLength={120}
            onChange={(e) => {
              setTitle(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="e.g., PDF to Word split a table across pages"
            aria-label="Short summary"
            className="w-full rounded-xl bg-surface border border-outline-subtle px-3 py-2 font-body text-sm text-on-surface placeholder:text-on-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        {/* Details */}
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-on-surface">Details</span>
          <textarea
            value={details}
            rows={4}
            onChange={(e) => {
              setDetails(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="What did you try, what happened, and what did you expect?"
            aria-label="Feedback details"
            className="w-full rounded-xl bg-surface border border-outline-subtle px-3 py-2 font-body text-sm text-on-surface placeholder:text-on-surface-muted resize-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        {/* Opt-in Anonymous Technical Details */}
        <div className="rounded-xl bg-surface border border-outline-subtle p-3 flex flex-col gap-2">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDiagnostics}
              onChange={(e) => setIncludeDiagnostics(e.target.checked)}
              className="rounded border-outline-subtle accent-coral-tangerine"
            />
            <span className="font-label text-label-sm text-on-surface">
              Include anonymous technical details
            </span>
          </label>
          {includeDiagnostics && (
            <pre className="font-mono text-[10px] leading-relaxed bg-surface-card border border-outline-subtle rounded-lg p-2.5 text-on-surface-variant whitespace-pre-wrap overflow-x-auto">
              {formatDiagnosticsBlock(diagnostics)}
            </pre>
          )}
          <p className="font-mono text-[10px] text-on-surface-variant">
            Privacy: zero filenames, file contents, local paths, emails, or license keys are ever included.
          </p>
        </div>

        {validationError && (
          <p role="alert" className="font-label text-xs text-error">
            {validationError}
          </p>
        )}

        {emailHint && (
          <p role="status" className="font-mono text-[11px] text-on-surface-variant">
            {emailHint}
          </p>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-outline-subtle bg-surface flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleCopyReport}
          className="px-3.5 py-2 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {copied ? 'Copied!' : 'Copy Report'}
        </button>
        <button
          type="button"
          onClick={handleSendEmail}
          className="px-3.5 py-2 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary inline-flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            mail
          </span>
          Send via Email
        </button>
        <button
          type="button"
          onClick={handleOpenGitHub}
          className="px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary inline-flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            open_in_new
          </span>
          Report on GitHub (Site)
        </button>
      </div>
    </dialog>
  );
};
