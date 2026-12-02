// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  extractContent,
  extractSelection,
  hasSelection,
} from './extractor.js';

function makeDoc(html: string, url = 'https://example.com/article'): Document {
  return new JSDOM(html, { url }).window.document;
}

function serializeBody(doc: Document): string {
  return new XMLSerializer().serializeToString(doc.body);
}

const LONG_PARAGRAPH =
  'Este es un artículo de prueba con suficiente texto para que Readability lo considere contenido. '.repeat(
    20,
  );

describe('extractor — no mutación del document original', () => {
  it('modo full no muta el document', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>T</title></head><body>
      <nav>menu</nav><main><p>hola</p></main><script>bad()</script><style>x{}</style>
      <footer>pie</footer><svg><circle/></svg>
      <img src="data:image/png;base64,AAAA">
      <img src="https://example.com/ok.png"></body></html>`);
    const before = serializeBody(doc);

    extractContent(doc, { mode: 'full' });

    expect(serializeBody(doc)).toBe(before);
    expect(doc.querySelector('nav')).not.toBeNull();
    expect(doc.querySelector('script')).not.toBeNull();
    expect(doc.querySelector('style')).not.toBeNull();
    expect(doc.querySelector('svg')).not.toBeNull();
    expect(doc.querySelector('footer')).not.toBeNull();
  });

  it('modo article no muta el document', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>Artículo</title></head><body>
      <nav>menu</nav><article><h1>Hola</h1><p>${LONG_PARAGRAPH}</p></article>
      <footer>pie</footer><script>bad()</script></body></html>`);
    const before = serializeBody(doc);

    extractContent(doc, { mode: 'article' });

    expect(serializeBody(doc)).toBe(before);
    expect(doc.querySelector('nav')).not.toBeNull();
    expect(doc.querySelector('script')).not.toBeNull();
    expect(doc.querySelector('footer')).not.toBeNull();
  });

  it('selección no muta el document ni la selección', () => {
    const doc = makeDoc(`<!doctype html><html><body><p id="a">hola <b>mundo</b></p><script>x</script></body></html>`);
    const p = doc.getElementById('a');
    expect(p).not.toBeNull();
    const beforeDoc = serializeBody(doc);
    const beforeNode = p ? new XMLSerializer().serializeToString(p) : '';

    extractContent(doc, { selection: p });

    expect(serializeBody(doc)).toBe(beforeDoc);
    expect(p ? new XMLSerializer().serializeToString(p) : '').toBe(beforeNode);
    expect(doc.querySelector('script')).not.toBeNull();
  });
});

describe('extractor — modo article (Readability)', () => {
  it('elimina menús, anuncios y ruido conservando el artículo', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>Mi Artículo</title></head><body>
      <nav class="menu"><a href="/x">Inicio</a></nav>
      <aside class="ad">Publicidad</aside>
      <article>
        <h1>Mi Artículo</h1>
        <p>${LONG_PARAGRAPH}</p>
        <p>Segundo párrafo con más contenido para reforzar el artículo. ${LONG_PARAGRAPH}</p>
      </article>
      <footer>© 2026</footer>
      <script>tracking()</script></body></html>`);

    const out = extractContent(doc, { mode: 'article' });

    expect(out.usedSelection).toBe(false);
    expect(out.metadata.title).toBe('Mi Artículo');
    expect(out.metadata.url).toBe('https://example.com/article');
    expect(out.metadata.capturedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(out.html).toContain('Segundo párrafo');
    expect(out.html).not.toContain('Publicidad');
    expect(out.html.toLowerCase()).not.toContain('tracking()');
    expect(out.html).not.toMatch(/data:image/i);
    expect(out.textContent.length).toBeGreaterThan(0);
  });

  it('article es el modo por defecto', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>T</title></head><body><article><p>${LONG_PARAGRAPH}</p></article></body></html>`);
    const out = extractContent(doc);
    expect(out.usedSelection).toBe(false);
  });

  it('honra url/title/capturedAt forzados', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>Real</title></head><body><p>${LONG_PARAGRAPH}</p></body></html>`);
    const out = extractContent(doc, {
      title: 'Forzado',
      url: 'https://override.example/',
      capturedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(out.metadata.title).toBe('Forzado');
    expect(out.metadata.url).toBe('https://override.example/');
    expect(out.metadata.capturedAt).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('extractor — modo full', () => {
  it('elimina script/style/nav/footer/svg y base64 conservando el resto', () => {
    const doc = makeDoc(`<!doctype html><html><head><title>Docs</title><style>body{}</style></head><body>
      <nav>nav</nav>
      <main>
        <h1>Título</h1>
        <p>Contenido útil <b>fuerte</b>.</p>
        <pre><code class="language-js">const a = 1;</code></pre>
        <table><tr><td>a</td></tr></table>
        <img src="https://example.com/ok.png" alt="ok">
        <img src="data:image/png;base64,AAAA" alt="embedded">
        <picture><source src="data:image/png;base64,BBBB"><img src="data:image/gif;base64,CCCC"></picture>
      </main>
      <footer>footer</footer>
      <svg><rect/></svg>
      <script>bad()</script>
      </body></html>`);

    const out = extractContent(doc, { mode: 'full' });

    expect(out.usedSelection).toBe(false);
    expect(out.html).toContain('Contenido útil');
    expect(out.html).toContain('<pre>');
    expect(out.html).toContain('<table>');
    expect(out.html).toContain('https://example.com/ok.png');
    expect(out.html.toLowerCase()).not.toContain('<script');
    expect(out.html.toLowerCase()).not.toContain('<style');
    expect(out.html.toLowerCase()).not.toContain('<nav');
    expect(out.html.toLowerCase()).not.toContain('<footer');
    expect(out.html.toLowerCase()).not.toContain('<svg');
    expect(out.html.toLowerCase()).not.toContain('data:image');
    expect(out.html).not.toContain('Publicidad');
  });

  it('conserva el resto del DOM en SPA', () => {
    const doc = makeDoc(`<!doctype html><html><body><div id="app"><section>A</section><section>B</section></div></body></html>`);
    const out = extractContent(doc, { mode: 'full' });
    expect(out.html).toContain('<section>A</section>');
    expect(out.html).toContain('<section>B</section>');
  });
});

describe('extractor — selección prioritaria', () => {
  const html = `<!doctype html><html><head><title>Página</title></head><body>
    <p id="target">Seleccionado <b>fuerte</b></p>
    <nav>menu</nav><footer>pie</footer><script>x</script>
    <p id="other">Otro</p></body></html>`;

  it('prioriza un nodo seleccionado (clonado)', () => {
    const doc = makeDoc(html);
    const target = doc.getElementById('target');
    const out = extractContent(doc, { selection: target });
    expect(out.usedSelection).toBe(true);
    expect(out.html).toContain('Seleccionado');
    expect(out.html).toContain('<b>fuerte</b>');
    expect(out.html).not.toContain('Otro');
    expect(out.html.toLowerCase()).not.toContain('<nav');
    expect(out.metadata.title).toBe('Página');
  });

  it('prioriza texto seleccionado (string)', () => {
    const doc = makeDoc(html);
    const out = extractContent(doc, { selection: '  texto plano seleccionado  ' });
    expect(out.usedSelection).toBe(true);
    expect(out.html).toContain('texto plano seleccionado');
    expect(out.html).not.toContain('Otro');
  });

  it('prioriza un Range seleccionado (cloneContents)', () => {
    const doc = makeDoc(html);
    const target = doc.getElementById('target');
    expect(target).not.toBeNull();
    const range = doc.createRange();
    range.selectNodeContents(target as Node);
    const beforeRange = new XMLSerializer().serializeToString(range.cloneContents());

    const out = extractContent(doc, { selection: range });

    expect(out.usedSelection).toBe(true);
    expect(out.html).toContain('Seleccionado');
    // el rango original no se muta
    expect(new XMLSerializer().serializeToString(range.cloneContents())).toBe(beforeRange);
  });

  it('prioriza un DocumentFragment seleccionado', () => {
    const doc = makeDoc(html);
    const frag = doc.createDocumentFragment();
    const p = doc.createElement('p');
    p.textContent = 'en fragmento';
    frag.appendChild(p);
    const out = extractContent(doc, { selection: frag });
    expect(out.usedSelection).toBe(true);
    expect(out.html).toContain('en fragmento');
    // el fragmento pasado sigue intacto
    expect(frag.querySelector('p')?.textContent).toBe('en fragmento');
  });

  it('selección vacía cae a extracción del documento', () => {
    const doc = makeDoc(html);
    const empty = doc.createDocumentFragment();
    const out = extractContent(doc, { selection: '   ', mode: 'full' });
    expect(out.usedSelection).toBe(false);
    const out2 = extractContent(doc, { selection: empty, mode: 'full' });
    expect(out2.usedSelection).toBe(false);
    const out3 = extractContent(doc, { selection: null, mode: 'full' });
    expect(out3.usedSelection).toBe(false);
  });
});

describe('extractSelection / hasSelection', () => {
  it('extractSelection devuelve null sin contenido', () => {
    const doc = makeDoc(`<!doctype html><html><body><p>x</p></body></html>`);
    expect(extractSelection(null, doc)).toBeNull();
    expect(extractSelection('   ', doc)).toBeNull();
    expect(extractSelection(doc.createDocumentFragment(), doc)).toBeNull();
  });

  it('extractSelection no toca el document', () => {
    const doc = makeDoc(`<!doctype html><html><body><p id="a">hola</p><script>x</script></body></html>`);
    const before = serializeBody(doc);
    const out = extractSelection(doc.getElementById('a'), doc, { capturedAt: '2026-12-01T00:00:00.000Z' });
    expect(out?.usedSelection).toBe(true);
    expect(serializeBody(doc)).toBe(before);
    expect(doc.querySelector('script')).not.toBeNull();
  });

  it('hasSelection', () => {
    const doc = makeDoc(`<!doctype html><html><body><p id="a">hola</p></body></html>`);
    expect(hasSelection(null)).toBe(false);
    expect(hasSelection('')).toBe(false);
    expect(hasSelection('   ')).toBe(false);
    expect(hasSelection('x')).toBe(true);
    expect(hasSelection(doc.getElementById('a'))).toBe(true);
    expect(hasSelection(doc.createDocumentFragment())).toBe(false);

    const range = doc.createRange();
    range.selectNodeContents(doc.getElementById('a') as Node);
    expect(hasSelection(range)).toBe(true);
  });
});
