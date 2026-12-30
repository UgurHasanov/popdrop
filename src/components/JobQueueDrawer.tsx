import React, { useEffect, useState } from 'react';
import { formatBytes } from '../engines/fileClassifier';
import type { ProcessedResult } from '../types/popdrop';

export type JobStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

export interface PopJob {
  id: string;
  title: string;
  stage: string;
  status: JobStatus;
  progress: number; // 0..100
  startedAt: number;
  endedAt?: number;
  originalSize?: number;
  outputSize?: number;
  error?: string;
  engineLabel: 'Browser' | 'Local Helper' | 'Desktop';
  result?: ProcessedResult;
  onCancel?: () => void;
}

interface JobQueueDrawerProps {
  jobs: PopJob[];
  onCancelJob: (id: string) => void;
  onDismissJob: (id: string) => void;
  onClearFinished: () => void;
  onDownloadJob: (job: PopJob) => void;
  onSaveAllZip: (jobs: PopJob[]) => void;
  onCopyJob: (job: PopJob) => void;
  onChainJob: (job: PopJob) => void;
  onReportJob?: (job: PopJob) => void;
}

function formatElapsed(ms: number): string {
  const secs = Math.max(0, Math.round(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s}s`;
}

export const JobQueueDrawer: React.FC<JobQueueDrawerProps> = ({
  jobs,
  onCancelJob,
  onDismissJob,
  onClearFinished,
  onDownloadJob,
  onSaveAllZip,
  onCopyJob,
  onChainJob,
  onReportJob,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const hasActive = jobs.some((j) => j.status === 'running' || j.status === 'queued');
  const completedWithBlob = jobs.filter((j) => j.status === 'completed' && j.result?.outputBlob);

  useEffect(() => {
    if (hasActive) setExpanded(true);
  }, [hasActive]);

  useEffect(() => {
    if (!hasActive) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [hasActive]);

  if (jobs.length === 0) return null;

  const activeCount = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;

  return (
    <aside
      aria-label="Job Queue"
      className="fixed bottom-5 md:bottom-24 left-5 z-40 max-w-sm w-[calc(100vw-2.5rem)] sm:w-80"
    >
      <div className="bg-surface-card/95 backdrop-blur-md border border-outline-subtle rounded-xl shadow-[0_20px_48px_rgba(17,24,39,0.18)] overflow-hidden">
        <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-surface-muted/60 border-b border-outline-subtle">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-2 text-left flex-1 focus-visible:outline-none"
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] font-bold text-white ${
                hasActive ? 'bg-coral-tangerine animate-pulse' : 'bg-mint-green'
              }`}
            >
              {activeCount > 0 ? activeCount : jobs.length}
            </span>
            <div className="min-w-0">
              <p className="font-title text-label-md text-on-surface">
                {hasActive ? 'Processing Queue' : 'Recent Jobs'}
              </p>
              <p className="font-mono text-[10px] text-on-surface-variant">
                {hasActive
                  ? `${activeCount} active • Local only`
                  : `${completedWithBlob.length} ready • 0 bytes uploaded`}
              </p>
            </div>
          </button>
          <div className="flex items-center gap-1">
            {!hasActive && jobs.length > 0 && (
              <button
                type="button"
                onClick={onClearFinished}
                className="px-2 py-0.5 rounded-full text-[11px] font-label text-on-surface-variant hover:text-error"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Collapse job queue' : 'Expand job queue'}
              className="w-7 h-7 rounded-full hover:bg-surface-muted flex items-center justify-center text-on-surface-variant"
            >
              <span className="material-symbols-outlined text-title-md">
                {expanded ? 'expand_more' : 'expand_less'}
              </span>
            </button>
          </div>
        </div>

        {expanded && (
          <div className="p-2.5 flex flex-col gap-2 max-h-72 overflow-y-auto">
            {jobs.map((job) => {
              const elapsedMs = (job.endedAt ?? now) - job.startedAt;
              const etaMs =
                job.status === 'running' && job.progress >= 8 && job.progress < 99
                  ? Math.round((elapsedMs / job.progress) * (100 - job.progress))
                  : null;
              const savedPct =
                job.originalSize && job.outputSize && job.originalSize > 0
                  ? Math.round(((job.originalSize - job.outputSize) / job.originalSize) * 100)
                  : null;

              return (
                <div
                  key={job.id}
                  className="rounded-lg bg-surface border border-outline-subtle p-2.5 flex flex-col gap-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-label text-label-sm text-on-surface truncate">
                        {job.title}
                      </p>
                      <p className="font-mono text-[10px] text-on-surface-variant truncate">
                        {job.engineLabel} • {job.status === 'failed' ? job.error || 'Failed' : job.stage}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(job.status === 'running' || job.status === 'queued') && job.onCancel ? (
                        <button
                          type="button"
                          onClick={() => onCancelJob(job.id)}
                          className="px-2 py-0.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-[10px] hover:opacity-85"
                        >
                          Cancel
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onDismissJob(job.id)}
                          aria-label="Dismiss job"
                          className="p-0.5 rounded text-on-surface-variant hover:text-error"
                        >
                          <span className="material-symbols-outlined text-sm">close</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(job.status === 'running' || job.status === 'queued') && (
                    <div className="flex flex-col gap-1">
                      <div className="w-full h-1.5 rounded-full bg-surface-muted overflow-hidden">
                        <div
                          className="h-full bg-coral-tangerine rounded-full transition-all duration-200"
                          style={{ width: `${Math.max(5, Math.min(100, job.progress))}%` }}
                        />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] text-on-surface-variant tabular-nums">
                        <span>{Math.round(job.progress)}%</span>
                        <span>
                          {formatElapsed(elapsedMs)}
                          {etaMs !== null ? ` • ~${formatElapsed(etaMs)} left` : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {job.status === 'completed' && job.result && (
                    <div className="flex flex-col gap-1.5">
                      {job.originalSize && job.outputSize ? (
                        <p className="font-mono text-[10px] text-on-surface-variant tabular-nums">
                          {formatBytes(job.originalSize)} → {formatBytes(job.outputSize)}
                          {savedPct !== null && savedPct > 0 ? (
                            <span className="ml-1.5 text-on-success-tint font-semibold">
                              -{savedPct}%
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onDownloadJob(job)}
                          className="px-2.5 py-1 rounded-full bg-primary text-on-primary font-label text-[10px] hover:opacity-90"
                        >
                          Download
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onCopyJob(job);
                            setCopiedId(job.id);
                            window.setTimeout(() => setCopiedId(null), 1400);
                          }}
                          className="px-2.5 py-1 rounded-full bg-surface-muted text-on-surface font-label text-[10px] hover:bg-outline-subtle"
                        >
                          {copiedId === job.id ? 'Copied!' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onChainJob(job)}
                          title="Send this output back into the wheel / next tool"
                          className="px-2.5 py-1 rounded-full bg-violet-tint text-on-violet-tint font-label text-[10px] hover:opacity-85"
                        >
                          Chain →
                        </button>
                        <span
                          title="Reveal in Folder is available in the PopDrop desktop app"
                          className="px-2 py-1 rounded-full text-[10px] font-mono text-on-surface-variant/60 cursor-help"
                        >
                          Desktop
                        </span>
                      </div>
                    </div>
                  )}

                  {job.status === 'failed' && onReportJob && (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => onReportJob(job)}
                        className="px-2.5 py-1 rounded-full bg-coral-tint text-on-coral-tint font-label text-[10px] hover:opacity-85 inline-flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-xs" aria-hidden="true">
                          bug_report
                        </span>
                        Report
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {completedWithBlob.length >= 2 && (
              <button
                type="button"
                onClick={() => onSaveAllZip(completedWithBlob)}
                className="w-full py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/35 font-label text-label-sm hover:opacity-90"
              >
                Save All ({completedWithBlob.length}) as ZIP
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
