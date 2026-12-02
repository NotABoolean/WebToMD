# WebToMD

Extensión **Manifest V3** para **Firefox/Gecko** (compatible con **Zen Browser** en **Linux** y **Windows**) que convierte la pestaña activa (o la selección actual) en **Markdown limpio** con **YAML frontmatter** (`title`, `url`, `captured_at`) listo para LLMs.

- **100 % local**: sin servidores, sin peticiones de red salientes, sin telemetría. Todo se empaqueta en `dist/` con `esbuild` (`minify: false`, sin CDNs).
- Atajos: **`Alt+Shift+M`** copia Markdown al portapapeles; **`Alt+Shift+S`** descarga `YYYY-MM-DD_titulo-pagina.md`.
- Núcleo puro `src/core/` + adaptador Gecko `src/extension/`; contratos en `src/shared/types.ts`.

## Requisitos

- Node.js ≥ 18 + npm
- **Zen Browser** o **Firefox** ≥ **128.0**

## Compilar

```sh
npm install
npm run build      # genera dist/background.js, dist/content.js, dist/popup.js, dist/popup.html, dist/popup.css, dist/manifest.json
```

Validación opcional:

```sh
npm run typecheck  # tsc --noEmit (strict)
npm run test       # vitest run
npm run lint       # web-ext lint --source-dir=dist
npx web-ext lint --source-dir=dist
```

## Probar en Zen Browser (Linux y Windows)

1. `npm run build` para generar `dist/`.
2. Abre **`about:debugging#/runtime/this-firefox`**.
3. Pulsa **“Cargar complemento temporal…” / “Load Temporary Add-on…”**.
4. Selecciona **`dist/manifest.json`** (en Zen/Firefox no selecciones la carpeta; selecciona el `manifest.json` dentro de `dist/`).
5. Usa **`Alt+Shift+M`** (copiar) o **`Alt+Shift+S`** (descargar) en una pestaña normal `http(s)`. Se muestra un toast de 2 s. Las páginas protegidas (`about:*`, `moz-extension:*`, `view-source:*`, `chrome:*`, `resource:*`, `data:`, …) no permiten inyección.

> En Linux y Windows la ruta es la misma (`dist/manifest.json`); no se necesita permiso de administrador.

## Popup

Abre el icono de WebToMD:

- **Modo Artículo** (por defecto) vs **Modo Completo (Docs/SPA)**.
- Toggles **incluir enlaces** e **incluir imágenes** (`![alt](url)`); las imágenes `data:image/...` se eliminan siempre.
- Botones **Copiar Markdown** / **Descargar `.md`**.
- Persistencia inmediata en `browser.storage.local` bajo `webtomd_settings`.

## Personalizar los atajos de teclado

1. Abre **`about:addons`**.
2. Menú **“Complementos” / “Manage Extension Shortcuts”** (icono de engranaje → **“Administrar atajos de complementos” / “Manage Shortcuts”**).
3. Busca **WebToMD** y edita:
   - `copy-markdown` (por defecto **`Alt+Shift+M`**)
   - `download-markdown` (por defecto **`Alt+Shift+S`**)

## Firma (`web-ext sign`, canal `unlisted`)

```sh
npm run build
# credenciales AMO en variables de entorno; NUNCA hardcodear secretos:
export WEB_EXT_API_KEY="..."      # JWT issuer de addons.mozilla.org
export WEB_EXT_API_SECRET="..."   # JWT secret de addons.mozilla.org
npm run sign:unlisted             # web-ext sign --channel=unlisted --source-dir=dist
```

En Windows PowerShell usa `$env:WEB_EXT_API_KEY="..."`. No commitees `.env` ni secretos.
