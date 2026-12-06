/**
 * Descarga de archivos `.md` compatible con Gecko/Firefox MV3.
 */
import browser from 'webextension-polyfill';
import { buildMarkdownFilename } from '../core/filename.js';

export type DownloadOutcome = { ok: true } | { ok: false; reason: string };

/** Subconjunto mínimo necesario para disparar la descarga de un Markdown. */
export interface DownloadableMarkdown {
  markdown: string;
  filename: string;
  metadata: { title: string; url: string; capturedAt: string };
}

/** Tiempo máximo antes de revocar la Blob URL aunque el evento no se dispare. */
const BLOB_CLEANUP_TIMEOUT_MS = 60_000;

/**
 * Libera la `blobUrl` cuando Firefox completa o cancela la descarga,
 * manteniendo un temporizador de respaldo para no filtrar memoria.
 */
function scheduleBlobCleanup(downloadId: number, blobUrl: string): void {
  let cleaned = false;

  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      /* no-op */
    }
    try {
      browser.downloads.onChanged.removeListener(onChanged);
    } catch {
      /* no-op */
    }
  };

  const onChanged: Parameters<typeof browser.downloads.onChanged.addListener>[0] = (delta) => {
    if (delta.id !== downloadId) return;
    const state = delta.state?.current;
    if (state === 'complete' || state === 'interrupted') {
      cleanup();
    }
  };

  try {
    browser.downloads.onChanged.addListener(onChanged);
  } catch {
    /* si no se puede registrar el listener, el temporizador hará la limpieza */
  }

  globalThis.setTimeout(cleanup, BLOB_CLEANUP_TIMEOUT_MS);
}

/**
 * Inicia la descarga del documento Markdown como archivo `.md` UTF-8.
 *
 * Gecko rechaza `data:` URLs en `browser.downloads.download()`, por lo que es
 * obligatorio usar un `Blob` y `URL.createObjectURL()`.
 */
export async function downloadMarkdown(result: DownloadableMarkdown): Promise<DownloadOutcome> {
  const filename = result.filename || buildMarkdownFilename(result.metadata.title, new Date());
  const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const downloadId = await browser.downloads.download({
      url: blobUrl,
      filename,
      saveAs: false,
    });
    scheduleBlobCleanup(downloadId, blobUrl);
    return { ok: true };
  } catch (error) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      /* no-op */
    }
    const reason = error instanceof Error ? error.message : String(error);
    console.error('[WebToMD] downloadMarkdown error:', error);
    return { ok: false, reason };
  }
}
