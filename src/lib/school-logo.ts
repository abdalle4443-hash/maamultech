/**
 * Phase 7 (item 10) — school logo as a data URL, loaded once per file and
 * cached in memory. The logo file itself lives in the uploaded-files store
 * (see backend.uploadFile); `state.school.logoFileId` points at it.
 */
import { downloadFile } from "@/lib/backend";

let cache: { fileId: string; dataUrl: string } | null = null;

export async function getSchoolLogoDataUrl(
  fileId: string | null | undefined,
): Promise<string | null> {
  if (!fileId) return null;
  if (cache?.fileId === fileId) return cache.dataUrl;
  try {
    const f = await downloadFile(fileId);
    const dataUrl = `data:${f.mime};base64,${f.data}`;
    cache = { fileId, dataUrl };
    return dataUrl;
  } catch {
    return null;
  }
}

export function clearSchoolLogoCache() {
  cache = null;
}
