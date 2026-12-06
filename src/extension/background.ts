/**
 * Adaptador Gecko MV3 — background (orquestador principal).
 *
 * Única capa de entrada para atajos (`browser.commands.onCommand`) y acciones
 * del popup (`browser.runtime.onMessage`), delegando almacenamiento, inyección,
 * portapapeles y descargas en módulos dedicados.
 */
import browser from 'webextension-polyfill';
import type { Runtime } from 'webextension-polyfill';
import { createExtractionFailure } from '../shared/types.js';
import { normalizeSettings } from '../shared/settings.js';
import type {
  ExtractionResult,
  ExtractionSuccess,
  OutputAction,
  WebToMDSettings,
} from '../shared/types.js';
import { copyToClipboard } from './clipboard.js';
import { downloadMarkdown } from './download.js';
import { readSettings } from './settings-storage.js';
import {
  extractFromTab,
  getActiveTab,
  isProtectedUrl,
  showToastInTab,
} from './tab-bridge.js';

export { isProtectedUrl, normalizeSettings, readSettings };

const COMMAND_COPY_MARKDOWN = 'copy-markdown';
const COMMAND_DOWNLOAD_MARKDOWN = 'download-markdown';

const COMMAND_TO_ACTION: Readonly<Record<string, OutputAction>> = {
  [COMMAND_COPY_MARKDOWN]: 'copy',
  [COMMAND_DOWNLOAD_MARKDOWN]: 'download',
};

/** Entrega el Markdown generado al portapapeles o como descarga y notifica con toast. */
async function deliverMarkdown(
  tabId: number,
  action: OutputAction,
  result: ExtractionSuccess,
): Promise<ExtractionResult> {
  const summary = `${result.stats.characters} caracteres · ~${result.stats.estimatedTokens} tokens`;

  if (action === 'copy') {
    const copied = await copyToClipboard(tabId, result.markdown);
    if (!copied) {
      await showToastInTab(tabId, 'No se pudo copiar al portapapeles.', 'error');
      return createExtractionFailure('CLIPBOARD_FAILED', 'No se pudo copiar al portapapeles.');
    }
    await showToastInTab(tabId, `Markdown copiado · ${summary}`, 'success');
    return result;
  }

  const download = await downloadMarkdown(result);
  if (!download.ok) {
    const msg = `No se pudo descargar el archivo .md: ${download.reason}`;
    await showToastInTab(tabId, msg, 'error');
    return createExtractionFailure('DOWNLOAD_FAILED', msg);
  }
  await showToastInTab(tabId, `Markdown descargado · ${summary}`, 'success');
  return result;
}

/**
 * Ejecuta el flujo completo de extracción y entrega para un comando MV3.
 * Devuelve siempre un `ExtractionResult` controlado (o `undefined` si el
 * comando no pertenece a WebToMD).
 */
export async function handleCommand(command: string): Promise<ExtractionResult | undefined> {
  const action = COMMAND_TO_ACTION[command];
  if (action === undefined) return undefined;

  const tab = await getActiveTab();
  if (tab === null) {
    return createExtractionFailure('UNKNOWN_ERROR', 'No hay pestaña activa disponible.');
  }

  // Comprobar páginas protegidas antes de intentar cualquier inyección.
  if (isProtectedUrl(tab.url)) {
    return createExtractionFailure(
      'PROTECTED_PAGE',
      `Página protegida: no se puede inyectar en ${tab.url ?? 'esta página'}.`,
    );
  }

  const settings: WebToMDSettings = await readSettings();
  const result = await extractFromTab(tab.id, action, settings);

  if (!result.ok) {
    await showToastInTab(tab.id, result.message, 'error');
    return result;
  }

  return deliverMarkdown(tab.id, action, result);
}

function isTriggerAction(
  message: unknown,
): message is { type: 'TRIGGER_ACTION'; action: OutputAction } {
  if (typeof message !== 'object' || message === null) return false;
  const m = message as { type?: unknown; action?: unknown };
  return m.type === 'TRIGGER_ACTION' && (m.action === 'copy' || m.action === 'download');
}

function registerCommands(): void {
  browser.commands.onCommand.addListener((command: string) => {
    void handleCommand(command).catch((error) => {
      console.error('[WebToMD] onCommand error:', error);
    });
  });
}

function registerMessageListener(): void {
  browser.runtime.onMessage.addListener((message: unknown, sender: Runtime.MessageSender) => {
    // Solo aceptamos acciones desde vistas internas de esta extensión (popup), nunca desde pestañas web.
    if (sender.id !== browser.runtime.id || sender.tab !== undefined) {
      return undefined;
    }
    if (!isTriggerAction(message)) return undefined;
    const command =
      message.action === 'copy' ? COMMAND_COPY_MARKDOWN : COMMAND_DOWNLOAD_MARKDOWN;
    return handleCommand(command).catch((error) => {
      console.error('[WebToMD] onMessage error:', error);
      return createExtractionFailure(
        'UNKNOWN_ERROR',
        error instanceof Error ? error.message : String(error),
      );
    });
  });
}

registerCommands();
registerMessageListener();
