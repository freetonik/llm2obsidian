import TurndownService from 'turndown';

/**
 * Creates a configured Turndown instance tuned for AI chat HTML:
 * - Preserves fenced code blocks with language tags
 * - Strips UI chrome (Copy buttons, SVG icons)
 * - Extracts KaTeX annotations as Obsidian-friendly $...$ / $$...$$
 * - Handles basic HTML tables
 */
export function createTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
  });

  // Remove UI buttons and hidden elements
  td.remove(['button', 'script', 'style', 'noscript']);

  // Preserve KaTeX math blocks if present
  td.addRule('katex', {
    filter: (node) =>
      node instanceof HTMLElement &&
      (node.classList.contains('katex-display') || node.classList.contains('katex')),
    replacement: (_content, node) => {
      if (!(node instanceof HTMLElement)) return '';
      const annotation = node.querySelector('annotation[encoding="application/x-tex"]');
      const tex = annotation?.textContent?.trim();
      if (!tex) return node.textContent ?? '';
      const isDisplay =
        node.classList.contains('katex-display') ||
        node.closest('.katex-display') !== null;
      return isDisplay ? `\n$$\n${tex}\n$$\n` : `$${tex}$`;
    },
  });

  // Clean fenced code blocks with language detection
  td.addRule('fencedCodeBlock', {
    filter: (node) =>
      node.nodeName === 'PRE' && node.querySelector('code') !== null,
    replacement: (_content, node) => {
      const codeEl = (node as HTMLElement).querySelector('code');
      if (!codeEl) return '';
      const className = codeEl.className || '';
      const langMatch = className.match(/language-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1] : '';
      const code = (codeEl.textContent ?? '').replace(/\n$/, '');
      return `\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\n`;
    },
  });

  // Basic GFM table support
  td.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => {
      const table = node as HTMLTableElement;
      const rows = Array.from(table.querySelectorAll('tr'));
      if (rows.length === 0) return '';

      const matrix = rows.map((row) =>
        Array.from(row.querySelectorAll('th, td')).map((cell) =>
          (cell.textContent ?? '').trim().replace(/\|/g, '\\|').replace(/\n+/g, ' '),
        ),
      );

      const colCount = Math.max(...matrix.map((r) => r.length), 1);
      const pad = (row: string[]) =>
        Array.from({ length: colCount }, (_, i) => row[i] ?? '');

      const header = pad(matrix[0]);
      const separator = Array.from({ length: colCount }, () => '---');
      const body = matrix.slice(1).map(pad);

      const formatRow = (r: string[]) => `| ${r.join(' | ')} |`;
      return `\n\n${[formatRow(header), formatRow(separator), ...body.map(formatRow)].join('\n')}\n\n`;
    },
  });

  return td;
}
