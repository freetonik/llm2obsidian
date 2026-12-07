import { formatForObsidian } from '../formatter/obsidian';
import { getSettings, saveSettings } from '../storage/settings';
import {
  downloadNoteFallback,
  ensureReadWritePermission,
  getVaultHandle,
  writeNoteToVault,
} from '../storage/vault';
import type { ContentMessage, ContentResponse } from '../types';

const platformBadge = document.getElementById('platform-badge') as HTMLSpanElement;
const vaultStatus = document.getElementById('vault-status') as HTMLDivElement;
const connectVaultBtn = document.getElementById('connect-vault') as HTMLButtonElement;
const attachmentsFolderInput = document.getElementById('attachments-folder') as HTMLInputElement;
const datePrefixInput = document.getElementById('date-prefix') as HTMLInputElement;
const includeThinkingInput = document.getElementById('include-thinking') as HTMLInputElement;
const useCalloutsInput = document.getElementById('use-callouts') as HTMLInputElement;
const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;
const feedbackEl = document.getElementById('feedback') as HTMLDivElement;

function showFeedback(text: string, type: 'ok' | 'err') {
  feedbackEl.textContent = text;
  feedbackEl.className = `feedback ${type}`;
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

let cachedVaultHandle: FileSystemDirectoryHandle | null = null;

async function init() {
  const settings = await getSettings();
  attachmentsFolderInput.value = settings.attachmentsFolder;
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
  }
}

const persistSettings = () =>
  saveSettings({
    notesFolder: '',
    attachmentsFolder: attachmentsFolderInput.value.trim() || 'Attachments',
    datePrefix: datePrefixInput.checked,
    includeThinking: includeThinkingInput.checked,
    useCallouts: useCalloutsInput.checked,
  });

attachmentsFolderInput.addEventListener('change', persistSettings);
datePrefixInput.addEventListener('change', persistSettings);
includeThinkingInput.addEventListener('change', persistSettings);
useCalloutsInput.addEventListener('change', persistSettings);

connectVaultBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

exportBtn.addEventListener('click', async () => {
  exportBtn.disabled = true;
  exportBtn.textContent = 'Exporting...';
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
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab found.');

    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: 'EXTRACT_CHAT',
    } satisfies ContentMessage)) as ContentResponse | undefined;

    if (!response) {
      throw new Error('Could not reach the page. Try refreshing the chat tab.');
    }
    if (!response.ok) {
      throw new Error(response.error);
    }

    const formatted = formatForObsidian(response.data, settings);
    const attCount = formatted.attachments.length;
    const attSuffix = attCount > 0 ? ` (+${attCount} attachment${attCount > 1 ? 's' : ''})` : '';

    if (vaultHandle) {
      await writeNoteToVault(vaultHandle, formatted, settings);
      showFeedback(`Saved to ${vaultHandle.name}: ${formatted.noteFilename}${attSuffix}`, 'ok');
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
    exportBtn.disabled = false;
    exportBtn.textContent = 'Export Chat to Obsidian';
  }
});

init();
