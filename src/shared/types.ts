/**
 * Contratos de tipos compartidos entre el núcleo puro (`src/core/`)
 * y el adaptador Gecko MV3 (`src/extension/`).
 */

export type ExtractionMode = 'article' | 'full';

export type OutputAction = 'copy' | 'download';

export interface WebToMDSettings {
  mode: ExtractionMode;
  includeLinks: boolean;
  includeImages: boolean;
}

export const STORAGE_KEY_SETTINGS = 'webtomd_settings';

export const DEFAULT_SETTINGS: Readonly<WebToMDSettings> = {
  mode: 'article',
  includeLinks: true,
  includeImages: true,
};

export interface MarkdownMetadata {
  title: string;
  url: string;
  capturedAt: string; // ISO 8601 UTC
}

export interface ExtractionStats {
  characters: number;
  estimatedTokens: number;
}

export interface ExtractionSuccess {
  ok: true;
  markdown: string;
  filename: string;
  metadata: MarkdownMetadata;
  stats: ExtractionStats;
  usedSelection: boolean;
}

export type ExtractionErrorCode =
  | 'PROTECTED_PAGE'
  | 'EMPTY_CONTENT'
  | 'INJECTION_FAILED'
  | 'CLIPBOARD_FAILED'
  | 'DOWNLOAD_FAILED'
  | 'UNKNOWN_ERROR';

export interface ExtractionFailure {
  ok: false;
  code: ExtractionErrorCode;
  message: string;
}

export type ExtractionResult = ExtractionSuccess | ExtractionFailure;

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
      type: 'GET_SETTINGS';
    }
  | {
      type: 'UPDATE_SETTINGS';
      settings: Partial<WebToMDSettings>;
    }
  | {
      type: 'TRIGGER_ACTION';
      action: OutputAction;
    };

export type ExtensionResponse =
  | {
      type: 'EXTRACT_RESULT';
      result: ExtractionResult;
    }
  | {
      type: 'SETTINGS_RESULT';
      settings: WebToMDSettings;
    }
  | {
      type: 'ACK';
      ok: boolean;
    };
