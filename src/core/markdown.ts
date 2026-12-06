/**
 * Conversión HTML -> Markdown 100 % pura.
 *
 * Orquesta las reglas de Turndown (`./markdown-rules.ts`) y la normalización
 * con YAML frontmatter (`./markdown-format.ts`) sin tocar APIs de extensión.
 */
import type { MarkdownMetadata } from '../shared/types.js';
import {
  buildFrontmatter,
  cleanMarkdown,
  normalizeNewlinesKeepFrontmatter,
  stripDataImages,
} from './markdown-format.js';
import { createTurndownService } from './markdown-rules.js';
import type { MarkdownRenderOptions } from './markdown-rules.js';

export type { MarkdownRenderOptions };
export { buildFrontmatter };

/** Opciones para generar un documento Markdown completo con frontmatter. */
export interface ConvertOptions extends MarkdownRenderOptions {
  /** Metadatos estructurados para el frontmatter. */
  metadata?: MarkdownMetadata;
  /** Atajos individuales cuando no se pasa `metadata`. */
  title?: string;
  url?: string;
  /** Marca temporal ISO 8601 UTC; por defecto `new Date().toISOString()`. */
  capturedAt?: string;
}

/** Resuelve `MarkdownMetadata` combinando `options.metadata` y atajos sueltos. */
function resolveMetadata(options: ConvertOptions): MarkdownMetadata {
  const meta = options.metadata;
  return {
    title: meta?.title ?? options.title ?? 'untitled',
    url: meta?.url ?? options.url ?? '',
    capturedAt: meta?.capturedAt ?? options.capturedAt ?? new Date().toISOString(),
  };
}

/** Convierte una cadena HTML al cuerpo Markdown limpio (sin frontmatter). */
export function htmlToMarkdown(html: string, options: MarkdownRenderOptions = {}): string {
  const service = createTurndownService(options);
  const cleanedInput = stripDataImages(html);
  const out = service.turndown(cleanedInput);
  return cleanMarkdown(out);
}

/** Convierte HTML en un documento Markdown completo precedido de YAML frontmatter. */
export function convertToMarkdown(html: string, options: ConvertOptions = {}): string {
  const body = htmlToMarkdown(html, options);
  const frontmatter = buildFrontmatter(resolveMetadata(options));
  const doc = body === '' ? `${frontmatter}\n` : `${frontmatter}\n\n${body}\n`;

  return normalizeNewlinesKeepFrontmatter(doc);
}

/** Convierte contenido ya extraído (`html` + `metadata`) a documento Markdown. */
export function renderMarkdown(
  content: { html: string; metadata: MarkdownMetadata },
  options: MarkdownRenderOptions = {},
): string {
  return convertToMarkdown(content.html, { ...options, metadata: content.metadata });
}
