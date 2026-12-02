# WebToMD — Plan de Implementación en 4 Fases

Cada fase tiene un conjunto cerrado de entregables, criterios de aceptación verificables y un **Gate** que debe cumplirse antes de avanzar a la siguiente fase.

---

## Fase 1: Inicialización del Proyecto, Manifiesto y Build (`esbuild`)

### Objetivos
- Configurar `package.json`, `tsconfig.json`, script de build con `esbuild` (`minify: false`) y estructura de `public/` o `manifest.json`.
- Instalar dependencias locales: `@mozilla/readability`, `turndown`, `turndown-plugin-gfm` (y sus `@types/*` + `esbuild`, `typescript`).
- Crear `manifest.json` MV3 válido para Firefox/Gecko (`strict_min_version: "128.0"`, `data_collection_permissions`, `commands`, permisos mínimos).

### Criterios de Aceptación
- [ ] `npm run build` compila sin errores y genera `dist/background.js`, `dist/content.js`, `dist/popup.js`, `dist/popup.html`, `dist/manifest.json`.
- [ ] `npx tsc --noEmit` pasa con 0 errores en modo `strict`.
- [ ] `dist/manifest.json` contiene exactamente los 5 permisos (`activeTab`, `scripting`, `clipboardWrite`, `downloads`, `storage`), `commands` (`Alt+Shift+M`, `Alt+Shift+S`) y `browser_specific_settings.gecko`.
- [ ] No existen referencias a CDNs ni URLs externas en el bundle ni en `popup.html`.

### Gate 1
`tsc --noEmit` y `npm run build` exitosos; inspección de `dist/` confirma empaquetado local completo.

---

## Fase 2: Núcleo Puro (`src/core/`)

### Objetivos
- Implementar `src/core/filename.ts`: sanitización `YYYY-MM-DD_titulo-pagina.md` compatible con Windows y Linux.
- Implementar `src/core/extractor.ts`: extracción de selección actual, modo `article` (`@mozilla/readability` sobre clon DOM) y modo `full` (limpieza de `<script>`, `<style>`, `<nav>`, `<footer>`, `<svg>` e imágenes `data:image/...`).
- Implementar `src/core/markdown.ts`: conversión con `turndown` + `turndown-plugin-gfm`, bloques cercados con lenguaje (`class="language-*"`), toggles `includeLinks` / `includeImages`, eliminación de `data:image/...`, máximo 2 saltos de línea consecutivos y YAML frontmatter (`title`, `url`, `captured_at`).

### Criterios de Aceptación
- [ ] Ningún archivo en `src/core/` importa ni referencia `browser` o `chrome`.
- [ ] `filename.ts` neutraliza `<>:"/\|?*`, caracteres de control y nombres reservados de Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`).
- [ ] `markdown.ts` genera frontmatter YAML válido, tablas GFM, bloques de código cercados con lenguaje y nunca supera `\n\n`.
- [ ] `extractor.ts` no muta el `document` original en ningún modo.

### Gate 2
Tests unitarios (o script de verificación en Node/JSDOM) sobre `filename.ts`, `extractor.ts` y `markdown.ts` pasando al 100 %, más `tsc --noEmit` limpio.

---

## Fase 3: Adaptador Gecko MV3 (`src/extension/`)

### Objetivos
- Implementar `src/extension/background.ts`:
  - Escuchar `browser.commands.onCommand` (`copy-markdown`, `download-markdown`).
  - Detectar páginas protegidas (`about:*`, `moz-extension:*`, `view-source:*`, etc.) antes de inyectar.
  - Leer settings de `browser.storage.local` (con fallback a `DEFAULT_SETTINGS`).
  - Inyectar y ejecutar extracción en pestaña activa vía `browser.scripting.executeScript`.
  - Ejecutar descarga vía `browser.downloads.download` (usando `Blob` / `URL.createObjectURL` o Data URL UTF-8) para `Alt+Shift+S`.
- Implementar `src/extension/content.ts`:
  - Ejecutar extracción usando `src/core/extractor.ts` y `src/core/markdown.ts`.
  - Copiar al portapapeles cuando corresponda y mostrar toast discreto (2 s) construido **sin `innerHTML`** (usando `document.createElement` + `textContent`).
- Implementar `src/extension/popup.ts` y `popup.html`:
  - Controles para `mode` (`article` | `full`), `includeLinks`, `includeImages`.
  - Persistencia inmediata en `browser.storage.local` y acciones rápidas opcionales.

### Criterios de Aceptación
- [ ] Cero usos de `innerHTML`, `outerHTML` o `document.write` en `src/extension/`.
- [ ] Todas las comunicaciones usan los tipos de `src/shared/types.ts`.
- [ ] Páginas protegidas (`about:config`, `moz-extension://...`) fallan de forma controlada sin excepciones no capturadas.
- [ ] El toast se autoelimina a los 2000 ms y no rompe estilos de la página anfitriona (estilos inline aislados o Shadow DOM).

### Gate 3
`npm run build` y `tsc --noEmit` exitosos; carga de `dist/` como complemento temporal en Firefox/Zen Browser sin errores en consola de extensión.

---

## Fase 4: Verificación End-to-End y Auditoría

### Objetivos
- Ejecutar pruebas manuales/automatizadas en Firefox/Zen Browser (Windows y/o Linux):
  - `Alt+Shift+M` en artículo largo, página Docs/SPA con código y tablas, y página con selección de texto.
  - `Alt+Shift+S` verificando nombre de archivo generado y contenido `.md`.
  - Persistencia del popup tras cerrar/reabrir y cambio de modos/toggles.
  - Comportamiento en `about:blank` / `about:settings`.
- Pasar íntegramente `docs/REVIEW_CHECKLIST.md`.

### Criterios de Aceptación
- [ ] Todos los ítems de `docs/REVIEW_CHECKLIST.md` marcados como aprobados.
- [ ] `npm run build` reproducible y `git status` limpio de archivos temporales.

### Gate 4
Aprobación final contra `docs/SPEC.md` y `docs/REVIEW_CHECKLIST.md`.
