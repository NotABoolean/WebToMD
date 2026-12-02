/**
 * Conversión HTML -> Markdown 100 % pura (Fase 2).
 *
 * - `turndown` + `turndown-plugin-gfm` (tablas GFM, listas de tareas, tachado).
 * - Bloques de código cercados con triple backtick ``` preservando el lenguaje
 *   desde `class="language-*"` (o `lang-*` / atributo `lang`), incluido
 *   `<pre><code>` anidado.
 * - YAML frontmatter al inicio: `title`, `url`, `captured_at`.
 * - Toggles `includeLinks` (`[texto](url)` vs `texto`) e `includeImages`
 *   (`![alt](url)`); las imágenes `data:image/...` se eliminan SIEMPRE.
 * - Normalización: máximo 2 saltos de línea consecutivos (`\n\n`).
 *
 * SIN APIs de extensión (ninguna API del navegador). `MarkdownMetadata` viene de
 * `src/shared/types.ts`.
 */
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import type { MarkdownMetadata } from '../shared/types.js';

export interface MarkdownRenderOptions {
  /** Incluir enlaces `[texto](url)`. Por defecto `true`. */
  includeLinks?: boolean;
  /** Incluir imágenes `![alt](url)`. Por defecto `true`. */
  includeImages?: boolean;
}

export interface ConvertOptions extends MarkdownRenderOptions {
  /** Metadatos para el frontmatter. */
  metadata?: MarkdownMetadata;
  /** Atajos si no se pasa `metadata`. */
  title?: string;
  url?: string;
  /** `captured_at` ISO 8601 UTC; por defecto `new Date().toISOString()`. */
  capturedAt?: string;
}

const DATA_IMAGE_PREFIX = 'data:image';
const FENCE = '```';

/** ¿`src` es una imagen embebida `data:image/...`? */
function isDataImage(src: string | null): boolean {
  return (src ?? '').trim().toLowerCase().startsWith(DATA_IMAGE_PREFIX);
}

/** Escapa caracteres Markdown sensibles en `alt`. */
function escapeAlt(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}

/** Elimina imágenes `data:image/...` de la salida Markdown. */
function stripDataImages(md: string): string {
  return md
    // ![alt](data:image/...)
    .replace(/!\[[^\]]*\]\(\s*<?data:image[^)\s]*\s*(?:"[^"]*"|'[^']*'|\([^)]*\))?\s*\)/gi, '')
    // restos de <img ... data:image ...> sin convertir
    .replace(/<img\b[^>]*data:image[^>]*>/gi, '')
    // URIs data:image sueltas
    .replace(/data:image\/[^\s"'`)]+/gi, '');
}

/** Colapsa 3+ saltos de línea a 2 y normaliza `\r\n`. */
function normalizeNewlines(md: string): string {
  return md
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/** Extrae el identificador de lenguaje de `class="language-*"` / `lang-*`. */
function extractLanguage(classString: string): string | null {
  const match = classString.match(/(?:language|lang)-([A-Za-z0-9_+#.-]+)/i);
  return match?.[1] ?? null;
}

/** Busca `<code>` dentro de `<pre>`. */
function findCodeElement(pre: Element): Element {
  const code = pre.querySelector('code');
  return code ?? pre;
}

/** Texto de un bloque de código, normalizado sin perder indentación. */
function codeText(element: Element): string {
  const raw = element.textContent ?? '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
    .replace(/[ \t]+$/gm, '');
}

/** Regla de bloque de código cercado con lenguaje. */
function fencedCodeBlockReplacement(content: string, node: Element): string {
  void content; // usamos texto crudo, no la conversión interna
  const pre = node;
  const codeEl = findCodeElement(pre);

  const classString = `${codeEl.getAttribute('class') ?? ''} ${pre.getAttribute('class') ?? ''}`;
  const langAttr = codeEl.getAttribute('lang') ?? pre.getAttribute('lang') ?? '';
  const language =
    extractLanguage(classString) ??
    extractLanguage(langAttr) ??
    (langAttr.trim() !== '' && !langAttr.includes(' ') ? langAttr.trim() : null) ??
    '';

  const text = codeText(codeEl);

  // Fence más larga si el código ya contiene ```.
  const fence = text.includes(FENCE) ? '````' : FENCE;

  return `\n\n${fence}${language}\n${text}\n${fence}\n\n`;
}

/** Construye un `TurndownService` con reglas WebToMD. */
function createService(options: MarkdownRenderOptions): TurndownService {
  const includeLinks = options.includeLinks ?? true;
  const includeImages = options.includeImages ?? true;

  const service = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    fence: FENCE,
    emDelimiter: '_',
    strongDelimiter: '**',
    linkStyle: 'inlined',
    preformattedCode: false,
  });

  // GFM: tablas, tachado, listas de tareas, código resaltado.
  service.use(gfm);

  // Tachado GFM `~~x~~` (el plugin base emite `~x~`; reforzamos `~~`).
  service.addRule('webtomd-strikethrough', {
    filter: (node) => {
      const name = node.nodeName.toUpperCase();
      return name === 'DEL' || name === 'S' || name === 'STRIKE';
    },
    replacement: (content) => `~~${content}~~`,
  });

  // Imágenes: `![alt](url)`; elimina siempre `data:image/...`.
  service.addRule('webtomd-image', {
    filter: (node) => node.nodeName === 'IMG',
    replacement: (_content, node) => {
      if (!includeImages) return '';
      const img = node as HTMLImageElement;
      const src = img.getAttribute('src') ?? '';
      if (src.trim() === '' || isDataImage(src)) return '';
      const alt = escapeAlt(img.getAttribute('alt') ?? '');
      const title = img.getAttribute('title');
      const titlePart = title !== null && title.trim() !== '' ? ` "${title.replace(/"/g, '\\"')}"` : '';
      return `![${alt}](${src}${titlePart})`;
    },
  });

  // Enlaces: con `includeLinks=false`, deja solo el texto.
  if (!includeLinks) {
    service.addRule('webtomd-link', {
      filter: 'a',
      replacement: (content) => content,
    });
  }

  // Bloques de código cercados con lenguaje (incluye `<pre><code>` anidado).
  service.addRule('webtomd-codeblock', {
    filter: (node) => node.nodeName === 'PRE',
    replacement: (content, node) => fencedCodeBlockReplacement(content, node as Element),
  });

  return service;
}

/** Normaliza espacios tras marcadores de lista, sin tocar bloques cercados. */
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

/** Limpia `data:image`, colapsa saltos de línea, normaliza listas y recorta. */
function cleanMarkdown(md: string): string {
  return normalizeNewlines(normalizeLists(stripDataImages(md)));
}

/** HTML -> cuerpo Markdown (sin frontmatter). */
export function htmlToMarkdown(html: string, options: MarkdownRenderOptions = {}): string {
  const service = createService(options);
  const cleanedInput = stripDataImages(html);
  const out = service.turndown(cleanedInput);
  return cleanMarkdown(out);
}

/** Cita una cadena para YAML entre comillas dobles. */
function yamlQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

/** Construye el bloque YAML frontmatter obligatorio. */
export function buildFrontmatter(metadata: MarkdownMetadata): string {
  return [
    '---',
    `title: ${yamlQuote(metadata.title)}`,
    `url: ${yamlQuote(metadata.url)}`,
    `captured_at: ${yamlQuote(metadata.capturedAt)}`,
    '---',
  ].join('\n');
}

/** Normaliza/deriva `MarkdownMetadata`. */
function resolveMetadata(options: ConvertOptions): MarkdownMetadata {
  const meta = options.metadata;
  return {
    title: meta?.title ?? options.title ?? 'untitled',
    url: meta?.url ?? options.url ?? '',
    capturedAt: meta?.capturedAt ?? options.capturedAt ?? new Date().toISOString(),
  };
}

/** HTML -> documento Markdown completo con YAML frontmatter. */
export function convertToMarkdown(html: string, options: ConvertOptions = {}): string {
  const body = htmlToMarkdown(html, options);
  const frontmatter = buildFrontmatter(resolveMetadata(options));
  const doc = body === '' ? `${frontmatter}\n` : `${frontmatter}\n\n${body}\n`;
  // Reafirma invariantes globales sobre el documento final.
  return normalizeNewlinesKeepFrontmatter(doc);
}

/** Normaliza sin romper el `---` del frontmatter. */
function normalizeNewlinesKeepFrontmatter(doc: string): string {
  // `normalizeNewlines` no toca `---`; aplica colapso global de saltos.
  return doc.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+$/gm, '');
}

/** Convierte contenido ya extraído (`ExtractedContent`-like) a Markdown. */
export function renderMarkdown(
  content: { html: string; metadata: MarkdownMetadata },
  options: MarkdownRenderOptions = {},
): string {
  return convertToMarkdown(content.html, { ...options, metadata: content.metadata });
}
