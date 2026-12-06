/**
 * Escritura al portapapeles con fallback en la pestaña activa para Gecko MV3.
 */
import browser from 'webextension-polyfill';

/**
 * Función inyectada en la pestaña cuando el background no tiene foco o permiso
 * directo de escritura en el portapapeles.
 *
 * IMPORTANTE: `executeScript` serializa `func.toString()`; no debe referenciar
 * símbolos externos de este módulo.
 */
async function writeClipboardInTab(rawText: unknown): Promise<boolean> {
  const value = typeof rawText === 'string' ? rawText : String(rawText);

  try {
    const nav = navigator as unknown as {
      clipboard?: { writeText?: (s: string) => Promise<void> };
    };
    if (nav.clipboard?.writeText) {
      await nav.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* algunas páginas restringen Clipboard API sin gesto directo; pasamos a execCommand */
  }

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
}

/**
 * Copia `text` al portapapeles. Intenta primero desde el contexto del
 * background y, si falla, inyecta el fallback en `tabId`.
 */
export async function copyToClipboard(tabId: number, text: string): Promise<boolean> {
  try {
    if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* en Gecko MV3 el background suele carecer de foco; delegamos en la pestaña */
  }

  try {
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: writeClipboardInTab,
      args: [text],
    });
    return results[0]?.result === true;
  } catch (error) {
    console.error('[WebToMD] copyToClipboard error:', error);
    return false;
  }
}
