/**
 * Normalización pura de preferencias de usuario.
 *
 * Vive en `src/shared/` sin importar `webextension-polyfill` para que tanto
 * `content.ts` como `background.ts` y `popup.ts` puedan usarla sin arrastrar
 * dependencias del adaptador al content script.
 */
import { DEFAULT_SETTINGS } from './types.js';
import type { WebToMDSettings } from './types.js';

/**
 * Convierte cualquier valor leído de almacenamiento o mensajes en un objeto
 * `WebToMDSettings` válido aplicando valores por defecto ante campos corruptos.
 */
export function normalizeSettings(raw: unknown): WebToMDSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_SETTINGS };
  }

  const obj = raw as Record<string, unknown>;
  return {
    mode: obj.mode === 'full' ? 'full' : DEFAULT_SETTINGS.mode,
    includeLinks:
      typeof obj.includeLinks === 'boolean'
        ? obj.includeLinks
        : DEFAULT_SETTINGS.includeLinks,
    includeImages:
      typeof obj.includeImages === 'boolean'
        ? obj.includeImages
        : DEFAULT_SETTINGS.includeImages,
  };
}
