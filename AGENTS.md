# AGENTS.md — WebToMD

Guía técnica de arquitectura, stack, componentes y flujos para desarrolladores y agentes que trabajen en **WebToMD**.

---

## 1. Visión general

**WebToMD** es una extensión de navegador **Manifest V3** para **Firefox / Gecko** (compatible con **Zen Browser** en Linux y Windows, `strict_min_version: "140.0"`) que convierte la pestaña activa (o la selección actual) en un documento **Markdown limpio y optimizado para LLMs**, ejecutándose **100 % en local** (sin servidores externos, CDNs ni telemetría).

Permisos declarados en `manifest.json` (principio de mínimo privilegio):
- `activeTab` — acceso temporal a la pestaña activa al invocar un comando o el popup.
- `scripting` — inyección bajo demanda de `content.js` y funciones auxiliares en la pestaña activa.
- `clipboardWrite` — escritura del Markdown resultante al portapapeles.
- `downloads` — descarga del archivo `.md` generado.
- `storage` — persistencia local de preferencias en `browser.storage.local`.

---

## 2. Stack tecnológico

| Capa | Tecnología / Paquete | Uso |
| :--- | :--- | :--- |
| Lenguaje | **TypeScript** (`strict: true`, `ES2022`) | Tipado estricto en núcleo y adaptador |
| Bundler | **esbuild** (`esbuild.config.mjs`) | Genera bundles IIFE autocontenidos en `dist/` (`minify: false`, sin CDNs) |
| Extracción DOM | **`@mozilla/readability`** | Limpieza principal en modo Artículo sobre clon del DOM |
| HTML → Markdown | **`turndown`** + **`turndown-plugin-gfm`** | Tablas GFM, listas de tareas, tachado y bloques de código cercados |
| WebExtension API | **`webextension-polyfill`** + `@types/webextension-polyfill` | API `browser.*` tipada en `background.ts` y `popup.ts` |
| Tests unitarios | **Vitest** + **jsdom** | Pruebas rápidas del núcleo puro `src/core/` sin abrir navegador |
| Validación / Firma | **`web-ext`** | Linter AMO (`web-ext lint`) y firma unlisted (`web-ext sign`) |

---

## 3. Arquitectura y estructura del proyecto

El proyecto separa estrictamente la lógica de negocio pura del adaptador del navegador:

```text
WebToMD/
├── .agents/
│   └── skills/                # Skills locales (typescript-skills y ponytail)
├── icons/                     # Iconos PNG (48, 96, 128 px) copiados a dist/icons/
├── manifest.json              # Manifiesto MV3 Gecko (copiado a dist/)
├── esbuild.config.mjs         # Empaquetado IIFE -> dist/
├── tsconfig.json              # Configuración TypeScript estricta
├── package.json               # Scripts: build, typecheck, test, lint, sign:unlisted
├── docs/                      # SPEC.md, TASKS.md, REVIEW_CHECKLIST.md
└── src/
    ├── shared/
    │   ├── types.ts           # Contratos compartidos y createExtractionFailure()
    │   ├── settings.ts        # normalizeSettings() 100 % puro (sin browser.*)
    │   ├── url.ts             # isProtectedUrl() 100 % puro (sin browser.*)
    │   └── security.test.ts   # Tests unitarios de fronteras de seguridad
    ├── core/                  # 100 % TypeScript puro (PROHIBIDO usar browser.* / chrome.*)
    │   ├── dom-sanitize.ts    # Sanitización de clones DOM, XMLSerializer y data:image
    │   ├── selection.ts       # Clonado seguro de SelectionInput y detección de contenido
    │   ├── extractor.ts       # extractContent(): Readability / modo full / selección
    │   ├── markdown-rules.ts  # Reglas Turndown, GFM y bloques de código cercados
    │   ├── markdown-format.ts # YAML frontmatter, normalización de saltos y listas
    │   ├── markdown.ts        # convertToMarkdown() / htmlToMarkdown() / renderMarkdown()
    │   ├── filename.ts        # buildMarkdownFilename() / sanitizeFilename() (Win + Linux)
    │   └── *.test.ts          # Suite unitaria Vitest + jsdom
    ├── types/
    │   └── turndown-plugin-gfm.d.ts
    └── extension/             # Adaptador Gecko MV3 (única capa que usa browser.*)
        ├── background.ts      # Orquestación: commands, runtime.onMessage y entrega
        ├── tab-bridge.ts      # isProtectedUrl(), getActiveTab(), inyección y toast en tab
        ├── settings-storage.ts# readSettings() y writeSettings() en browser.storage.local
        ├── clipboard.ts       # copyToClipboard() con fallback inyectado en pestaña
        ├── download.ts        # downloadMarkdown() con Blob URL y limpieza segura
        ├── toast.ts           # Toast aislado con Shadow DOM y textContent (sin innerHTML)
        ├── content.ts         # Script inyectado: lee DOM/selección y registra hooks
        ├── popup.ts           # UI settings (storage.local) y disparador de acciones
        ├── popup.html         # Marcado estático del popup
        └── popup.css          # Estilos locales del popup
```

### Regla de frontera
- **`src/core/`** no debe importar `webextension-polyfill` ni referenciar `browser.*` / `chrome.*`, y nunca debe mutar el `document` original (trabaja siempre sobre clones con `cloneNode(true)` / `Range.cloneContents()`).
- **`src/extension/`** concentra toda interacción con APIs de extensión, DOM activo y portapapeles/descargas.

---

## 4. Componentes y responsabilidades

1. **`src/shared/types.ts`**
   - Define `WebToMDSettings` (`mode`: `'article' | 'full'`, `includeLinks`, `includeImages`), `DEFAULT_SETTINGS` y `STORAGE_KEY_SETTINGS` (`'webtomd_settings'`).
   - Define los mensajes tipados `ExtensionMessage` (`EXTRACT_AND_CONVERT`, `SHOW_TOAST`, `TRIGGER_ACTION`, etc.) y `ExtensionResponse` / `ExtractionResult`.

2. **`src/core/extractor.ts`**
   - `extractContent(doc, options)`:
     - Prioriza la selección del usuario (`SelectionInput`) si no está vacía (`usedSelection: true`).
     - En modo **`article`** (por defecto): ejecuta `@mozilla/readability` sobre un clon del DOM; si no extrae contenido, hace fallback a modo `full`.
     - En modo **`full`** (Docs/SPA): clona el DOM y elimina `<script>`, `<style>`, `<nav>`, `<footer>`, `<svg>` e imágenes `data:image/...`, conservando el resto.

3. **`src/core/markdown.ts`**
   - `convertToMarkdown(html, options)`:
     - Convierte HTML a Markdown con `turndown` + `gfm`.
     - Conserva bloques `<pre><code>` (incluidos anidados) como cercados con triple backtick ```` ``` ```` y lenguaje detectado desde `class="language-*"` / `lang-*`.
     - Respeta los toggles `includeLinks` e `includeImages`, pero **elimina siempre** cualquier imagen `data:image/...`.
     - Normaliza saltos de línea (máximo `\n\n`) y antepone YAML frontmatter (`title`, `url`, `captured_at`).

4. **`src/core/filename.ts`**
   - `buildMarkdownFilename(title, date)`: genera `YYYY-MM-DD_titulo-pagina.md` seguro para **Windows y Linux** (elimina `<>:"/\|?*` y caracteres de control, neutraliza nombres reservados como `CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`, recorta longitudes).

5. **`src/extension/background.ts`**
   - Registra `browser.commands.onCommand` (`copy-markdown` = `Alt+Shift+M`, `download-markdown` = `Alt+Shift+S`) y `browser.runtime.onMessage` (`TRIGGER_ACTION` desde el popup).
   - Comprueba `isProtectedUrl(tab.url)` antes de inyectar nada (solo permite `http:` y `https:`; páginas `about:*`, `moz-extension:*`, `view-source:*`, etc. devuelven `PROTECTED_PAGE`).
   - Inyecta `content.js` con `browser.scripting.executeScript` y ejecuta la extracción.
   - Según la acción:
     - `copy`: copia con `navigator.clipboard.writeText` (con fallback inyectado en la pestaña + `execCommand('copy')`).
     - `download`: crea un `Blob` (`text/markdown;charset=utf-8`) + `URL.createObjectURL(blob)` y llama a `browser.downloads.download` (Gecko rechaza `data:` URLs en `downloads.download`), revocando el `Blob` al completar/interrumpir la descarga.
   - Muestra un toast en la pestaña activa indicando éxito (caracteres y tokens estimados) o error.

6. **`src/extension/content.ts`**
   - Registra en `globalThis` los handlers `__webtomdHandleMessage`, `__webtomdExtractAndConvert` y `__webtomdShowToast`.
   - Lee `window.getSelection()` o el `document` actual y delega en `extractContent` + `convertToMarkdown` + `buildMarkdownFilename`.
   - Renderiza el toast de 2 s usando **Shadow DOM** + `document.createElement` + `textContent` (sin `innerHTML`).

7. **`src/extension/popup.ts` + `popup.html` + `popup.css`**
   - Lee y persiste automáticamente `WebToMDSettings` en `browser.storage.local`.
   - Dispara `TRIGGER_ACTION` (`copy` o `download`) hacia `background.ts` y muestra el resultado o error en `#status`.

---

## 5. Flujo de ejecución

```text
[Atajo Alt+Shift+M / Alt+Shift+S] ──► background.ts (commands.onCommand)
                                              ▲
[Botón en Popup] ──► popup.ts (TRIGGER_ACTION)┘
                                              │
   1. getActiveTab() + isProtectedUrl(tab.url)│
      └─► si es protegida: retorna PROTECTED_PAGE (sin inyectar)
   2. readSettings() desde browser.storage.local
   3. scripting.executeScript({ files: ['content.js'] })
   4. scripting.executeScript({ func: extractViaContent, args: [message] })
      └─► content.ts: selección/DOM ─► extractor.ts ─► markdown.ts ─► filename.ts
   5. Resultado:
      ├─► action === 'copy': navigator.clipboard.writeText (o fallback en tab)
      └─► action === 'download': Blob URL ─► browser.downloads.download()
   6. scripting.executeScript({ func: showToastViaContent }) ─► Toast 2s en Shadow DOM
```

---

## 6. Comandos y reglas para agentes

### Comandos principales
```sh
npm run typecheck   # Verificación estricta TypeScript (tsc --noEmit)
npm run test        # Suite unitaria Vitest sobre src/core/
npm run build       # Compila bundles IIFE y copia assets a dist/
npm run lint        # Valida dist/ con web-ext lint
```

### Reglas críticas de implementación
1. **Funciones inyectadas con `browser.scripting.executeScript({ func })`**:
   `executeScript` serializa `func.toString()` y la evalúa en el contexto de la pestaña. **Nunca** references constantes o variables del módulo padre dentro de `func` (usa literales o pásalas por `args`).
2. **Descargas en Gecko/Firefox**:
   Usa `Blob` + `URL.createObjectURL(...)` en `browser.downloads.download()`, nunca `data:` URLs.
3. **Seguridad y AMO**:
   Prohibido `innerHTML`, `outerHTML`, `document.write`, `eval`, `new Function`, CDNs o peticiones de red externas.
4. **Build sin minificar**:
   Mantener `minify: false` en `esbuild.config.mjs` para facilitar la auditoría de `dist/`.
