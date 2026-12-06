/**
 * Persistencia de preferencias de WebToMD en `browser.storage.local`.
 */
import browser from 'webextension-polyfill';
import { normalizeSettings } from '../shared/settings.js';
import { DEFAULT_SETTINGS, STORAGE_KEY_SETTINGS } from '../shared/types.js';
import type { WebToMDSettings } from '../shared/types.js';

/**
 * Lee las preferencias desde `browser.storage.local`, normalizando campos
 * faltantes o corruptos y devolviendo `DEFAULT_SETTINGS` si falla la lectura.
 */
export async function readSettings(): Promise<WebToMDSettings> {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY_SETTINGS);
    const raw = (stored as Record<string, unknown>)[STORAGE_KEY_SETTINGS];
    return normalizeSettings(raw);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Guarda las preferencias en `browser.storage.local`.
 * Si el almacenamiento no está disponible, falla silenciosamente para no bloquear la UI.
 */
export async function writeSettings(settings: WebToMDSettings): Promise<void> {
  try {
    await browser.storage.local.set({ [STORAGE_KEY_SETTINGS]: settings });
  } catch {
    /* almacenamiento no disponible; no interrumpir al usuario */
  }
}
