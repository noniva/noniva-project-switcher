import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const isWatch = process.argv.includes('--watch');
const isProd = process.argv.includes('--production');

fs.mkdirSync('dist', { recursive: true });
if (isProd) {
  for (const mapFile of ['dist/extension.js.map', 'dist/webview.js.map']) {
    fs.rmSync(mapFile, { force: true });
  }
}
fs.copyFileSync(
  path.join('src', 'webview', 'styles.css'),
  path.join('dist', 'webview.css')
);

const extensionOptions = {
  entryPoints: ['src/extension/extension.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: 'dist/extension.js',
  external: ['vscode'],
  sourcemap: !isProd,
  minify: isProd
};

const webviewOptions = {
  entryPoints: ['src/webview/index.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  outfile: 'dist/webview.js',
  sourcemap: !isProd,
  minify: isProd
};

if (isWatch) {
  const [extCtx, webCtx] = await Promise.all([
    esbuild.context(extensionOptions),
    esbuild.context(webviewOptions)
  ]);
  await Promise.all([extCtx.watch(), webCtx.watch()]);
} else {
  await Promise.all([
    esbuild.build(extensionOptions),
    esbuild.build(webviewOptions)
  ]);
}
