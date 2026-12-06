/**
 * Popup minimalista de WebToMD.
 *
 * Sincroniza las preferencias del usuario (`article` / `full`, `includeLinks`,
 * `includeImages`) con `browser.storage.local` y dispara acciones rápidas
 * (`copy` / `download`) enviando `TRIGGER_ACTION` al background.
 */
import browser from 'webextension-polyfill';
import type {
  ExtensionMessage,
  ExtractionMode,
  ExtractionResult,
  OutputAction,
  WebToMDSettings,
} from '../shared/types.js';
import { readSettings, writeSettings } from './settings-storage.js';

interface PopupElements {
  modeArticle: HTMLInputElement;
  modeFull: HTMLInputElement;
  includeLinks: HTMLInputElement;
  includeImages: HTMLInputElement;
  copyButton: HTMLButtonElement;
  downloadButton: HTMLButtonElement;
  status: HTMLParagraphElement | null;
}

function requireElement<T extends Element>(id: string): T | null {
  const el = document.getElementById(id);
  return el === null ? null : (el as unknown as T);
}

function collectElements(): PopupElements | null {
  const modeArticle = requireElement<HTMLInputElement>('mode-article');
  const modeFull = requireElement<HTMLInputElement>('mode-full');
  const includeLinks = requireElement<HTMLInputElement>('include-links');
  const includeImages = requireElement<HTMLInputElement>('include-images');
  const copyButton = requireElement<HTMLButtonElement>('copy-markdown');
  const downloadButton = requireElement<HTMLButtonElement>('download-markdown');
  const status = requireElement<HTMLParagraphElement>('status');

  if (
    modeArticle === null ||
    modeFull === null ||
    includeLinks === null ||
    includeImages === null ||
    copyButton === null ||
    downloadButton === null
  ) {
    return null;
  }

  return {
    modeArticle,
    modeFull,
    includeLinks,
    includeImages,
    copyButton,
    downloadButton,
    status,
  };
}

function applySettingsToDom(els: PopupElements, settings: WebToMDSettings): void {
  els.modeArticle.checked = settings.mode === 'article';
  els.modeFull.checked = settings.mode === 'full';
  els.includeLinks.checked = settings.includeLinks;
  els.includeImages.checked = settings.includeImages;
}

function readSettingsFromDom(els: PopupElements): WebToMDSettings {
  const mode: ExtractionMode = els.modeFull.checked ? 'full' : 'article';
  return {
    mode,
    includeLinks: els.includeLinks.checked,
    includeImages: els.includeImages.checked,
  };
}

function setStatus(
  els: PopupElements,
  message: string,
  variant: 'info' | 'success' | 'error',
): void {
  if (els.status === null) return;
  els.status.textContent = message;
  els.status.className =
    variant === 'error'
      ? 'status status--error'
      : variant === 'success'
        ? 'status status--success'
        : 'status';
}

function isExtractionResult(value: unknown): value is ExtractionResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { ok?: unknown }).ok === 'boolean'
  );
}

async function triggerAction(els: PopupElements, action: OutputAction): Promise<void> {
  setStatus(els, 'Procesando...', 'info');
  const message: ExtensionMessage = { type: 'TRIGGER_ACTION', action };

  try {
    const response: unknown = await browser.runtime.sendMessage(message);
    if (!isExtractionResult(response)) {
      setStatus(els, 'Sin respuesta del servicio en segundo plano.', 'error');
      return;
    }
    if (!response.ok) {
      setStatus(els, response.message, 'error');
      return;
    }

    if (action === 'copy') {
      setStatus(
        els,
        `Copiado · ${response.stats.characters} caracteres · ~${response.stats.estimatedTokens} tokens`,
        'success',
      );
    } else {
      setStatus(els, `Descargado: ${response.filename}`, 'success');
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error('[WebToMD] popup triggerAction error:', error);
    setStatus(els, `Error: ${msg}`, 'error');
  }
}

async function init(): Promise<void> {
  const els = collectElements();
  if (els === null) return;

  const settings = await readSettings();
  applySettingsToDom(els, settings);

  const persist = async (): Promise<void> => {
    await writeSettings(readSettingsFromDom(els));
  };

  // Persistimos cada cambio de inmediato para que los atajos de teclado usen el último estado.
  const settingInputs = [els.modeArticle, els.modeFull, els.includeLinks, els.includeImages];
  for (const input of settingInputs) {
    input.addEventListener('change', () => {
      void persist();
    });
  }

  els.copyButton.addEventListener('click', () => {
    void triggerAction(els, 'copy');
  });
  els.downloadButton.addEventListener('click', () => {
    void triggerAction(els, 'download');
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void init();
  });
} else {
  void init();
}
