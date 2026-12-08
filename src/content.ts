import { extractCurrentChat } from './extractors';
import type { ContentMessage, ContentResponse } from './types';

const win = window as unknown as { __llm2obsidianLoaded?: boolean };

if (!win.__llm2obsidianLoaded) {
  win.__llm2obsidianLoaded = true;

  chrome.runtime.onMessage.addListener(
    (message: ContentMessage, _sender, sendResponse: (res: ContentResponse) => void) => {
      if (message?.type !== 'EXTRACT_CHAT') return false;

      extractCurrentChat()
        .then((data) => {
          if (data.messages.length === 0) {
            sendResponse({
              ok: false,
              error: 'No messages found on this page. Open a conversation first.',
            });
            return;
          }
          sendResponse({ ok: true, data });
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          sendResponse({ ok: false, error: msg });
        });

      return true; // Keep message channel open for async response
    },
  );
}
