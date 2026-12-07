import { extractCurrentChat, getCurrentChatId } from './extractors';
import type { ChatIdResponse, ContentMessage, ContentResponse } from './types';

chrome.runtime.onMessage.addListener(
  (
    message: ContentMessage,
    _sender,
    sendResponse: (res: ContentResponse | ChatIdResponse) => void,
  ) => {
    if (message?.type === 'GET_CHAT_ID') {
      sendResponse({ chatId: getCurrentChatId() });
      return false;
    }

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
