import type { ChatExport, ChatMessage, ExtractedAttachment } from '../types';
import { createTurndown } from './turndown';
import { fetchAttachment } from './utils';

function getChatIdFromUrl(): string {
  const match = window.location.pathname.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : `gemini-${Date.now()}`;
}

export async function extractGemini(): Promise<ChatExport> {
  const td = createTurndown();
  const messages: ChatMessage[] = [];
  const attachments: ExtractedAttachment[] = [];

  // Gemini renders conversation turns inside user-query and model-response custom elements
  const turnNodes = Array.from(
    document.querySelectorAll<HTMLElement>('user-query, model-response'),
  );

  for (let i = 0; i < turnNodes.length; i++) {
    const node = turnNodes[i];
    const isUser = node.tagName.toLowerCase() === 'user-query';
    const role = isUser ? 'user' : 'assistant';

    const attachmentIds: string[] = [];
    const imgs = Array.from(node.querySelectorAll<HTMLImageElement>('img'));
    for (let j = 0; j < imgs.length; j++) {
      const img = imgs[j];
      if (!img.src) continue;
      // Skip tiny UI icons/avatars
      if (img.naturalWidth > 0 && img.naturalWidth < 48) continue;
      if (img.src.startsWith('data:image/svg+xml')) continue;

      const att = await fetchAttachment(img.src, `gemini-${i}-${j}`, img.alt || undefined);
      if (att) {
        attachments.push(att);
        attachmentIds.push(att.id);
      }
    }

    let thinking: string | undefined;
    if (!isUser) {
      const thoughtEl = node.querySelector<HTMLElement>('model-thoughts, .thoughts-content');
      if (thoughtEl) {
        thinking = td.turndown(thoughtEl.innerHTML).trim() || undefined;
      }
    }

    const bodyEl = isUser
      ? node.querySelector<HTMLElement>('.query-text, [data-test-id="user-query"]') ?? node
      : node.querySelector<HTMLElement>('message-content, .model-response-text, .markdown') ?? node;

    const content = td.turndown(bodyEl.innerHTML).trim();
    if (!content && !thinking && attachmentIds.length === 0) continue;

    messages.push({
      role,
      content,
      thinking,
      attachmentIds,
    });
  }

  // Try to grab the active conversation title from the sidebar or document title
  const activeSidebarTitle = document
    .querySelector<HTMLElement>('.conversation.selected .conversation-title, [aria-current="page"]')
    ?.textContent?.trim();

  const title =
    activeSidebarTitle ||
    document.title.replace(/\s*-\s*Google Gemini$/, '').replace(/^Gemini$/, '').trim() ||
    'Gemini Conversation';

  return {
    id: getChatIdFromUrl(),
    platform: 'gemini',
    title,
    url: window.location.href,
    messages,
    attachments,
  };
}
