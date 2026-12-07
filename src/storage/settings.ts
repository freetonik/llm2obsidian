import { DEFAULT_SETTINGS, type ExportSettings } from '../types';

const STORAGE_KEY = 'export_settings';
const EXPORTED_INDEX_KEY = 'exported_notes_index';

export async function getSettings(): Promise<ExportSettings> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return { ...DEFAULT_SETTINGS, ...(result[STORAGE_KEY] as Partial<ExportSettings> | undefined) };
}

export async function saveSettings(partial: Partial<ExportSettings>): Promise<ExportSettings> {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function getRecordedExport(chatId: string): Promise<string | null> {
  const result = await chrome.storage.local.get(EXPORTED_INDEX_KEY);
  const map = (result[EXPORTED_INDEX_KEY] as Record<string, string> | undefined) ?? {};
  return map[chatId] ?? null;
}

export async function recordExport(chatId: string, filename: string): Promise<void> {
  const result = await chrome.storage.local.get(EXPORTED_INDEX_KEY);
  const map = (result[EXPORTED_INDEX_KEY] as Record<string, string> | undefined) ?? {};
  map[chatId] = filename;
  await chrome.storage.local.set({ [EXPORTED_INDEX_KEY]: map });
}
