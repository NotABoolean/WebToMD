/**
 * Build de WebToMD (Fase 1).
 *
 * Empaqueta con esbuild (`minify: false`, `dist/`, sin CDNs) los tres
 * entrypoints MV3 (`background`, `content`, `popup`) y copia los assets
 * estáticos (`manifest.json`, `popup.html`) a `dist/`.
 */
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(projectRoot, 'dist');

/** @type {import('esbuild').BuildOptions} */
const sharedOptions = {
  bundle: true,
  minify: false,
  sourcemap: false,
  target: 'es2022',
  platform: 'browser',
  format: 'iife',
  logLevel: 'info',
  legalComments: 'none',
};

async function main() {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  await build({
    ...sharedOptions,
    entryPoints: [resolve(projectRoot, 'src/extension/background.ts')],
    outfile: resolve(outDir, 'background.js'),
  });

  await build({
    ...sharedOptions,
    entryPoints: [resolve(projectRoot, 'src/extension/content.ts')],
    outfile: resolve(outDir, 'content.js'),
  });

  await build({
    ...sharedOptions,
    entryPoints: [resolve(projectRoot, 'src/extension/popup.ts')],
    outfile: resolve(outDir, 'popup.js'),
  });

  // Assets estáticos copiados a dist/.
  await cp(resolve(projectRoot, 'manifest.json'), resolve(outDir, 'manifest.json'));
  await cp(
    resolve(projectRoot, 'src/extension/popup.html'),
    resolve(outDir, 'popup.html'),
  );
  await cp(
    resolve(projectRoot, 'src/extension/popup.css'),
    resolve(outDir, 'popup.css'),
  );
  await cp(resolve(projectRoot, 'icons'), resolve(outDir, 'icons'), {
    recursive: true,
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
