# WebToMD — Especificación Técnica y de Arquitectura

## 1. Visión General
**WebToMD** es una extensión de navegador Manifest V3 para Firefox/Gecko (compatible con Zen Browser en Linux y Windows, `strict_min_version: "128.0"`) que convierte el contenido de la pestaña activa en Markdown limpio y optimizado para LLMs.

- **100 % local**: Sin servidores externos, sin peticiones de red salientes, sin telemetría ni analíticas.
- **Sin CDNs**: Todas las dependencias (`@mozilla/readability`, `turndown`, `turndown-plugin-gfm`) se empaquetan localmente en `dist/` mediante `esbuild` (`minify: false`).

---

## 2. Requisitos Funcionales

### 2.1 Atajos de Teclado (`commands` en `manifest.json`)
1. **`Alt+Shift+M`** (`copy-markdown`):
   - Extrae el contenido de la página activa (o la selección actual si existe texto/nodos seleccionados).
   - Convierte a Markdown con YAML frontmatter.
   - Copia el resultado al portapapeles (`clipboardWrite`).
   - Muestra un toast discreto (2 segundos) en la página indicando éxito, conteo aproximado de caracteres y conteo aproximado de tokens (`Math.ceil(chars / 4)`).
2. **`Alt+Shift+S`** (`download-markdown`):
   - Realiza la misma extracción y conversión a Markdown.
   - Descarga un archivo `.md` usando la API `browser.downloads`.
   - Nombre de archivo sanitizado con formato `YYYY-MM-DD_titulo-pagina.md`, seguro para **Windows** (elimina `<>:"/\|?*`, caracteres de control `0x00-0x1F` y evita nombres reservados como `CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`) y **Linux** (elimina `/`).
   - Muestra un toast discreto (2 segundos) con el resultado.

### 2.2 Popup Minimalista (`browser.storage.local`)
El estado de configuración se persiste en `browser.storage.local` bajo la clave `webtomd_settings`:
- **Modo de extracción**:
  - `article` (por defecto): Ejecuta `@mozilla/readability` sobre un clon del DOM (`document.cloneNode(true)`), sin mutar la página original.
  - `full` (Docs/SPA): Clona el DOM, elimina `<script>`, `<style>`, `<nav>`, `<footer>`, `<svg>` e imágenes base64 (`data:image/...`), y conserva el resto del contenido.
- **Toggle de enlaces** (`includeLinks`, por defecto `true`): Incluye o excluye enlaces (`[texto](url)` vs `texto`).
- **Toggle de imágenes** (`includeImages`, por defecto `true`): Incluye o excluye imágenes (`![alt](url)`). Las imágenes `data:image/...` se eliminan siempre independientemente de este toggle.

### 2.3 Formato de Salida Markdown
- **YAML Frontmatter** obligatorio al inicio del documento:
  ```yaml
  ---
  title: "..."
  url: "..."
  captured_at: "YYYY-MM-DDTHH:mm:ss.sssZ"
  ---
  ```
- **Conversión HTML → Markdown**:
  - `turndown` + `turndown-plugin-gfm` para soporte de tablas GFM y listas de tareas.
  - Bloques de código cercados con triple backtick (` ``` `), preservando el identificador de lenguaje desde `class="language-*"` (o `lang-*`).
  - Normalización de espacios: máximo 2 saltos de línea consecutivos (`\n\n`).
  - Eliminación total de imágenes embebidas `data:image/...`.

### 2.4 Manejo de Páginas Protegidas y Errores
- Páginas restringidas por Gecko (`about:*`, `moz-extension:*`, `view-source:*`, `chrome:*`, `resource:*`, etc.) no permiten inyección de scripts.
- El background debe detectar URLs protegidas antes de invocar `browser.scripting.executeScript` (y capturar errores de inyección si ocurren) devolviendo un resultado tipado con error controlado, sin lanzar excepciones no manejadas.

---

## 3. Permisos Mínimos y Manifiesto Gecko (MV3)

### 3.1 Permisos (`permissions`)
Únicamente los 5 permisos estrictamente necesarios:
- `activeTab`: Acceso temporal a la pestaña activa al invocar comando o abrir popup.
- `scripting`: Inyección programática de `content.js` en la pestaña activa.
- `clipboardWrite`: Copia del Markdown generado al portapapeles.
- `downloads`: Descarga del archivo `.md`.
- `storage`: Persistencia de `WebToMDSettings` en `browser.storage.local`.

No se permiten `<all_urls>`, `tabs`, `webRequest`, ni permisos de host amplios.

### 3.2 `browser_specific_settings.gecko`
```json
"browser_specific_settings": {
  "gecko": {
    "id": "webtomd@local.extension",
    "strict_min_version": "128.0",
    "data_collection_permissions": {
      "required": ["none"]
    }
  }
}
```
> **Nota**: `data_collection_permissions.required: ["none"]` declara explícitamente ante AMO/Gecko que la extensión no recopila ni transmite datos del usuario.

---

## 4. Arquitectura: Núcleo Puro vs Adaptador

La arquitectura impone una frontera estricta entre la lógica de dominio pura y el adaptador de navegador:

```text
src/
├── shared/
│   └── types.ts          # Contratos de tipos (Settings, Mensajes, Resultados)
├── core/                 # 100 % TypeScript puro. PROHIBIDO importar/usar browser.* o chrome.*
│   ├── extractor.ts      # Extracción DOM (selección, Readability en clon, modo completo)
│   ├── markdown.ts       # Conversión HTML -> Markdown (Turndown + GFM + Frontmatter + limpieza)
│   └── filename.ts       # Sanitización de nombres de archivo (Windows + Linux)
└── extension/            # Adaptador Gecko MV3 (única capa que usa browser.*)
    ├── background.ts     # Listener de commands, orquestación, downloads, clipboard fallback
    ├── content.ts        # Ejecución en pestaña, invocación de core/extractor y toast UI seguro
    └── popup.ts          # UI del popup y persistencia en browser.storage.local
```

### Reglas de Frontera
1. `src/core/*` **nunca** referencia `browser`, `chrome`, `window.browser`, ni APIs de extensión. Recibe nodos DOM / strings / settings y devuelve estructuras puras definidas en `src/shared/types.ts`.
2. `src/extension/*` **nunca** duplica lógica de sanitización, frontmatter o conversión Markdown; delega siempre en `src/core/*`.
3. Toda comunicación entre `background.ts`, `content.ts` y `popup.ts` debe usar los tipos de mensajes definidos en `src/shared/types.ts`.
