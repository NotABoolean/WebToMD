/**
 * Popup minimalista (Fase 4).
 *
 * - Dos modos persistidos en `browser.storage.local[webtomd_settings]`:
 *   `article` (Modo Artículo, por defecto) y `full` (Modo Completo Docs/SPA).
 * - Toggles `includeLinks` / `includeImages`.
 * - Botones de acción rápida: `TRIGGER_ACTION` `copy` / `download`
 *   (`src/shared/types.ts`) -> `browser.runtime.sendMessage`.
 * - Persistencia inmediata en cada cambio; fallback `DEFAULT_SETTINGS`.
 * - Comunicación tipada con `src/shared/types.ts`.
 * - SIN inyectar HTML crudo; sin CDNs.
 */
import browser from 'webextension-polyfill';
import { DEFAULT_SETTINGS, STORAGE_KEY_SETTINGS } from '../shared/types.js';
import type {
  ExtensionMessage,
  ExtractionMode,
  ExtractionResult,
  WebToMDSettings,
} from '../shared/types.js';

/** Elementos del popup (ya presentes en `popup.html`). */
interface PopupElements {
  modeArticle: HTMLInputElement;
  modeFull: HTMLInputElement;
  includeLinks: HTMLInputElement;
  includeImages: HTMLInputElement;
  copyButton: HTMLButtonElement;
  downloadButton: HTMLButtonElement;
  status: HTMLParagraphElement | null;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

function normalizeSettings(raw: unknown): WebToMDSettings {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_SETTINGS };
  const obj = raw as Record<string, unknown>;
  return {
    mode: obj.mode === 'full' ? 'full' : 'article',
    includeLinks: typeof obj.includeLinks === 'boolean' ? obj.includeLinks : DEFAULT_SETTINGS.includeLinks,
    includeImages: typeof obj.includeImages === 'boolean' ? obj.includeImages : DEFAULT_SETTINGS.includeImages,
  };
}

async function readSettings(): Promise<WebToMDSettings> {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY_SETTINGS);
    const raw = (stored as Record<string, unknown>)[STORAGE_KEY_SETTINGS];
    return normalizeSettings(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function writeSettings(settings: WebToMDSettings): Promise<void> {
  try {
    await browser.storage.local.set({ [STORAGE_KEY_SETTINGS]: settings });
  } catch {
    /* almacenamiento no disponible; no romper el popup */
  }
}

/* ------------------------------------------------------------------ */
/* DOM seguro (sin inyectar HTML crudo)                                          */
/* ------------------------------------------------------------------ */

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

  return { modeArticle, modeFull, includeLinks, includeImages, copyButton, downloadButton, status };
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

/* ------------------------------------------------------------------ */
/* Acciones rápidas                                                    */
/* ------------------------------------------------------------------ */

function setStatus(els: PopupElements, message: string, variant: 'info' | 'success' | 'error'): void {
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

async function triggerAction(els: PopupElements, action: 'copy' | 'download'): Promise<void> {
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

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

async function init(): Promise<void> {
  const els = collectElements();
  if (els === null) return;

  const settings = await readSettings();
  applySettingsToDom(els, settings);

  const persist = async (): Promise<void> => {
    await writeSettings(readSettingsFromDom(els));
  };

  // persistencia inmediata en cada cambio
  els.modeArticle.addEventListener('change', () => {
    void persist();
  });
  els.modeFull.addEventListener('change', () => {
    void persist();
  });
  els.includeLinks.addEventListener('change', () => {
    void persist();
  });
  els.includeImages.addEventListener('change', () => {
    void persist();
  });

  // acciones rápidas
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
