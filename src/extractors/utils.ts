import type { ExtractedAttachment } from '../types';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/json': 'json',
};

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'untitled';
}

export function extFromMime(mimeType: string): string {
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_TO_EXT[clean] ?? 'bin';
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function fetchAttachment(
  url: string,
  id: string,
  preferredName?: string,
  headers?: Record<string, string>,
): Promise<ExtractedAttachment | null> {
  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) return null;

    const blob = await res.blob();
    if (blob.size === 0) return null;

    const mimeType = blob.type || res.headers.get('content-type') || 'application/octet-stream';
    const ext = extFromMime(mimeType);
    const baseName = preferredName ? sanitizeFilename(preferredName) : id;
    const filename = baseName.includes('.') ? baseName : `${baseName}.${ext}`;
    const dataBase64 = await blobToBase64(blob);

    return {
      id,
      filename,
      mimeType,
      dataBase64,
    };
  } catch {
    return null;
  }
}
