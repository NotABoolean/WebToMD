/**
 * Contratos de tipos compartidos entre el núcleo puro (`src/core/`)
 * y el adaptador Gecko MV3 (`src/extension/`).
 */

/** Modo de extracción del contenido de la página. */
export type ExtractionMode = 'article' | 'full';

/** Acción final sobre el Markdown generado. */
export type OutputAction = 'copy' | 'download';

/** Preferencias del usuario persistidas localmente en `browser.storage.local`. */
export interface WebToMDSettings {
  mode: ExtractionMode;
  includeLinks: boolean;
  includeImages: boolean;
}

/** Clave de almacenamiento en `browser.storage.local`. */
export const STORAGE_KEY_SETTINGS = 'webtomd_settings';

/** Valores por defecto cuando no existen preferencias guardadas o son inválidas. */
export const DEFAULT_SETTINGS: Readonly<WebToMDSettings> = {
  mode: 'article',
  includeLinks: true,
  includeImages: true,
};

/** Metadatos incluidos en el frontmatter YAML del Markdown resultante. */
export interface MarkdownMetadata {
  title: string;
  url: string;
  /** Marca temporal en formato ISO 8601 UTC. */
  capturedAt: string;
}

/** Métricas informativas mostradas en el toast y en el popup. */
export interface ExtractionStats {
  characters: number;
  estimatedTokens: number;
}

/** Resultado exitoso de extracción y conversión a Markdown. */
export interface ExtractionSuccess {
  ok: true;
  markdown: string;
  filename: string;
  metadata: MarkdownMetadata;
  stats: ExtractionStats;
  usedSelection: boolean;
}

/** Códigos de error controlados del flujo de extracción/entrega. */
export type ExtractionErrorCode =
  | 'PROTECTED_PAGE'
  | 'EMPTY_CONTENT'
  | 'INJECTION_FAILED'
  | 'CLIPBOARD_FAILED'
  | 'DOWNLOAD_FAILED'
  | 'UNKNOWN_ERROR';

/** Resultado fallido controlado; nunca lanza excepciones hacia la UI. */
export interface ExtractionFailure {
  ok: false;
  code: ExtractionErrorCode;
  message: string;
}

/** Resultado unificado de cualquier operación de extracción o entrega. */
export type ExtractionResult = ExtractionSuccess | ExtractionFailure;

/** Construye un resultado de error controlado reutilizable en todo el adaptador. */
export function createExtractionFailure(
  code: ExtractionErrorCode,
  message: string,
): ExtractionFailure {
  return { ok: false, code, message };
}

/**
 * Mensajes intercambiados entre `background.ts`, `content.ts` y `popup.ts`.
 */
export type ExtensionMessage =
  | {
      type: 'EXTRACT_AND_CONVERT';
      action: OutputAction;
      settings: WebToMDSettings;
    }
  | {
      type: 'SHOW_TOAST';
      variant: 'success' | 'error';
      message: string;
      durationMs?: number;
    }
  | {
      type: 'TRIGGER_ACTION';
      action: OutputAction;
    };

/** Respuestas tipadas emitidas por el content script o el background. */
export type ExtensionResponse =
  | {
      type: 'EXTRACT_RESULT';
      result: ExtractionResult;
    }
  | {
      type: 'ACK';
      ok: boolean;
    };
