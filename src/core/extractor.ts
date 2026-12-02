/**
 * Extracción DOM 100 % pura (Fase 2).
 *
 * Reglas de frontera (`docs/SPEC.md` §4):
 * - SIN APIs de extensión (ninguna API del navegador).
 * - NUNCA muta el `document` original: siempre opera sobre `cloneNode(true)`
 *   o fragmentos clonados (`Range.cloneContents`, `cloneNode`).
 * - Devuelve estructuras puras; `MarkdownMetadata` viene de `src/shared/types.ts`.
 *
 * Modos (`ExtractionMode`):
 * - `article` (por defecto): `@mozilla/readability` sobre un clon del DOM para
 *   eliminar menús, anuncios y ruido. Si Readability no produce contenido,
 *   se cae a `full`.
 * - `full` (Docs/SPA): clona el DOM, elimina `<script>`, `<style>`, `<nav>`,
 *   `<footer>`, `<svg>` e imágenes base64 (`data:image/...`), conserva el resto.
 *
 * Selección: si se proporciona `selection` no vacía, tiene prioridad sobre la
 * extracción del documento completo (`usedSelection: true`).
 */
import { Readability } from '@mozilla/readability';
import type { ExtractionMode, MarkdownMetadata } from '../shared/types.js';

/** Tipo de `Readability.parse()` cuando devuelve contenido. */
type ReadabilityArticle = NonNullable<ReturnType<Readability['parse']>>;

/** Fuente de selección. Se clona; el original nunca se muta. */
export type SelectionInput =
  /** Texto plano seleccionado. */
  | string
  /** Nodo/elemento seleccionado (`cloneNode(true)`). */
  | Node
  /** Fragmento de selección (`cloneNode(true)`). */
  | DocumentFragment
  /** Rango seleccionado (`Range.cloneContents()`). */
  | Range
  /** Selección actual (`window.getSelection()`, clona sus rangos). */
  | Selection
  /** Sin selección. */
  | null;

export interface ExtractOptions {
  /** `article` (por defecto) o `full`. */
  mode?: ExtractionMode;
  /** URL de la página; por defecto `document.URL`/`document.baseURI`. */
  url?: string;
  /** Título forzado; por defecto título del documento/Readability. */
  title?: string;
  /** Selección a priorizar si existe y no está vacía. */
  selection?: SelectionInput;
  /** `captured_at` ISO 8601 UTC; por defecto `new Date().toISOString()`. */
  capturedAt?: string;
}

export interface ExtractedContent {
  /** HTML extraído y sanitizado (no incluye scripts/estilos/noise/data-image). */
  html: string;
  /** Texto plano normalizado. */
  textContent: string;
  /** `title`, `url`, `captured_at` para el frontmatter. */
  metadata: MarkdownMetadata;
  /** `true` si se usó selección en lugar del documento completo. */
  usedSelection: boolean;
}

/** Elementos de ruido eliminados en modo `full` y selección. */
const NOISE_SELECTORS: readonly string[] = ['script', 'style', 'nav', 'footer', 'svg'];

/** Prefijo de imágenes embebidas a eliminar siempre. */
const DATA_IMAGE_PREFIX = 'data:image';

/**
 * Duck-typing en lugar de `instanceof` para no depender del realm del global
 * (`Node`/`Range` del entorno puede diferir del realm que creó el nodo).
 */
function isRange(value: unknown): value is Range {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<Range>;
  return typeof r.cloneContents === 'function' && typeof r.selectNodeContents === 'function';
}

function isNode(value: unknown): value is Node {
  if (typeof value !== 'object' || value === null) return false;
  const n = value as Partial<Node>;
  return typeof n.nodeType === 'number' && typeof n.cloneNode === 'function';
}

function isSelection(value: unknown): value is Selection {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Partial<Selection>;
  return typeof s.getRangeAt === 'function' && typeof s.rangeCount === 'number';
}

function isDataImage(value: string | null): boolean {
  return (value ?? '').trim().toLowerCase().startsWith(DATA_IMAGE_PREFIX);
}

/** Normaliza espacios de texto. */
function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** ¿El `srcset` contiene alguna imagen `data:image`? */
function srcsetHasDataImage(srcset: string | null): boolean {
  return (srcset ?? '').toLowerCase().includes(DATA_IMAGE_PREFIX);
}

/** Título del documento con fallbacks seguros. */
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

/** URL de la página sin inventar nada. */
function resolveUrl(document: Document, override: string | undefined): string {
  if (override !== undefined && override.trim() !== '') return override;
  const url = document.URL ?? '';
  if (url !== '') return url;
  return document.baseURI ?? '';
}

/** Elimina nodos de ruido de una raíz (no toca el `document` original). */
function removeNoiseElements(root: ParentNode): void {
  for (const selector of NOISE_SELECTORS) {
    root.querySelectorAll(selector).forEach((node) => {
      node.parentNode?.removeChild(node);
    });
  }
}

/** Elimina imágenes embebidas `data:image/...` (siempre, con o sin toggle). */
function removeBase64Images(root: ParentNode): void {
  // <img> con src o srcset data:image
  root.querySelectorAll('img').forEach((img) => {
    if (isDataImage(img.getAttribute('src')) || srcsetHasDataImage(img.getAttribute('srcset'))) {
      img.parentNode?.removeChild(img);
    }
  });
  // <source> data:image dentro de <picture>/<audio>/<video>
  root.querySelectorAll('source').forEach((source) => {
    if (isDataImage(source.getAttribute('src')) || srcsetHasDataImage(source.getAttribute('srcset'))) {
      source.parentNode?.removeChild(source);
    }
  });
  // <image> (SVG raster embebido)
  root.querySelectorAll('image').forEach((node) => {
    node.parentNode?.removeChild(node);
  });
}

/** Sanitiza una raíz clonada in place. */
function sanitizeClonedRoot(root: ParentNode): void {
  removeNoiseElements(root);
  removeBase64Images(root);
}

/** Serializa los hijos de un nodo sin inyección de HTML crudo. */
function serializeInnerHTML(node: Node): string {
  const serializer = new XMLSerializer();
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    out += serializer.serializeToString(child);
  }
  return out;
}

/**
 * Limpia una cadena HTML (salida de Readability o selección ya serializada):
 * quita ruido y restos de imágenes `data:image` sin inyección de HTML crudo.
 */
function stripDataImagesFromHtmlString(html: string): string {
  return html
    .replace(/<img\b[^>]*\bsrc\s*=\s*("[^"]*data:image[^"]*"|'[^']*data:image[^']*'|[^\s>]*data:image[^\s>]*)[^>]*>/gi, '')
    .replace(/<source\b[^>]*data:image[^>]*>/gi, '')
    .replace(/<image\b[^>]*>/gi, '')
    .replace(/\s(?:srcset)\s*=\s*("[^"]*data:image[^"]*"|'[^']*data:image[^']*')/gi, '');
}

/** Clona `node` y lo inserta en un `DocumentFragment`. No muta `node`. */
function cloneIntoFragment(node: Node, document: Document): DocumentFragment {
  const frag = document.createDocumentFragment();
  const cloned = node.cloneNode(true);
  if (cloned.nodeType === 9 /* DOCUMENT_NODE */) {
    // Un `Document` no puede ser hijo; movemos sus hijos clonados.
    const clonedDoc = cloned as Document;
    for (const child of Array.from(clonedDoc.childNodes)) frag.appendChild(child);
    return frag;
  }
  frag.appendChild(cloned);
  return frag;
}

/** Convierte una `SelectionInput` en `DocumentFragment` clonado, o `null`. */
function selectionToFragment(selection: SelectionInput, document: Document): DocumentFragment | null {
  if (selection === null || selection === undefined) return null;

  // Texto plano seleccionado.
  if (typeof selection === 'string') {
    if (selection.trim() === '') return null;
    const frag = document.createDocumentFragment();
    frag.appendChild(document.createTextNode(selection));
    return frag;
  }

  // Rango seleccionado: clona contenido sin mutar la selección original.
  if (isRange(selection)) {
    return selection.cloneContents();
  }

  // `window.getSelection()`: clona todos sus rangos en un solo fragmento.
  if (isSelection(selection)) {
    if (selection.rangeCount === 0) return null;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < selection.rangeCount; i += 1) {
      frag.appendChild(selection.getRangeAt(i).cloneContents());
    }
    return frag;
  }

  // Nodo / DocumentFragment seleccionado.
  if (isNode(selection)) {
    return cloneIntoFragment(selection, document);
  }

  return null;
}

/** Extrae contenido de una selección clonada. */
function extractFromFragment(
  frag: DocumentFragment,
  base: { title: string; url: string; capturedAt: string },
): ExtractedContent {
  sanitizeClonedRoot(frag);
  const html = stripDataImagesFromHtmlString(serializeInnerHTML(frag));
  return {
    html,
    textContent: normalizeText(frag.textContent),
    metadata: { title: base.title, url: base.url, capturedAt: base.capturedAt },
    usedSelection: true,
  };
}

/** Extrae en modo `full` sobre un clon del DOM. */
function extractFull(
  document: Document,
  base: { title: string; url: string; capturedAt: string },
): ExtractedContent {
  const clone = document.cloneNode(true) as Document;
  sanitizeClonedRoot(clone);

  const body: Node = clone.body ?? clone.documentElement ?? clone;
  const html = stripDataImagesFromHtmlString(serializeInnerHTML(body));

  return {
    html,
    textContent: normalizeText(body.textContent),
    metadata: { title: base.title, url: base.url, capturedAt: base.capturedAt },
    usedSelection: false,
  };
}

/** Extrae en modo `article` con `@mozilla/readability` sobre un clon. */
function extractArticle(
  document: Document,
  base: { title: string; url: string; capturedAt: string },
  forcedTitle?: string,
): ExtractedContent | null {
  // Readability MUTA el documento que recibe; le damos siempre un clon.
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
  // `options.title` forzado gana; luego título de Readability; luego documento.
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
 * Extrae contenido del `document`.
 *
 * No muta `document`. Si `options.selection` está presente y no está vacía,
 * tiene prioridad sobre la extracción completa.
 */
export function extractContent(document: Document, options: ExtractOptions = {}): ExtractedContent {
  const capturedAt = options.capturedAt ?? new Date().toISOString();
  const url = resolveUrl(document, options.url);
  const forcedTitle = options.title !== undefined && options.title.trim() !== ''
    ? options.title
    : undefined;
  const title = forcedTitle ?? documentTitle(document);
  const base = { title, url, capturedAt };

  // Selección prioritaria.
  const selectionFragment = selectionToFragment(options.selection ?? null, document);
  if (selectionFragment !== null && fragmentHasContent(selectionFragment)) {
    return extractFromFragment(selectionFragment, base);
  }

  const mode: ExtractionMode = options.mode ?? 'article';

  if (mode === 'full') {
    return extractFull(document, base);
  }

  // article (por defecto) con fallback a full.
  const article = extractArticle(document, base, forcedTitle);
  return article ?? extractFull(document, base);
}

/** Extrae sólo de una selección, sin tocar el `document`. */
export function extractSelection(
  selection: SelectionInput,
  document: Document,
  options: Omit<ExtractOptions, 'selection' | 'mode'> = {},
): ExtractedContent | null {
  const frag = selectionToFragment(selection, document);
  if (frag === null || !fragmentHasContent(frag)) return null;

  const capturedAt = options.capturedAt ?? new Date().toISOString();
  const url = resolveUrl(document, options.url);
  const title = options.title !== undefined && options.title.trim() !== ''
    ? options.title
    : documentTitle(document);

  return extractFromFragment(frag, { title, url, capturedAt });
}

/** Elementos sin texto que igualmente cuentan como contenido. */
const MEANINGFUL_SELECTOR = 'img, hr, br, table, pre, svg, video, audio, iframe, input, canvas, picture';

/** ¿Un nodo tiene contenido útil (texto o elemento significativo)? No muta nada. */
function nodeHasContent(node: Node): boolean {
  if ((node.textContent ?? '').trim() !== '') return true;
  if (node.nodeType === 1 /* ELEMENT_NODE */) {
    const el = node as Element;
    if (el.matches?.(MEANINGFUL_SELECTOR) || el.querySelector?.(MEANINGFUL_SELECTOR)) return true;
  }
  return false;
}

/** ¿El fragmento tiene contenido útil (texto o elemento no trivial)? */
function fragmentHasContent(frag: DocumentFragment): boolean {
  if (frag.childNodes.length === 0) return false;
  if ((frag.textContent ?? '').trim() !== '') return true;
  for (const child of Array.from(frag.childNodes)) {
    if (nodeHasContent(child)) return true;
  }
  return false;
}

/** ¿Hay una selección no vacía? No muta nada. */
export function hasSelection(selection: SelectionInput): boolean {
  if (selection === null || selection === undefined) return false;
  if (typeof selection === 'string') return selection.trim() !== '';
  if (isRange(selection)) return fragmentHasContent(selection.cloneContents());
  if (isSelection(selection)) {
    if (selection.rangeCount === 0) return false;
    if (selection.toString().trim() !== '') return true;
    // `Selection.toString()` puede no incluir nodos sin texto; revisa rangos
    for (let i = 0; i < selection.rangeCount; i += 1) {
      if (fragmentHasContent(selection.getRangeAt(i).cloneContents())) return true;
    }
    return false;
  }
  if (isNode(selection)) return nodeHasContent(selection) || selection.childNodes.length > 0;
  return false;
}
