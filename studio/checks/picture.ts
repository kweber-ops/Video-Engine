// Checks 7 and 9: the same second is always the same picture, and it is the one that a person has approved.
import type { Film, Format, Lang } from '../engine/types.ts';
import { states } from '../project/approve.ts';
import { filmFor } from '../project/film.ts';
import type { Project } from '../project/read.ts';
import type { Order } from '../render/stage.ts';
import { compareStills } from '../render/stills.ts';
import { quote } from './pace.ts';
import type { Finding, Result } from './finding.ts';

// ---- 7: drawn in any order, in the film and on the page

export function order(film: Film, inFilm: Order, onPage: Order): Result {
  const items = [inFilm, onPage].flatMap((r, page): Finding[] => (r.first === undefined ? [] : [{
    key: 'order', at: r.first, size: r.of - r.same, text: `${page ? 'on the product page ' : ''}the picture is another one when the seconds are drawn in another order, at ${r.of - r.same} of ${r.of} moments.`,
    fix: `A picture may depend only on t and k. Take out what scenes/${film.scenes.findLast(s => s.from <= r.first!)!.id}.js remembers from the picture before.`,
  }]));
  return { found: items.length ? `film ${inFilm.same} of ${inFilm.of}, page ${onPage.same} of ${onPage.of}` : `${inFilm.of} of ${inFilm.of}, on a page too`, items };
}

// ---- 9: like the approved stills

const percent = (share: number): string => `${Math.ceil(share * 1000 - 1e-6) / 10} %`;             // share of the picture, rounded up: too much must not look like enough

export async function still(p: Project, format: Format, lang: Lang): Promise<Result> {
  const film = filmFor(p, p.script.lang), named = (item: string) => film.scenes.find(s => s.id === item.slice(0, item.lastIndexOf('.')))!;
  if (lang !== film.lang) return { state: 'open', found: `only in "${film.lang}"`, items: [{ key: 'lang', text: `stills are approved in the main language "${film.lang}", the film in "${lang}" has other texts and is not compared.`, fix: `Nothing to do here. In "${film.lang}" this check compares all scenes.` }] };
  const rows = (await states(p)).filter(x => x.what === 'still' && x.item.endsWith(`.${format}`)), done = rows.filter(x => x.state === 'ok').map(x => named(x.item));
  if (!rows.length) return { state: 'open', found: 'no stills', items: [{ key: 'none', text: `there are no stills for ${format}, because brief.md names no place for this format.`, fix: `Write "place-${format}: …" into brief.md, then draw them: npx studio stills ${p.film}` }] };

  const apart = done.length ? await compareStills(p, done.map(s => s.id), format) : [];
  // One other letter is only 0.1 to 0.4 % of the picture. So not the share decides, but the same rule by which `npx studio stills` draws a still again.
  const moved = done.flatMap((s, i): Finding[] => (apart[i]!.same ? [] : [{
    key: s.id, at: s.still, size: apart[i]!.share, text: `${quote(s.name)} looks different from its approved still${apart[i]!.share > 0.0003 ? ` in ${percent(apart[i]!.share)} of the picture` : ': something small, another colour or another light'}.`,
    fix: `Take the change back, or draw the still again and approve it: npx studio stills ${p.film} --scene ${s.id}`,
  }]));
  if (moved.length) return { found: `${moved.length} of ${done.length} different`, items: moved };
  const most = Math.max(...apart.map(x => x.share));
  if (done.length === rows.length) return { found: `${done.length} of ${rows.length}, ${most ? `at most ${percent(most)} different` : 'no difference'}`, items: [] };
  return { state: 'open', found: `${done.length} of ${rows.length} approved`, items: rows.filter(x => x.state !== 'ok').map(x => ({ key: x.item, at: named(x.item).still, text: x.seen ? `the still of ${quote(named(x.item).name)} does not count yet. ${x.why}` : `there is no still of ${quote(named(x.item).name)} yet.`, fix: x.seen ? 'Look at it in the studio and approve it.' : `Draw it, then look at it in the studio and approve it: npx studio stills ${p.film} --scene ${named(x.item).id}` })) };
}
