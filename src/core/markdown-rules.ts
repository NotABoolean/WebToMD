/**
 * Configuración de Turndown y reglas personalizadas de conversión HTML -> Markdown.
 */
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { isDataImage } from './dom-sanitize.js';

/** Opciones de renderizado que controlan qué elementos se preservan en Markdown. */
export interface MarkdownRenderOptions {
  /** Incluir enlaces `[texto](url)`. Por defecto `true`. */
  includeLinks?: boolean;
  /** Incluir imágenes `![alt](url)`. Por defecto `true`. */
  includeImages?: boolean;
}

const FENCE = '```';

/** Esquemas peligrosos que nunca deben propagarse a enlaces o imágenes Markdown. */
const UNSAFE_URL_SCHEME = /^(?:javascript|vbscript|data):/i;

/**
 * Valida que una URL no use esquemas ejecutables o `data:` (incluso ofuscados
 * con espacios o caracteres de control ASCII).
 */
function isSafeMarkdownUrl(rawUrl: string): boolean {
  const normalized = rawUrl.replace(/[\u0000-\u0020\u007F]+/g, '');
  if (normalized === '') return false;
  return !UNSAFE_URL_SCHEME.test(normalized);
}

/** Codifica paréntesis y espacios para evitar ruptura o inyección en `(url)`. */
function escapeMarkdownUrl(url: string): string {
  return url.trim().replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
}

/** Escapa corchetes y barras invertidas en textos `alt` de imágenes Markdown. */
function escapeAlt(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1');
}

/** Extrae el lenguaje de clases `language-*` o `lang-*` habituales en syntax highlighters. */
function extractLanguage(classString: string): string | null {
  const match = classString.match(/(?:language|lang)-([A-Za-z0-9_+#.-]+)/i);
  return match?.[1] ?? null;
}

/** Devuelve el `<code>` interno de un `<pre>` o el propio `<pre>` si no hay hijo. */
function findCodeElement(pre: Element): Element {
  return pre.querySelector('code') ?? pre;
}

/** Normaliza saltos y espacios finales dentro de un bloque de código preservando indentación. */
function codeText(element: Element): string {
  return (element.textContent ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
    .replace(/[ \t]+$/gm, '');
}

/** Convierte `<pre>` (incluidos `<pre><code>` anidados) en bloque cercado con lenguaje. */
function fencedCodeBlockReplacement(node: Element): string {
  const codeEl = findCodeElement(node);

  const classString = `${codeEl.getAttribute('class') ?? ''} ${node.getAttribute('class') ?? ''}`;
  const langAttr = codeEl.getAttribute('lang') ?? node.getAttribute('lang') ?? '';
  const language =
    extractLanguage(classString) ??
    extractLanguage(langAttr) ??
    (langAttr.trim() !== '' && !langAttr.includes(' ') ? langAttr.trim() : null) ??
    '';

  const text = codeText(codeEl);
  // Si el propio código contiene ``` usamos cuatro backticks para no cerrar el bloque antes de tiempo.
  const fence = text.includes(FENCE) ? '````' : FENCE;

  return `\n\n${fence}${language}\n${text}\n${fence}\n\n`;
}

/** Construye una instancia configurada de `TurndownService` con GFM y reglas WebToMD. */
export function createTurndownService(options: MarkdownRenderOptions): TurndownService {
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

  // Tablas GFM, listas de tareas y tachado base.
  service.use(gfm);

  // El plugin GFM emite `~x~`; forzamos doble virgulilla `~~x~~` compatible con GFM estándar.
  service.addRule('webtomd-strikethrough', {
    filter: (node) => {
      const name = node.nodeName.toUpperCase();
      return name === 'DEL' || name === 'S' || name === 'STRIKE';
    },
    replacement: (content) => `~~${content}~~`,
  });

  // Imágenes: respeta `includeImages`, pero descarta siempre `data:image/...` y esquemas inseguros.
  service.addRule('webtomd-image', {
    filter: (node) => node.nodeName === 'IMG',
    replacement: (_content, node) => {
      if (!includeImages) return '';
      const img = node as HTMLImageElement;
      const src = img.getAttribute('src') ?? '';
      if (src.trim() === '' || isDataImage(src) || !isSafeMarkdownUrl(src)) return '';

      const alt = escapeAlt(img.getAttribute('alt') ?? '');
      const safeSrc = escapeMarkdownUrl(src);
      const title = img.getAttribute('title');
      const titlePart =
        title !== null && title.trim() !== '' ? ` "${title.replace(/"/g, '\\"')}"` : '';

      return `![${alt}](${safeSrc}${titlePart})`;
    },
  });

  // Enlaces: respeta `includeLinks` y neutraliza esquemas peligrosos dejando solo el texto.
  service.addRule('webtomd-link', {
    filter: 'a',
    replacement: (content, node) => {
      if (!includeLinks) return content;
      const anchor = node as HTMLAnchorElement;
      const href = anchor.getAttribute('href') ?? '';
      if (href.trim() === '' || !isSafeMarkdownUrl(href)) return content;

      const safeHref = escapeMarkdownUrl(href);
      const title = anchor.getAttribute('title');
      const titlePart =
        title !== null && title.trim() !== '' ? ` "${title.replace(/"/g, '\\"')}"` : '';

      return `[${content}](${safeHref}${titlePart})`;
    },
  });

  // Bloques `<pre>` tratados con el texto crudo para no perder saltos ni lenguaje.
  service.addRule('webtomd-codeblock', {
    filter: (node) => node.nodeName === 'PRE',
    replacement: (_content, node) => fencedCodeBlockReplacement(node as Element),
  });

  return service;
}
