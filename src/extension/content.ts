/**
 * Adaptador Gecko MV3 — content script.
 *
 * Inyectado bajo demanda en la pestaña activa por `tab-bridge.ts`.
 * Delega la extracción/conversión al núcleo puro (`src/core/`), la muestra
 * de notificaciones a `./toast.ts` y expone los puntos de entrada en `globalThis`.
 */
import { extractContent } from '../core/extractor.js';
import { buildMarkdownFilename } from '../core/filename.js';
import { convertToMarkdown } from '../core/markdown.js';
import { hasSelection } from '../core/selection.js';
import { normalizeSettings } from '../shared/settings.js';
import { createExtractionFailure } from '../shared/types.js';
import type {
  ExtensionMessage,
  ExtensionResponse,
  ExtractionResult,
  ExtractionSuccess,
  MarkdownMetadata,
  WebToMDSettings,
} from '../shared/types.js';
import { TOAST_DURATION_MS, showToast } from './toast.js';
import type { ToastVariant } from './toast.js';

export { showToast };

/**
 * Extrae la selección actual (si no está vacía) o el documento completo y
 * lo convierte en Markdown con frontmatter y estadísticas.
 */
export function extractAndConvert(settings?: Partial<WebToMDSettings>): ExtractionResult {
  try {
    const cfg = normalizeSettings(settings);
    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    const selected = hasSelection(selection);
    const capturedAt = new Date().toISOString();

    const extracted = extractContent(document, {
      mode: cfg.mode,
      selection: selected ? selection : null,
      capturedAt,
    });

    if (extracted.html.trim() === '' && extracted.textContent.trim() === '') {
      return createExtractionFailure('EMPTY_CONTENT', 'No se encontró contenido extraíble.');
    }

    const markdown = convertToMarkdown(extracted.html, {
      metadata: extracted.metadata,
      includeLinks: cfg.includeLinks,
      includeImages: cfg.includeImages,
    });

    if (markdown.trim() === '') {
      return createExtractionFailure('EMPTY_CONTENT', 'No se encontró contenido extraíble.');
    }

    const characters = markdown.length;
    const estimatedTokens = Math.ceil(characters / 4);
    const filename = buildMarkdownFilename(extracted.metadata.title, new Date(capturedAt));
    const metadata: MarkdownMetadata = { ...extracted.metadata };

    const result: ExtractionSuccess = {
      ok: true,
      markdown,
      filename,
      metadata,
      stats: { characters, estimatedTokens },
      usedSelection: extracted.usedSelection,
    };
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return createExtractionFailure(
      'UNKNOWN_ERROR',
      `Error inesperado al extraer/convertir: ${message}`,
    );
  }
}

/** Procesa mensajes tipados enviados desde el background mediante `executeScript`. */
export function handleMessage(message: ExtensionMessage): ExtensionResponse {
  switch (message.type) {
    case 'EXTRACT_AND_CONVERT': {
      const result = extractAndConvert(message.settings);
      return { type: 'EXTRACT_RESULT', result };
    }
    case 'SHOW_TOAST': {
      showToast(message.message, message.variant, message.durationMs ?? TOAST_DURATION_MS);
      return { type: 'ACK', ok: true };
    }
    case 'TRIGGER_ACTION': {
      const result = extractAndConvert(undefined);
      return { type: 'EXTRACT_RESULT', result };
    }
    default:
      return { type: 'ACK', ok: false };
  }
}

/* ------------------------------------------------------------------ */
/* Registro de hooks globales invocados por `tab-bridge.ts`            */
/* ------------------------------------------------------------------ */

const globalScope = globalThis as unknown as Record<string, unknown>;

globalScope.__webtomdHandleMessage = (message: ExtensionMessage): ExtensionResponse => {
  try {
    return handleMessage(message);
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    return {
      type: 'EXTRACT_RESULT',
      result: createExtractionFailure('UNKNOWN_ERROR', messageText),
    };
  }
};

globalScope.__webtomdExtractAndConvert = (settings?: Partial<WebToMDSettings>): ExtractionResult =>
  extractAndConvert(settings);

globalScope.__webtomdShowToast = (payload: unknown): void => {
  const p = (payload ?? {}) as { message?: unknown; variant?: unknown; durationMs?: unknown };
  const message = typeof p.message === 'string' ? p.message : String(p.message ?? '');
  const variant: ToastVariant = p.variant === 'error' ? 'error' : 'success';
  const durationMs = typeof p.durationMs === 'number' ? p.durationMs : TOAST_DURATION_MS;
  showToast(message, variant, durationMs);
};
