/**
 * Sanitización de nombres de archivo 100 % pura (Fase 2).
 *
 * Formato de salida: `YYYY-MM-DD_titulo-pagina.md`.
 *
 * Seguro para **Windows** y **Linux**:
 * - Elimina `< > : " / \ | ? *`, caracteres de control `0x00-0x1F` (y `0x7F`).
 * - Neutraliza nombres reservados de Windows (`CON`, `PRN`, `AUX`, `NUL`,
 *   `COM1`-`COM9`, `LPT1`-`LPT9`, insensible a mayúsculas/minúsculas, con o
 *   sin extensión).
 * - Elimina `/` (Linux) y `\` (Windows).
 * - Quita puntos/espacios finales, nombres vacíos o sólo-símbolos -> `untitled`.
 * - Limita longitud total para evitar rutas largas en Windows.
 *
 * SIN APIs de extensión.
 */

/** Nombres reservados de Windows (sin extensión, en mayúsculas). */
const RESERVED_WINDOWS_NAMES: ReadonlySet<string> = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9',
]);

/** Caracteres inválidos en nombres de archivo Windows + Linux + control. */
// < > : " / \ | ? *   +  0x00-0x1F + 0x7F
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001F\u007F]/g;

/** Separadores de espacio. */
const WHITESPACE = /\s+/g;

/** Longitud máxima del nombre final (componente), holgura bajo el límite de Windows. */
const MAX_NAME_LENGTH = 200;

/** Longitud máxima del slug del título. */
const MAX_SLUG_LENGTH = 160;

const FALLBACK_NAME = 'untitled';
const EXTENSION = '.md';

/** ¿`name` (base sin extensión, case-insensitive) es un nombre reservado de Windows? */
export function isReservedWindowsName(name: string): boolean {
  const base = name.split('.')[0] ?? '';
  return RESERVED_WINDOWS_NAMES.has(base.toUpperCase());
}

/** Normaliza Unicode y elimina diacríticos (`á` -> `a`). */
function stripDiacritics(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}+/gu, '');
}

/** Recorta una cadena a `max` caracteres sin dejar separadores colgando. */
function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max).replace(/[-.\s]+$/g, '');
}

/**
 * Sanitiza un nombre único (sin extensión) a un slug seguro en minúsculas.
 * `"Mi Página! <hoy>"` -> `"mi-pagina-hoy"`. Vacío/sólo-símbolos -> `"untitled"`.
 */
export function sanitizeFilename(raw: string): string {
  let s = stripDiacritics(raw.normalize('NFKC')).toLowerCase();

  // quita invalidos de Windows/Linux + control
  s = s.replace(INVALID_CHARS, '');
  // espacios -> guion
  s = s.replace(WHITESPACE, '-');
  // colapsa guiones repetidos
  s = s.replace(/-{2,}/g, '-');
  // recorta guiones/puntos/espacios en los extremos
  s = s.replace(/^[-.\s]+/g, '').replace(/[-.\s]+$/g, '');
  // Windows no permite nombres vacíos ni sólo puntos/espacios; quita puntos finales
  s = s.replace(/\.+$/g, '').replace(/\s+$/g, '');

  s = truncate(s, MAX_SLUG_LENGTH);

  if (s === '') s = FALLBACK_NAME;

  // neutraliza nombres reservados de Windows
  if (isReservedWindowsName(s)) s = `${s}_`;

  return s;
}

/** `YYYY-MM-DD` (UTC) desde `Date` o `YYYY-MM-DD`. */
function formatDate(date: Date | string): string {
  if (typeof date === 'string') {
    // acepta ISO o YYYY-MM-DD; toma la parte de fecha
    const match = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match !== null) return `${match[1] ?? '0000'}-${match[2] ?? '01'}-${match[3] ?? '01'}`;
    const parsed = new Date(date);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return new Date().toISOString().slice(0, 10);
  }
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

/**
 * Construye `YYYY-MM-DD_titulo-pagina.md`.
 * - `title`: título de la página (se sanitiza a slug).
 * - `date`: `Date` o `YYYY-MM-DD`/ISO; por defecto hoy (UTC).
 */
export function buildMarkdownFilename(
  title: string,
  date: Date | string = new Date(),
): string {
  const slug = sanitizeFilename(title);
  const ymd = formatDate(date);
  let base = `${ymd}_${slug}`;

  // neutraliza reservados en el nombre completo y recorta
  if (isReservedWindowsName(base)) base = `${base}_`;
  base = truncate(base, MAX_NAME_LENGTH - EXTENSION.length);
  base = base.replace(/[-.\s]+$/g, '');
  if (base === '') base = FALLBACK_NAME;
  if (isReservedWindowsName(base)) base = `${base}_`;

  return `${base}${EXTENSION}`;
}

/** Alias explícito. */
export const sanitizeMarkdownFilename = buildMarkdownFilename;
