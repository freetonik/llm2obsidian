import type { ChatExport, ExportSettings, ExtractedAttachment } from '../types';
import { sanitizeFilename } from '../extractors/utils';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg']);

/**
 * Convert \[...\] and \(...\) LaTeX delimiters to $$...$$ and $...$ for Obsidian,
 * while leaving fenced and inline code blocks untouched.
 */
function normalizeLatexForObsidian(markdown: string): string {
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      // Odd indices are code blocks / inline code
      if (idx % 2 === 1) return seg;
      return seg
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\((.*?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`);
    })
    .join('');
}

function yamlEscape(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function toCallout(type: string, title: string, body: string, collapsed = false): string {
  const marker = collapsed ? '-' : '';
  const quoted = body
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
  return `> [!${type}]${marker} ${title}\n${quoted}`;
}

export interface FormattedNote {
  noteFilename: string;
  markdown: string;
  /** Attachments with vault-safe deduplicated filenames */
  attachments: Array<ExtractedAttachment & { vaultFilename: string }>;
}

export function formatForObsidian(
  chat: ChatExport,
  settings: ExportSettings,
): FormattedNote {
  const shortId = chat.id.slice(0, 8);
  const dateStr = (chat.createdAt || new Date().toISOString()).slice(0, 10);
  const safeTitle = sanitizeFilename(chat.title);
  const noteFilename = settings.datePrefix
    ? `${dateStr} - ${safeTitle}.md`
    : `${safeTitle}.md`;

  // Map attachment IDs to deterministic vault filenames
  const attMap = new Map<string, ExtractedAttachment & { vaultFilename: string }>();
  const resolvedAttachments: Array<ExtractedAttachment & { vaultFilename: string }> = [];

  for (const att of chat.attachments) {
    const vaultFilename = `${chat.platform}-${shortId}-${sanitizeFilename(att.filename)}`;
    const entry = { ...att, vaultFilename };
    attMap.set(att.id, entry);
    resolvedAttachments.push(entry);
  }

  // Deduplicate tags: always include ai-chat and platform, plus any user extraTags
  const extra = (settings.extraTags || '')
    .split(',')
    .map((t) => t.trim().replace(/^#+/, ''))
    .filter(Boolean);
  const tags = Array.from(new Set(['ai-chat', chat.platform, ...extra]));

  // YAML Frontmatter
  const frontmatterLines = [
    '---',
    `title: ${yamlEscape(chat.title)}`,
    `platform: ${chat.platform}`,
    ...(chat.model ? [`model: ${yamlEscape(chat.model)}`] : []),
    `chat_id: ${yamlEscape(chat.id)}`,
    `source: ${yamlEscape(chat.url)}`,
    ...(chat.createdAt ? [`created: ${chat.createdAt}`] : []),
    ...(chat.updatedAt ? [`updated: ${chat.updatedAt}`] : []),
    `exported: ${new Date().toISOString()}`,
    `tags:`,
    ...tags.map((t) => `  - ${t}`),
    '---',
  ];

  const bodyBlocks: string[] = [`# ${chat.title}`];

  for (const msg of chat.messages) {
    const roleLabel = msg.role === 'user' ? 'User' : 'Assistant';
    const parts: string[] = [];

    if (settings.includeThinking && msg.thinking) {
      parts.push(toCallout('abstract', 'Thinking', normalizeLatexForObsidian(msg.thinking), true));
    }

    if (msg.content) {
      parts.push(normalizeLatexForObsidian(msg.content));
    }

    if (msg.attachmentIds.length > 0) {
      const embeds = msg.attachmentIds
        .map((id) => attMap.get(id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .map((a) => {
          const ext = a.vaultFilename.split('.').pop()?.toLowerCase() ?? '';
          return IMAGE_EXTS.has(ext) ? `![[${a.vaultFilename}]]` : `[[${a.vaultFilename}]]`;
        });
      if (embeds.length > 0) {
        parts.push(embeds.join('\n'));
      }
    }

    const combinedBody = parts.join('\n\n').trim();
    if (!combinedBody) continue;

    if (settings.useCallouts) {
      const calloutType = msg.role === 'user' ? 'quote' : 'note';
      bodyBlocks.push(toCallout(calloutType, roleLabel, combinedBody));
    } else {
      bodyBlocks.push(`## ${roleLabel}\n\n${combinedBody}`);
    }
  }

  return {
    noteFilename,
    markdown: `${frontmatterLines.join('\n')}\n\n${bodyBlocks.join('\n\n')}\n`,
    attachments: resolvedAttachments,
  };
}
