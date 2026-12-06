import { describe, expect, it } from 'vitest';
import { normalizeSettings } from './settings.js';
import { DEFAULT_SETTINGS } from './types.js';
import { isProtectedUrl } from './url.js';

describe('isProtectedUrl — frontera de URLs inyectables', () => {
  it('permite http y https independientemente de mayúsculas o espacios', () => {
    expect(isProtectedUrl('https://example.com/docs')).toBe(false);
    expect(isProtectedUrl('http://localhost:3000')).toBe(false);
    expect(isProtectedUrl('  HTTPS://EXAMPLE.COM/page  ')).toBe(false);
  });

  it('bloquea esquemas internos y restringidos de Gecko', () => {
    const blocked = [
      'about:blank',
      'about:config',
      'moz-extension://uuid/popup.html',
      'view-source:https://example.com',
      'chrome://browser/content/browser.xhtml',
      'resource://gre/modules/AppConstants.sys.mjs',
      'data:text/html,<h1>x</h1>',
      'javascript:alert(1)',
      'blob:https://example.com/123',
      'file:///C:/Users/test/doc.html',
      'jar:file:///tmp/a.jar!/b',
      'moz-safe-about:home',
      'moz-icon://stock/gtk-ok',
      'moz-action:switchtab',
    ];

    for (const url of blocked) {
      expect(isProtectedUrl(url), `debería bloquear ${url}`).toBe(true);
    }
  });

  it('bloquea valores vacíos, null y undefined', () => {
    expect(isProtectedUrl('')).toBe(true);
    expect(isProtectedUrl('   ')).toBe(true);
    expect(isProtectedUrl(null)).toBe(true);
    expect(isProtectedUrl(undefined)).toBe(true);
  });
});

describe('normalizeSettings — validación de preferencias persistidas', () => {
  it('devuelve DEFAULT_SETTINGS ante valores nulos o no objeto', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('full')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(42)).toEqual(DEFAULT_SETTINGS);
  });

  it('normaliza valores válidos y corrige campos corruptos o desconocidos', () => {
    expect(
      normalizeSettings({
        mode: 'full',
        includeLinks: false,
        includeImages: false,
        unexpected: 'ignored',
      }),
    ).toEqual({
      mode: 'full',
      includeLinks: false,
      includeImages: false,
    });

    expect(
      normalizeSettings({
        mode: 'invalid-mode',
        includeLinks: 'yes',
        includeImages: 0,
      }),
    ).toEqual(DEFAULT_SETTINGS);
  });
});
