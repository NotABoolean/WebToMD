// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildFrontmatter,
  convertToMarkdown,
  htmlToMarkdown,
  renderMarkdown,
} from './markdown.js';
import type { MarkdownMetadata } from '../shared/types.js';

const META: MarkdownMetadata = {
  title: 'Mi "Página"',
  url: 'https://example.com/a?x=1&y=2',
  capturedAt: '2026-12-01T00:00:00.000Z',
};

describe('markdown — YAML frontmatter', () => {
  it('emite frontmatter obligatorio al inicio con title/url/captured_at', () => {
    const md = convertToMarkdown('<p>hola</p>', { metadata: META });
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('title: "Mi \\"Página\\""');
    expect(md).toContain('url: "https://example.com/a?x=1&y=2"');
    expect(md).toContain('captured_at: "2026-12-01T00:00:00.000Z"');
    // cierra el bloque antes del cuerpo
    expect(md.indexOf('\n---\n')).toBeGreaterThan(0);
    expect(md).toContain('\n\nhola');
  });

  it('captured_at por defecto es ISO 8601 UTC', () => {
    const md = convertToMarkdown('<p>x</p>', { title: 'T', url: 'u' });
    const match = md.match(/captured_at: "([^"]+)"/);
    expect(match?.[1]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('buildFrontmatter escapa YAML', () => {
    const fm = buildFrontmatter({ title: 'a"b\\c\nd', url: 'x', capturedAt: 't' });
    expect(fm.startsWith('---\n')).toBe(true);
    expect(fm.endsWith('\n---')).toBe(true);
    expect(fm).toContain('title: "a\\"b\\\\c\\nd"');
  });

  it('acepta atajos title/url/capturedAt', () => {
    const md = convertToMarkdown('<p>x</p>', {
      title: 'T',
      url: 'https://u',
      capturedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(md).toContain('title: "T"');
    expect(md).toContain('url: "https://u"');
    expect(md).toContain('captured_at: "2026-12-01T00:00:00.000Z"');
  });
});

describe('markdown — conversión HTML -> Markdown', () => {
  it('encabezados, énfasis, listas', () => {
    const md = htmlToMarkdown('<h1>Título</h1><p><strong>a</strong> y <em>b</em></p><ul><li>x</li><li>y</li></ul>');
    expect(md).toContain('# Título');
    expect(md).toContain('**a**');
    expect(md).toContain('_b_');
    expect(md).toContain('- x');
    expect(md).toContain('- y');
  });

  it('tablas GFM', () => {
    const html = `<table>
      <thead><tr><th>Nombre</th><th>Valor</th></tr></thead>
      <tbody><tr><td>a</td><td>1</td></tr><tr><td>b</td><td>2</td></tr></tbody>
    </table>`;
    const md = htmlToMarkdown(html);
    expect(md).toContain('| Nombre | Valor |');
    expect(md).toMatch(/\|\s*-+\s*\|\s*-+\s*\|/);
    expect(md).toContain('| a | 1 |');
    expect(md).toContain('| b | 2 |');
  });

  it('listas de tareas GFM', () => {
    const md = htmlToMarkdown(
      '<ul><li><input type="checkbox" checked> hecho</li><li><input type="checkbox"> pendiente</li></ul>',
    );
    expect(md).toContain('- [x] hecho');
    expect(md).toContain('- [ ] pendiente');
  });

  it('tachado GFM', () => {
    const md = htmlToMarkdown('<p><del>viejo</del> <s>otro</s></p>');
    expect(md).toContain('~~viejo~~');
    expect(md).toContain('~~otro~~');
  });
});

describe('markdown — bloques de código cercados con lenguaje', () => {
  it('triple backtick + language-*', () => {
    const md = htmlToMarkdown('<pre><code class="language-js">const a = 1;</code></pre>');
    expect(md).toContain('```js\nconst a = 1;\n```');
  });

  it('lang-*', () => {
    const md = htmlToMarkdown('<pre><code class="lang-python">print(1)</code></pre>');
    expect(md).toContain('```python\nprint(1)\n```');
  });

  it('atributo lang', () => {
    const md = htmlToMarkdown('<pre><code lang="rust">fn main(){}</code></pre>');
    expect(md).toContain('```rust\nfn main(){}\n```');
  });

  it('lenguaje en <pre class=...>', () => {
    const md = htmlToMarkdown('<pre class="language-bash"><code>ls -la</code></pre>');
    expect(md).toContain('```bash\nls -la\n```');
  });

  it('<pre><code> anidado y con HTML interno', () => {
    const md = htmlToMarkdown(
      '<pre><code class="language-html"><span class="k">&lt;div&gt;</span>hola&lt;/div&gt;</code></pre>',
    );
    expect(md).toContain('```html');
    expect(md).toContain('<div>hola</div>');
    expect(md.trim().endsWith('```')).toBe(true);
  });

  it('<pre> sin <code>', () => {
    const md = htmlToMarkdown('<pre>linea1\n  linea2</pre>');
    expect(md).toContain('```\nlinea1\n  linea2\n```');
  });

  it('sin lenguaje -> ``` sin id', () => {
    const md = htmlToMarkdown('<pre><code>x=1</code></pre>');
    expect(md).toContain('```\nx=1\n```');
  });

  it('código con backticks internos usa fence más larga', () => {
    const md = htmlToMarkdown('<pre><code>a ``` b</code></pre>');
    expect(md).toContain('````');
  });

  it('conserva indentación interna del código', () => {
    const md = htmlToMarkdown('<pre><code class="language-py">def f():\n    return 1</code></pre>');
    expect(md).toContain('def f():\n    return 1');
  });

  it('código inline', () => {
    const md = htmlToMarkdown('<p>usa <code>npm install</code> ahora</p>');
    expect(md).toContain('`npm install`');
  });
});

describe('markdown — toggle includeLinks', () => {
  const html = '<p>Ver <a href="https://example.com">el sitio</a> por favor</p>';

  it('includeLinks por defecto true -> [texto](url)', () => {
    const md = htmlToMarkdown(html);
    expect(md).toContain('[el sitio](https://example.com)');
  });

  it('includeLinks=true explícito', () => {
    const md = htmlToMarkdown(html, { includeLinks: true });
    expect(md).toContain('[el sitio](https://example.com)');
  });

  it('includeLinks=false -> solo texto', () => {
    const md = htmlToMarkdown(html, { includeLinks: false });
    expect(md).toContain('el sitio');
    expect(md).not.toContain('[el sitio]');
    expect(md).not.toContain('https://example.com');
  });
});

describe('markdown — toggle includeImages', () => {
  const html = '<p>antes</p><img src="https://example.com/i.png" alt="alt texto"><p>después</p>';

  it('includeImages por defecto true -> ![alt](url)', () => {
    const md = htmlToMarkdown(html);
    expect(md).toContain('![alt texto](https://example.com/i.png)');
  });

  it('includeImages=false -> sin imágenes', () => {
    const md = htmlToMarkdown(html, { includeImages: false });
    expect(md).not.toContain('![');
    expect(md).not.toContain('https://example.com/i.png');
    expect(md).toContain('antes');
    expect(md).toContain('después');
  });
});

describe('markdown — eliminación total de data:image', () => {
  it('elimina <img data:image> con y sin includeImages', () => {
    const html =
      '<p>x</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" alt="dot"><img src="https://ok/x.png">';
    const md = htmlToMarkdown(html, { includeImages: true });
    expect(md.toLowerCase()).not.toContain('data:image');
    expect(md).not.toContain('base64');
    expect(md).toContain('https://ok/x.png');
    const md2 = htmlToMarkdown(html, { includeImages: false });
    expect(md2.toLowerCase()).not.toContain('data:image');
  });

  it('elimina data:image en srcset', () => {
    const md = htmlToMarkdown(
      '<img src="data:image/png;base64,AAAA" srcset="data:image/png;base64,BBBB 1x" alt="x">',
    );
    expect(md.toLowerCase()).not.toContain('data:image');
  });

  it('convertToMarkdown no contiene data:image', () => {
    const md = convertToMarkdown('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="a"><p>hi</p>', { metadata: META });
    expect(md.toLowerCase()).not.toContain('data:image');
  });
});

describe('markdown — normalización de espacios', () => {
  it('máximo 2 saltos de línea consecutivos', () => {
    const html = '<p>a</p>\n\n\n\n<p>b</p><div></div><div></div><p>c</p>';
    const md = htmlToMarkdown(html);
    expect(md).not.toMatch(/\n{3,}/);
  });

  it('convertToMarkdown no supera \\n\\n y no deja espacios al final', () => {
    const md = convertToMarkdown('<p>a</p><p></p><p></p><p>b</p>', { metadata: META });
    expect(md).not.toMatch(/\n{3,}/);
    expect(md).not.toMatch(/[ \t]+\n/);
    expect(md).not.toMatch(/\r/);
  });

  it('normaliza \\r\\n', () => {
    const md = htmlToMarkdown('<p>a</p>\r\n\r\n\r\n<p>b</p>');
    expect(md).not.toContain('\r');
    expect(md).not.toMatch(/\n{3,}/);
  });
});

describe('renderMarkdown', () => {
  it('combina html + metadata + toggles', () => {
    const md = renderMarkdown(
      { html: '<p>hola <a href="https://x">x</a></p>', metadata: META },
      { includeLinks: false },
    );
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('title: "Mi \\"Página\\""');
    expect(md).toContain('hola x');
    expect(md).not.toContain('[x]');
  });
});

describe('markdown — sanitización de URLs inseguras', () => {
  it('neutraliza enlaces javascript:, vbscript: y data: dejando solo el texto', () => {
    const html =
      '<p><a href="javascript:alert(1)">js</a> <a href="java\tscript:alert(2)">obf</a> <a href="vbscript:msgbox(1)">vbs</a> <a href="data:text/html,<script>x</script>">data</a></p>';
    const md = htmlToMarkdown(html, { includeLinks: true });
    expect(md).toContain('js');
    expect(md).toContain('obf');
    expect(md).toContain('vbs');
    expect(md).toContain('data');
    expect(md.toLowerCase()).not.toContain('javascript:');
    expect(md.toLowerCase()).not.toContain('vbscript:');
    expect(md.toLowerCase()).not.toContain('data:text/html');
  });

  it('descarta imágenes con esquemas ejecutables', () => {
    const md = htmlToMarkdown('<img src="javascript:alert(1)" alt="bad">', {
      includeImages: true,
    });
    expect(md).toBe('');
  });

  it('codifica paréntesis en URLs de enlaces e imágenes para evitar inyección Markdown', () => {
    const html =
      '<p><a href="https://example.com/a(1)b">doc</a> <img src="https://example.com/img(2).png" alt="foto"></p>';
    const md = htmlToMarkdown(html, { includeLinks: true, includeImages: true });
    expect(md).toContain('[doc](https://example.com/a%281%29b)');
    expect(md).toContain('![foto](https://example.com/img%282%29.png)');
  });
});
