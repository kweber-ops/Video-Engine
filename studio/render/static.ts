// Writes a film as a folder of plain files. Every web server can show it, and HyperFrames can draw it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'vite';
import { FPS, SIZE, type Format, type Lang } from '../engine/types.ts';
import { filmFor, sceneUrls } from '../project/film.ts';
import { STUDIO_DIR, StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { startVite } from '../server/vite.ts';

export async function writeStatic(p: Project, o: { lang: Lang; format: Format; to: string }): Promise<void> {
  const film = filmFor(p, o.lang), scenes = sceneUrls(p), { w, h } = SIZE[o.format], { fonts, logo } = film.brand;
  mkdirSync(o.to, { recursive: true });
  await build({
    configFile: false, envFile: false, root: STUDIO_DIR, publicDir: false, logLevel: 'error',
    build: { outDir: o.to, emptyOutDir: false, target: 'es2022', lib: { entry: join(STUDIO_DIR, 'render', 'way-out.ts'), formats: ['es'], fileName: () => 'film.js' } },
  });
  const urls = new Set([...Object.values(scenes), logo.mark, logo.markOnDark, ...Object.values(fonts).flatMap(f => f.files.map(x => x.url))]);
  for (const a of Object.values(film.assets)) for (let i = 0; i < (a.frames ?? 1); i++) urls.add(a.url.replace(/%0(\d)d/, (_, n: string) => String(i).padStart(+n, '0')));
  const web = await startVite(p.root);
  try {
    for (const url of urls) {
      const r = await fetch(web.url + url), file = join(o.to, decodeURIComponent(url.split('?')[0]!));
      if (!r.ok) throw new StudioError('load', `The file ${url} cannot be loaded (${r.status}).`);
      mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
  } finally { await web.close(); }
  writeFileSync(join(o.to, 'film.json'), JSON.stringify({ film, scenes, view: { format: o.format, mode: 'film' } }));
  writeFileSync(join(o.to, 'index.html'), `<!doctype html>
<html lang="${o.lang}"><head><meta charset="utf-8"><title>${film.id}</title>
<style>html,body{margin:0;background:#000}canvas{display:block}</style></head><body>
<div id="film" data-composition-id="${film.id}" data-start="0" data-duration="${film.duration}" data-width="${w}" data-height="${h}" data-fps="${FPS}" data-no-timeline><canvas width="${w}" height="${h}"></canvas></div>
<script type="module" src="film.js"></script>
</body></html>
`);
}
