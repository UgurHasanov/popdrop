import * as yaml from 'js-yaml';
import Papa from 'papaparse';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import { textOrMarkdownToPdf } from './pdfEngine';

export type DataFormat = 'json' | 'csv' | 'yaml' | 'toml' | 'env' | 'tex' | 'xml' | 'md' | 'html';

export function detectDataFormat(name: string, content: string): DataFormat {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'json') return 'json';
  if (ext === 'csv') return 'csv';
  if (ext === 'yaml' || ext === 'yml') return 'yaml';
  if (ext === 'toml') return 'toml';
  if (ext === 'env' || name.toLowerCase().endsWith('.env')) return 'env';
  if (ext === 'tex') return 'tex';
  if (ext === 'xml') return 'xml';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'html' || ext === 'htm') return 'html';

  const t = content.trim();
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  if (t.startsWith('<')) return 'xml';
  return 'md';
}

export function jsonToCsv(jsonStr: string): string {
  const parsed = JSON.parse(jsonStr);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return Papa.unparse(rows);
}

export function csvToJson(csvStr: string, pretty = true): string {
  const parsed = Papa.parse(csvStr.trim(), {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });
  return JSON.stringify(parsed.data, null, pretty ? 2 : 0);
}

export function jsonToYaml(jsonStr: string): string {
  const parsed = JSON.parse(jsonStr);
  return yaml.dump(parsed, { indent: 2, lineWidth: 100 });
}

export function yamlToJson(yamlStr: string, pretty = true): string {
  const parsed = yaml.load(yamlStr);
  return JSON.stringify(parsed, null, pretty ? 2 : 0);
}

export function prettifyData(content: string, format: DataFormat): string {
  if (format === 'json') {
    return JSON.stringify(JSON.parse(content), null, 2);
  }
  if (format === 'yaml') {
    return yaml.dump(yaml.load(content), { indent: 2 });
  }
  if (format === 'csv') {
    const parsed = Papa.parse(content.trim(), { header: true, skipEmptyLines: true });
    return Papa.unparse(parsed.data);
  }
  if (format === 'xml') {
    // Simple XML pretty-printer
    let indent = 0;
    return content
      .replace(/>\s*</g, '><')
      .replace(/(<[^>]+>)/g, (match) => {
        if (match.startsWith('</')) {
          indent = Math.max(0, indent - 1);
          return `\n${'  '.repeat(indent)}${match}`;
        }
        const line = `\n${'  '.repeat(indent)}${match}`;
        if (!match.endsWith('/>') && !match.startsWith('<?') && !match.startsWith('<!')) {
          indent++;
        }
        return line;
      })
      .trim();
  }
  return content.trim();
}

export function minifyData(content: string, format: DataFormat): string {
  if (format === 'json') {
    return JSON.stringify(JSON.parse(content));
  }
  if (format === 'xml') {
    return content.replace(/>\s+</g, '><').trim();
  }
  return content.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function markdownToHtml(md: string, title = 'PopDrop Document'): string {
  const escaped = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const htmlBody = escaped
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n\n+/g, '</p><p>')
    .replace(/\n/g, '<br/>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 740px; margin: 48px auto; padding: 0 24px; line-height: 1.65; color: #111827; }
  code { background: #EEF1F8; padding: 2px 6px; border-radius: 6px; font-family: monospace; }
  h1, h2, h3 { margin-top: 1.5em; }
</style>
</head>
<body><p>${htmlBody}</p></body>
</html>`;
}

export async function markdownToPdf(md: string, title = 'PopDrop Markdown'): Promise<Blob> {
  return textOrMarkdownToPdf(md, title);
}


export function tomlToJson(tomlStr: string, pretty = true): string {
  const parsed = parseToml(tomlStr);
  return JSON.stringify(parsed, null, pretty ? 2 : 0);
}

export function jsonToToml(jsonStr: string): string {
  const parsed = JSON.parse(jsonStr);
  return stringifyToml(parsed as Record<string, unknown>);
}

export function envToJson(envStr: string): string {
  const obj: Record<string, string> = {};
  for (const rawLine of envStr.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    obj[key] = val;
  }
  return JSON.stringify(obj, null, 2);
}

export function jsonToEnv(jsonStr: string): string {
  const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
  return Object.entries(parsed)
    .map(([k, v]) => `${k}=${typeof v === 'string' && /\s/.test(v) ? `"${v}"` : String(v ?? '')}`)
    .join('\n');
}

export function latexToHtml(tex: string, title = 'LaTeX Document'): string {
  const bodyMatch = tex.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
  let body = bodyMatch ? bodyMatch[1] : tex;
  body = body
    .replace(/\\section\*?\{([^}]+)\}/g, '<h2>$1</h2>')
    .replace(/\\subsection\*?\{([^}]+)\}/g, '<h3>$1</h3>')
    .replace(/\\textbf\{([^}]+)\}/g, '<strong>$1</strong>')
    .replace(/\\textit\{([^}]+)\}/g, '<em>$1</em>')
    .replace(/\\item\s+/g, '<li>')
    .replace(/\\begin\{itemize\}|\\end\{itemize\}/g, '')
    .replace(/\\[a-zA-Z]+(\[[^\]]*\])?(\{[^}]*\})?/g, '')
    .replace(/\n\n+/g, '</p><p>');

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${title}</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:48px auto;padding:0 24px;line-height:1.7;color:#111827}</style></head>
<body><p>${body}</p></body></html>`;
}

export async function latexToPdf(tex: string, title = 'LaTeX Document'): Promise<Blob> {
  const plain = tex
    .replace(/\\section\*?\{([^}]+)\}/g, '\n# $1\n')
    .replace(/\\subsection\*?\{([^}]+)\}/g, '\n## $1\n')
    .replace(/\\textbf\{([^}]+)\}/g, '$1')
    .replace(/\\textit\{([^}]+)\}/g, '$1')
    .replace(/\\[a-zA-Z]+(\[[^\]]*\])?(\{[^}]*\})?/g, ' ')
    .replace(/\s+\n/g, '\n')
    .trim();
  return textOrMarkdownToPdf(plain || 'Empty LaTeX', title);
}

export function svgToReactJsx(svgStr: string, componentName = 'PopDropIcon'): string {
  const clean = svgStr
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(/class=/g, 'className=')
    .replace(/stroke-width=/g, 'strokeWidth=')
    .replace(/stroke-linecap=/g, 'strokeLinecap=')
    .replace(/stroke-linejoin=/g, 'strokeLinejoin=')
    .replace(/fill-opacity=/g, 'fillOpacity=')
    .replace(/fill-rule=/g, 'fillRule=')
    .replace(/clip-rule=/g, 'clipRule=')
    .trim();

  return `import React from 'react';

export const ${componentName}: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  ${clean.replace('<svg', '<svg {...props}')}
);
`;
}

export function svgToCssDataUri(svgStr: string): string {
  const encoded = encodeURIComponent(svgStr.trim())
    .replace(/'/g, '%27')
    .replace(/"/g, '%22');
  return `background-image: url("data:image/svg+xml,${encoded}");`;
}
