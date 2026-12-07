import type { ChatExport, Platform } from '../types';
import { extractChatGPT } from './chatgpt';
import { extractClaude } from './claude';
import { extractGemini } from './gemini';

export function detectPlatform(hostname = window.location.hostname): Platform | null {
  if (hostname === 'chatgpt.com' || hostname === 'chat.openai.com') return 'chatgpt';
  if (hostname === 'claude.ai') return 'claude';
  if (hostname === 'gemini.google.com') return 'gemini';
  return null;
}

export function getCurrentChatId(): string | null {
  const platform = detectPlatform();
  const path = window.location.pathname;
  switch (platform) {
    case 'chatgpt':
      return path.match(/\/c\/([a-zA-Z0-9-]+)/)?.[1] ?? null;
    case 'claude':
      return path.match(/\/chat\/([a-zA-Z0-9-]+)/)?.[1] ?? null;
    case 'gemini':
      return path.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/)?.[1] ?? null;
    default:
      return null;
  }
}

export async function extractCurrentChat(): Promise<ChatExport> {
  const platform = detectPlatform();
  switch (platform) {
    case 'chatgpt':
      return extractChatGPT();
    case 'claude':
      return extractClaude();
    case 'gemini':
      return extractGemini();
    default:
      throw new Error(`Unsupported site: ${window.location.hostname}`);
  }
}
