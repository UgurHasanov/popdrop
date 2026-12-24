import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PopFile, ProcessedResult } from '../types/popdrop';
import {
  docxToHtml,
  docxToMarkdown,
  docxToPdf,
  ebookOrRtfConvert,
  pptxToMarkdown,
  pptxToPdf,
  spreadsheetConvert,
} from '../engines/officeEngine';
import { convertFont, inspectFontFile, type FontFormat } from '../engines/fontEngine';
import { convert3dModel, parse3dModel, type Model3dFormat } from '../engines/model3dEngine';
import {
  exportEmail,
  exportSqliteTable,
  inspectSqlite,
  parseEmailEml,
  type ParsedEmail,
  type SqliteTableInfo,
} from '../engines/dbEmailEngine';
import { formatBytes } from '../engines/fileClassifier';

interface CardCommonProps {
  file: PopFile;
  initialTool?: string;
  isBusy: boolean;
  onResultReady: (res: ProcessedResult) => void;
  onProcessingChange: (busy: boolean, msg?: string) => void;
  onError: (msg: string) => void;
  onOpenDocEditor?: () => void;
}

export const OfficeEditorCard: React.FC<CardCommonProps> = ({
  file,
  initialTool,
  isBusy,
  onResultReady,
  onProcessingChange,
  onError,
  onOpenDocEditor,
}) => {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const isSheet = ['xlsx', 'xls', 'ods'].includes(ext);
  const isDocx = ext === 'docx' || ext === 'doc';
  const isPptx = ext === 'pptx' || ext === 'ppt';
  const [sheets, setSheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const base = file.name.replace(/\.[^/.]+$/, '');

  useEffect(() => {
    if (!isSheet) return;
    spreadsheetConvert(file.blob, 'csv')
      .then((res) => {
        setSheets(res.sheetNames);
        setSelectedSheet(res.activeSheet);
      })
      .catch(() => {});
  }, [file, isSheet]);

  const runAction = async (target: 'pdf' | 'docx' | 'csv' | 'json' | 'md' | 'html') => {
    onError('');
    onProcessingChange(true, `Converting ${ext.toUpperCase()} → ${target.toUpperCase()}...`);
    try {
      let outBlob: Blob;
      let summary = '';
      let extractedText: string | undefined;

      if (isSheet) {
        const res = await spreadsheetConvert(
          file.blob,
          target === 'md' ? 'csv' : (target as 'csv' | 'json' | 'pdf' | 'html'),
          selectedSheet || undefined,
          (_p, l) => onProcessingChange(true, l)
        );
        outBlob = res.blob;
        extractedText = res.textPreview;
        summary = `Sheet "${res.activeSheet}" → ${target.toUpperCase()}`;
      } else if (isDocx) {
        if (target === 'html') {
          const html = await docxToHtml(file.blob);
          outBlob = new Blob([html], { type: 'text/html' });
          summary = 'Word → HTML';
        } else if (target === 'md') {
          const md = await docxToMarkdown(file.blob);
          outBlob = new Blob([md], { type: 'text/markdown' });
          extractedText = md;
          summary = 'Word → Markdown';
        } else {
          outBlob = await docxToPdf(file.blob, file.name, (_p, l) => onProcessingChange(true, l));
          summary = 'Word → PDF';
        }
      } else if (isPptx) {
        if (target === 'md') {
          const md = await pptxToMarkdown(file.blob);
          outBlob = new Blob([md], { type: 'text/markdown' });
          extractedText = md;
          summary = 'PowerPoint → Markdown';
        } else {
          outBlob = await pptxToPdf(file.blob, file.name, (_p, l) => onProcessingChange(true, l));
          summary = 'PowerPoint → PDF';
        }
      } else {
        outBlob = await ebookOrRtfConvert(
          file.blob,
          file.name,
          target === 'docx' ? 'docx' : target === 'md' ? 'md' : 'pdf',
          (_p, l) => onProcessingChange(true, l)
        );
        summary = `${ext.toUpperCase()} → ${target.toUpperCase()}`;
      }

      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${target}`,
        outputFormat: target.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: target === 'pdf' ? 'pdf' : 'office',
        summary,
        extractedText,
        createdAt: Date.now(),
      });
    } catch (err) {
      onError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const triggered = useRef('');
  useEffect(() => {
    if (!initialTool || triggered.current === `${file.id}:${initialTool}`) return;
    triggered.current = `${file.id}:${initialTool}`;
    if (initialTool === 'office-to-pdf') runAction('pdf');
    else if (initialTool === 'office-to-docx') runAction('docx');
    else if (initialTool === 'office-to-csv') runAction('csv');
    else if (initialTool === 'office-to-json') runAction('json');
    else if (initialTool === 'office-to-md') runAction('md');
  });

  return (
    <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
      {isSheet && sheets.length > 0 && (
        <label className="flex items-center gap-2 font-label text-label-md text-on-surface">
          Workbook Sheet:
          <select
            value={selectedSheet}
            onChange={(e) => setSelectedSheet(e.target.value)}
            className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-mono-sm"
          >
            {sheets.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={isBusy} onClick={() => runAction('pdf')} className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md disabled:opacity-50">
          To PDF
        </button>
        {!isDocx && !isSheet && (
          <button type="button" disabled={isBusy} onClick={() => runAction('docx')} className="px-4 py-2 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md disabled:opacity-50">
            To Word (.docx)
          </button>
        )}
        {isSheet && (
          <>
            <button type="button" disabled={isBusy} onClick={() => runAction('csv')} className="px-4 py-2 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/40 font-label text-label-md disabled:opacity-50">
              To CSV
            </button>
            <button type="button" disabled={isBusy} onClick={() => runAction('json')} className="px-4 py-2 rounded-full bg-teal-tint text-on-teal-tint border border-teal-data/40 font-label text-label-md disabled:opacity-50">
              To JSON
            </button>
            <button type="button" disabled={isBusy} onClick={() => runAction('html')} className="px-4 py-2 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md disabled:opacity-50">
              To HTML
            </button>
          </>
        )}
        {!isSheet && (
          <button type="button" disabled={isBusy} onClick={() => runAction('md')} className="px-4 py-2 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/40 font-label text-label-md disabled:opacity-50">
            To Markdown
          </button>
        )}
        {(isDocx || ext === 'rtf') && onOpenDocEditor && (
          <button
            type="button"
            disabled={isBusy}
            onClick={onOpenDocEditor}
            className="ml-auto px-4 py-2 rounded-full bg-surface-card text-on-surface border border-outline-subtle font-label text-label-md hover:bg-coral-tint disabled:opacity-50"
          >
            Edit Before Convert
          </button>
        )}
      </div>
    </div>
  );
};

export const FontEditorCard: React.FC<CardCommonProps> = ({
  file,
  initialTool,
  isBusy,
  onResultReady,
  onProcessingChange,
  onError,
}) => {
  const [meta, setMeta] = useState<{ familyName: string; glyphCount: number } | null>(null);
  const [cssSnippet, setCssSnippet] = useState<string>('');
  const [copiedCss, setCopiedCss] = useState(false);
  const [previewFamily, setPreviewFamily] = useState<string>('sans-serif');

  useEffect(() => {
    inspectFontFile(file.blob, file.name)
      .then((m) => setMeta(m))
      .catch(() => {});

    const fam = `PopDropPreview_${file.id.slice(0, 6)}`;
    file.blob
      .arrayBuffer()
      .then((buf) => new FontFace(fam, buf).load())
      .then((loaded) => {
        document.fonts.add(loaded);
        setPreviewFamily(fam);
      })
      .catch(() => {});
  }, [file]);

  const handleConvert = async (target: FontFormat) => {
    onError('');
    onProcessingChange(true, `Converting font → ${target.toUpperCase()}...`);
    try {
      const res = await convertFont(file.blob, file.name, target, (_p, l) =>
        onProcessingChange(true, l)
      );
      setCssSnippet(res.cssSnippet);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${target}`,
        outputFormat: target.toUpperCase(),
        outputSize: res.blob.size,
        outputBlob: res.blob,
        outputUrl: URL.createObjectURL(res.blob),
        category: 'font',
        summary: `${res.familyName} • ${target.toUpperCase()}`,
        extractedText: res.cssSnippet,
        createdAt: Date.now(),
      });
    } catch (err) {
      onError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const triggered = useRef('');
  useEffect(() => {
    if (!initialTool || triggered.current === `${file.id}:${initialTool}`) return;
    triggered.current = `${file.id}:${initialTool}`;
    if (initialTool.startsWith('font-')) {
      handleConvert(initialTool.replace('font-', '') as FontFormat);
    }
  });

  return (
    <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-title text-title-md text-on-surface">
          {meta ? `${meta.familyName} (${meta.glyphCount} glyphs)` : file.name}
        </span>
        {cssSnippet && (
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(cssSnippet).catch(() => {});
              setCopiedCss(true);
              setTimeout(() => setCopiedCss(false), 1500);
            }}
            className="px-3 py-1 rounded-full bg-rose-tint text-on-rose-tint font-label text-label-sm"
          >
            {copiedCss ? 'Copied @font-face!' : 'Copy @font-face CSS'}
          </button>
        )}
      </div>

      <div
        className="rounded-lg bg-surface-card border border-outline-subtle p-4 text-on-surface text-lg leading-relaxed"
        style={{ fontFamily: previewFamily }}
      >
        The quick brown fox jumps over the lazy dog. 0123456789
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['woff2', 'woff', 'ttf', 'otf', 'svg'] as FontFormat[]).map((fmt) => (
          <button
            key={fmt}
            type="button"
            disabled={isBusy}
            onClick={() => handleConvert(fmt)}
            className="px-4 py-1.5 rounded-full bg-rose-tint text-on-rose-tint border border-rose-font/35 font-mono text-mono-sm uppercase hover:opacity-85 disabled:opacity-50"
          >
            To {fmt}
          </button>
        ))}
      </div>
    </div>
  );
};

export const Model3dEditorCard: React.FC<CardCommonProps> = ({
  file,
  initialTool,
  isBusy,
  onResultReady,
  onProcessingChange,
  onError,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [stats, setStats] = useState<{ vertices: number; triangles: number } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let raf = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let disposed = false;

    parse3dModel(file.blob, file.name)
      .then(({ object, vertices, triangles }) => {
        if (disposed || !container) return;
        setStats({ vertices, triangles });
        const w = container.clientWidth || 480;
        const h = 240;

        const scene = new THREE.Scene();
        scene.add(new THREE.AmbientLight(0xffffff, 0.9));
        const dir = new THREE.DirectionalLight(0xffffff, 1.3);
        dir.position.set(4, 7, 5);
        scene.add(dir);

        const box = new THREE.Box3().setFromObject(object);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        object.position.sub(center);
        scene.add(object);

        const dist = Math.max(size.x, size.y, size.z, 1) * 1.9;
        const camera = new THREE.PerspectiveCamera(45, w / h, 0.01, dist * 25);
        camera.position.set(dist * 0.85, dist * 0.65, dist);

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(w, h);
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        const animate = () => {
          if (disposed) return;
          raf = requestAnimationFrame(animate);
          controls.update();
          renderer?.render(scene, camera);
        };
        animate();
      })
      .catch((e) => onError(String(e)));

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      renderer?.dispose();
    };
  }, [file, onError]);

  const handleExport = async (target: Model3dFormat) => {
    onError('');
    onProcessingChange(true, `Exporting 3D → ${target.toUpperCase()}...`);
    try {
      const outBlob = await convert3dModel(file.blob, file.name, target, (_p, l) =>
        onProcessingChange(true, l)
      );
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${target}`,
        outputFormat: target.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: target === 'svg' || target === 'png' ? 'image' : 'model3d',
        summary: `3D Mesh → ${target.toUpperCase()}`,
        createdAt: Date.now(),
      });
    } catch (err) {
      onError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const triggered = useRef('');
  useEffect(() => {
    if (!initialTool || triggered.current === `${file.id}:${initialTool}`) return;
    triggered.current = `${file.id}:${initialTool}`;
    if (initialTool.startsWith('3d-')) {
      handleExport(initialTool.replace('3d-', '') as Model3dFormat);
    }
  });

  return (
    <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="font-title text-title-md text-on-surface">3D Orbit Preview</span>
        {stats && (
          <span className="font-mono text-mono-sm text-on-indigo-tint bg-indigo-tint px-2.5 py-0.5 rounded-full">
            {stats.vertices.toLocaleString()} verts • {stats.triangles.toLocaleString()} tris
          </span>
        )}
      </div>
      <div
        ref={mountRef}
        className="w-full h-60 rounded-lg bg-indigo-tint/40 border border-outline-subtle overflow-hidden flex items-center justify-center"
      />
      <div className="flex flex-wrap items-center gap-2">
        {(['glb', 'stl', 'obj', 'ply', 'svg', 'png'] as Model3dFormat[]).map((fmt) => (
          <button
            key={fmt}
            type="button"
            disabled={isBusy}
            onClick={() => handleExport(fmt)}
            className="px-3.5 py-1.5 rounded-full bg-indigo-tint text-on-indigo-tint border border-indigo-3d/35 font-mono text-mono-sm uppercase hover:opacity-85 disabled:opacity-50"
          >
            {fmt === 'svg' ? 'Silhouette SVG' : fmt === 'png' ? 'Turntable PNG' : `To ${fmt}`}
          </button>
        ))}
      </div>
    </div>
  );
};

export const DatabaseEditorCard: React.FC<CardCommonProps> = ({
  file,
  initialTool,
  isBusy,
  onResultReady,
  onProcessingChange,
  onError,
}) => {
  const [tables, setTables] = useState<SqliteTableInfo[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('');

  useEffect(() => {
    inspectSqlite(file.blob)
      .then((list) => {
        setTables(list);
        if (list[0]) setSelectedTable(list[0].name);
      })
      .catch((e) => onError(String(e)));
  }, [file, onError]);

  const active = tables.find((t) => t.name === selectedTable) || tables[0];

  const handleExport = async (fmt: 'csv' | 'json' | 'sql' | 'zip') => {
    const tbl = active?.name || tables[0]?.name;
    if (!tbl && fmt !== 'zip') return;
    onError('');
    onProcessingChange(true, `Exporting SQLite → ${fmt.toUpperCase()}...`);
    try {
      const outBlob = await exportSqliteTable(file.blob, tbl || '', fmt);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: fmt === 'zip' ? `${base}-tables.zip` : `${tbl}.${fmt}`,
        outputFormat: fmt.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: fmt === 'zip' ? 'archive' : 'data',
        summary: fmt === 'zip' ? 'All SQLite Tables ZIP' : `Table "${tbl}" → ${fmt.toUpperCase()}`,
        createdAt: Date.now(),
      });
    } catch (err) {
      onError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const triggered = useRef('');
  useEffect(() => {
    if (!initialTool || tables.length === 0 || triggered.current === `${file.id}:${initialTool}`) return;
    triggered.current = `${file.id}:${initialTool}`;
    if (initialTool === 'db-csv') handleExport('csv');
    else if (initialTool === 'db-json') handleExport('json');
    else if (initialTool === 'db-sql') handleExport('sql');
    else if (initialTool === 'db-zip') handleExport('zip');
  });

  return (
    <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-label text-label-md text-on-surface">
          Table:
          <select
            value={selectedTable}
            onChange={(e) => setSelectedTable(e.target.value)}
            className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-mono-sm"
          >
            {tables.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.rowCount} rows)
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {(['csv', 'json', 'sql', 'zip'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              disabled={isBusy}
              onClick={() => handleExport(fmt)}
              className="px-3 py-1 rounded-full bg-cyan-tint text-on-cyan-tint border border-cyan-db/35 font-mono text-mono-sm uppercase disabled:opacity-50"
            >
              {fmt === 'zip' ? 'All ZIP' : `To ${fmt}`}
            </button>
          ))}
        </div>
      </div>

      {active && active.columns.length > 0 && (
        <div className="max-h-52 overflow-auto rounded-lg border border-outline-subtle bg-surface-card">
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="bg-surface-muted text-on-surface">
              <tr>
                {active.columns.map((c) => (
                  <th key={c} className="px-2.5 py-1.5 border-b border-outline-subtle">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-subtle">
              {active.previewRows.map((row, idx) => (
                <tr key={idx}>
                  {active.columns.map((c) => (
                    <td key={c} className="px-2.5 py-1 text-on-surface-variant truncate max-w-[140px]">
                      {String(row[c] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const EmailEditorCard: React.FC<CardCommonProps> = ({
  file,
  initialTool,
  isBusy,
  onResultReady,
  onProcessingChange,
  onError,
}) => {
  const [email, setEmail] = useState<ParsedEmail | null>(null);

  useEffect(() => {
    parseEmailEml(file.blob)
      .then(setEmail)
      .catch((e) => onError(String(e)));
  }, [file, onError]);

  const handleExport = async (target: 'pdf' | 'html' | 'attachments-zip') => {
    onError('');
    onProcessingChange(true, `Exporting Email → ${target.toUpperCase()}...`);
    try {
      const outBlob = await exportEmail(file.blob, target);
      const base = file.name.replace(/\.[^/.]+$/, '');
      const ext = target === 'attachments-zip' ? 'zip' : target;
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: target === 'attachments-zip' ? `${base}-attachments.zip` : `${base}.${ext}`,
        outputFormat: ext.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: target === 'attachments-zip' ? 'archive' : target === 'pdf' ? 'pdf' : 'email',
        summary: `Email → ${target === 'attachments-zip' ? 'Attachments ZIP' : target.toUpperCase()}`,
        createdAt: Date.now(),
      });
    } catch (err) {
      onError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const triggered = useRef('');
  useEffect(() => {
    if (!initialTool || triggered.current === `${file.id}:${initialTool}`) return;
    triggered.current = `${file.id}:${initialTool}`;
    if (initialTool === 'eml-pdf') handleExport('pdf');
    else if (initialTool === 'eml-html') handleExport('html');
    else if (initialTool === 'eml-att') handleExport('attachments-zip');
  });

  return (
    <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
      {email && (
        <div className="rounded-lg bg-surface-card border border-outline-subtle p-3 flex flex-col gap-1 text-body-md">
          <p className="font-title text-title-md text-on-surface">{email.subject}</p>
          <p className="font-mono text-mono-sm text-on-surface-variant">From: {email.from}</p>
          <p className="font-mono text-mono-sm text-on-surface-variant">To: {email.to}</p>
          <p className="font-body text-body-md text-on-surface mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap">
            {email.text || '(HTML email body)'}
          </p>
          {email.attachments.length > 0 && (
            <p className="font-mono text-[11px] text-on-cobalt-tint mt-1">
              {email.attachments.length} attachment(s):{' '}
              {email.attachments.map((a) => `${a.filename} (${formatBytes(a.content.length)})`).join(', ')}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={isBusy} onClick={() => handleExport('pdf')} className="px-4 py-2 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md disabled:opacity-50">
          Email → PDF
        </button>
        <button type="button" disabled={isBusy} onClick={() => handleExport('html')} className="px-4 py-2 rounded-full bg-teal-tint text-on-teal-tint border border-teal-data/40 font-label text-label-md disabled:opacity-50">
          Email → HTML
        </button>
        {email && email.attachments.length > 0 && (
          <button type="button" disabled={isBusy} onClick={() => handleExport('attachments-zip')} className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md disabled:opacity-50">
            Attachments ZIP ({email.attachments.length})
          </button>
        )}
      </div>
    </div>
  );
};
