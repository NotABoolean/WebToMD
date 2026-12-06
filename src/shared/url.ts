/**
 * Validación pura de URLs permitidas para inyección en Gecko MV3.
 *
 * Vive en `src/shared/` sin dependencias de `browser.*` para poder probarse
 * directamente con Vitest sin mocks de extensión.
 */

/** Esquemas internos o restringidos donde Gecko prohíbe inyectar scripts. */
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
 * Comprueba si una URL pertenece a una página protegida no inyectable.
 * Por seguridad, únicamente `http:` y `https:` se consideran inyectables.
 */
export function isProtectedUrl(url: string | undefined | null): boolean {
  if (url === undefined || url === null) return true;
  const trimmed = url.trim().toLowerCase();
  if (trimmed === '') return true;

  const scheme = trimmed.split(':', 1)[0] ?? '';
  if (scheme !== 'http' && scheme !== 'https') return true;
  return PROTECTED_SCHEMES.includes(scheme);
}
