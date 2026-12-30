// Lets the film follow the page: the scroll position says which moment is shown. It is only read, never changed, and nothing lags behind it.
import type { Mounted } from '../../../../engine/mount.ts';
import type { Take, Win } from '../../../data.ts';
import { leftAt, onPage } from '../../../geometry.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)'), upright = matchMedia('(orientation: portrait)'), win = (): Win => (upright.matches ? 'tall' : 'wide');
/** Text and pictures come first, the engine after them. */
const quiet = new Promise<void>(ok => { const go = () => setTimeout(ok, 50); if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); });

function follow(take: HTMLElement): { measure(): void; show(): void } {
  const film = JSON.parse(take.dataset.film!) as NonNullable<Take['film']> & Pick<Take, 'frame'>, find = (s: string) => take.querySelector<HTMLElement>(s);
  const stage = find('.stage')!, canvas = take.querySelector('canvas')!, travel = find('.travel'), claim = find('.claim'), frames = [...take.querySelectorAll<HTMLElement>('.frame')], beats = frames.filter(f => f.dataset.at);
  let film_: Mounted | null = null, clock = film.first, turn = 0, near = false, last = 0, lead = 0;

  /** Where the headline of the hero stands, the film may need room next. It waits this many pixels, until the headline is out of its way. */
  const measure = (): void => {
    if (!claim || !travel) return;
    const { format, place, line } = film.frame[win()], top = onPage(format, place, stage.offsetWidth, frames[0]!.offsetHeight)([0, line, 0, 0])[1], end = claim.lastElementChild!.getBoundingClientRect().bottom - claim.getBoundingClientRect().top;
    lead = Math.max(0, Math.round(end - (claim.offsetHeight + parseFloat(getComputedStyle(stage).marginTop)) - top + 24)); take.style.setProperty('--lead', `${lead}px`);
  };
  /** Pixels since the stage stands still, and how far the reader is in the film, from 0 to 1. Measured on the page itself, so the bars of a phone that come and go change nothing. */
  const gone = (): number => (travel ? stage.offsetHeight - travel.getBoundingClientRect().top : 0);
  const share = (): number => (travel ? Math.min(1, Math.max(0, (gone() - lead) / (travel.offsetHeight - lead))) : 0);
  const show = (): void => {
    const p = share(), i = beats.findLastIndex(b => +b.dataset.at! <= p + 1e-4), over = claim && claim.getBoundingClientRect().bottom > (beats[0]?.querySelector('.words')!.getBoundingClientRect().top ?? 0);
    const now = over || i < 0 ? frames[0] : beats[i];                              // the headline leaves before the first words take its place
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
    close(); const mine = turn; await quiet; if (mine !== turn || !near || calm.matches) return;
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

const takes = [...document.querySelectorAll<HTMLElement>('[data-film]')].map(follow);
let waiting = false;
const update = (): void => { waiting = false; for (const t of takes) t.show(); }, soon = (): void => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };
addEventListener('scroll', soon, { passive: true }); addEventListener('resize', () => { for (const t of takes) t.measure(); soon(); });
update();

// The film with sound: a click on the button or the picture puts the player exactly where the picture was.
for (const box of document.querySelectorAll<HTMLElement>('.film')) box.addEventListener('click', e => {
  const link = box.querySelector('a')!, picture = box.querySelector('picture'); if (!picture || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const w = win(), v = document.createElement('video'), words = link.dataset[`${w}words`]; v.className = 'screen'; v.controls = v.playsInline = true;
  v.crossOrigin = 'anonymous'; v.src = link.dataset[w]!;                            // in the studio the page counts as a page from nowhere, and without this it would get no subtitles
  v.poster = picture.querySelector('img')!.currentSrc;                              // on a slow line the picture stays until the film is there
  if (words) { const t = document.createElement('track'); t.kind = 'subtitles'; t.srclang = document.documentElement.lang; t.label = link.dataset.label ?? ''; t.src = words; t.default = true; v.append(t); }
  picture.replaceWith(v); link.style.visibility = 'hidden'; v.focus(); void v.play();
});
