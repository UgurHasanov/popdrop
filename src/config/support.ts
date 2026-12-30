/**
 * Centralized support & feedback configuration and privacy-safe report helpers.
 * Zero filenames, file contents, user paths, query tokens, emails, or license keys
 * are ever included in anonymous diagnostics.
 */

export const SUPPORT_CONFIG = {
  appVersion: '1.0.0',
  supportEmail: 'hasanovugur100@gmail.com',
  repoUrl: 'https://github.com/UgurHasanov/popdrop',
  issuesUrl: 'https://github.com/UgurHasanov/popdrop/issues/new',
} as const;

export type FeedbackType =
  | 'Bug Report'
  | 'Conversion Issue'
  | 'Feature Request'
  | 'Question';

export const FEEDBACK_TYPES: { id: FeedbackType; label: string; githubLabel: string }[] = [
  { id: 'Bug Report', label: 'Bug Report', githubLabel: 'bug' },
  { id: 'Conversion Issue', label: 'Conversion Issue', githubLabel: 'conversion' },
  { id: 'Feature Request', label: 'Feature Request', githubLabel: 'enhancement' },
  { id: 'Question', label: 'Question', githubLabel: 'question' },
];

export const FEEDBACK_TOOLS: string[] = [
  'General / App Shell',
  'Image Studio & Mockups',
  'AI Background Removal / Upscale / OCR',
  'Video Trimmer & Converter',
  'Audio Converter & Whisper SRT',
  'Local Video/Media Downloader (Helper)',
  'PDF Organizer & PDF→Word',
  'Office / Spreadsheets / E-Books',
  'Structured Data & Dev Files',
  'Local QR Code Reader / Generator',
  'Fonts / 3D / SQLite / Email',
  'Quick Recipes / Float Shelf / Queue',
  'Local Helper Setup Wizard',
  'Pro License / Checkout',
];

/**
 * Strip local user paths, query strings/tokens, bearer tokens, emails,
 * and license-key-like strings from free-text error messages or diagnostics.
 */
export function sanitizeFeedbackText(raw: string): string {
  if (!raw) return '';
  return raw
    // Windows paths: C:\Users\name\... or file:///C:/Users/...
    .replace(/(?:file:\/\/\/)?[a-zA-Z]:\\Users\\[^\\\s"'<>]+(?:\\[^\s"'<>]*)?/g, '[redacted-path]')
    .replace(/(?:file:\/\/\/)?[a-zA-Z]:\/Users\/[^/\s"'<>]+(?:\/[^\s"'<>]*)?/g, '[redacted-path]')
    // macOS / Linux home paths
    .replace(/(?:file:\/\/)?\/(?:Users|home)\/[^/\s"'<>]+(?:\/[^\s"'<>]*)?/g, '[redacted-path]')
    // Query tokens / sensitive params in URLs
    .replace(/([?&](?:token|key|api_key|apikey|secret|sig|signature|auth|password|pass|license|code|session)=)[^&#\s]+/gi, '$1[redacted]')
    // Bearer tokens
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    // Emails
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted-email]')
    // License-key-like 4+ segment uppercase tokens (e.g. XXXX-XXXX-XXXX-XXXX)
    .replace(/\b[A-Z0-9]{4,}(?:-[A-Z0-9]{4,}){2,}\b/g, '[redacted-key]')
    .trim();
}

export interface AnonymousDiagnostics {
  appVersion: string;
  runtime: 'Desktop (Tauri)' | 'Web Browser';
  route: string;
  os: string;
  browser: string;
  viewport: string;
  crossOriginIsolated: boolean;
  helperOnline: boolean;
  tool: string;
  error?: string;
}

function detectOsLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macOS';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('iphone') || ua.includes('ipad')) return 'iOS';
  if (ua.includes('linux')) return 'Linux';
  return 'Other';
}

function detectBrowserLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) return 'Chrome';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return 'Safari';
  return 'Other';
}

export function collectAnonymousDiagnostics(params: {
  tool: string;
  helperOnline: boolean;
  errorText?: string;
}): AnonymousDiagnostics {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const route =
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/';
  const viewport =
    typeof window !== 'undefined'
      ? `${window.innerWidth}x${window.innerHeight}`
      : 'unknown';
  const isolated =
    typeof self !== 'undefined' ? Boolean((self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated) : false;

  const cleanErr = params.errorText
    ? sanitizeFeedbackText(params.errorText).slice(0, 400)
    : undefined;

  return {
    appVersion: SUPPORT_CONFIG.appVersion,
    runtime: isTauri ? 'Desktop (Tauri)' : 'Web Browser',
    route,
    os: detectOsLabel(),
    browser: detectBrowserLabel(),
    viewport,
    crossOriginIsolated: isolated,
    helperOnline: params.helperOnline,
    tool: params.tool,
    ...(cleanErr ? { error: cleanErr } : {}),
  };
}

export function formatDiagnosticsBlock(d: AnonymousDiagnostics): string {
  const lines = [
    `App: PopDrop v${d.appVersion} (${d.runtime})`,
    `Route: ${d.route}`,
    `Tool: ${d.tool}`,
    `OS / Browser: ${d.os} / ${d.browser} (${d.viewport})`,
    `crossOriginIsolated: ${d.crossOriginIsolated}`,
    `Local Helper Online: ${d.helperOnline}`,
  ];
  if (d.error) {
    lines.push(`Sanitized Error: ${d.error}`);
  }
  return lines.join('\n');
}

export function formatFeedbackReport(params: {
  type: FeedbackType;
  tool: string;
  title: string;
  details: string;
  includeDiagnostics: boolean;
  diagnostics: AnonymousDiagnostics;
}): string {
  const sections = [
    `Type: ${params.type}`,
    `Tool: ${params.tool}`,
    '',
    '### Summary',
    params.title.trim(),
    '',
    '### Details',
    sanitizeFeedbackText(params.details.trim()),
  ];

  if (params.includeDiagnostics) {
    sections.push('', '### Anonymous Technical Details', '```', formatDiagnosticsBlock(params.diagnostics), '```');
  }

  return sections.join('\n');
}

export function buildGitHubIssueUrl(params: {
  type: FeedbackType;
  title: string;
  body: string;
}): string {
  const meta = FEEDBACK_TYPES.find((t) => t.id === params.type);
  const query = new URLSearchParams();
  query.set('title', `[${params.type}] ${params.title.trim()}`.slice(0, 120));
  query.set('body', params.body.slice(0, 5500));
  if (meta?.githubLabel) {
    query.set('labels', meta.githubLabel);
  }
  return `${SUPPORT_CONFIG.issuesUrl}?${query.toString()}`;
}

export const MAILTO_MAX_BODY_CHARS = 1800;

export function buildSupportMailtoUrl(params: {
  type: FeedbackType;
  title: string;
  body: string;
}): { url: string; truncated: boolean } {
  const subject = `[PopDrop ${params.type}] ${params.title.trim()}`.slice(0, 140);
  const truncated = params.body.length > MAILTO_MAX_BODY_CHARS;
  const safeBody = truncated
    ? `${params.body.slice(0, MAILTO_MAX_BODY_CHARS - 80)}\n\n[Truncated for email link — click Copy Report in PopDrop to paste full details.]`
    : params.body;
  const url = `mailto:${SUPPORT_CONFIG.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(safeBody)}`;
  return { url, truncated };
}
