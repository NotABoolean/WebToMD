/**
 * Renderizado de notificaciones toast en la pestaña activa.
 *
 * Se aísla mediante Shadow DOM y construye exclusivamente con `createElement` +
 * `textContent` (sin `innerHTML`) para evitar colisiones CSS y cumplir las
 * políticas de seguridad de AMO.
 */

export type ToastVariant = 'success' | 'error';

export const TOAST_DURATION_MS = 2000;

const TOAST_HOST_ATTR = 'data-webtomd-toast';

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

/**
 * Muestra un toast discreto en la esquina superior derecha y lo elimina
 * automáticamente tras `durationMs`. Nunca lanza errores hacia la página host.
 */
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
    // Fijamos la posición en el host para aislarlo de estilos globales de la página.
    host.style.position = 'fixed';
    host.style.zIndex = '2147483647';
    host.style.top = '0';
    host.style.right = '0';
    host.style.pointerEvents = 'none';

    const shadow = host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = TOAST_STYLE;

    const box = doc.createElement('div');
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
    box.className =
      variant === 'error'
        ? 'webtomd-toast webtomd-toast--error'
        : 'webtomd-toast webtomd-toast--success';

    const text = doc.createElement('span');
    // Usar siempre textContent (nunca innerHTML) para neutralizar contenido no confiable.
    text.textContent = message;

    box.appendChild(text);
    shadow.appendChild(style);
    shadow.appendChild(box);

    // Reemplazar cualquier toast anterior de WebToMD antes de insertar el nuevo.
    doc.querySelectorAll(`[${TOAST_HOST_ATTR}]`).forEach((el) => el.remove());
    doc.body.appendChild(host);

    const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : TOAST_DURATION_MS;
    window.setTimeout(() => {
      host.remove();
    }, ms);
  } catch {
    /* el toast es puramente informativo; nunca debe romper la pestaña anfitriona */
  }
}
