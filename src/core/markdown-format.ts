/**
 * Formateo, normalización de saltos/listas y generación de YAML frontmatter.
 */
import type { MarkdownMetadata } from '../shared/types.js';

/** Elimina cualquier resto de imagen `data:image/...` en cadenas HTML o Markdown. */
export function stripDataImages(value: string): string {
  return value
    .replace(
      /!\[[^\]]*\]\(\s*<?data:image[^)\s]*\s*(?:"[^"]*"|'[^']*'|\([^)]*\))?\s*\)/gi,
      '',
    )
    .replace(/<img\b[^>]*data:image[^>]*>/gi, '')
    .replace(/data:image\/[^\s"'`)]+/gi, '');
}

/** Colapsa tres o más saltos de línea a dos (`\n\n`) y limpia espacios al final de línea. */
function normalizeNewlines(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/**
 * Normaliza espacios tras marcadores de lista (`- item`, `1. item`, `- [x] item`)
 * evitando modificar líneas dentro de bloques de código cercados.
 */
function normalizeLists(md: string): string {
  const lines = md.split('\n');
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch !== null) {
        const marker = fenceMatch[1] ?? '';
        const ch = marker[0] ?? '`';
        if (!inFence) {
          inFence = true;
          fenceChar = ch;
          fenceLen = marker.length;
        } else if (ch === fenceChar && marker.length >= fenceLen) {
          inFence = false;
          fenceChar = '';
          fenceLen = 0;
        }
        return line;
      }

      if (inFence) return line;

      return line
        .replace(/^(\s*[-*+])\s{2,}(?=\S)/, '$1 ')
        .replace(/^(\s*\d+\.)\s{2,}(?=\S)/, '$1 ')
        .replace(/^(\s*[-*+])\s+(\[[ xX]\])\s+/, '$1 $2 ');
    })
    .join('\n');
}

/** Limpia `data:image`, normaliza listas y colapsa saltos excesivos del cuerpo Markdown. */
export function cleanMarkdown(md: string): string {
  return normalizeNewlines(normalizeLists(stripDataImages(md)));
}

/** Escapa una cadena como literal YAML entre comillas dobles. */
function yamlQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

/** Construye el bloque YAML frontmatter con `title`, `url` y `captured_at`. */
export function buildFrontmatter(metadata: MarkdownMetadata): string {
  return [
    '---',
    `title: ${yamlQuote(metadata.title)}`,
    `url: ${yamlQuote(metadata.url)}`,
    `captured_at: ${yamlQuote(metadata.capturedAt)}`,
    '---',
  ].join('\n');
}

/** Normaliza saltos de línea globales en el documento final preservando el frontmatter. */
export function normalizeNewlinesKeepFrontmatter(doc: string): string {
  return doc
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '');
}
