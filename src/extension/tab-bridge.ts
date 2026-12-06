/**
 * Puente entre el background y la pestaña activa: validación de URL,
 * inyección perezosa de `content.js`, invocación de extracción y envío de toasts.
 */
import browser from 'webextension-polyfill';
import { createExtractionFailure } from '../shared/types.js';
import type {
  ExtensionMessage,
  ExtensionResponse,
  ExtractionFailure,
  ExtractionResult,
  OutputAction,
  WebToMDSettings,
} from '../shared/types.js';
import { isProtectedUrl } from '../shared/url.js';

export { isProtectedUrl };

const CONTENT_SCRIPT_FILE = 'content.js';

export interface ActiveTab {
  id: number;
  url: string | undefined;
}

/** Obtiene la pestaña activa de la última ventana enfocada, o `null` si no existe. */
export async function getActiveTab(): Promise<ActiveTab | null> {
  try {
    const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs[0];
    if (tab === undefined || tab.id === undefined) return null;
    return { id: tab.id, url: tab.url };
  } catch (error) {
    console.error('[WebToMD] getActiveTab error:', error);
    return null;
  }
}

function injectionFailed(error: unknown): ExtractionFailure {
  const message = error instanceof Error ? error.message : String(error);
  return createExtractionFailure(
    'INJECTION_FAILED',
    `No se pudo inyectar/ejecutar content.js: ${message}`,
  );
}

function isNotLoadedMarker(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'NOT_LOADED'
  );
}

function parseExtractionResponse(value: unknown): ExtractionResult {
  if (typeof value === 'object' && value !== null) {
    const v = value as Partial<ExtensionResponse> & Partial<ExtractionResult>;
    if (v.type === 'EXTRACT_RESULT' && v.result !== undefined) {
      return v.result as ExtractionResult;
    }
    if (typeof v.ok === 'boolean') return v as ExtractionResult;
  }
  return createExtractionFailure('UNKNOWN_ERROR', 'Respuesta inesperada de content.js.');
}

/**
 * Función serializada e inyectada en la pestaña para invocar al handler global
 * registrado por `content.js`. Si `content.js` aún no fue inyectado, devuelve
 * `{ type: 'NOT_LOADED' }` para que el background lo cargue solo una vez.
 *
 * IMPORTANTE: `executeScript` serializa `func.toString()`; no referenciar
 * variables o constantes del módulo padre.
 */
function extractViaContent(message: unknown): unknown {
  const handler = (globalThis as unknown as Record<string, unknown>)['__webtomdHandleMessage'];
  if (typeof handler !== 'function') {
    return { type: 'NOT_LOADED' };
  }
  try {
    return (handler as (m: unknown) => unknown)(message);
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    return {
      type: 'EXTRACT_RESULT',
      result: { ok: false, code: 'UNKNOWN_ERROR', message: messageText },
    };
  }
}

/**
 * Función serializada e inyectada en la pestaña para mostrar un toast.
 *
 * IMPORTANTE: `executeScript` serializa `func.toString()`; no referenciar
 * variables o constantes del módulo padre.
 */
function showToastViaContent(payload: unknown): unknown {
  const fn = (globalThis as unknown as Record<string, unknown>)['__webtomdShowToast'];
  if (typeof fn === 'function') {
    try {
      (fn as (p: unknown) => void)(payload);
    } catch {
      /* no-op */
    }
  }
  return { type: 'ACK', ok: true };
}

async function invokeExtract(
  tabId: number,
  message: ExtensionMessage,
): Promise<{ ok: true; raw: unknown } | { ok: false; failure: ExtractionFailure }> {
  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: extractViaContent,
      args: [message],
    });
    const injection = results[0];
    if (injection?.error !== undefined && injection.error !== null) {
      return { ok: false, failure: injectionFailed(injection.error) };
    }
    return { ok: true, raw: injection?.result };
  } catch (error) {
    return { ok: false, failure: injectionFailed(error) };
  }
}

/**
 * Ejecuta la extracción en `tabId`. Inyecta `content.js` únicamente si la
 * pestaña todavía no lo tiene cargado, evitando re-evaluarlo en cada atajo.
 */
export async function extractFromTab(
  tabId: number,
  action: OutputAction,
  settings: WebToMDSettings,
): Promise<ExtractionResult> {
  const message: ExtensionMessage = { type: 'EXTRACT_AND_CONVERT', action, settings };

  const firstAttempt = await invokeExtract(tabId, message);
  if (!firstAttempt.ok) return firstAttempt.failure;

  if (!isNotLoadedMarker(firstAttempt.raw)) {
    return parseExtractionResponse(firstAttempt.raw);
  }

  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
  } catch (error) {
    return injectionFailed(error);
  }

  const secondAttempt = await invokeExtract(tabId, message);
  if (!secondAttempt.ok) return secondAttempt.failure;
  if (isNotLoadedMarker(secondAttempt.raw)) {
    return createExtractionFailure('INJECTION_FAILED', 'content.js no está inicializado.');
  }
  return parseExtractionResponse(secondAttempt.raw);
}

/** Muestra un toast en la pestaña activa sin propagar errores si la pestaña se cerró. */
export async function showToastInTab(
  tabId: number,
  message: string,
  variant: 'success' | 'error',
): Promise<void> {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      func: showToastViaContent,
      args: [{ message, variant, durationMs: 2000 }],
    });
  } catch {
    /* la pestaña pudo haberse cerrado o navegado a una URL protegida */
  }
}
