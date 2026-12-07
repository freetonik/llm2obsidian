import JSZip from 'jszip';
import type { FormattedNote } from '../formatter/obsidian';
import type { ExportSettings } from '../types';

const DB_NAME = 'ai-chats-exporter-db';
const STORE_NAME = 'handles';
const VAULT_KEY = 'obsidian-vault';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveVaultHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, VAULT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getVaultHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDb();
  const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(VAULT_KEY);
    req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return handle;
}

export async function clearVaultHandle(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(VAULT_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

interface PermissionCapableHandle extends FileSystemDirectoryHandle {
  queryPermission(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

export async function hasReadPermission(
  handle: FileSystemDirectoryHandle,
): Promise<boolean> {
  const permHandle = handle as PermissionCapableHandle;
  return (await permHandle.queryPermission({ mode: 'read' })) === 'granted';
}

export async function ensureReadWritePermission(
  handle: FileSystemDirectoryHandle,
): Promise<boolean> {
  const permHandle = handle as PermissionCapableHandle;
  const opts = { mode: 'readwrite' as const };
  if ((await permHandle.queryPermission(opts)) === 'granted') return true;
  if ((await permHandle.requestPermission(opts)) === 'granted') return true;
  return false;
}

async function getOrCreateSubdir(
  root: FileSystemDirectoryHandle,
  relativePath: string,
): Promise<FileSystemDirectoryHandle> {
  const parts = relativePath
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  return dir;
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function writeFileToDir(
  dir: FileSystemDirectoryHandle,
  filename: string,
  data: string | Uint8Array<ArrayBuffer>,
): Promise<void> {
  const fileHandle = await dir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

export async function findExistingNoteByChatId(
  dir: FileSystemDirectoryHandle,
  chatId: string,
): Promise<string | null> {
  if (!chatId) return null;
  const escaped = chatId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const needle = `chat_id: "${escaped}"`;
  const dirIter = dir as unknown as {
    values(): AsyncIterableIterator<FileSystemHandle>;
  };

  for await (const entry of dirIter.values()) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.md')) continue;
    try {
      const file = await (entry as FileSystemFileHandle).getFile();
      const head = await file.slice(0, 1024).text();
      if (head.startsWith('---') && head.includes(needle)) {
        return entry.name;
      }
    } catch {
      // Ignore unreadable files
    }
  }
  return null;
}

export async function writeNoteToVault(
  vaultHandle: FileSystemDirectoryHandle,
  note: FormattedNote,
  settings: ExportSettings,
  chatId?: string,
): Promise<{ status: 'created' | 'updated'; filename: string }> {
  const notesDir = await getOrCreateSubdir(vaultHandle, settings.notesFolder);

  let targetFilename = note.noteFilename;
  let existed = false;

  try {
    await notesDir.getFileHandle(targetFilename, { create: false });
    existed = true;
  } catch {
    if (chatId) {
      const matched = await findExistingNoteByChatId(notesDir, chatId);
      if (matched) {
        targetFilename = matched;
        existed = true;
      }
    }
  }

  await writeFileToDir(notesDir, targetFilename, note.markdown);

  if (note.attachments.length > 0) {
    const attDir = await getOrCreateSubdir(vaultHandle, settings.attachmentsFolder);
    for (const att of note.attachments) {
      await writeFileToDir(attDir, att.vaultFilename, base64ToUint8Array(att.dataBase64));
    }
  }

  return { status: existed ? 'updated' : 'created', filename: targetFilename };
}

export async function downloadNoteFallback(
  note: FormattedNote,
  settings: ExportSettings,
): Promise<'md' | 'zip'> {
  if (note.attachments.length === 0) {
    const blob = new Blob([note.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    await chrome.downloads.download({
      url,
      filename: note.noteFilename,
      saveAs: false,
    });
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'md';
  }

  const zip = new JSZip();
  const notesDir = settings.notesFolder.replace(/^\/+|\/+$/g, '');
  const attDir = settings.attachmentsFolder.replace(/^\/+|\/+$/g, '');

  const notePath = notesDir ? `${notesDir}/${note.noteFilename}` : note.noteFilename;
  zip.file(notePath, note.markdown);

  for (const att of note.attachments) {
    const attPath = attDir ? `${attDir}/${att.vaultFilename}` : att.vaultFilename;
    zip.file(attPath, base64ToUint8Array(att.dataBase64));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const zipName = note.noteFilename.replace(/\.md$/, '.zip');
  await chrome.downloads.download({
    url,
    filename: zipName,
    saveAs: false,
  });
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'zip';
}
