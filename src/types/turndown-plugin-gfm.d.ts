/**
 * `turndown-plugin-gfm` no publica tipos ni existe `@types/turndown-plugin-gfm`.
 * Shim mínimo para `strict` + `verbatimModuleSyntax`.
 */
declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';

  /** Plugin compatible con `TurndownService.use(...)`. */
  type TurndownPlugin = (service: TurndownService) => void;

  /** GFM completo: tablas + tachado + listas de tareas + código resaltado. */
  export const gfm: TurndownPlugin;
  export const tables: TurndownPlugin;
  export const strikethrough: TurndownPlugin;
  export const taskListItems: TurndownPlugin;
  export const highlightedCodeBlock: TurndownPlugin;
}
