# WebToMD — Checklist de Auditoría (Review Checklist)

Este documento define las reglas obligatorias de auditoría para cualquier PR o revisión de código en WebToMD.

## 1. Seguridad y DOM (Sin `innerHTML`)
- [ ] **Cero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write`**: Especialmente en `content.ts` (toast) y `popup.ts`. Toda construcción de UI debe usar `document.createElement`, `textContent` y `appendChild` (o Shadow DOM con nodos seguros).
- [ ] **Sin `eval` ni `new Function`**: Ninguna ejecución dinámica de código en el bundle ni en las dependencias empaquetadas.
- [ ] **Clonación segura**: `@mozilla/readability` y la limpieza del modo `full` operan exclusivamente sobre `document.cloneNode(true)` o fragmentos de selección clonados; nunca mutan el DOM activo de la pestaña.

## 2. Permisos y Manifiesto (`manifest.json`)
- [ ] **Permisos mínimos exactos**: Solo `activeTab`, `scripting`, `clipboardWrite`, `downloads`, `storage`. Rechazar cualquier permiso adicional (`tabs`, `<all_urls>`, `host_permissions`, `webRequest`, etc.).
- [ ] **Configuración Gecko MV3**:
  - `browser_specific_settings.gecko.id` válido.
  - `strict_min_version: "128.0"`.
  - `data_collection_permissions.required: ["none"]`.
- [ ] **Atajos declarados**: `Alt+Shift+M` y `Alt+Shift+S` correctamente definidos en `commands`.

## 3. Red, Privacidad y Empaquetado (Sin CDNs)
- [ ] **100 % local**: Cero llamadas `fetch`, `XMLHttpRequest`, `WebSocket` o `navigator.sendBeacon` en `src/`.
- [ ] **Sin CDNs**: `popup.html` y los scripts en `dist/` no cargan fuentes, CSS ni JS desde URLs externas.
- [ ] **Build reproducible**: `esbuild` configurado con `minify: false` para facilitar auditoría en AMO/Gecko.

## 4. Compatibilidad Multiplataforma (Windows y Linux)
- [ ] **Sanitización de nombres de archivo (`src/core/filename.ts`)**:
  - Formato `YYYY-MM-DD_titulo-pagina.md`.
  - Elimina caracteres inválidos de Windows (`< > : " / \ | ? *`) y caracteres de control (`\x00-\x1f`).
  - Elimina `/` para Linux.
  - Neutraliza nombres reservados de Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, insensible a mayúsculas/minúsculas).
  - Maneja títulos vacíos o compuestos únicamente por símbolos con un fallback seguro (ej. `untitled`).
  - Limita longitud total del nombre para evitar errores de ruta larga en Windows.

## 5. Manejo de Páginas Protegidas y Errores
- [ ] **URLs protegidas**: `background.ts` detecta esquemas restringidos (`about:`, `moz-extension:`, `view-source:`, `chrome:`, `resource:`, `data:`) antes de llamar a `browser.scripting.executeScript`.
- [ ] **Fallos controlados**: Si `executeScript`, `clipboardWrite` o `downloads` fallan, se devuelve un `ExtractionResult` con `ok: false` y mensaje claro, sin excepciones no capturadas.

## 6. Frontera de Arquitectura
- [ ] `src/core/*` no contiene ninguna referencia a `browser.*` ni `chrome.*`.
- [ ] `src/shared/types.ts` es la única fuente de verdad para contratos entre `background`, `content` y `popup`.
- [ ] Salida Markdown cumple: YAML frontmatter (`title`, `url`, `captured_at`), GFM tables, bloques cercados con lenguaje (`class="language-*"`), sin `data:image/...`, máximo 2 saltos de línea consecutivos.
