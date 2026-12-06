/**
 * Sanitización pura de nombres de archivo multiplataforma (Windows y Linux).
 *
 * Formato de salida: `YYYY-MM-DD_titulo-pagina.md`.
 *
 * Garantías:
 * - Elimina caracteres prohibidos (`<>:"/\|?*`) y de control (`0x00-0x1F`, `0x7F`).
 * - Neutraliza nombres de dispositivo reservados en Windows (`CON`, `PRN`, `AUX`,
 *   `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`, sin distinguir mayúsculas/minúsculas).
 * - Recorta puntos/espacios finales y limita longitudes para evitar errores de ruta.
 */

/** Nombres reservados de dispositivos heredados de DOS/Windows (sin extensión). */
const RESERVED_WINDOWS_NAMES: ReadonlySet<string> = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

/** Caracteres inválidos en sistemas de archivos Windows/Linux y caracteres de control. */
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001F\u007F]/g;

/** Secuencias de espacios a convertir en guion. */
const WHITESPACE = /\s+/g;

/** Holgura bajo el límite clásico de componente/ruta en Windows. */
const MAX_NAME_LENGTH = 200;

/** Longitud máxima reservada para el slug del título (dejando sitio a fecha y `.md`). */
const MAX_SLUG_LENGTH = 160;

const FALLBACK_NAME = 'untitled';
const EXTENSION = '.md';

/**
 * Comprueba si la base del nombre (antes del primer `.`, sin distinguir
 * mayúsculas) coincide con un nombre reservado de Windows.
 */
export function isReservedWindowsName(name: string): boolean {
  const base = name.split('.')[0] ?? '';
  return RESERVED_WINDOWS_NAMES.has(base.toUpperCase());
}

/** Descompone Unicode (NFKD) y elimina marcas diacríticas (`á` -> `a`). */
function stripDiacritics(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '');
}

/** Recorta a `max` caracteres evitando dejar guiones, puntos o espacios colgando. */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max).replace(/[-.\s]+$/g, '');
}

/**
 * Sanitiza un título cualquiera a un slug seguro en minúsculas sin extensión.
 * Ejemplo: `"Mi Página! <hoy>"` -> `"mi-pagina-hoy"`.
 * Si queda vacío tras limpiar caracteres inválidos, devuelve `"untitled"`.
 */
export function sanitizeFilename(raw: string): string {
  // NFKC unifica formas compatibles antes de quitar acentos y pasar a minúsculas.
  let s = stripDiacritics(raw.normalize('NFKC')).toLowerCase();

  s = s.replace(INVALID_CHARS, '');
  s = s.replace(WHITESPACE, '-');
  s = s.replace(/-{2,}/g, '-');
  s = s.replace(/^[-.\s]+/g, '').replace(/[-.\s]+$/g, '');
  // Windows rechaza archivos terminados en punto o espacio.
  s = s.replace(/\.+$/g, '').replace(/\s+$/g, '');

  s = truncate(s, MAX_SLUG_LENGTH);
  if (s === '') s = FALLBACK_NAME;

  if (isReservedWindowsName(s)) s = `${s}_`;

  return s;
}

/** Formatea una fecha (`Date` o cadena ISO/`YYYY-MM-DD`) a `YYYY-MM-DD` en UTC. */
function formatDate(date: Date | string): string {
  if (typeof date === 'string') {
    const match = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match !== null) {
      return `${match[1] ?? '0000'}-${match[2] ?? '01'}-${match[3] ?? '01'}`;
    }
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return new Date().toISOString().slice(0, 10);
  }

  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

/**
 * Construye el nombre final `YYYY-MM-DD_titulo-pagina.md`.
 * Por defecto usa la fecha actual en UTC.
 */
export function buildMarkdownFilename(
  title: string,
  date: Date | string = new Date(),
): string {
  const slug = sanitizeFilename(title);
  const ymd = formatDate(date);
  let base = `${ymd}_${slug}`;

  if (isReservedWindowsName(base)) base = `${base}_`;
  base = truncate(base, MAX_NAME_LENGTH - EXTENSION.length);
  base = base.replace(/[-.\s]+$/g, '');
  if (base === '') base = FALLBACK_NAME;
  if (isReservedWindowsName(base)) base = `${base}_`;

  return `${base}${EXTENSION}`;
}

/** Alias explícito de `buildMarkdownFilename` para compatibilidad semántica. */
export const sanitizeMarkdownFilename = buildMarkdownFilename;
