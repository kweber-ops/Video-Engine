// Lets the film follow the page: the scroll position says which moment is shown. It is only read, never changed, and nothing lags behind it.
import type { Mounted } from '../../../../engine/mount.ts';
import type { Take, Win } from '../../../data.ts';
import { leftAt, onPage } from '../../../geometry.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)'), upright = matchMedia('(orientation: portrait)'), win = (): Win => (upright.matches ? 'tall' : 'wide');
/** Without this class the page is a row of stills, see Page.astro. */
const live = document.documentElement.classList.contains('live');
/** Text and pictures come first, the engine after them. */
const quiet = new Promise<void>(ok => { const go = () => setTimeout(ok, 50); if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); });

function follow(take: HTMLElement): { measure(): void; show(): void } {
  const film = JSON.parse(take.dataset.film!) as NonNullable<Take['film']> & Pick<Take, 'frame'>, find = (s: string) => take.querySelector<HTMLElement>(s);
  const stage = find('.stage')!, canvas = take.querySelector('canvas')!, travel = find('.travel'), claim = find('.claim'), frames = [...take.querySelectorAll<HTMLElement>('.frame')], beats = frames.filter(f => f.dataset.at);
  let film_: Mounted | null = null, clock = film.first, turn = 0, near = false, last = 0, lead = 0;

  /** Down to here the words of the hero reach. */
  const said = (): number => [...claim!.children].findLast(e => e.clientHeight)!.getBoundingClientRect().bottom;
  /** Where the headline of the hero stands, the film may need room next. It waits this many pixels, until the headline is out of its way. */
  const measure = (): void => {
    // Where the words push the film down, each still is as high as it needs to be, and a link has to find it.
    if (!live) take.querySelectorAll<HTMLElement>('.anchor').forEach((a, i) => { Object.assign(a.style, { bottom: 'auto', top: `${beats[i]!.getBoundingClientRect().top - take.getBoundingClientRect().top}px` }); });
    if (!claim || !travel) return;
    const { format, place, line } = film.frame[win()], top = onPage(format, place, stage.offsetWidth, frames[0]!.offsetHeight)([0, line, 0, 0])[1], end = said() - claim.getBoundingClientRect().top;
    lead = Math.max(0, Math.round(end - (claim.offsetHeight + parseFloat(getComputedStyle(stage).marginTop)) - top + 24)); take.style.setProperty('--lead', `${lead}px`);
  };
  /** Pixels since the stage stands still, and how far the reader is in the film, from 0 to 1. Measured on the page itself, so the bars of a phone that come and go change nothing. */
  const gone = (): number => (travel ? stage.offsetHeight - travel.getBoundingClientRect().top : 0);
  const share = (): number => (travel ? Math.min(1, Math.max(0, (gone() - lead) / (travel.offsetHeight - lead))) : 0);
  const show = (): void => {
    const p = share(), i = beats.findLastIndex(b => +b.dataset.at! <= p + 1e-4), over = claim && said() > (beats[0]?.querySelector('.words')!.getBoundingClientRect().top ?? 0);
    const now = over || i < 0 ? frames[0] : beats[i];                              // the first words come as soon as the last ones of the headline have left their place
    for (const f of frames) f.classList.toggle('now', f === now);
    film_?.seek((clock < film.hold ? clock : leftAt(film, p)) / film.all);
  };
  /** The first scene plays once. Whoever scrolls on meanwhile sees its end at once, but not a cut. */
  const play = (t: number): void => {
    if (!film_) return;
    clock = Math.min(film.hold, clock + (last ? (t - last) / 1000 : 0) * (gone() > 0 ? 14 : 1)); last = t; show();
    if (clock < film.hold) requestAnimationFrame(play);
  };
  const close = (): void => { turn++; stage.classList.remove('on'); film_?.destroy(); film_ = null; };
  const open = async (): Promise<void> => {
    close(); const mine = turn; await quiet; if (mine !== turn || !near || calm.matches || !live) return;
    const w = win(), { format, place: { zoom, at, to } } = film.frame[w], h = frames[0]!.offsetHeight, H = stage.offsetHeight, wide = stage.offsetWidth, [pw, ph] = format === 'tall' ? [1080, 1920] : [1920, 1080];
    // The stage reaches below the bar of a phone, the film is laid out for the part that is always visible.
    const place = { at, zoom: zoom * Math.min(wide / pw, h / ph) / Math.min(wide / pw, H / ph), to: [to[0], to[1] * h / H] as [number, number] };
    const next = await (await import('./stage.ts')).open(canvas, { scenes: film.scenes, format, place, onError: e => { console.error(e); close(); } });
    if (mine !== turn) { next.destroy(); return; }
    film_ = next; if (gone() > 0) clock = film.hold; show(); stage.classList.add('on'); last = 0; if (clock < film.hold) requestAnimationFrame(play);
  };

  new IntersectionObserver(([e]) => { const was = near; near = e!.isIntersecting; if (near && !was) open().catch(console.error); else if (!near) close(); }, { rootMargin: '100% 0px' }).observe(take);
  for (const m of [calm, upright]) m.addEventListener('change', () => { if (near) open().catch(console.error); });
  measure(); void document.fonts.ready.then(() => { measure(); show(); });
  return { measure, show };
}

/** The strip with the button at the lower edge of a phone. It takes the colours of the section that it stands on. */
const bar = document.querySelector<HTMLElement>('.bar'), steps = new Set<Element>(), near = new IntersectionObserver(list => { for (const { target, isIntersecting: on } of list) steps[on ? 'add' : 'delete'](target); bar!.classList.toggle('on', !steps.size); });
if (bar) for (const b of document.querySelectorAll('main .button')) near.observe(b);

const takes = [...document.querySelectorAll<HTMLElement>('[data-film]')].map(follow);
let waiting = false;
const update = (): void => { waiting = false; for (const t of takes) t.show(); bar?.classList.toggle('dark', !!document.elementsFromPoint(0, innerHeight - 1).find(e => !bar.contains(e))?.closest('.dark')); }, soon = (): void => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };
addEventListener('scroll', soon, { passive: true }); addEventListener('resize', () => { for (const t of takes) t.measure(); soon(); });
update();

// The player comes when the film comes near. Until then its sign is a plain link to the file.
for (const box of document.querySelectorAll<HTMLElement>('.film')) new IntersectionObserver(([e], me) => { if (e!.isIntersecting) { me.disconnect(); import('./player.ts').then(m => { m.player(box); }, console.error); } }, { rootMargin: '100% 0px' }).observe(box);
