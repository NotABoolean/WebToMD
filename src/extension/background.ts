/**
 * Adaptador Gecko MV3 — background (Fase 3).
 *
 * Única capa que usa `browser.*`. Escucha `browser.commands.onCommand`:
 * - `copy-markdown`  (`Alt+Shift+M`): extrae + copia al portapapeles.
 * - `download-markdown` (`Alt+Shift+S`): extrae + descarga `.md` sanitizado.
 *
 * - Lee `WebToMDSettings` de `browser.storage.local[webtomd_settings]`
 *   con fallback a `DEFAULT_SETTINGS`.
 * - Inyecta `content.js` con `browser.scripting.executeScript`.
 * - Maneja explícitamente páginas protegidas Gecko donde no se permite
 *   inyectar (`about:*`, `moz-extension:*`, `view-source:*`, `chrome:*`,
 *   `resource:*`, `data:`, ...): `ExtractionResult` `PROTECTED_PAGE`.
 * - Errores de inyección / portapapeles / descarga -> `ExtractionResult`
 *   `ok:false`; nunca lanza excepciones no manejadas.
 * - Comunicación tipada con `src/shared/types.ts`.
 * - Descarga `.md` sanitizado `YYYY-MM-DD_titulo-pagina.md` vía
 *   `src/core/filename.ts` (`browser.downloads.download`, Data URL UTF-8).
 * - Clipboard `navigator.clipboard.writeText` con fallback por inyección.
 */
import browser from 'webextension-polyfill';
import { buildMarkdownFilename } from '../core/filename.js';
import {
  DEFAULT_SETTINGS,
  STORAGE_KEY_SETTINGS,
} from '../shared/types.js';
import type {
  ExtensionMessage,
  ExtensionResponse,
  ExtractionFailure,
  ExtractionMode,
  ExtractionResult,
  OutputAction,
  WebToMDSettings,
} from '../shared/types.js';

/** Comandos declarados en `manifest.json`. */
const COMMAND_COPY_MARKDOWN = 'copy-markdown';
const COMMAND_DOWNLOAD_MARKDOWN = 'download-markdown';

/** Archivo empaquetado a inyectar en la pestaña. */
const CONTENT_SCRIPT_FILE = 'content.js';

/** Atajo de comando -> acción. */
const COMMAND_TO_ACTION: Readonly<Record<string, OutputAction>> = {
  [COMMAND_COPY_MARKDOWN]: 'copy',
  [COMMAND_DOWNLOAD_MARKDOWN]: 'download',
};

/* ------------------------------------------------------------------ */
/* Páginas protegidas                                                  */
/* ------------------------------------------------------------------ */

/** Esquemas donde Gecko prohíbe inyectar scripts. */
const PROTECTED_SCHEMES: readonly string[] = [
  'about',
  'moz-extension',
  'view-source',
  'chrome',
  'resource',
  'data',
  'javascript',
  'blob',
  'file',
  'jar',
  'moz-safe-about',
  'moz-icon',
  'moz-action',
];

/**
 * ¿La URL pertenece a una página protegida donde no se puede inyectar?
 * Conservador: sólo `http:`/`https:` son inyectables.
 */
export function isProtectedUrl(url: string | undefined | null): boolean {
  if (url === undefined || url === null) return true;
  const trimmed = url.trim().toLowerCase();
  if (trimmed === '') return true;

  const scheme = trimmed.split(':', 1)[0] ?? '';
  // cualquier cosa que no sea http(s) se considera protegida
  if (scheme !== 'http' && scheme !== 'https') return true;
  // refuerzo explícito por si acaso
  if (PROTECTED_SCHEMES.includes(scheme)) return true;
  return false;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function asMode(value: unknown): ExtractionMode {
  return value === 'full' ? 'full' : 'article';
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Normaliza un valor arbitrario a `WebToMDSettings`. */
export function normalizeSettings(raw: unknown): WebToMDSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    mode: asMode(obj.mode),
    includeLinks: asBool(obj.includeLinks, DEFAULT_SETTINGS.includeLinks),
    includeImages: asBool(obj.includeImages, DEFAULT_SETTINGS.includeImages),
  };
}

/** Lee settings de `browser.storage.local`, con fallback a `DEFAULT_SETTINGS`. */
export async function readSettings(): Promise<WebToMDSettings> {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY_SETTINGS);
    const raw = (stored as Record<string, unknown>)[STORAGE_KEY_SETTINGS];
    return normalizeSettings(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/* ------------------------------------------------------------------ */
/* Resultados                                                          */
/* ------------------------------------------------------------------ */

function failure(code: ExtractionFailure['code'], message: string): ExtractionFailure {
  return { ok: false, code, message };
}

function protectedPage(url: string | undefined): ExtractionFailure {
  return failure(
    'PROTECTED_PAGE',
    `Página protegida: no se puede inyectar en ${url ?? 'esta página'}.`,
  );
}

function injectionFailed(error: unknown): ExtractionFailure {
  const message = error instanceof Error ? error.message : String(error);
  return failure('INJECTION_FAILED', `No se pudo inyectar/ejecutar content.js: ${message}`);
}

/** Convierte la respuesta de `content.js` en `ExtractionResult`. */
function parseExtractionResponse(value: unknown): ExtractionResult {
  if (typeof value === 'object' && value !== null) {
    const v = value as Partial<ExtensionResponse> & Partial<ExtractionResult>;
    if (v.type === 'EXTRACT_RESULT' && v.result !== undefined) {
      return v.result as ExtractionResult;
    }
    // tolera que content.js devuelva `ExtractionResult` directo
    if (typeof v.ok === 'boolean') return v as ExtractionResult;
  }
  return failure('UNKNOWN_ERROR', 'Respuesta inesperada de content.js.');
}

/* ------------------------------------------------------------------ */
/* Pestaña activa                                                      */
/* ------------------------------------------------------------------ */

interface ActiveTab {
  id: number;
  url: string | undefined;
}

async function getActiveTab(): Promise<ActiveTab | null> {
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

/* ------------------------------------------------------------------ */
/* Inyección de content.js                                             */
/* ------------------------------------------------------------------ */

/** `func` inyectado: delega en el handler global que registra `content.js`. */
function extractViaContent(message: unknown): unknown {
  // No referenciar variables externas: executeScript serializa esta función.
  const handler = (globalThis as unknown as Record<string, unknown>)['__webtomdHandleMessage'];
  if (typeof handler !== 'function') {
    return {
      type: 'EXTRACT_RESULT',
      result: { ok: false, code: 'INJECTION_FAILED', message: 'content.js no está inicializado.' },
    };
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

/** `func` inyectado: muestra un toast seguro en la pestaña. */
function showToastViaContent(payload: unknown): unknown {
  // No referenciar variables externas: executeScript serializa esta función.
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

async function extractFromTab(
  tabId: number,
  action: OutputAction,
  settings: WebToMDSettings,
): Promise<ExtractionResult> {
  // 1) inyectar el bundle content.js
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
  } catch (error) {
    return injectionFailed(error);
  }

  // 2) ejecutar extracción en la página, devolviendo `ExtensionResponse`
  const message: ExtensionMessage = { type: 'EXTRACT_AND_CONVERT', action, settings };
  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: extractViaContent,
      args: [message],
    });
    const injection = results[0];
    if (injection?.error !== undefined && injection.error !== null) {
      return injectionFailed(injection.error);
    }
    return parseExtractionResponse(injection?.result);
  } catch (error) {
    return injectionFailed(error);
  }
}

/** Muestra un toast en la pestaña (sin lanzar). */
async function showToastInTab(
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
    /* la pestaña puede haberse cerrado; no propagar */
  }
}

/* ------------------------------------------------------------------ */
/* Portapapeles                                                        */
/* ------------------------------------------------------------------ */

async function copyToClipboard(tabId: number, text: string): Promise<boolean> {
  // 1) clipboard del background
  try {
    if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback por inyección */
  }
  // 2) fallback: copiar desde el contexto de la página
  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: async (t: unknown): Promise<boolean> => {
        const value = typeof t === 'string' ? t : String(t);
        try {
          const nav = navigator as unknown as { clipboard?: { writeText?: (s: string) => Promise<void> } };
          if (nav.clipboard?.writeText) {
            await nav.clipboard.writeText(value);
            return true;
          }
        } catch {
          /* fallthrough a execCommand */
        }
        // fallback legacy sin inyectar HTML
        const area = document.createElement('textarea');
        area.value = value;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
        document.body.removeChild(area);
        return ok;
      },
      args: [text],
    });
    return results[0]?.result === true;
  } catch (error) {
    console.error('[WebToMD] copyToClipboard error:', error);
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Descarga                                                            */
/* ------------------------------------------------------------------ */

type DownloadOutcome = { ok: true } | { ok: false; reason: string };

/** Revoca una Blob URL cuando la descarga finaliza (o tras un timeout seguro). */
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
    /* fallback sólo con timer */
  }
  globalThis.setTimeout(cleanup, 60_000);
}

async function downloadMarkdown(result: ExtractSuccessLike): Promise<DownloadOutcome> {
  const filename = result.filename || buildMarkdownFilename(result.metadata.title, new Date());
  const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    // Gecko/Firefox requiere blob: URL en browser.downloads.download (rechaza data: URLs).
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

/** Subset de `ExtractionSuccess` necesario para descargar. */
interface ExtractSuccessLike {
  markdown: string;
  filename: string;
  metadata: { title: string; url: string; capturedAt: string };
}

/* ------------------------------------------------------------------ */
/* Orquestación                                                        */
/* ------------------------------------------------------------------ */

export async function handleCommand(command: string): Promise<ExtractionResult | undefined> {
  const action = COMMAND_TO_ACTION[command];
  if (action === undefined) return undefined; // comando no relevante

  let tab: ActiveTab | null = null;
  try {
    tab = await getActiveTab();
  } catch {
    tab = null;
  }

  // pestaña no disponible: resultado controlado
  if (tab === null) {
    return failure('UNKNOWN_ERROR', 'No hay pestaña activa disponible.');
  }

  // página protegida: detectar ANTES de inyectar nada
  if (isProtectedUrl(tab.url)) {
    return protectedPage(tab.url); // `PROTECTED_PAGE`, sin inyección
  }

  let settings: WebToMDSettings;
  try {
    settings = await readSettings();
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }

  let result: ExtractionResult;
  try {
    result = await extractFromTab(tab.id, action, settings);
  } catch (error) {
    result = injectionFailed(error);
  }

  if (!result.ok) {
    // intentar mostrar error si es posible (página inyectable)
    await showToastInTab(tab.id, result.message, 'error');
    return result;
  }

  if (action === 'copy') {
    const copied = await copyToClipboard(tab.id, result.markdown);
    if (!copied) {
      await showToastInTab(tab.id, 'No se pudo copiar al portapapeles.', 'error');
      return failure('CLIPBOARD_FAILED', 'No se pudo copiar al portapapeles.');
    }
    await showToastInTab(
      tab.id,
      `Markdown copiado · ${result.stats.characters} caracteres · ~${result.stats.estimatedTokens} tokens`,
      'success',
    );
  } else {
    const download = await downloadMarkdown(result);
    if (!download.ok) {
      const msg = `No se pudo descargar el archivo .md: ${download.reason}`;
      await showToastInTab(tab.id, msg, 'error');
      return failure('DOWNLOAD_FAILED', msg);
    }
    await showToastInTab(
      tab.id,
      `Markdown descargado · ${result.stats.characters} caracteres · ~${result.stats.estimatedTokens} tokens`,
      'success',
    );
  }

  return result;
}

/** Registra el listener de comandos. */
function registerCommands(): void {
  browser.commands.onCommand.addListener((command: string) => {
    // nunca propagar rechazos no manejados
    void handleCommand(command).catch((error) => {
      console.error('[WebToMD] onCommand error:', error);
    });
  });
}

/** `ExtensionMessage.TRIGGER_ACTION` (p.ej. desde el popup) -> comando. */
function isTriggerAction(message: unknown): message is { type: 'TRIGGER_ACTION'; action: OutputAction } {
  if (typeof message !== 'object' || message === null) return false;
  const m = message as { type?: unknown; action?: unknown };
  return m.type === 'TRIGGER_ACTION' && (m.action === 'copy' || m.action === 'download');
}

/** Registra `browser.runtime.onMessage` para acciones rápidas del popup. */
function registerMessageListener(): void {
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isTriggerAction(message)) return undefined;
    const command = message.action === 'copy' ? COMMAND_COPY_MARKDOWN : COMMAND_DOWNLOAD_MARKDOWN;
    // devuelve `ExtractionResult`; nunca rechaza no manejado
    return handleCommand(command).catch((error) => {
      console.error('[WebToMD] onMessage error:', error);
      return failure('UNKNOWN_ERROR', error instanceof Error ? error.message : String(error));
    });
  });
}

registerCommands();
registerMessageListener();
