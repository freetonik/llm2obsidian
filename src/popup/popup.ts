import { formatForObsidian, type FormattedNote } from '../formatter/obsidian';
import { getRecordedExport, getSettings, recordExport, saveSettings } from '../storage/settings';
import {
  downloadNoteFallback,
  ensureReadWritePermission,
  findExistingNoteByChatId,
  getVaultHandle,
  hasReadPermission,
  writeNoteToVault,
} from '../storage/vault';
import type { ContentMessage, ContentResponse, ExportSettings } from '../types';

const platformBadge = document.getElementById('platform-badge') as HTMLSpanElement;
const vaultStatus = document.getElementById('vault-status') as HTMLDivElement;
const connectVaultBtn = document.getElementById('connect-vault') as HTMLButtonElement;
const attachmentsFolderInput = document.getElementById('attachments-folder') as HTMLInputElement;
const extraTagsInput = document.getElementById('extra-tags') as HTMLInputElement;
const obsidianVaultInput = document.getElementById('obsidian-vault') as HTMLInputElement;
const datePrefixInput = document.getElementById('date-prefix') as HTMLInputElement;
const includeThinkingInput = document.getElementById('include-thinking') as HTMLInputElement;
const useCalloutsInput = document.getElementById('use-callouts') as HTMLInputElement;
const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;
const copyBtn = document.getElementById('copy-btn') as HTMLButtonElement;
const existingNoteEl = document.getElementById('existing-note') as HTMLDivElement;
const feedbackEl = document.getElementById('feedback') as HTMLDivElement;

function buildObsidianUrl(filename: string, vaultName: string): string {
  const noteNameNoExt = filename.replace(/\.md$/, '');
  return vaultName
    ? `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(noteNameNoExt)}`
    : `obsidian://open?file=${encodeURIComponent(noteNameNoExt)}`;
}

function showFeedback(text: string, type: 'ok' | 'err', obsidianUrl?: string) {
  feedbackEl.textContent = text;
  feedbackEl.className = `feedback ${type}`;
  if (obsidianUrl) {
    feedbackEl.appendChild(document.createElement('br'));
    const link = document.createElement('a');
    link.href = obsidianUrl;
    link.textContent = 'Open in Obsidian';
    link.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: obsidianUrl });
    });
    feedbackEl.appendChild(link);
  }
  feedbackEl.hidden = false;
}

function detectPlatformLabel(url?: string): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (host === 'chatgpt.com' || host === 'chat.openai.com') return 'ChatGPT';
    if (host === 'claude.ai') return 'Claude';
    if (host === 'gemini.google.com') return 'Gemini';
    return null;
  } catch {
    return null;
  }
}

function getChatIdFromTabUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'chatgpt.com' || hostname === 'chat.openai.com') {
      return pathname.match(/\/c\/([a-zA-Z0-9-]+)/)?.[1] ?? null;
    }
    if (hostname === 'claude.ai') {
      return pathname.match(/\/chat\/([a-zA-Z0-9-]+)/)?.[1] ?? null;
    }
    if (hostname === 'gemini.google.com') {
      return pathname.match(/\/(?:app|gem\/[^/]+)\/([a-zA-Z0-9_-]+)/)?.[1] ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

let cachedVaultHandle: FileSystemDirectoryHandle | null = null;
let defaultExportLabel = 'Export to Obsidian';

function showExistingBanner(filename: string, vaultName: string) {
  existingNoteEl.replaceChildren();
  const label = document.createElement('span');
  label.textContent = `Already saved: ${filename}`;
  label.title = filename;

  const link = document.createElement('a');
  const url = buildObsidianUrl(filename, vaultName);
  link.href = url;
  link.textContent = 'Open';
  link.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url });
  });

  existingNoteEl.append(label, link);
  existingNoteEl.hidden = false;
  defaultExportLabel = 'Update Existing Note';
  exportBtn.textContent = defaultExportLabel;
}

async function init() {
  const settings = await getSettings();
  attachmentsFolderInput.value = settings.attachmentsFolder;
  extraTagsInput.value = settings.extraTags;
  obsidianVaultInput.value = settings.obsidianVaultName;
  datePrefixInput.checked = settings.datePrefix;
  includeThinkingInput.checked = settings.includeThinking;
  useCalloutsInput.checked = settings.useCallouts;

  cachedVaultHandle = await getVaultHandle();
  if (cachedVaultHandle) {
    vaultStatus.textContent = `Folder: ${cachedVaultHandle.name}`;
    vaultStatus.classList.add('connected');
  } else {
    vaultStatus.textContent = 'No folder (will download)';
    vaultStatus.classList.remove('connected');
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const label = detectPlatformLabel(tab?.url);
  if (label) {
    platformBadge.textContent = label;
    platformBadge.classList.add('ready');
  } else {
    platformBadge.textContent = 'Unsupported tab';
    exportBtn.disabled = true;
    copyBtn.disabled = true;
    return;
  }

  // Check if this chat already exists in the connected folder (or local export index)
  const chatId = getChatIdFromTabUrl(tab?.url);
  if (cachedVaultHandle && chatId) {
    let existing: string | null = null;
    if (await hasReadPermission(cachedVaultHandle)) {
      existing = await findExistingNoteByChatId(cachedVaultHandle, chatId);
    }
    if (!existing) {
      existing = await getRecordedExport(chatId);
    }
    if (existing) {
      showExistingBanner(existing, settings.obsidianVaultName);
    }
  }
}

const persistSettings = () =>
  saveSettings({
    notesFolder: '',
    attachmentsFolder: attachmentsFolderInput.value.trim() || 'Attachments',
    extraTags: extraTagsInput.value.trim(),
    obsidianVaultName: obsidianVaultInput.value.trim(),
    datePrefix: datePrefixInput.checked,
    includeThinking: includeThinkingInput.checked,
    useCallouts: useCalloutsInput.checked,
  });

attachmentsFolderInput.addEventListener('change', persistSettings);
extraTagsInput.addEventListener('change', persistSettings);
obsidianVaultInput.addEventListener('change', persistSettings);
datePrefixInput.addEventListener('change', persistSettings);
includeThinkingInput.addEventListener('change', persistSettings);
useCalloutsInput.addEventListener('change', persistSettings);

connectVaultBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

async function extractAndFormat(
  settings: ExportSettings,
): Promise<{ formatted: FormattedNote; chatId: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab found.');

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['content.js'],
  });

  const response = (await chrome.tabs.sendMessage(tab.id, {
    type: 'EXTRACT_CHAT',
  } satisfies ContentMessage)) as ContentResponse | undefined;

  if (!response) {
    throw new Error('Could not reach the page. Try refreshing the chat tab.');
  }
  if (!response.ok) {
    throw new Error(response.error);
  }

  return {
    formatted: formatForObsidian(response.data, settings),
    chatId: response.data.id,
  };
}

function setBusy(busy: boolean, label?: string) {
  exportBtn.disabled = busy;
  copyBtn.disabled = busy;
  exportBtn.textContent = busy && label ? label : defaultExportLabel;
}

exportBtn.addEventListener('click', async () => {
  setBusy(true, 'Exporting...');
  feedbackEl.hidden = true;

  try {
    // Request vault write permission immediately while user activation is active,
    // before any async tab messaging drops the gesture token.
    const vaultHandle = cachedVaultHandle ?? (await getVaultHandle());
    if (vaultHandle) {
      const granted = await ensureReadWritePermission(vaultHandle);
      if (!granted) {
        throw new Error('Vault write permission was not granted.');
      }
    }

    const settings = await persistSettings();
    const { formatted, chatId } = await extractAndFormat(settings);
    const attCount = formatted.attachments.length;
    const attSuffix = attCount > 0 ? ` (+${attCount} attachment${attCount > 1 ? 's' : ''})` : '';

    if (vaultHandle) {
      const result = await writeNoteToVault(vaultHandle, formatted, settings, chatId);
      await recordExport(chatId, result.filename);
      const verb = result.status === 'updated' ? 'Updated existing note' : 'Created note';
      const obsidianUrl = buildObsidianUrl(result.filename, settings.obsidianVaultName);
      showExistingBanner(result.filename, settings.obsidianVaultName);
      showFeedback(`${verb}: ${result.filename}${attSuffix}`, 'ok', obsidianUrl);
    } else {
      const kind = await downloadNoteFallback(formatted, settings);
      showFeedback(
        `Downloaded ${kind === 'zip' ? 'archive' : 'note'}: ${formatted.noteFilename}${attSuffix}`,
        'ok',
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showFeedback(msg, 'err');
  } finally {
    setBusy(false);
  }
});

copyBtn.addEventListener('click', async () => {
  setBusy(true, 'Copying...');
  feedbackEl.hidden = true;

  try {
    const settings = await persistSettings();
    const { formatted } = await extractAndFormat(settings);
    await navigator.clipboard.writeText(formatted.markdown);
    const attNote =
      formatted.attachments.length > 0
        ? ` (${formatted.attachments.length} attachment${formatted.attachments.length > 1 ? 's' : ''} not copied)`
        : '';
    showFeedback(`Copied Markdown to clipboard${attNote}.`, 'ok');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showFeedback(msg, 'err');
  } finally {
    setBusy(false);
  }
});

init();
