import initSqlJs from 'sql.js';
import PostalMime from 'postal-mime';
import * as pako from 'pako';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { textOrMarkdownToPdf } from './pdfEngine';

export interface SqliteTableInfo {
  name: string;
  rowCount: number;
  columns: string[];
  previewRows: Record<string, unknown>[];
}

let sqlPromise: ReturnType<typeof initSqlJs> | null = null;
function getSql() {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: () => '/wasm/sql-wasm.wasm',
    });
  }
  return sqlPromise;
}

export async function inspectSqlite(blob: Blob): Promise<SqliteTableInfo[]> {
  const SQL = await getSql();
  const db = new SQL.Database(new Uint8Array(await blob.arrayBuffer()));
  try {
    const tablesRes = db.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
    );
    if (!tablesRes.length) return [];
    const names = tablesRes[0].values.map((v) => String(v[0]));
    const infos: SqliteTableInfo[] = [];

    for (const name of names) {
      const safe = name.replace(/"/g, '""');
      const countRes = db.exec(`SELECT COUNT(*) FROM "${safe}";`);
      const rowCount = Number(countRes[0]?.values[0]?.[0] ?? 0);
      const rowsRes = db.exec(`SELECT * FROM "${safe}" LIMIT 20;`);
      const columns = rowsRes[0]?.columns ?? [];
      const previewRows = (rowsRes[0]?.values ?? []).map((vals) => {
        const obj: Record<string, unknown> = {};
        columns.forEach((c, idx) => {
          obj[c] = vals[idx];
        });
        return obj;
      });
      infos.push({ name, rowCount, columns, previewRows });
    }
    return infos;
  } finally {
    db.close();
  }
}

export async function exportSqliteTable(
  blob: Blob,
  tableName: string,
  format: 'csv' | 'json' | 'sql' | 'zip'
): Promise<Blob> {
  const SQL = await getSql();
  const db = new SQL.Database(new Uint8Array(await blob.arrayBuffer()));

  try {
    if (format === 'zip') {
      const tablesRes = db.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
      );
      const zip = new JSZip();
      for (const row of tablesRes[0]?.values ?? []) {
        const t = String(row[0]);
        const safe = t.replace(/"/g, '""');
        const res = db.exec(`SELECT * FROM "${safe}";`);
        const cols = res[0]?.columns ?? [];
        const objs = (res[0]?.values ?? []).map((vals) => {
          const o: Record<string, unknown> = {};
          cols.forEach((c, i) => (o[c] = vals[i]));
          return o;
        });
        zip.file(`${t}.csv`, Papa.unparse(objs));
        zip.file(`${t}.json`, JSON.stringify(objs, null, 2));
      }
      return zip.generateAsync({ type: 'blob' });
    }

    const safe = tableName.replace(/"/g, '""');
    const res = db.exec(`SELECT * FROM "${safe}";`);
    const cols = res[0]?.columns ?? [];
    const objs = (res[0]?.values ?? []).map((vals) => {
      const o: Record<string, unknown> = {};
      cols.forEach((c, i) => (o[c] = vals[i]));
      return o;
    });

    if (format === 'csv') {
      return new Blob([Papa.unparse(objs)], { type: 'text/csv;charset=utf-8' });
    }
    if (format === 'json') {
      return new Blob([JSON.stringify(objs, null, 2)], { type: 'application/json;charset=utf-8' });
    }

    // SQL dump
    const schemaRes = db.exec(
      `SELECT sql FROM sqlite_master WHERE type='table' AND name='${tableName.replace(/'/g, "''")}';`
    );
    const createStmt = String(schemaRes[0]?.values[0]?.[0] || `CREATE TABLE "${safe}" (${cols.map((c) => `"${c}" TEXT`).join(', ')})`);
    const inserts = objs
      .map((o) => {
        const vals = cols.map((c) => {
          const v = o[c];
          if (v === null || v === undefined) return 'NULL';
          if (typeof v === 'number') return String(v);
          return `'${String(v).replace(/'/g, "''")}'`;
        });
        return `INSERT INTO "${safe}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.join(', ')});`;
      })
      .join('\n');
    return new Blob([`${createStmt};\n\n${inserts}`], { type: 'application/sql;charset=utf-8' });
  } finally {
    db.close();
  }
}

export async function tabularToSqlite(blob: Blob, fileName: string): Promise<Blob> {
  const SQL = await getSql();
  const db = new SQL.Database();
  try {
    const text = await blob.text();
    const isJson = fileName.toLowerCase().endsWith('.json') || text.trim().startsWith('[');
    let rows: Record<string, unknown>[] = [];
    if (isJson) {
      const parsed = JSON.parse(text);
      rows = Array.isArray(parsed) ? parsed : [parsed];
    } else {
      rows = Papa.parse<Record<string, unknown>>(text.trim(), {
        header: true,
        skipEmptyLines: true,
        dynamicTyping: true,
      }).data;
    }

    const cols = rows.length ? Object.keys(rows[0]) : ['value'];
    const tableName = fileName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'data';
    db.run(`CREATE TABLE "${tableName}" (${cols.map((c) => `"${c.replace(/"/g, '""')}" TEXT`).join(', ')});`);
    const placeholders = cols.map(() => '?').join(', ');
    const stmt = db.prepare(`INSERT INTO "${tableName}" VALUES (${placeholders});`);
    for (const r of rows) {
      stmt.run(cols.map((c) => (r[c] === undefined || r[c] === null ? null : String(r[c]))));
    }
    stmt.free();
    const bytes = db.export();
    return new Blob([new Uint8Array(bytes).buffer], { type: 'application/vnd.sqlite3' });
  } finally {
    db.close();
  }
}

export interface ParsedEmail {
  subject: string;
  from: string;
  to: string;
  date: string;
  text: string;
  html: string;
  attachments: { filename: string; mimeType: string; content: Uint8Array }[];
}

export async function parseEmailEml(blob: Blob): Promise<ParsedEmail> {
  const parser = new PostalMime();
  const email = await parser.parse(await blob.arrayBuffer());
  return {
    subject: email.subject || '(No Subject)',
    from: email.from?.address || email.from?.name || 'Unknown',
    to: (email.to || []).map((t) => t.address || t.name || '').filter(Boolean).join(', ') || 'Unknown',
    date: email.date || '',
    text: email.text || '',
    html: email.html || '',
    attachments: (email.attachments || []).map((a, i) => ({
      filename: a.filename || `attachment-${i + 1}`,
      mimeType: a.mimeType || 'application/octet-stream',
      content: typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content),
    })),
  };
}

export async function exportEmail(
  blob: Blob,
  target: 'pdf' | 'html' | 'attachments-zip'
): Promise<Blob> {
  const parsed = await parseEmailEml(blob);
  if (target === 'attachments-zip') {
    const zip = new JSZip();
    for (const att of parsed.attachments) {
      zip.file(att.filename, att.content);
    }
    return zip.generateAsync({ type: 'blob' });
  }

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${parsed.subject}</title>
<style>body{font-family:system-ui,sans-serif;max-width:740px;margin:36px auto;padding:0 20px;color:#111827}
.hdr{background:#F8F9FC;border:1px solid #E2E8F0;border-radius:12px;padding:16px;margin-bottom:20px}</style></head>
<body><div class="hdr"><h2>${parsed.subject}</h2><p><b>From:</b> ${parsed.from}<br/><b>To:</b> ${parsed.to}<br/><b>Date:</b> ${parsed.date}</p></div>
<div>${parsed.html || `<pre>${parsed.text}</pre>`}</div></body></html>`;

  if (target === 'html') {
    return new Blob([html], { type: 'text/html;charset=utf-8' });
  }
  const plain = `Subject: ${parsed.subject}\nFrom: ${parsed.from}\nTo: ${parsed.to}\nDate: ${parsed.date}\n\n${parsed.text || parsed.html.replace(/<[^>]+>/g, ' ')}`;
  return textOrMarkdownToPdf(plain, parsed.subject);
}

export interface TarGzEntry {
  name: string;
  size: number;
  blob: Blob;
}

function parseTarBuffer(tarBytes: Uint8Array): TarGzEntry[] {
  const entries: TarGzEntry[] = [];
  let offset = 0;
  const dec = new TextDecoder();

  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, '').trim();
    const sizeOctal = dec.decode(header.subarray(124, 136)).replace(/\0.*$/, '').trim();
    const typeFlag = header[156];
    const size = parseInt(sizeOctal || '0', 8) || 0;
    offset += 512;
    if (name && typeFlag !== 53 /* '5' directory */) {
      const data = tarBytes.slice(offset, offset + size);
      entries.push({ name, size, blob: new Blob([data.buffer]) });
    }
    offset += Math.ceil(size / 512) * 512;
  }
  return entries;
}

export async function inspectTarOrGz(blob: Blob, fileName: string): Promise<TarGzEntry[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
    const tarBytes = pako.ungzip(bytes);
    return parseTarBuffer(tarBytes);
  }
  if (lower.endsWith('.tar')) {
    return parseTarBuffer(bytes);
  }
  if (lower.endsWith('.gz')) {
    const out = pako.ungzip(bytes);
    const outName = fileName.replace(/\.gz$/i, '') || 'extracted.bin';
    return [{ name: outName, size: out.length, blob: new Blob([new Uint8Array(out).buffer]) }];
  }
  return [];
}

export async function tarGzToZip(blob: Blob, fileName: string): Promise<Blob> {
  const entries = await inspectTarOrGz(blob, fileName);
  const zip = new JSZip();
  for (const e of entries) {
    zip.file(e.name, e.blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
