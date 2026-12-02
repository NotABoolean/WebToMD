import { describe, expect, it } from 'vitest';
import {
  buildMarkdownFilename,
  isReservedWindowsName,
  sanitizeFilename,
} from './filename.js';

describe('filename — sanitización Windows + Linux', () => {
  it('elimina caracteres inválidos <>:"/\\|?*', () => {
    const out = sanitizeFilename('a<b>c:d"e/f\\g|h?i*j');
    expect(out).not.toMatch(/[<>:"/\\|?*]/);
    expect(out).toBe('abcdefghij');
  });

  it('elimina caracteres de control 0x00-0x1F y 0x7F', () => {
    const raw = 'a\u0000b\u0001c\u001Fd\u007Fe\u0009f';
    const out = sanitizeFilename(raw);
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/[-\u0000-\u001F\u007F]/);
    expect(out).not.toContain('\u0000');
    expect(out).not.toContain('\u001F');
    expect(out).not.toContain('\u007F');
    expect(out).toMatch(/^[a-z0-9-]+$/);
  });

  it('elimina / (Linux) y \\ (Windows)', () => {
    expect(sanitizeFilename('a/b\\c')).not.toContain('/');
    expect(sanitizeFilename('a/b\\c')).not.toContain('\\');
  });

  it('normaliza espacios a guion y colapsa guiones', () => {
    expect(sanitizeFilename('  hola   mundo  ')).toBe('hola-mundo');
    expect(sanitizeFilename('a   b   c')).toBe('a-b-c');
  });

  it('minúsculas + quita diacríticos', () => {
    expect(sanitizeFilename('Café Ñandú ÁÉÍÓÚ')).toBe('cafe-nandu-aeiou');
  });

  it('nombres reservados de Windows neutralizados (case-insensitive)', () => {
    const reserved = [
      'CON', 'con', 'Con', 'PRN', 'AUX', 'NUL',
      'COM1', 'COM9', 'com5', 'LPT1', 'LPT9', 'lpt3',
    ];
    for (const name of reserved) {
      const out = sanitizeFilename(name);
      expect(isReservedWindowsName(out)).toBe(false);
      expect(out.toUpperCase()).not.toBe(name.toUpperCase());
    }
  });

  it('isReservedWindowsName detecta reservados con extensión', () => {
    expect(isReservedWindowsName('CON')).toBe(true);
    expect(isReservedWindowsName('con.txt')).toBe(true);
    expect(isReservedWindowsName('COM1.md')).toBe(true);
    expect(isReservedWindowsName('lpt9.anything')).toBe(true);
    expect(isReservedWindowsName('console')).toBe(false);
    expect(isReservedWindowsName('COM10')).toBe(false);
    expect(isReservedWindowsName('LPT10')).toBe(false);
    expect(isReservedWindowsName('COM0')).toBe(false);
    expect(isReservedWindowsName('2026-12-01_con')).toBe(false);
  });

  it('nombre vacío o sólo símbolos -> untitled', () => {
    expect(sanitizeFilename('')).toBe('untitled');
    expect(sanitizeFilename('   ')).toBe('untitled');
    expect(sanitizeFilename('<>:"/\\|?*')).toBe('untitled');
    expect(sanitizeFilename('---')).toBe('untitled');
    expect(sanitizeFilename('...')).toBe('untitled');
  });

  it('quita puntos y espacios finales (Windows)', () => {
    expect(sanitizeFilename('nombre.')).toBe('nombre');
    expect(sanitizeFilename('nombre...')).toBe('nombre');
    expect(sanitizeFilename('nombre ')).toBe('nombre');
    expect(sanitizeFilename('nombre. ')).toBe('nombre');
  });

  it('limita la longitud total', () => {
    const long = 'a'.repeat(500);
    const out = sanitizeFilename(long);
    expect(out.length).toBeLessThanOrEqual(160);
  });

  it('no contiene separadores de ruta', () => {
    const out = sanitizeFilename('a/b/c\\d:e');
    expect(out).not.toContain('/');
    expect(out).not.toContain('\\');
    expect(out).not.toContain(':');
  });
});

describe('filename — formato YYYY-MM-DD_titulo-pagina.md', () => {
  it('formato correcto con fecha fija', () => {
    const out = buildMarkdownFilename('Mi Página Increíble', '2026-12-01');
    expect(out).toBe('2026-12-01_mi-pagina-increible.md');
  });

  it('extensión .md', () => {
    expect(buildMarkdownFilename('x', '2026-12-01').endsWith('.md')).toBe(true);
  });

  it('acepta Date', () => {
    const out = buildMarkdownFilename('Título', new Date('2026-03-05T12:00:00.000Z'));
    expect(out).toBe('2026-03-05_titulo.md');
  });

  it('acepta ISO string', () => {
    const out = buildMarkdownFilename('Título', '2026-03-05T23:00:00.000Z');
    expect(out.startsWith('2026-03-05_')).toBe(true);
  });

  it('prefijo de fecha YYYY-MM-DD', () => {
    const out = buildMarkdownFilename('algo', '2026-01-09');
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}_/);
    expect(out).toMatch(/^2026-01-09_algo\.md$/);
  });

  it('título vacío/sólo símbolos -> untitled', () => {
    expect(buildMarkdownFilename('', '2026-12-01')).toBe('2026-12-01_untitled.md');
    expect(buildMarkdownFilename('<>:"/\\|?*', '2026-12-01')).toBe('2026-12-01_untitled.md');
  });

  it('título reservado de Windows no rompe (no empieza por CON/PRN/...)', () => {
    const out = buildMarkdownFilename('CON', '2026-12-01');
    expect(out).toBe('2026-12-01_con_.md');
    expect(isReservedWindowsName(out.replace(/\.md$/, '').split('_').pop() ?? '')).toBe(false);
  });

  it('nombre total acotado (evita rutas largas en Windows)', () => {
    const out = buildMarkdownFilename('x'.repeat(1000), '2026-12-01');
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out.endsWith('.md')).toBe(true);
    expect(out.startsWith('2026-12-01_')).toBe(true);
  });

  it('no contiene separadores de ruta ni caracteres inválidos', () => {
    const out = buildMarkdownFilename('a/b\\c:d*e?f"g<h>i|j', '2026-12-01');
    expect(out).not.toMatch(/[<>:"/\\|?*]/);
  });

  it('por defecto usa hoy (UTC)', () => {
    const out = buildMarkdownFilename('algo');
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}_algo\.md$/);
  });
});
