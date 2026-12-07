import { DEFAULT_SETTINGS, type ExportSettings } from '../types';

const STORAGE_KEY = 'export_settings';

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
