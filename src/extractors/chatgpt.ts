import type { ChatExport, ChatMessage, ExtractedAttachment } from '../types';
import { createTurndown } from './turndown';
import { fetchAttachment } from './utils';

function getChatIdFromUrl(): string | null {
  const match = window.location.pathname.match(/\/c\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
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
    };
    content?: {
      content_type?: string;
      parts?: Array<string | { asset_pointer?: string; content_type?: string; text?: string }>;
      thoughts?: Array<{ summary?: string; content?: string }>;
      text?: string;
    };
  } | null;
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

      const content = textParts.join('\n\n').trim();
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
