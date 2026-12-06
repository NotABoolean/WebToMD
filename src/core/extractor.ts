/**
 * Extracción DOM 100 % pura.
 *
 * Reglas de frontera (`AGENTS.md`):
 * - SIN APIs de extensión (`browser.*` / `chrome.*`).
 * - NUNCA muta el `document` original: trabaja siempre sobre clones.
 * - Si hay una selección no vacía, tiene prioridad sobre el documento completo.
 * - En modo `article` usa `@mozilla/readability` con fallback automático a `full`.
 */
import { Readability } from '@mozilla/readability';
import type { ExtractionMode, MarkdownMetadata } from '../shared/types.js';
import {
  sanitizeClonedRoot,
  serializeInnerHTML,
  stripDataImagesFromHtmlString,
} from './dom-sanitize.js';
import { fragmentHasContent, hasSelection, selectionToFragment } from './selection.js';
import type { SelectionInput } from './selection.js';

export type { SelectionInput };
export { hasSelection };

/** Tipo devuelto por `Readability.parse()` cuando logra extraer un artículo. */
type ReadabilityArticle = NonNullable<ReturnType<Readability['parse']>>;

/** Opciones de extracción sobre un `Document`. */
export interface ExtractOptions {
  /** `article` (por defecto) o `full`. */
  mode?: ExtractionMode;
  /** URL de la página; por defecto `document.URL` o `document.baseURI`. */
  url?: string;
  /** Título forzado; por defecto título del documento o de Readability. */
  title?: string;
  /** Selección a priorizar si existe y no está vacía. */
  selection?: SelectionInput;
  /** Marca temporal ISO 8601 UTC; por defecto `new Date().toISOString()`. */
  capturedAt?: string;
}

/** Resultado puro de la extracción DOM previo a convertir a Markdown. */
export interface ExtractedContent {
  /** HTML extraído y sanitizado (sin ruido ni imágenes `data:image`). */
  html: string;
  /** Texto plano con espacios colapsados. */
  textContent: string;
  /** Metadatos `title`, `url` y `capturedAt` para el frontmatter YAML. */
  metadata: MarkdownMetadata;
  /** `true` si se extrajo desde una selección en lugar del documento completo. */
  usedSelection: boolean;
}

/** Colapsa espacios y saltos de línea para metadatos y texto plano. */
function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** Resuelve el título de la página con fallbacks seguros (`<title>`, meta OG, `<h1>`). */
function documentTitle(document: Document): string {
  const titleEl = document.querySelector('title');
  const fromTitle = normalizeText(titleEl?.textContent ?? document.title);
  if (fromTitle !== '') return fromTitle;

  const ogTitle = document.querySelector('meta[property="og:title"], meta[name="title"]');
  const fromMeta = normalizeText(ogTitle?.getAttribute('content'));
  if (fromMeta !== '') return fromMeta;

  const h1 = document.querySelector('h1');
  const fromH1 = normalizeText(h1?.textContent);
  if (fromH1 !== '') return fromH1;

  return 'untitled';
}

/** Resuelve la URL efectiva priorizando `override` si no está vacía. */
function resolveUrl(document: Document, override: string | undefined): string {
  if (override !== undefined && override.trim() !== '') return override;
  const url = document.URL ?? '';
  if (url !== '') return url;
  return document.baseURI ?? '';
}

/** Resuelve metadatos base comunes antes de ejecutar la estrategia de extracción. */
function resolveBaseMetadata(
  document: Document,
  options: Pick<ExtractOptions, 'capturedAt' | 'url' | 'title'>,
): { base: MarkdownMetadata; forcedTitle: string | undefined } {
  const capturedAt = options.capturedAt ?? new Date().toISOString();
  const url = resolveUrl(document, options.url);
  const forcedTitle =
    options.title !== undefined && options.title.trim() !== '' ? options.title : undefined;
  const title = forcedTitle ?? documentTitle(document);

  return {
    base: { title, url, capturedAt },
    forcedTitle,
  };
}

/** Extrae HTML y texto desde un fragmento de selección ya clonado. */
function extractFromFragment(
  frag: DocumentFragment,
  base: MarkdownMetadata,
): ExtractedContent {
  sanitizeClonedRoot(frag);
  const html = stripDataImagesFromHtmlString(serializeInnerHTML(frag));
  return {
    html,
    textContent: normalizeText(frag.textContent),
    metadata: { ...base },
    usedSelection: true,
  };
}

/** Extrae el documento completo en modo `full` operando sobre un clon del DOM. */
function extractFull(document: Document, base: MarkdownMetadata): ExtractedContent {
  const clone = document.cloneNode(true) as Document;
  sanitizeClonedRoot(clone);

  const body: Node = clone.body ?? clone.documentElement ?? clone;
  const html = stripDataImagesFromHtmlString(serializeInnerHTML(body));

  return {
    html,
    textContent: normalizeText(body.textContent),
    metadata: { ...base },
    usedSelection: false,
  };
}

/**
 * Extrae el contenido principal en modo `article` usando `@mozilla/readability`.
 * Readability muta el DOM que recibe, por lo que siempre se le entrega un clon.
 */
function extractArticle(
  document: Document,
  base: MarkdownMetadata,
  forcedTitle?: string,
): ExtractedContent | null {
  const clone = document.cloneNode(true) as Document;

  let article: ReadabilityArticle | null = null;
  try {
    article = new Readability(clone, { keepClasses: false }).parse();
  } catch {
    article = null;
  }

  const content = (article?.content ?? '').trim();
  if (article === null || content === '') return null;

  const html = stripDataImagesFromHtmlString(content);
  const readabilityTitle = normalizeText(article.title);
  // Prioridad de título: parámetro explícito > título detectado por Readability > documento.
  const title = forcedTitle ?? (readabilityTitle !== '' ? readabilityTitle : base.title);
  const textContent = normalizeText(article.textContent ?? '');

  return {
    html,
    textContent,
    metadata: { title, url: base.url, capturedAt: base.capturedAt },
    usedSelection: false,
  };
}

/**
 * Extrae contenido del `document` sin mutarlo.
 * Si `options.selection` existe y contiene contenido útil, tiene prioridad
 * sobre el modo completo o artículo.
 */
export function extractContent(
  document: Document,
  options: ExtractOptions = {},
): ExtractedContent {
  const { base, forcedTitle } = resolveBaseMetadata(document, options);

  const selectionFragment = selectionToFragment(options.selection ?? null, document);
  if (selectionFragment !== null && fragmentHasContent(selectionFragment)) {
    return extractFromFragment(selectionFragment, base);
  }

  const mode: ExtractionMode = options.mode ?? 'article';
  if (mode === 'full') {
    return extractFull(document, base);
  }

  // En modo `article`, si Readability no encuentra un artículo claro, cae a `full`.
  const article = extractArticle(document, base, forcedTitle);
  return article ?? extractFull(document, base);
}

/** Extrae contenido únicamente desde una selección, sin tocar el `document`. */
export function extractSelection(
  selection: SelectionInput,
  document: Document,
  options: Omit<ExtractOptions, 'selection' | 'mode'> = {},
): ExtractedContent | null {
  const frag = selectionToFragment(selection, document);
  if (frag === null || !fragmentHasContent(frag)) return null;

  const { base } = resolveBaseMetadata(document, options);
  return extractFromFragment(frag, base);
}
