import http from 'node:http';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.POPDROP_PORT || 8787);

// In-memory store for "Beam to Phone" temporary transfers (expires after 30 min)
const beamedFiles = new Map();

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
  ffmpegLocation: null,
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

function getCorsHeaders(req, extra = {}) {
  const origin = req?.headers?.origin;
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'Content-Disposition, Content-Length, X-PopDrop-Filename',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...(origin ? { Vary: 'Origin' } : {}),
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
        toolStatus.ffmpegLocation = path.dirname(cand);
        return;
      } catch {
        // try next candidate
      }
    }
    toolStatus.ffmpegAvailable = false;
    toolStatus.ffmpegVersion = null;
    toolStatus.ffmpegLocation = null;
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

  await Promise.all([probeYtDlp(), probeFfmpeg(), probeSoffice(), probeDeno()]);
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

function runYtDlp(args, { timeoutMs = 120000, signal } = {}) {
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
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      finish(new Error('Request cancelled by client'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      finish(new Error('Download timed out after 120 seconds.'));
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      if (stdout.length < 64000) stdout += d.toString('utf8');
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

function validateHttpUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!parsed.hostname) return null;
  return parsed.toString();
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, getCorsHeaders(req));
    return res.end();
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  // Health & Tool Availability
  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(req, res, 200, {
      ok: true,
      lanIp: getLanIp(),
      port: PORT,
      nodeVersion: toolStatus.nodeVersion,
      denoAvailable: toolStatus.denoAvailable,
      denoVersion: toolStatus.denoVersion,
      jsRuntime: toolStatus.jsRuntime,
      ytDlpAvailable: toolStatus.ytDlpAvailable,
      ytDlpVersion: toolStatus.ytDlpVersion,
      ffmpegAvailable: toolStatus.ffmpegAvailable,
      ffmpegVersion: toolStatus.ffmpegVersion,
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

  // POST /api/grab { url } -> direct fetch or yt-dlp
  if (req.method === 'POST' && url.pathname === '/api/grab') {
    const abortCtrl = new AbortController();
    req.on('aborted', () => abortCtrl.abort());
    res.on('close', () => {
      if (!res.writableEnded) abortCtrl.abort();
    });

    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return sendJson(req, res, 400, { error: 'Invalid JSON request body.' });
      }

      const targetUrl = validateHttpUrl(body?.url);
      if (!targetUrl) {
        return sendJson(req, res, 400, {
          error: 'Please enter a valid http:// or https:// URL.',
        });
      }

      const isVideoSite =
        /youtube\.com|youtu\.be|instagram\.com|tiktok\.com|vimeo\.com|x\.com|twitter\.com|facebook\.com|fb\.watch|reddit\.com|twitch\.tv|dailymotion\.com|soundcloud\.com|bilibili\.com/i.test(
          targetUrl
        );
      const audioOnly = Boolean(body?.audioOnly);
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
          if (audioOnly) {
            args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
          } else {
            const formatSelector = toolStatus.ffmpegAvailable
              ? 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b'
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

          // Locate actual written output via --print after_move:filepath, falling back to scanning tmpDir
          let filePath = null;
          const printedLines = (runRes?.stdout || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          for (let i = printedLines.length - 1; i >= 0; i--) {
            if (fsSync.existsSync(printedLines[i]) && fsSync.statSync(printedLines[i]).isFile()) {
              filePath = printedLines[i];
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
          const cleanupTmp = () => fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
          stream.on('close', cleanupTmp);
          stream.on('error', () => {
            cleanupTmp();
            if (!res.writableEnded) res.end();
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
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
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
      const urlName = path.basename(new URL(targetUrl).pathname) || 'downloaded-media';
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
    if (!toolStatus.libreOfficeAvailable) {
      return sendJson(req, res, 200, { available: false });
    }
    const name = url.searchParams.get('name') || 'document.docx';
    const target = url.searchParams.get('target') || 'pdf';
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'popdrop-office-'));
    const inPath = path.join(tmpDir, path.basename(name));
    try {
      await fs.writeFile(inPath, buf);
      const isPdfToDocx =
        name.toLowerCase().endsWith('.pdf') && target.toLowerCase() === 'docx';
      const args = isPdfToDocx
        ? ['--headless', '--infilter=writer_pdf_import', '--convert-to', 'docx', '--outdir', tmpDir, inPath]
        : ['--headless', '--convert-to', target, '--outdir', tmpDir, inPath];
      await execFileAsync('soffice', args, { timeout: 45000 });
      const files = await fs.readdir(tmpDir);
      const outFile = files.find(
        (f) => f.toLowerCase().endsWith(`.${target.toLowerCase()}`) && f !== path.basename(name)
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

  sendJson(req, res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `PopDrop local helper listening on http://localhost:${PORT} (LAN: ${getLanIp()}:${PORT})`
  );
  probeTools().then((status) => {
    console.log(
      `Tools: node=${status.nodeVersion} | jsRuntime=${status.jsRuntime || 'none'} | deno=${status.denoAvailable ? status.denoVersion : 'missing'} | yt-dlp=${status.ytDlpAvailable ? status.ytDlpVersion : 'missing'} | ffmpeg=${status.ffmpegAvailable ? status.ffmpegVersion : 'missing'} | soffice=${status.libreOfficeAvailable ? status.libreOfficeVersion : 'missing'}`
    );
  });
});
