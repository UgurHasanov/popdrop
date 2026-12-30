import http from 'node:http';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.POPDROP_PORT || 8787);

// In-memory store for "Beam to Phone" temporary transfers (expires after 30 min)
const beamedFiles = new Map();

// Strict CORS origin allowlist (NO wildcard reflection!)
const ALLOWED_ORIGINS = new Set([
  'https://popdrop-eta.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

// Tool probe cache populated at startup
const toolStatus = {
  nodeVersion: process.versions.node,
  denoAvailable: false,
  denoVersion: null,
  denoPath: null,
  jsRuntime: null, // 'deno' | 'node' | null
  jsRuntimeArg: null, // e.g. 'deno' or 'node:C:\\Program Files\\nodejs\\node.exe'
  ytDlpAvailable: false,
  ytDlpVersion: null,
  ytDlpPath: 'yt-dlp',
  ffmpegAvailable: false,
  ffmpegVersion: null,
  ffmpegPath: 'ffmpeg',
  ffmpegLocation: null,
  ffprobeAvailable: false,
  ffprobeVersion: null,
  gpuEncoders: {
    nvenc: false,
    videotoolbox: false,
  },
  libreOfficeAvailable: false,
  libreOfficeVersion: null,
  checkedAt: null,
};

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function isOriginAllowed(req) {
  const origin = req?.headers?.origin;
  if (!origin) return true; // non-browser / same-machine CLI requests have no Origin header
  return ALLOWED_ORIGINS.has(origin);
}

function getCorsHeaders(req, extra = {}) {
  const origin = req?.headers?.origin;
  const allowOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : null;
  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'Content-Disposition, Content-Length, X-PopDrop-Filename, X-PopDrop-Encoder',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...extra,
  };
}

function sendJson(req, res, status, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    ...getCorsHeaders(req),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
  });
  res.end(body);
}

async function locateCandidates(cmd) {
  try {
    const finder = process.platform === 'win32' ? 'where.exe' : 'which';
    const args = process.platform === 'win32' ? [cmd] : ['-a', cmd];
    const { stdout } = await execFileAsync(finder, args, { timeout: 4000 });
    return stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && fsSync.existsSync(s));
  } catch {
    return [cmd];
  }
}

async function probeTools() {
  const probeYtDlp = async () => {
    for (const cand of await locateCandidates('yt-dlp')) {
      try {
        const { stdout } = await execFileAsync(cand, ['--version'], { timeout: 15000, windowsHide: true });
        toolStatus.ytDlpAvailable = true;
        toolStatus.ytDlpVersion = stdout.trim().split(/\r?\n/)[0] || 'unknown';
        toolStatus.ytDlpPath = cand;
        return;
      } catch {
        // try next candidate
      }
    }
    toolStatus.ytDlpAvailable = false;
    toolStatus.ytDlpVersion = null;
  };

  const probeFfmpeg = async () => {
    for (const cand of await locateCandidates('ffmpeg')) {
      try {
        const { stdout, stderr } = await execFileAsync(cand, ['-version'], { timeout: 8000, windowsHide: true });
        const firstLine = (stdout || stderr || '').trim().split(/\r?\n/)[0] || 'available';
        toolStatus.ffmpegAvailable = true;
        toolStatus.ffmpegVersion = firstLine.replace(/^ffmpeg version\s+/i, '').split(/\s+/)[0] || firstLine;
        toolStatus.ffmpegPath = cand;
        toolStatus.ffmpegLocation = path.dirname(cand);
        // Probe available hardware encoders (NVENC / VideoToolbox) safely via arg array
        try {
          const encOut = await execFileAsync(cand, ['-hide_banner', '-encoders'], {
            timeout: 8000,
            windowsHide: true,
          });
          const encText = (encOut.stdout || '') + (encOut.stderr || '');
          toolStatus.gpuEncoders.nvenc = /\bh264_nvenc\b/.test(encText);
          toolStatus.gpuEncoders.videotoolbox = /\bh264_videotoolbox\b/.test(encText);
        } catch {
          toolStatus.gpuEncoders.nvenc = false;
          toolStatus.gpuEncoders.videotoolbox = false;
        }
        return;
      } catch {
        // try next candidate
      }
    }
    toolStatus.ffmpegAvailable = false;
    toolStatus.ffmpegVersion = null;
    toolStatus.ffmpegPath = 'ffmpeg';
    toolStatus.ffmpegLocation = null;
  };

  const probeFfprobe = async () => {
    for (const cand of await locateCandidates('ffprobe')) {
      try {
        const { stdout, stderr } = await execFileAsync(cand, ['-version'], { timeout: 6000, windowsHide: true });
        const firstLine = (stdout || stderr || '').trim().split(/\r?\n/)[0] || 'available';
        toolStatus.ffprobeAvailable = true;
        toolStatus.ffprobeVersion = firstLine.replace(/^ffprobe version\s+/i, '').split(/\s+/)[0] || firstLine;
        return;
      } catch {
        // try next candidate
      }
    }
    toolStatus.ffprobeAvailable = false;
    toolStatus.ffprobeVersion = null;
  };

  const probeSoffice = async () => {
    for (const cand of await locateCandidates('soffice')) {
      try {
        const { stdout } = await execFileAsync(cand, ['--version'], { timeout: 8000, windowsHide: true });
        toolStatus.libreOfficeAvailable = true;
        toolStatus.libreOfficeVersion = stdout.trim().split(/\r?\n/)[0] || 'available';
        return;
      } catch {
        // try next candidate
      }
    }
    toolStatus.libreOfficeAvailable = false;
    toolStatus.libreOfficeVersion = null;
  };

  const probeDeno = async () => {
    for (const cand of await locateCandidates('deno')) {
      try {
        const { stdout } = await execFileAsync(cand, ['--version'], { timeout: 6000, windowsHide: true });
        const m = stdout.match(/deno\s+(\d+)\.(\d+)\.(\d+)/i);
        const maj = m ? Number(m[1]) : 0;
        const min = m ? Number(m[2]) : 0;
        if (maj > 2 || (maj === 2 && min >= 3)) {
          toolStatus.denoAvailable = true;
          toolStatus.denoVersion = m ? `${m[1]}.${m[2]}.${m[3]}` : stdout.trim().split(/\r?\n/)[0];
          toolStatus.denoPath = cand;
          return;
        }
      } catch {
        // try next candidate
      }
    }
    toolStatus.denoAvailable = false;
    toolStatus.denoVersion = null;
    toolStatus.denoPath = null;
  };

  await Promise.all([probeYtDlp(), probeFfmpeg(), probeFfprobe(), probeSoffice(), probeDeno()]);
  const nodeMaj = Number((process.versions.node || '0').split('.')[0]);
  if (toolStatus.denoAvailable) {
    toolStatus.jsRuntime = 'deno';
    toolStatus.jsRuntimeArg = toolStatus.denoPath ? `deno:${toolStatus.denoPath}` : 'deno';
  } else if (nodeMaj >= 20) {
    toolStatus.jsRuntime = 'node';
    toolStatus.jsRuntimeArg = `node:${process.execPath}`;
  } else {
    toolStatus.jsRuntime = null;
    toolStatus.jsRuntimeArg = null;
  }
  toolStatus.checkedAt = Date.now();
  return toolStatus;
}

function classifyYtDlpError(stderr, exitCode) {
  const s = (stderr || '').toLowerCase();
  if (!toolStatus.ytDlpAvailable || s.includes('enoent')) {
    return {
      status: 501,
      code: 'YT_DLP_MISSING',
      message: 'yt-dlp is not installed or not in PATH.',
      hint: 'Install with `winget install yt-dlp.yt-dlp` (Windows) or `brew install yt-dlp` (macOS), then restart PopDrop Helper.',
    };
  }
  if (s.includes('private video') || s.includes('this video is private')) {
    return {
      status: 403,
      code: 'PRIVATE_VIDEO',
      message: 'This video is private and cannot be downloaded without signing in.',
      hint: 'Try a public video URL or enable browser cookies if you have access.',
    };
  }
  if (
    s.includes('sign in to confirm your age') ||
    s.includes('age-restricted') ||
    s.includes('login required') ||
    s.includes('confirm you’re not a bot') ||
    s.includes("confirm you're not a bot")
  ) {
    return {
      status: 403,
      code: 'BOT_OR_LOGIN_REQUIRED',
      message: 'This site requires sign-in, age verification, or a bot check for this video.',
      hint: 'Open the video in your browser once, or enable the optional "Use Browser Cookies" toggle and retry.',
    };
  }
  if (s.includes('geo') || s.includes('not available in your country') || s.includes('unavailable in your region')) {
    return {
      status: 451,
      code: 'GEO_BLOCKED',
      message: 'This video is geo-blocked or unavailable in your region.',
      hint: 'Verify the link plays in your browser from this network.',
    };
  }
  if (
    s.includes('yt-dlp-ejs') ||
    s.includes('challenge solver') ||
    s.includes('remote components') ||
    s.includes('no supported javascript runtime') ||
    s.includes('javascript runtime')
  ) {
    return {
      status: 500,
      code: 'JS_RUNTIME_OR_EJS_MISSING',
      message: 'yt-dlp needs a supported JavaScript runtime and EJS solver script for this site.',
      hint: 'Ensure Node.js 20+ or Deno 2.3+ (`winget install DenoLand.Deno`) is installed and update yt-dlp with `yt-dlp -U`.',
    };
  }
  if (s.includes('ffmpeg') && (s.includes('not installed') || s.includes('not found') || s.includes('requested format is not available'))) {
    return {
      status: 500,
      code: 'FFMPEG_MISSING',
      message: 'Merging separate video/audio streams requires ffmpeg.',
      hint: 'Run `winget install Gyan.FFmpeg` and restart PopDrop Helper.',
    };
  }
  if (s.includes('nsig') || s.includes('signature extraction') || s.includes('unable to extract') || s.includes('http error 403') || s.includes('outdated')) {
    return {
      status: 502,
      code: 'YT_DLP_OUTDATED',
      message: 'yt-dlp looks outdated or the site blocked this request (HTTP 403).',
      hint: 'Run `yt-dlp -U` to update directly, then try again.',
    };
  }
  if (s.includes('unsupported url') || s.includes('is not a valid url')) {
    return {
      status: 400,
      code: 'UNSUPPORTED_URL',
      message: 'That link is not a supported video or direct media URL.',
      hint: 'Paste a direct media file URL (.mp4, .webm, .mp3, .png, .pdf) or a supported video page link.',
    };
  }
  const cleanLine = (stderr || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.toLowerCase().startsWith('error:'))
    .pop();
  return {
    status: 502,
    code: 'YT_DLP_FAILED',
    message: cleanLine
      ? cleanLine.replace(/^ERROR:\s*/i, '')
      : `yt-dlp failed to grab this video (exit code ${exitCode}).`,
    hint: 'Try updating yt-dlp with `yt-dlp -U` or check the URL in your browser.',
  };
}

async function cleanupTempDir(dir) {
  if (!dir) return;
  try {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 });
  } catch {
    // Best-effort cleanup on Windows after process exits
  }
}

function killChildTree(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

function runYtDlp(args, { timeoutMs = 120000, maxStdoutBytes = 512 * 1024, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(toolStatus.ytDlpPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let finished = false;

    const finish = (err, res) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(res);
    };

    const onAbort = () => {
      killChildTree(child);
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        finish(new Error('Request cancelled by client'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      killChildTree(child);
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      if (stdout.length < maxStdoutBytes) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < 64000) stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      finish(Object.assign(err, { stderr }));
    });
    child.on('close', (code) => {
      if (code === 0) finish(null, { stdout, stderr, code });
      else finish(Object.assign(new Error(`yt-dlp exited ${code}`), { code, stderr }));
    });
  });
}

function isPrivateOrLoopbackIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  const v4Mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Mapped) return isPrivateOrLoopbackIp(v4Mapped[1]);

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(ip)) return true;
    if (ip.startsWith('::ffff:')) return true;
    return false;
  }

  return true;
}

async function validatePublicHttpUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.startsWith('-')) {
    return { ok: false, error: 'Please enter a valid http:// or https:// URL.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please enter a valid http:// or https:// URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'URL is missing a valid hostname.' };
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '::1') {
    return { ok: false, error: 'Localhost and private network URLs are blocked for security.' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrLoopbackIp(host)) {
      return { ok: false, error: 'Private or loopback IP addresses are blocked for security.' };
    }
    return { ok: true, url: parsed.toString() };
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, error: `Could not resolve hostname: ${host}` };
    }
    for (const rec of records) {
      if (isPrivateOrLoopbackIp(rec.address)) {
        return {
          ok: false,
          error: 'URL resolves to a private or loopback IP address and was blocked.',
        };
      }
    }
  } catch {
    return { ok: false, error: `Could not resolve hostname: ${host}` };
  }
  return { ok: true, url: parsed.toString() };
}

const server = http.createServer(async (req, res) => {
  // Reject disallowed browser origins explicitly before handling any route
  if (!isOriginAllowed(req)) {
    res.writeHead(403, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      Vary: 'Origin',
    });
    return res.end(JSON.stringify({ error: 'Origin not allowed by PopDrop Local Helper CORS policy.' }));
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req));
    return res.end();
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  // Health & Tool Availability
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(req, res, 200, {
      ok: true,
      bind: '127.0.0.1',
      port: PORT,
      nodeVersion: toolStatus.nodeVersion,
      denoAvailable: toolStatus.denoAvailable,
      denoVersion: toolStatus.denoVersion,
      jsRuntime: toolStatus.jsRuntime,
      ytDlpAvailable: toolStatus.ytDlpAvailable,
      ytDlpVersion: toolStatus.ytDlpVersion,
      ffmpegAvailable: toolStatus.ffmpegAvailable,
      ffmpegVersion: toolStatus.ffmpegVersion,
      ffprobeAvailable: toolStatus.ffprobeAvailable,
      ffprobeVersion: toolStatus.ffprobeVersion,
      gpuEncoders: toolStatus.gpuEncoders,
      libreOfficeAvailable: toolStatus.libreOfficeAvailable,
      libreOfficeVersion: toolStatus.libreOfficeVersion,
    });
  }

  // POST /api/beam?name=...&type=...
  if (req.method === 'POST' && url.pathname === '/api/beam') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    const token = crypto.randomBytes(6).toString('hex');
    const name = url.searchParams.get('name') || 'popdrop-export.bin';
    const type = url.searchParams.get('type') || 'application/octet-stream';

    beamedFiles.set(token, { buffer, name, type, createdAt: Date.now() });
    setTimeout(() => beamedFiles.delete(token), 30 * 60 * 1000);

    const lanIp = getLanIp();
    return sendJson(req, res, 200, {
      token,
      lanAddress: `${lanIp}:${PORT}`,
      beamUrl: `http://${lanIp}:${PORT}/beam/${token}`,
    });
  }

  // GET /beam/:token -> serve file to phone
  if (req.method === 'GET' && url.pathname.startsWith('/beam/')) {
    const token = url.pathname.replace('/beam/', '');
    const item = beamedFiles.get(token);
    if (!item) {
      res.writeHead(404, { ...getCorsHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Beam link expired or not found.');
    }
    res.writeHead(200, {
      ...getCorsHeaders(req),
      'Content-Type': item.type,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(item.name)}"`,
      'Content-Length': String(item.buffer.length),
    });
    return res.end(item.buffer);
  }

  // POST /api/inspect { url, playlist? } -> yt-dlp JSON metadata preview (no download)
  if (req.method === 'POST' && url.pathname === '/api/inspect') {
    const abortCtrl = new AbortController();
    req.on('aborted', () => abortCtrl.abort());
    res.on('close', () => {
      if (!res.writableEnded) abortCtrl.abort();
    });
    try {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 64 * 1024) return sendJson(req, res, 413, { error: 'Request body too large.' });
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return sendJson(req, res, 400, { error: 'Invalid JSON request body.' });
      }
      const checked = await validatePublicHttpUrl(body?.url);
      if (!checked.ok) {
        return sendJson(req, res, 400, { error: checked.error, code: 'SSRF_OR_BAD_URL' });
      }
      if (!toolStatus.ytDlpAvailable) {
        return sendJson(req, res, 501, {
          error: 'yt-dlp is not installed or not in PATH.',
          code: 'YT_DLP_MISSING',
          hint: 'Install with `winget install yt-dlp.yt-dlp` (Windows) or `brew install yt-dlp` (macOS).',
        });
      }
      const args = ['--dump-single-json', '--skip-download', '--no-warnings'];
      if (!body?.playlist) args.push('--no-playlist');
      if (toolStatus.jsRuntimeArg) args.push('--js-runtimes', toolStatus.jsRuntimeArg);
      args.push('--', checked.url);

      const { stdout } = await runYtDlp(args, {
        timeoutMs: 25000,
        maxStdoutBytes: 4 * 1024 * 1024,
        signal: abortCtrl.signal,
      });
      if (abortCtrl.signal.aborted) return;
      let info;
      try {
        info = JSON.parse(stdout);
      } catch {
        return sendJson(req, res, 502, { error: 'Could not parse metadata returned by yt-dlp.' });
      }
      const heights = new Set();
      for (const f of Array.isArray(info?.formats) ? info.formats : []) {
        if (f?.vcodec && f.vcodec !== 'none' && Number.isFinite(f.height) && f.height > 0) {
          heights.add(f.height);
        }
      }
      const subLangs = Object.keys(info?.subtitles || {}).slice(0, 12);
      return sendJson(req, res, 200, {
        ok: true,
        url: checked.url,
        title: String(info?.title || 'Untitled Media').slice(0, 180),
        thumbnail: typeof info?.thumbnail === 'string' && /^https?:\/\//i.test(info.thumbnail) ? info.thumbnail : null,
        duration: Number.isFinite(info?.duration) ? info.duration : null,
        uploader: String(info?.channel || info?.uploader || '').slice(0, 120) || null,
        extractor: String(info?.extractor_key || info?.extractor || '').slice(0, 60) || null,
        availableHeights: Array.from(heights).sort((a, b) => b - a).slice(0, 8),
        subtitlesAvailable: subLangs.length > 0,
        subtitleLangs: subLangs,
      });
    } catch (err) {
      if (abortCtrl.signal.aborted) return;
      const mapped = classifyYtDlpError(err?.stderr || err?.message, err?.code);
      return sendJson(req, res, mapped.status, {
        error: mapped.message,
        code: mapped.code,
        hint: mapped.hint,
      });
    }
  }

  // POST /api/grab { url, audioOnly?, quality?, subtitles? } -> direct fetch or yt-dlp
  if (req.method === 'POST' && url.pathname === '/api/grab') {
    const abortCtrl = new AbortController();
    req.on('aborted', () => abortCtrl.abort());
    res.on('close', () => {
      if (!res.writableEnded) abortCtrl.abort();
    });

    try {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 64 * 1024) return sendJson(req, res, 413, { error: 'Request body too large.' });
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return sendJson(req, res, 400, { error: 'Invalid JSON request body.' });
      }

      const checked = await validatePublicHttpUrl(body?.url);
      if (!checked.ok) {
        return sendJson(req, res, 400, { error: checked.error, code: 'SSRF_OR_BAD_URL' });
      }
      const targetUrl = checked.url;

      const isVideoSite =
        /youtube\.com|youtu\.be|instagram\.com|tiktok\.com|vimeo\.com|x\.com|twitter\.com|facebook\.com|fb\.watch|reddit\.com|twitch\.tv|dailymotion\.com|soundcloud\.com|bilibili\.com/i.test(
          targetUrl
        );
      const quality = typeof body?.quality === 'string' ? body.quality.toLowerCase() : '';
      const audioOnly = Boolean(body?.audioOnly) || quality === 'mp3' || quality === 'm4a';
      const audioFmt = quality === 'm4a' ? 'm4a' : 'mp3';
      const wantSubtitles = Boolean(body?.subtitles);
      const cookiesBrowser =
        typeof body?.cookiesFromBrowser === 'string' &&
        /^(chrome|edge|firefox|brave|safari)$/i.test(body.cookiesFromBrowser.trim())
          ? body.cookiesFromBrowser.trim().toLowerCase()
          : null;

      if (isVideoSite) {
        if (!toolStatus.ytDlpAvailable) {
          return sendJson(req, res, 501, {
            error: 'yt-dlp is not installed or not in PATH.',
            code: 'YT_DLP_MISSING',
            hint: 'Install with `winget install yt-dlp.yt-dlp` (Windows) or `brew install yt-dlp` (macOS), then restart PopDrop Helper.',
          });
        }

        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'popdrop-grab-'));
        let cleanupDeferred = false;
        const outTemplate = path.join(tmpDir, '%(title).60s.%(ext)s');
        const buildArgs = (useRemoteEjs = false) => {
          const args = [
            '--no-playlist',
            '--no-part',
            '--restrict-filenames',
            '--newline',
            '--print',
            'after_move:filepath',
            '-o',
            outTemplate,
          ];
          if (toolStatus.jsRuntimeArg) {
            args.push('--js-runtimes', toolStatus.jsRuntimeArg);
          }
          if (useRemoteEjs) {
            args.push('--remote-components', 'ejs:github');
          }
          if (cookiesBrowser) {
            args.push('--cookies-from-browser', cookiesBrowser);
          }
          if (toolStatus.ffmpegAvailable && toolStatus.ffmpegLocation) {
            args.push('--ffmpeg-location', toolStatus.ffmpegLocation);
          }
          if (wantSubtitles && !audioOnly) {
            args.push('--write-subs', '--sub-langs', 'en.*', '--embed-subs');
          }
          if (audioOnly) {
            args.push('-x', '--audio-format', audioFmt, '--audio-quality', '0');
          } else {
            const maxH = quality === '720' ? 720 : quality === '1080' ? 1080 : 0;
            const formatSelector = toolStatus.ffmpegAvailable
              ? maxH > 0
                ? `bv*[height<=${maxH}][ext=mp4]+ba[ext=m4a]/bv*[height<=${maxH}]+ba/b[height<=${maxH}]/b`
                : 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b'
              : 'b[ext=mp4]/b';
            args.push('-f', formatSelector);
            if (toolStatus.ffmpegAvailable) {
              args.push('--merge-output-format', 'mp4');
            }
          }
          args.push('--', targetUrl);
          return args;
        };

        try {
          let runRes;
          try {
            runRes = await runYtDlp(buildArgs(false), { timeoutMs: 120000, signal: abortCtrl.signal });
          } catch (firstErr) {
            if (abortCtrl.signal.aborted) return;
            const errLow = String(firstErr?.stderr || firstErr?.message || '').toLowerCase();
            const needsEjs =
              errLow.includes('yt-dlp-ejs') ||
              errLow.includes('remote components') ||
              errLow.includes('challenge solver') ||
              errLow.includes('signature extraction');
            if (!needsEjs) throw firstErr;
            runRes = await runYtDlp(buildArgs(true), { timeoutMs: 120000, signal: abortCtrl.signal });
          }

          // Locate actual written output via --print after_move:filepath (strictly inside tmpDir), falling back to scanning tmpDir
          let filePath = null;
          const resolvedTmp = path.resolve(tmpDir) + path.sep;
          const printedLines = (runRes?.stdout || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          for (let i = printedLines.length - 1; i >= 0; i--) {
            const candidate = path.resolve(printedLines[i]);
            if (
              candidate.startsWith(resolvedTmp) &&
              fsSync.existsSync(candidate) &&
              fsSync.statSync(candidate).isFile()
            ) {
              filePath = candidate;
              break;
            }
          }
          if (!filePath) {
            const files = (await fs.readdir(tmpDir)).filter(
              (f) => !f.endsWith('.part') && !f.endsWith('.ytdl') && !f.endsWith('.temp')
            );
            if (files.length > 0) filePath = path.join(tmpDir, files[0]);
          }
          if (!filePath) {
            return sendJson(req, res, 502, {
              error: 'yt-dlp completed but did not save a media file for that URL.',
              code: 'NO_OUTPUT_FILE',
              hint: 'Check that the link points to a playable video or try updating with `yt-dlp -U`.',
            });
          }

          const stat = await fs.stat(filePath);
          if (!stat.size) {
            return sendJson(req, res, 502, {
              error: 'Downloaded media file was empty (0 bytes).',
              code: 'EMPTY_OUTPUT',
              hint: 'Retry or update yt-dlp with `yt-dlp -U`.',
            });
          }

          const baseName = path.basename(filePath);
          const ext = path.extname(baseName).toLowerCase();
          const mimeMap = {
            '.mp4': 'video/mp4',
            '.webm': 'video/webm',
            '.mkv': 'video/x-matroska',
            '.mov': 'video/quicktime',
            '.m4a': 'audio/mp4',
            '.mp3': 'audio/mpeg',
          };
          const ct = mimeMap[ext] || (audioOnly ? 'audio/mpeg' : 'video/mp4');
          const safeName = encodeURIComponent(baseName);
          cleanupDeferred = true;
          res.writeHead(200, {
            ...getCorsHeaders(req),
            'Content-Type': ct,
            'Content-Length': String(stat.size),
            'Content-Disposition': `attachment; filename="${safeName}"`,
            'X-PopDrop-Filename': safeName,
          });
          const stream = fsSync.createReadStream(filePath);
          const cleanupTmp = () => {
            cleanupTempDir(tmpDir);
          };
          stream.on('close', cleanupTmp);
          stream.on('error', () => {
            cleanupTmp();
            if (!res.writableEnded) res.end();
          });
          res.on('close', () => {
            if (!res.writableEnded) {
              stream.destroy();
              cleanupTmp();
            }
          });
          stream.pipe(res);
          return;
        } catch (ytErr) {
          if (abortCtrl.signal.aborted) return;
          const mapped = classifyYtDlpError(ytErr?.stderr || ytErr?.message, ytErr?.code);
          return sendJson(req, res, mapped.status, {
            error: mapped.message,
            code: mapped.code,
            hint: mapped.hint,
            ytDlpAvailable: toolStatus.ytDlpAvailable,
            ffmpegAvailable: toolStatus.ffmpegAvailable,
            jsRuntime: toolStatus.jsRuntime,
          });
        } finally {
          if (!cleanupDeferred) {
            await cleanupTempDir(tmpDir);
          }
        }
      }

      // Direct media / image / PDF fetch proxy
      const upstream = await fetch(targetUrl, {
        signal: abortCtrl.signal,
        headers: { 'User-Agent': 'PopDrop-LocalHelper/1.0' },
      });
      if (!upstream.ok) {
        return sendJson(req, res, upstream.status, {
          error: `Upstream server returned HTTP ${upstream.status} ${upstream.statusText}.`,
        });
      }
      const arr = Buffer.from(await upstream.arrayBuffer());
      const ct = upstream.headers.get('content-type') || 'application/octet-stream';
      const urlName =
        path.basename(new URL(targetUrl).pathname).replace(/[^a-zA-Z0-9._-]/g, '_') ||
        'downloaded-media';
      const safeName = encodeURIComponent(urlName);
      res.writeHead(200, {
        ...getCorsHeaders(req),
        'Content-Type': ct,
        'Content-Length': String(arr.length),
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'X-PopDrop-Filename': safeName,
      });
      return res.end(arr);
    } catch (err) {
      if (abortCtrl.signal.aborted) return;
      return sendJson(req, res, 502, {
        error: `Could not reach that URL: ${err?.message || String(err)}`,
      });
    }
  }

  // POST /api/convert-office?name=doc.docx&target=pdf -> optional LibreOffice (soffice) boost
  if (req.method === 'POST' && url.pathname === '/api/convert-office') {
    const allowedOfficeTargets = new Set(['pdf', 'docx', 'odt', 'txt', 'html']);
    const allowedOfficeInExts = new Set(['.pdf', '.doc', '.docx', '.odt', '.rtf', '.xls', '.xlsx', '.ods', '.ppt', '.pptx', '.txt', '.html']);
    const rawName = path.basename(url.searchParams.get('name') || 'document.docx').replace(/[^a-zA-Z0-9._-]/g, '_');
    const rawInExt = path.extname(rawName).toLowerCase();
    const target = (url.searchParams.get('target') || 'pdf').toLowerCase();
    if (!allowedOfficeTargets.has(target)) {
      return sendJson(req, res, 400, { error: `Unsupported office target format: ${target}` });
    }
    if (!allowedOfficeInExts.has(rawInExt)) {
      return sendJson(req, res, 400, { error: `Unsupported office input extension: ${rawInExt || '(none)'}` });
    }
    if (!toolStatus.libreOfficeAvailable) {
      return sendJson(req, res, 200, { available: false });
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'popdrop-office-'));
    const inPath = path.join(tmpDir, rawName);
    try {
      await fs.writeFile(inPath, buf);
      const isPdfToDocx =
        rawName.toLowerCase().endsWith('.pdf') && target === 'docx';
      const args = isPdfToDocx
        ? ['--headless', '--infilter=writer_pdf_import', '--convert-to', 'docx', '--outdir', tmpDir, inPath]
        : ['--headless', '--convert-to', target, '--outdir', tmpDir, inPath];
      await execFileAsync('soffice', args, { timeout: 45000 });
      const files = await fs.readdir(tmpDir);
      const outFile = files.find(
        (f) => f.toLowerCase().endsWith(`.${target}`) && f !== rawName
      );
      if (!outFile) {
        return sendJson(req, res, 200, { available: false });
      }
      const outBuf = await fs.readFile(path.join(tmpDir, outFile));
      res.writeHead(200, {
        ...getCorsHeaders(req),
        'Content-Type': target === 'pdf' ? 'application/pdf' : 'application/octet-stream',
        'Content-Length': String(outBuf.length),
      });
      return res.end(outBuf);
    } catch {
      return sendJson(req, res, 200, { available: false });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // POST /api/transcode?name=in.mp4&format=mp4&gpu=auto&start=0&end=&bitrate=&sr=&ch=&width=&fps=&crf=
  if (req.method === 'POST' && url.pathname === '/api/transcode') {
    if (!toolStatus.ffmpegAvailable) {
      return sendJson(req, res, 501, {
        error: 'ffmpeg is not installed or not in PATH.',
        hint: 'Install with `winget install Gyan.FFmpeg` (Windows) or `brew install ffmpeg` (macOS).',
      });
    }
    const allowedFormats = new Set([
      'mp4', 'mov', 'webm', 'mkv',
      'mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus',
      'gif',
      'png', 'jpg', 'webp',
    ]);
    const allowedInExts = new Set([
      '.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v',
      '.mp3', '.wav', '.aac', '.flac', '.ogg', '.m4a', '.opus',
      '.gif', '.heic', '.heif', '.png', '.jpg', '.jpeg', '.webp',
    ]);
    const targetFmt = (url.searchParams.get('format') || 'mp4').toLowerCase();
    if (!allowedFormats.has(targetFmt)) {
      return sendJson(req, res, 400, { error: `Unsupported output format: ${targetFmt}` });
    }
    const rawNameParam = url.searchParams.get('name') || 'input.mp4';
    const rawExtParam = path.extname(rawNameParam).toLowerCase();
    const rawName = path.basename(rawNameParam).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (url.searchParams.has('inExt')) {
      const explicitIn = url.searchParams.get('inExt') || '';
      const normExplicit = explicitIn.startsWith('.') ? explicitIn.toLowerCase() : `.${explicitIn.toLowerCase()}`;
      if (!allowedInExts.has(normExplicit)) {
        return sendJson(req, res, 400, { error: `Unsupported input extension: ${explicitIn}` });
      }
    }
    const inExt = url.searchParams.has('inExt')
      ? (url.searchParams.get('inExt').startsWith('.') ? url.searchParams.get('inExt').toLowerCase() : `.${url.searchParams.get('inExt').toLowerCase()}`)
      : rawExtParam || '.mp4';
    if (!allowedInExts.has(inExt)) {
      return sendJson(req, res, 400, { error: `Unsupported input extension: ${inExt}` });
    }
    const baseName = rawName.slice(0, rawName.length - path.extname(rawName).length) || 'output';
    const useGpu = url.searchParams.get('gpu') !== 'cpu';
    const startSec = Number(url.searchParams.get('start') || 0);
    const endSec = url.searchParams.get('end') ? Number(url.searchParams.get('end')) : undefined;
    const bitrate = (url.searchParams.get('bitrate') || '').replace(/[^0-9kKmM]/g, '');
    const sampleRate = Number(url.searchParams.get('sr') || 0);
    const channels = Number(url.searchParams.get('ch') || 0);
    const maxWidth = Number(url.searchParams.get('width') || 0);
    const fps = Number(url.searchParams.get('fps') || 0);
    const gifLoop = url.searchParams.has('loop') ? (url.searchParams.get('loop') === '1' ? '1' : '0') : '0';
    const gifPalette = url.searchParams.get('palette') !== '0';
    const voiceClean = url.searchParams.get('loudnorm') === '1';
    const mute = url.searchParams.get('mute') === '1';
    const losslessTrim = url.searchParams.get('copy') === '1';

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'popdrop-tx-'));
    const inPath = path.join(tmpDir, `in${inExt}`);
    const outPath = path.join(tmpDir, `out.${targetFmt}`);
    const abortCtrl = new AbortController();
    req.on('aborted', () => abortCtrl.abort());
    res.on('close', () => {
      if (!res.writableEnded) abortCtrl.abort();
    });

    const runFfmpeg = (args) =>
      new Promise((resolve, reject) => {
        const child = spawn(toolStatus.ffmpegPath, args, {
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        });
        let stderr = '';
        let aborted = false;
        const onAbort = () => {
          aborted = true;
          killChildTree(child);
        };
        if (abortCtrl.signal.aborted) {
          onAbort();
          reject(Object.assign(new Error('Transcode cancelled'), { aborted: true }));
          return;
        }
        abortCtrl.signal.addEventListener('abort', onAbort, { once: true });
        child.stderr.on('data', (d) => {
          if (stderr.length < 32000) stderr += d.toString('utf8');
        });
        child.on('error', (err) => {
          abortCtrl.signal.removeEventListener('abort', onAbort);
          reject(aborted ? Object.assign(new Error('Transcode cancelled'), { aborted: true }) : err);
        });
        child.on('close', (code) => {
          abortCtrl.signal.removeEventListener('abort', onAbort);
          if (aborted) reject(Object.assign(new Error('Transcode cancelled'), { aborted: true }));
          else if (code === 0) resolve();
          else reject(Object.assign(new Error(`ffmpeg exited ${code}`), { stderr }));
        });
      });

    try {
      const writeStream = fsSync.createWriteStream(inPath);
      await new Promise((resolve, reject) => {
        const onAbortReq = () => {
          writeStream.destroy();
          reject(Object.assign(new Error('Transcode cancelled'), { aborted: true }));
        };
        if (abortCtrl.signal.aborted) {
          onAbortReq();
          return;
        }
        abortCtrl.signal.addEventListener('abort', onAbortReq, { once: true });
        req.pipe(writeStream);
        writeStream.on('finish', () => {
          abortCtrl.signal.removeEventListener('abort', onAbortReq);
          resolve();
        });
        writeStream.on('close', () => {
          if (abortCtrl.signal.aborted) {
            reject(Object.assign(new Error('Transcode cancelled'), { aborted: true }));
          }
        });
        writeStream.on('error', (err) => {
          abortCtrl.signal.removeEventListener('abort', onAbortReq);
          reject(err);
        });
        req.on('error', (err) => {
          abortCtrl.signal.removeEventListener('abort', onAbortReq);
          reject(err);
        });
      });

      const isAudioOut = ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus'].includes(targetFmt);
      const isImageOut = ['png', 'jpg', 'webp'].includes(targetFmt);
      const buildArgs = (encoder) => {
        const args = ['-hide_banner', '-loglevel', 'error'];
        if (Number.isFinite(startSec) && startSec > 0) args.push('-ss', startSec.toFixed(3));
        args.push('-i', inPath);
        if (endSec && Number.isFinite(endSec) && endSec > startSec) {
          args.push('-t', (endSec - startSec).toFixed(3));
        }
        if (isImageOut) {
          args.push('-frames:v', '1');
          if (maxWidth >= 64 && maxWidth <= 4096) args.push('-vf', `scale='min(${maxWidth},iw)':-1`);
          if (targetFmt === 'jpg') args.push('-q:v', '2');
          else if (targetFmt === 'webp') args.push('-q:v', '84');
        } else if (losslessTrim && !isAudioOut && targetFmt !== 'gif') {
          args.push('-c', 'copy');
          if (mute) args.push('-an');
        } else if (targetFmt === 'gif') {
          const w = maxWidth >= 120 && maxWidth <= 1920 ? maxWidth : 480;
          const f = fps >= 5 && fps <= 30 ? fps : 12;
          const vf = gifPalette
            ? `fps=${f},scale=${w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`
            : `fps=${f},scale=${w}:-1:flags=lanczos`;
          args.push('-vf', vf, '-loop', gifLoop);
        } else if (isAudioOut) {
          args.push('-vn');
          if (voiceClean) args.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11');
          if (targetFmt === 'opus') args.push('-c:a', 'libopus');
          if (bitrate) args.push('-b:a', bitrate);
          if (sampleRate >= 8000 && sampleRate <= 96000) args.push('-ar', String(sampleRate));
          if (channels === 1 || channels === 2) args.push('-ac', String(channels));
        } else {
          if (encoder === 'h264_nvenc') args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '23');
          else if (encoder === 'h264_videotoolbox') args.push('-c:v', 'h264_videotoolbox', '-q:v', '62');
          else if (targetFmt === 'webm') args.push('-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0');
          else args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '23');
          if (maxWidth >= 240 && maxWidth <= 3840) args.push('-vf', `scale='min(${maxWidth},iw)':-2`);
          if (mute) args.push('-an');
          else {
            if (voiceClean) args.push('-af', 'loudnorm=I=-16:TP=-1.5:LRA=11');
            if (bitrate) args.push('-b:a', bitrate);
          }
        }
        args.push('-y', outPath);
        return args;
      };

      const gpuEnc =
        losslessTrim && !isAudioOut && targetFmt !== 'gif' && !isImageOut
          ? 'copy'
          : useGpu && !isAudioOut && (targetFmt === 'mp4' || targetFmt === 'mov' || targetFmt === 'mkv')
            ? toolStatus.gpuEncoders.nvenc
              ? 'h264_nvenc'
              : toolStatus.gpuEncoders.videotoolbox
                ? 'h264_videotoolbox'
                : 'cpu'
            : 'cpu';
      let usedEncoder = gpuEnc;
      try {
        await runFfmpeg(buildArgs(gpuEnc));
      } catch (err) {
        if (err?.aborted) {
          await cleanupTempDir(tmpDir);
          return;
        }
        if (gpuEnc !== 'cpu' && gpuEnc !== 'copy') {
          // Safe automatic CPU fallback if driver/GPU rejects NVENC or VideoToolbox
          usedEncoder = 'cpu';
          await runFfmpeg(buildArgs('cpu'));
        } else {
          throw err;
        }
      }

      const stat = await fs.stat(outPath);
      const mimeMap = {
        mp4: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm',
        mkv: 'video/x-matroska',
        mp3: 'audio/mpeg',
        wav: 'audio/wav',
        aac: 'audio/aac',
        flac: 'audio/flac',
        ogg: 'audio/ogg',
        m4a: 'audio/mp4',
        opus: 'audio/ogg; codecs=opus',
        gif: 'image/gif',
        png: 'image/png',
        jpg: 'image/jpeg',
        webp: 'image/webp',
      };
      const outName = encodeURIComponent(`${baseName}.${targetFmt}`);
      res.writeHead(200, {
        ...getCorsHeaders(req),
        'Content-Type': mimeMap[targetFmt] || 'application/octet-stream',
        'Content-Length': String(stat.size),
        'Content-Disposition': `attachment; filename="${outName}"`,
        'X-PopDrop-Filename': outName,
        'X-PopDrop-Encoder': usedEncoder,
      });
      const stream = fsSync.createReadStream(outPath);
      const clean = () => {
        cleanupTempDir(tmpDir);
      };
      stream.on('close', clean);
      stream.on('error', () => {
        clean();
        if (!res.writableEnded) res.end();
      });
      res.on('close', () => {
        if (!res.writableEnded) {
          stream.destroy();
          clean();
        }
      });
      stream.pipe(res);
      return;
    } catch (err) {
      await cleanupTempDir(tmpDir);
      if (err?.aborted) return;
      return sendJson(req, res, 500, {
        error: `ffmpeg transcode failed: ${err?.stderr?.slice(-240) || err?.message || String(err)}`,
      });
    }
  }

  sendJson(req, res, 404, { error: 'Not found' });
});

// Bind strictly to loopback 127.0.0.1 for local security (never expose 0.0.0.0)
server.listen(PORT, '127.0.0.1', () => {
  console.log(`PopDrop local helper listening on http://127.0.0.1:${PORT} (loopback only)`);
  probeTools().then((status) => {
    console.log(
      `Tools: node=${status.nodeVersion} | jsRuntime=${status.jsRuntime || 'none'} | yt-dlp=${status.ytDlpAvailable ? status.ytDlpVersion : 'missing'} | ffmpeg=${status.ffmpegAvailable ? status.ffmpegVersion : 'missing'} | ffprobe=${status.ffprobeAvailable ? status.ffprobeVersion : 'missing'} | gpu(nvenc=${status.gpuEncoders.nvenc}, vt=${status.gpuEncoders.videotoolbox})`
    );
  });
});
