import type { ChatExport, ChatMessage, ExtractedAttachment } from '../types';
import { createTurndown } from './turndown';
import { fetchAttachment } from './utils';

function getChatIdFromUrl(): string | null {
  const match = window.location.pathname.match(/\/c\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

interface ChatGPTContentRef {
  matched_text?: string;
  alt?: string;
  items?: Array<{ title?: string; url?: string; attribution?: string }>;
}

interface ChatGPTNode {
  id: string;
  parent?: string | null;
  message?: {
    id: string;
    author?: { role?: string };
    create_time?: number;
    metadata?: {
      model_slug?: string;
      attachments?: Array<{ id: string; name?: string; mime_type?: string }>;
      content_references?: ChatGPTContentRef[];
    };
    content?: {
      content_type?: string;
      parts?: Array<string | { asset_pointer?: string; content_type?: string; text?: string }>;
      thoughts?: Array<{ summary?: string; content?: string }>;
      text?: string;
    };
  } | null;
}

function stripGenuiJson(input: string): string {
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input.startsWith('genui{', i)) {
      let depth = 0;
      let j = i + 5;
      let inStr = false;
      let escaped = false;
      while (j < input.length) {
        const ch = input[j];
        if (escaped) {
          escaped = false;
        } else if (ch === '\\' && inStr) {
          escaped = true;
        } else if (ch === '"') {
          inStr = !inStr;
        } else if (!inStr) {
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              j++;
              break;
            }
          }
        }
        j++;
      }
      if (depth === 0) {
        i = j;
        continue;
      }
    }
    out += input[i];
    i++;
  }
  return out;
}

function formatContentRef(ref: ChatGPTContentRef): string {
  if (Array.isArray(ref.items) && ref.items.length > 0) {
    const links = ref.items
      .filter((item) => item.url)
      .map((item) => {
        const label = item.attribution || item.title || 'source';
        return `[${label}](${item.url})`;
      });
    if (links.length > 0) return ` (${links.join(', ')})`;
  }
  if (ref.alt && !ref.alt.includes('genui{')) return ref.alt;
  return '';
}

function cleanChatGPTText(text: string, refs?: ChatGPTContentRef[]): string {
  const segments = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      let cleaned = seg;
      if (Array.isArray(refs)) {
        for (const ref of refs) {
          const m = ref.matched_text;
          if (!m || m.trim().length === 0) continue;
          // Only replace explicit citation tokens/markers, never plain whitespace or short words
          if (!m.includes('genui{') && !/[\uE200-\uE2FF]/.test(m) && m.length <= 4) continue;
          if (cleaned.includes(m)) {
            cleaned = cleaned.split(m).join(formatContentRef(ref));
          }
        }
      }
      cleaned = cleaned.replace(/[\uE200-\uE2FF][\s\S]*?[\uE200-\uE2FF]/g, '');
      cleaned = stripGenuiJson(cleaned);
      return cleaned.replace(/[ \t]+([.,;:!?])/g, '$1').replace(/ {2,}/g, ' ');
    })
    .join('')
    .trim();
}

async function resolveFileDownloadUrl(
  fileId: string,
  headers: Record<string, string>,
): Promise<string | null> {
  try {
    const cleanId = fileId.replace(/^file-service:\/\//, '').replace(/^sediment:\/\//, '');
    const res = await fetch(`/backend-api/files/${cleanId}/download`, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { download_url?: string };
    return data.download_url ?? null;
  } catch {
    return null;
  }
}

async function extractViaApi(chatId: string): Promise<ChatExport | null> {
  try {
    const sessionRes = await fetch('/api/auth/session', { credentials: 'include' });
    if (!sessionRes.ok) return null;
    const session = (await sessionRes.json()) as { accessToken?: string };
    if (!session.accessToken) return null;

    const headers = { Authorization: `Bearer ${session.accessToken}` };
    const convRes = await fetch(`/backend-api/conversation/${chatId}`, {
      credentials: 'include',
      headers,
    });
    if (!convRes.ok) return null;

    const conv = (await convRes.json()) as {
      title?: string;
      create_time?: number;
      update_time?: number;
      current_node?: string;
      default_model_slug?: string;
      mapping?: Record<string, ChatGPTNode>;
    };

    if (!conv.mapping || !conv.current_node) return null;

    // Walk active branch from current_node back to root
    const chain: ChatGPTNode[] = [];
    let cursor: string | null | undefined = conv.current_node;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const node: ChatGPTNode | undefined = conv.mapping[cursor];
      if (!node) break;
      chain.push(node);
      cursor = node.parent;
    }
    chain.reverse();

    const messages: ChatMessage[] = [];
    const attachments: ExtractedAttachment[] = [];
    let detectedModel = conv.default_model_slug;

    for (const node of chain) {
      const msg = node.message;
      if (!msg) continue;
      const role = msg.author?.role;
      if (role !== 'user' && role !== 'assistant') continue;

      if (role === 'assistant' && msg.metadata?.model_slug) {
        detectedModel = msg.metadata.model_slug;
      }

      const contentType = msg.content?.content_type;
      const attachmentIds: string[] = [];
      const textParts: string[] = [];
      let thinking: string | undefined;

      if (contentType === 'thoughts' && Array.isArray(msg.content?.thoughts)) {
        const thoughtText = msg.content.thoughts
          .map((t) => [t.summary ? `**${t.summary}**` : '', t.content ?? ''].filter(Boolean).join('\n'))
          .join('\n\n');
        // Attach thinking to the next assistant message or store as thinking
        if (thoughtText && messages.length > 0 && messages[messages.length - 1].role === 'assistant') {
          messages[messages.length - 1].thinking = [
            messages[messages.length - 1].thinking,
            thoughtText,
          ]
            .filter(Boolean)
            .join('\n\n');
          continue;
        }
        thinking = thoughtText;
      }

      if (Array.isArray(msg.content?.parts)) {
        for (let i = 0; i < msg.content.parts.length; i++) {
          const part = msg.content.parts[i];
          if (typeof part === 'string') {
            if (part.trim()) textParts.push(part);
          } else if (part && typeof part === 'object') {
            if (part.text) {
              textParts.push(part.text);
            } else if (part.asset_pointer) {
              const attId = `${msg.id}-img-${i}`;
              const dlUrl = await resolveFileDownloadUrl(part.asset_pointer, headers);
              if (dlUrl) {
                const att = await fetchAttachment(dlUrl, attId);
                if (att) {
                  attachments.push(att);
                  attachmentIds.push(att.id);
                }
              }
            }
          }
        }
      } else if (typeof msg.content?.text === 'string' && msg.content.text.trim()) {
        textParts.push(msg.content.text);
      }

      // Handle user-uploaded attachments in metadata
      if (Array.isArray(msg.metadata?.attachments)) {
        for (const metaAtt of msg.metadata.attachments) {
          if (!metaAtt.id) continue;
          const attId = `upload-${metaAtt.id}`;
          if (attachments.some((a) => a.id === attId)) continue;
          const dlUrl = await resolveFileDownloadUrl(metaAtt.id, headers);
          if (dlUrl) {
            const att = await fetchAttachment(dlUrl, attId, metaAtt.name);
            if (att) {
              attachments.push(att);
              attachmentIds.push(att.id);
            }
          }
        }
      }

      const rawContent = textParts.join('\n\n').trim();
      const content =
        role === 'assistant'
          ? cleanChatGPTText(rawContent, msg.metadata?.content_references)
          : rawContent;
      if (!content && attachmentIds.length === 0 && !thinking) continue;

      // Merge consecutive assistant nodes (e.g. thoughts + final response)
      const prev = messages[messages.length - 1];
      if (role === 'assistant' && prev?.role === 'assistant') {
        if (content) prev.content = [prev.content, content].filter(Boolean).join('\n\n');
        if (thinking) prev.thinking = [prev.thinking, thinking].filter(Boolean).join('\n\n');
        prev.attachmentIds.push(...attachmentIds);
      } else {
        messages.push({
          role,
          content,
          thinking,
          timestamp: msg.create_time ? new Date(msg.create_time * 1000).toISOString() : undefined,
          attachmentIds,
        });
      }
    }

    if (messages.length === 0) return null;

    return {
      id: chatId,
      platform: 'chatgpt',
      title: conv.title?.trim() || document.title.replace(/\s*\|\s*ChatGPT$/, '') || 'ChatGPT Conversation',
      url: window.location.href,
      model: detectedModel,
      createdAt: conv.create_time ? new Date(conv.create_time * 1000).toISOString() : undefined,
      updatedAt: conv.update_time ? new Date(conv.update_time * 1000).toISOString() : undefined,
      messages,
      attachments,
    };
  } catch {
    return null;
  }
}

async function extractViaDom(chatId: string): Promise<ChatExport> {
  const td = createTurndown();
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-message-author-role]'));
  const messages: ChatMessage[] = [];
  const attachments: ExtractedAttachment[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const rawRole = el.getAttribute('data-message-author-role');
    if (rawRole !== 'user' && rawRole !== 'assistant') continue;

    const attachmentIds: string[] = [];
    const imgs = Array.from(el.querySelectorAll<HTMLImageElement>('img'));
    for (let j = 0; j < imgs.length; j++) {
      const img = imgs[j];
      if (!img.src || img.naturalWidth > 0 && img.naturalWidth < 40) continue;
      const attId = `dom-${i}-${j}`;
      const att = await fetchAttachment(img.src, attId, img.alt || undefined);
      if (att) {
        attachments.push(att);
        attachmentIds.push(att.id);
      }
    }

    const contentEl = el.querySelector('.markdown, .whitespace-pre-wrap') ?? el;
    const content = td.turndown(contentEl.innerHTML).trim();
    if (!content && attachmentIds.length === 0) continue;

    messages.push({
      role: rawRole,
      content,
      attachmentIds,
    });
  }

  return {
    id: chatId,
    platform: 'chatgpt',
    title: document.title.replace(/\s*\|\s*ChatGPT$/, '').trim() || 'ChatGPT Conversation',
    url: window.location.href,
    messages,
    attachments,
  };
}

export async function extractChatGPT(): Promise<ChatExport> {
  const chatId = getChatIdFromUrl() ?? `chatgpt-${Date.now()}`;
  const apiResult = await extractViaApi(chatId);
  if (apiResult) return apiResult;
  return extractViaDom(chatId);
}
