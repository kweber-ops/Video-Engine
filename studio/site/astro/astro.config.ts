// Builds the product page of one film. STUDIO_PAGE is the folder that studio/site/build.ts has prepared: page.json, film.js, parts.ts, parts.css and public/.
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import relativeUrls from './integrations/relative-urls.ts';

const work = process.env.STUDIO_PAGE, here = fileURLToPath(new URL('.', import.meta.url));
if (!work) throw new Error('STUDIO_PAGE is not set. Build a page with: npx studio site <film> build');
const slashes = (path: string): string => path.replaceAll('\\', '/'), project = slashes(resolve(work, '..', '..'));

/** Parts and scenes lie in the folder of the film, where there are no packages. They get the ones of this project. */
const outside: Plugin = {
  name: 'studio-outside', enforce: 'pre',
  async resolveId(source, from) {
    if (!from || /^[./\0]|^[a-z]:|^@\//i.test(source) || !slashes(from).startsWith(`${project}/`)) return null;
    return this.resolve(source, join(here, 'src', 'pages', 'index.astro'), { skipSelf: true });
  },
  transform(code, id) { return slashes(id).endsWith('/src/styles/global.css') ? code + readFileSync(join(work, 'parts.css'), 'utf8') : null; },
};

export default defineConfig({
  root: here, srcDir: './src', publicDir: join(work, 'public'), outDir: join(work, 'dist'), cacheDir: join(work, 'cache'),
  compressHTML: true,                                                             // the new default of Astro 7 drops the space between inline elements on two lines
  build: { assets: 'assets', inlineStylesheets: 'always' },                       // some hosts do not serve folders that begin with "_"
  devToolbar: { enabled: false }, integrations: [react(), relativeUrls()],
  vite: {
    cacheDir: join(work, 'cache', 'vite'), plugins: [outside, tailwind()], logLevel: 'error',
    resolve: { alias: { 'studio:page': join(work, 'page.json'), 'studio:film': join(work, 'film.js'), 'studio:parts': join(work, 'parts.ts'), '@': join(here, 'src') } },
    build: { license: { fileName: 'pakete.txt' }, chunkSizeWarningLimit: 2000 },
  },
});
