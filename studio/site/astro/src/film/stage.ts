// The heavy half: engine, scenes and film data. scroll.ts loads it when a film section comes near.
import { film, scenes } from 'studio:film';
import { mountFilm, type Mounted, type MountOptions } from '../../../../engine/mount.ts';

const wanted = new Set([film.brand.fonts.display, film.brand.fonts.body, film.brand.fonts.logo].map(f => f.family));
/** The canvas can only write with typefaces that are already there. They are the ones of the page, so nothing is loaded twice. */
const typefaces = (): Promise<unknown> => Promise.all([...document.fonts].filter(f => wanted.has(f.family.replace(/["']/g, ''))).map(f => f.load()));

export async function open(canvas: HTMLCanvasElement, o: MountOptions): Promise<Mounted> {
  await typefaces();
  const film_ = mountFilm(canvas, { film, scenes }, o); await film_.ready;
  return film_;
}
