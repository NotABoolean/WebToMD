/**
 * Manejo puro de selecciones DOM sin mutar la selección ni el documento origen.
 */

/** Fuente de selección admitida por el extractor. Siempre se clona antes de leerla. */
export type SelectionInput =
  /** Texto plano seleccionado. */
  | string
  /** Nodo o elemento seleccionado (`cloneNode(true)`). */
  | Node
  /** Fragmento de selección (`cloneNode(true)`). */
  | DocumentFragment
  /** Rango seleccionado (`Range.cloneContents()`). */
  | Range
  /** Selección actual del navegador (`window.getSelection()`, clona sus rangos). */
  | Selection
  /** Sin selección. */
  | null;

/** Elementos sin texto propio que igualmente representan contenido útil. */
const MEANINGFUL_SELECTOR =
  'img, hr, br, table, pre, svg, video, audio, iframe, input, canvas, picture';

/*
 * Se usa duck-typing en lugar de `instanceof` porque los nodos creados en
 * iframes o en entornos JSDOM de test pertenecen a realms distintos al global.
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

/** Clona `node` en un `DocumentFragment` nuevo sin mutar el nodo original. */
function cloneIntoFragment(node: Node, document: Document): DocumentFragment {
  const frag = document.createDocumentFragment();
  const cloned = node.cloneNode(true);

  if (cloned.nodeType === 9 /* DOCUMENT_NODE */) {
    // Un `Document` no puede insertarse como hijo directo; movemos sus hijos clonados.
    const clonedDoc = cloned as Document;
    for (const child of Array.from(clonedDoc.childNodes)) {
      frag.appendChild(child);
    }
    return frag;
  }

  frag.appendChild(cloned);
  return frag;
}

/** Comprueba si un nodo contiene texto o algún elemento significativo. */
function nodeHasContent(node: Node): boolean {
  if ((node.textContent ?? '').trim() !== '') return true;
  if (node.nodeType === 1 /* ELEMENT_NODE */) {
    const el = node as Element;
    if (el.matches?.(MEANINGFUL_SELECTOR) || el.querySelector?.(MEANINGFUL_SELECTOR)) {
      return true;
    }
  }
  return false;
}

/**
 * Convierte una `SelectionInput` en un `DocumentFragment` clonado, o devuelve
 * `null` si la selección está vacía o no existe.
 */
export function selectionToFragment(
  selection: SelectionInput,
  document: Document,
): DocumentFragment | null {
  if (selection === null || selection === undefined) return null;

  if (typeof selection === 'string') {
    if (selection.trim() === '') return null;
    const frag = document.createDocumentFragment();
    frag.appendChild(document.createTextNode(selection));
    return frag;
  }

  if (isRange(selection)) {
    return selection.cloneContents();
  }

  if (isSelection(selection)) {
    if (selection.rangeCount === 0) return null;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < selection.rangeCount; i += 1) {
      frag.appendChild(selection.getRangeAt(i).cloneContents());
    }
    return frag;
  }

  if (isNode(selection)) {
    return cloneIntoFragment(selection, document);
  }

  return null;
}

/** Indica si un `DocumentFragment` contiene texto o elementos no triviales. */
export function fragmentHasContent(frag: DocumentFragment): boolean {
  if (frag.childNodes.length === 0) return false;
  if ((frag.textContent ?? '').trim() !== '') return true;
  for (const child of Array.from(frag.childNodes)) {
    if (nodeHasContent(child)) return true;
  }
  return false;
}

/** Comprueba si existe una selección no vacía sin mutar nodos ni rangos. */
export function hasSelection(selection: SelectionInput): boolean {
  if (selection === null || selection === undefined) return false;
  if (typeof selection === 'string') return selection.trim() !== '';
  if (isRange(selection)) return fragmentHasContent(selection.cloneContents());

  if (isSelection(selection)) {
    if (selection.rangeCount === 0) return false;
    if (selection.toString().trim() !== '') return true;
    // `Selection.toString()` puede omitir elementos sin texto (ej. imágenes); revisamos rangos.
    for (let i = 0; i < selection.rangeCount; i += 1) {
      if (fragmentHasContent(selection.getRangeAt(i).cloneContents())) return true;
    }
    return false;
  }

  if (isNode(selection)) {
    return nodeHasContent(selection) || selection.childNodes.length > 0;
  }

  return false;
}
