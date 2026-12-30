// Makes the finished page work from any folder. Astro has no setting for this: base "./" turns into "/./".
// Vite writes relative addresses into JS and CSS, the rest is rewritten here. The build stops on a link to a file that does not exist.
import type { AstroIntegration } from 'astro';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const first = (path: string): string => path.replace(/%0(\d)d/, (_, n: string) => '0'.repeat(+n));       // a sequence stands for its first picture

export default function relativeUrls(): AstroIntegration {
  return {
    name: 'relative-urls',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command === 'build') updateConfig({ vite: { experimental: { renderBuiltUrl: (_: string, { hostType, ssr }: { hostType: string; ssr: boolean }) => (hostType === 'css' || !ssr ? { relative: true } : undefined) } } });
      },
      'astro:build:done': async ({ dir }) => {
        const root = fileURLToPath(dir), names = (await readdir(root, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).map(e => `/${relative(root, join(e.parentPath, e.name)).split(sep).join('/')}`);
        const known = new Set(names), text = new Map(await Promise.all(names.filter(f => /\.(html|css|js)$/.test(f)).map(async f => [f, await readFile(join(root, f), 'utf8')] as const))), problems: string[] = [];

        /** "/lizenzen/#a" seen from "/index.html" becomes "./lizenzen/#a". */
        const seenFrom = (url: string, page: string): string => {
          const [, path = '', rest = ''] = /^([^?#]*)(.*)$/s.exec(url)!, p = decodeURI(first(path)), folder = `${p.replace(/\/$/, '')}/index.html`;
          if (!known.has(p) && !known.has(folder)) { problems.push(`${page} links to ${url}, which does not exist`); return url; }
          const target = known.has(p) ? path : `${path.replace(/\/$/, '')}/`, to = posix.relative(posix.dirname(page), target) + (target.endsWith('/') ? '/' : '');
          return (to.startsWith('.') ? to : `./${to.replace(/^\//, '')}`) + rest;
        };
        const own = String.raw`\/(?:assets|media)\/[^"'\`$\s\\)&]+`;
        for (const [file, old] of text) text.set(file, file.endsWith('.js')
          // In code an address is a plain string. It counts from the file, not from the page.
          ? old.replace(new RegExp(`(["'\`])(${own})\\1`, 'g'), (_, _q, url: string) => `new URL("${seenFrom(url, file)}",import.meta.url).href`)
          : old
            .replace(/(\s(?:href|src|poster|data-[a-z]+|component-url|renderer-url|before-hydration-url)=)(["'])(\/(?!\/)[^"']*)\2/g, (_, name: string, q: string, url: string) => name + q + seenFrom(url, file) + q)
            .replace(/(\ssrcset=)(["'])([^"']*)\2/g, (_, name: string, q: string, set: string) => name + q + set.replace(/(^|,\s*)(\/(?!\/)[^\s,]+)/g, (_m, a: string, url: string) => a + seenFrom(url, file)) + q)
            .replace(/url\((["']?)(\/(?!\/)[^"')]+)\1\)/g, (_, q: string, url: string) => `url(${q}${seenFrom(url, file)}${q})`)
            // Props of a part that reacts are JSON in an attribute: React writes them into the page again.
            .replace(new RegExp(`&quot;(${own})&quot;`, 'g'), (_, url: string) => `&quot;${seenFrom(url, file)}&quot;`));

        // Astro also writes a React runtime that no page asks for. Only code that a page reaches stays.
        const reached = new Set<string>(), follow = (file: string): void => { if (reached.has(file) || !text.has(file)) return; reached.add(file); for (const n of names) if (n.endsWith('.js') && text.get(file)!.includes(posix.basename(n))) follow(n); };
        for (const f of names) if (f.endsWith('.html')) follow(f);
        for (const f of names) if (f.endsWith('.js') && !reached.has(f)) { await rm(join(root, f)); text.delete(f); }

        for (const [file, now] of text) { const left = new RegExp(`(?:["'\`(=]|&quot;)(${own})`).exec(now); if (left) problems.push(`${file} still holds the address ${left[1]}`); }
        if (problems.length) throw new Error(problems.join('\n'));
        await Promise.all([...text].map(([file, now]) => writeFile(join(root, file), now)));
      },
    },
  };
}
