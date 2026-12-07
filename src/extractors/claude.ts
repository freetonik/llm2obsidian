import type { ChatExport, ChatMessage, ExtractedAttachment } from '../types';
import { createTurndown } from './turndown';
import { fetchAttachment } from './utils';

function getChatIdFromUrl(): string | null {
  const match = window.location.pathname.match(/\/chat\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

interface ClaudeContentBlock {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface ClaudeFile {
  file_uuid?: string;
  file_name?: string;
  file_kind?: string;
  preview_url?: string;
  document_url?: string;
}

interface ClaudeMessage {
  uuid: string;
  parent_message_uuid?: string | null;
  sender?: 'human' | 'assistant';
  created_at?: string;
  text?: string;
  content?: ClaudeContentBlock[];
  files_v2?: ClaudeFile[];
  attachments?: Array<{ file_name?: string; extracted_content?: string }>;
}

async function getOrgId(): Promise<string | null> {
  try {
    const res = await fetch('/api/organizations', { credentials: 'include' });
    if (!res.ok) return null;
    const orgs = (await res.json()) as Array<{ uuid?: string }>;
    return orgs[0]?.uuid ?? null;
  } catch {
    return null;
  }
}

async function extractViaApi(chatId: string): Promise<ChatExport | null> {
  try {
    const orgId = await getOrgId();
    if (!orgId) return null;

    const res = await fetch(
      `/api/organizations/${orgId}/chat_conversations/${chatId}?tree=True&rendering_mode=messages&render_all_tools=true`,
      { credentials: 'include' },
    );
    if (!res.ok) return null;

    const conv = (await res.json()) as {
      name?: string;
      model?: string;
      created_at?: string;
      updated_at?: string;
      current_leaf_message_uuid?: string;
      chat_messages?: ClaudeMessage[];
    };

    const allMsgs = conv.chat_messages ?? [];
    if (allMsgs.length === 0) return null;

    // Walk active branch if current_leaf_message_uuid is available
    let ordered: ClaudeMessage[] = allMsgs;
    if (conv.current_leaf_message_uuid) {
      const byId = new Map(allMsgs.map((m) => [m.uuid, m]));
      const branch: ClaudeMessage[] = [];
      let cursor: string | null | undefined = conv.current_leaf_message_uuid;
      const visited = new Set<string>();
      while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        const m = byId.get(cursor);
        if (!m) break;
        branch.push(m);
        cursor = m.parent_message_uuid;
      }
      if (branch.length > 0) {
        branch.reverse();
        ordered = branch;
      }
    }

    const messages: ChatMessage[] = [];
    const attachments: ExtractedAttachment[] = [];

    for (const msg of ordered) {
      const role = msg.sender === 'human' ? 'user' : msg.sender === 'assistant' ? 'assistant' : null;
      if (!role) continue;

      const textParts: string[] = [];
      const thinkingParts: string[] = [];
      const attachmentIds: string[] = [];

      if (Array.isArray(msg.content) && msg.content.length > 0) {
        for (const block of msg.content) {
          if (block.type === 'text' && block.text) {
            textParts.push(block.text);
          } else if (block.type === 'thinking' && block.thinking) {
            thinkingParts.push(block.thinking);
          } else if (block.type === 'tool_use' && block.name === 'artifacts' && block.input) {
            const title = (block.input.title as string) || 'Artifact';
            const lang = (block.input.language as string) || '';
            const content = (block.input.content as string) || '';
            if (content) {
              textParts.push(`**Artifact: ${title}**\n\n\`\`\`${lang}\n${content}\n\`\`\``);
            }
          }
        }
      } else if (msg.text) {
        textParts.push(msg.text);
      }

      // Text attachments pasted into Claude
      if (Array.isArray(msg.attachments)) {
        for (const att of msg.attachments) {
          if (att.extracted_content) {
            const name = att.file_name || 'attachment.txt';
            textParts.push(`<details>\n<summary>Attachment: ${name}</summary>\n\n\`\`\`\n${att.extracted_content}\n\`\`\`\n</details>`);
          }
        }
      }

      // Binary files / images
      if (Array.isArray(msg.files_v2)) {
        for (const f of msg.files_v2) {
          const url = f.preview_url || f.document_url || (f.file_uuid ? `/api/organizations/${orgId}/files/${f.file_uuid}/download` : null);
          if (!url) continue;
          const attId = f.file_uuid || `claude-file-${attachments.length}`;
          const extracted = await fetchAttachment(url, attId, f.file_name);
          if (extracted) {
            attachments.push(extracted);
            attachmentIds.push(extracted.id);
          }
        }
      }

      const content = textParts.join('\n\n').trim();
      const thinking = thinkingParts.join('\n\n').trim() || undefined;
      if (!content && !thinking && attachmentIds.length === 0) continue;

      messages.push({
        role,
        content,
        thinking,
        timestamp: msg.created_at,
        attachmentIds,
      });
    }

    if (messages.length === 0) return null;

    return {
      id: chatId,
      platform: 'claude',
      title: conv.name?.trim() || document.title.replace(/\s*-\s*Claude$/, '') || 'Claude Conversation',
      url: window.location.href,
      model: conv.model,
      createdAt: conv.created_at,
      updatedAt: conv.updated_at,
      messages,
      attachments,
    };
  } catch {
    return null;
  }
}

async function extractViaDom(chatId: string): Promise<ChatExport> {
  const td = createTurndown();
  const messages: ChatMessage[] = [];
  const attachments: ExtractedAttachment[] = [];

  const turns = Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="user-message"], .font-claude-response, .font-claude-message'),
  );

  for (let i = 0; i < turns.length; i++) {
    const el = turns[i];
    const isUser = el.matches('[data-testid="user-message"]');
    const role = isUser ? 'user' : 'assistant';

    const attachmentIds: string[] = [];
    const imgs = Array.from(el.querySelectorAll<HTMLImageElement>('img'));
    for (let j = 0; j < imgs.length; j++) {
      const img = imgs[j];
      if (!img.src || (img.naturalWidth > 0 && img.naturalWidth < 40)) continue;
      const att = await fetchAttachment(img.src, `claude-dom-${i}-${j}`, img.alt || undefined);
      if (att) {
        attachments.push(att);
        attachmentIds.push(att.id);
      }
    }

    const content = td.turndown(el.innerHTML).trim();
    if (!content && attachmentIds.length === 0) continue;
    messages.push({ role, content, attachmentIds });
  }

  return {
    id: chatId,
    platform: 'claude',
    title: document.title.replace(/\s*-\s*Claude$/, '').trim() || 'Claude Conversation',
    url: window.location.href,
    messages,
    attachments,
  };
}

export async function extractClaude(): Promise<ChatExport> {
  const chatId = getChatIdFromUrl() ?? `claude-${Date.now()}`;
  const apiResult = await extractViaApi(chatId);
  if (apiResult) return apiResult;
  return extractViaDom(chatId);
}
