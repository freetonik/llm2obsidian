export type Platform = 'chatgpt' | 'claude' | 'gemini';

export interface ExtractedAttachment {
  id: string;
  filename: string;
  mimeType: string;
  /** Base64-encoded binary payload (without data: prefix) */
  dataBase64: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  timestamp?: string;
  /** Attachment IDs referenced by this message */
  attachmentIds: string[];
}

export interface ChatExport {
  id: string;
  platform: Platform;
  title: string;
  url: string;
  model?: string;
  createdAt?: string;
  updatedAt?: string;
  messages: ChatMessage[];
  attachments: ExtractedAttachment[];
}

export interface ExportSettings {
  /** Subfolder inside the Obsidian vault for chat notes */
  notesFolder: string;
  /** Subfolder inside the Obsidian vault for binary attachments */
  attachmentsFolder: string;
  /** Comma-separated extra tags appended to frontmatter */
  extraTags: string;
  /** Optional Obsidian vault name for obsidian://open (defaults to active vault) */
  obsidianVaultName: string;
  /** Use Obsidian callouts (> [!quote] User) vs plain headings (## User) */
  useCallouts: boolean;
  /** Include collapsible thinking/reasoning blocks when available */
  includeThinking: boolean;
  /** Prefix filenames with YYYY-MM-DD */
  datePrefix: boolean;
}

export const DEFAULT_SETTINGS: ExportSettings = {
  notesFolder: '',
  attachmentsFolder: 'Attachments',
  extraTags: '',
  obsidianVaultName: '',
  useCallouts: false,
  includeThinking: true,
  datePrefix: true,
};

export interface ExtractResponse {
  ok: true;
  data: ChatExport;
}

export interface ExtractErrorResponse {
  ok: false;
  error: string;
}

export type ContentMessage = { type: 'EXTRACT_CHAT' } | { type: 'GET_CHAT_ID' };
export type ContentResponse = ExtractResponse | ExtractErrorResponse;
export type ChatIdResponse = { chatId: string | null };
