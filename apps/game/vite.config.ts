import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
/** Public address of the deployed game (no trailing slash), e.g. SITE_URL=https://paname-rush.example. Used for the canonical link and the social preview image. */
const siteUrl = (process.env['SITE_URL'] ?? '').replace(/\/+$/, '');

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, host: '127.0.0.1' },
  build: {
    target: 'es2022',
    // source maps are for local debugging; a release build does not publish them (SOURCEMAP=1 to keep them)
    sourcemap: process.env['SOURCEMAP'] === '1',
    chunkSizeWarningLimit: 900,
  },
  plugins: [
    {
      name: 'site-url',
      transformIndexHtml(html) {
        return html
          .replaceAll('__SITE_URL__', siteUrl)
          .replace('<!--canonical-->', siteUrl ? `<link rel="canonical" href="${siteUrl}/" />` : '');
      },
    },
  ],
});
