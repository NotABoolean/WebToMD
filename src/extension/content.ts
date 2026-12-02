/**
 * Adaptador Gecko MV3 — content script (Fase 3).
 *
 * Inyectado en la pestaña activa por `background.ts` vía
 * `browser.scripting.executeScript({ files: ['content.js'] })`.
 *
 * - Lee la selección actual (`window.getSelection()`) o el DOM completo.
 * - Llama a `src/core/extractor.ts` + `src/core/markdown.ts` (núcleo puro).
 * - NO muta el document activo (el núcleo opera sobre clones).
 * - Devuelve `ExtensionResponse` tipado (`src/shared/types.ts`).
 * - Muestra un toast discreto (2 s) construido con `document.createElement`
 *   + `textContent`, SIN inyectar HTML crudo, aislado
 *   con Shadow DOM, estilos inline; se auto-elimina a los 2000 ms.
 *
 * Registra en `globalThis`:
 * - `__webtomdHandleMessage(ExtensionMessage): ExtensionResponse`
 * - `__webtomdShowToast(payload): void`
 * - `__webtomdExtractAndConvert(settings): ExtractionResult`
 */
import { extractContent } from '../core/extractor.js';
import { convertToMarkdown } from '../core/markdown.js';
import { buildMarkdownFilename } from '../core/filename.js';
import type {
  ExtensionMessage,
  ExtensionResponse,
  ExtractionFailure,
  ExtractionResult,
  ExtractionSuccess,
  MarkdownMetadata,
  WebToMDSettings,
} from '../shared/types.js';

/** Constante por defecto (Fase 3 no toca `src/shared/types.ts`). */
const DEFAULT_SETTINGS_FALLBACK: Readonly<WebToMDSettings> = {
  mode: 'article',
  includeLinks: true,
  includeImages: true,
};

const TOAST_DURATION_MS = 2000;
const TOAST_HOST_ATTR = 'data-webtomd-toast';

type ToastVariant = 'success' | 'error';

/* ------------------------------------------------------------------ */
/* Extracción + conversión (núcleo puro)                               */
/* ------------------------------------------------------------------ */

function failure(message: string, code: ExtractionFailure['code'] = 'UNKNOWN_ERROR'): ExtractionFailure {
  return { ok: false, code, message };
}

/** ¿Selección no vacía? No muta la selección. */
function hasActiveSelection(selection: Selection | null): boolean {
  if (selection === null) return false;
  if (selection.rangeCount === 0) return false;
  if (selection.toString().trim() !== '') return true;
  // nodos sin texto (imágenes...) seleccionados
  for (let i = 0; i < selection.rangeCount; i += 1) {
    const frag = selection.getRangeAt(i).cloneContents();
    if (frag.childNodes.length > 0) return true;
  }
  return false;
}

/** Extrae la selección actual o el DOM completo y convierte a Markdown. */
export function extractAndConvert(settings?: Partial<WebToMDSettings>): ExtractionResult {
  try {
    const cfg: WebToMDSettings = {
      mode: settings?.mode === 'full' ? 'full' : DEFAULT_SETTINGS_FALLBACK.mode,
      includeLinks: settings?.includeLinks ?? DEFAULT_SETTINGS_FALLBACK.includeLinks,
      includeImages: settings?.includeImages ?? DEFAULT_SETTINGS_FALLBACK.includeImages,
    };

    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    const selected = hasActiveSelection(selection);
    const capturedAt = new Date().toISOString();

    const extracted = extractContent(document, {
      mode: cfg.mode,
      selection: selected ? selection : null,
      capturedAt,
    });

    // contenido vacío -> resultado controlado
    if (extracted.html.trim() === '' && extracted.textContent.trim() === '') {
      return failure('No se encontró contenido extraíble.', 'EMPTY_CONTENT');
    }

    const markdown = convertToMarkdown(extracted.html, {
      metadata: extracted.metadata,
      includeLinks: cfg.includeLinks,
      includeImages: cfg.includeImages,
    });

    if (markdown.trim() === '') {
      return failure('No se encontró contenido extraíble.', 'EMPTY_CONTENT');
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
    return failure(`Error inesperado al extraer/convertir: ${message}`, 'UNKNOWN_ERROR');
  }
}

/* ------------------------------------------------------------------ */
/* Toast seguro (sin inyectar HTML; Shadow DOM; auto-cierre 2000 ms)       */
/* ------------------------------------------------------------------ */

const TOAST_STYLE = `
  :host { all: initial; }
  .webtomd-toast {
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2147483647;
    max-width: 360px;
    padding: 10px 14px;
    border-radius: 8px;
    box-sizing: border-box;
    font: 13px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
    color: #fff;
    background: #1f2937;
    box-shadow: 0 4px 14px rgba(0,0,0,.25);
    pointer-events: none;
    opacity: .97;
  }
  .webtomd-toast--success { background: #065f46; }
  .webtomd-toast--error { background: #991b1b; }
`;

/** Muestra un toast discreto. Sólo APIs seguras DOM. No inyectar HTML. */
export function showToast(
  message: string,
  variant: ToastVariant = 'success',
  durationMs: number = TOAST_DURATION_MS,
): void {
  try {
    const doc = document;
    if (doc === undefined || doc.body === null) return;

    const host = doc.createElement('div');
    host.setAttribute(TOAST_HOST_ATTR, '');
    // aislar de estilos del host
    host.style.position = 'fixed';
    host.style.zIndex = '2147483647';
    host.style.top = '0';
    host.style.right = '0';
    host.style.pointerEvents = 'none';

    const shadow = host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = TOAST_STYLE; // no inyectar HTML

    const box = doc.createElement('div');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.className = variant === 'error' ? 'webtomd-toast webtomd-toast--error' : 'webtomd-toast webtomd-toast--success';

    const text = doc.createElement('span');
    text.textContent = message; // siempre textContent, nunca inyectar HTML

    box.appendChild(text);
    shadow.appendChild(style);
    shadow.appendChild(box);

    // quitar toasts previos de WebToMD
    doc.querySelectorAll(`[${TOAST_HOST_ATTR}]`).forEach((el) => el.remove());

    doc.body.appendChild(host);

    const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : TOAST_DURATION_MS;
    window.setTimeout(() => {
      host.remove();
    }, ms);
  } catch {
    /* el toast nunca debe romper la página anfitriona */
  }
}

/* ------------------------------------------------------------------ */
/* Mensajes (`src/shared/types.ts`)                                    */
/* ------------------------------------------------------------------ */

/** Procesa `ExtensionMessage` -> `ExtensionResponse`. */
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
      // delega a extracción con settings por defecto; no duplica lógica
      const result = extractAndConvert(undefined);
      return { type: 'EXTRACT_RESULT', result };
    }
    case 'GET_SETTINGS':
    case 'UPDATE_SETTINGS':
      // persistencia de settings es responsabilidad del adaptador; ACK seguro
      return { type: 'ACK', ok: true };
    default:
      return { type: 'ACK', ok: false };
  }
}

/* ------------------------------------------------------------------ */
/* Registro para `background.ts` (executeScript func)                  */
/* ------------------------------------------------------------------ */

const globalScope = globalThis as unknown as Record<string, unknown>;

globalScope.__webtomdHandleMessage = (message: ExtensionMessage): ExtensionResponse => {
  try {
    return handleMessage(message);
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    return { type: 'EXTRACT_RESULT', result: failure(messageText, 'UNKNOWN_ERROR') };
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
