// The page of the static film folder: our own engine draws, any browser or HyperFrames asks for seconds.
import { createPlayer, type View } from '../engine/player.ts';
import type { Film } from '../engine/types.ts';
import { loadScenes } from './scenes.ts';

interface FrameSource { element: Element; ready?: Promise<unknown>; render(t: number): void | Promise<void>; dispose?(): void }
type Outside = { __hf?: { duration: number; seek(t: number): void }; __hyperframes?: { registerFrameSource?(s: FrameSource): void } };

const outside = window as unknown as Outside, canvas = document.querySelector('canvas')!;
let draw = (_t: number): void => {};
const ready = (async () => {
  const { film, scenes: urls, view } = await (await fetch('film.json')).json() as { film: Film; scenes: Record<string, string>; view: View };
  const { scenes, issues } = await loadScenes(urls);
  if (issues[0]) throw new Error(`${issues[0].scene}: ${issues[0].message}`);
  const player = createPlayer(canvas, film, scenes, view);
  await player.load();
  draw = t => { player.seek(t); };
  draw(0);
  outside.__hf = { duration: player.duration, seek: t => draw(t) };              // HyperFrames writes its own `seek` into this object, so it is used for nothing else
})();
// At once and not after `ready`: a source that comes too late is left out without an error.
outside.__hyperframes?.registerFrameSource?.({ element: document.getElementById('film')!, ready, render: t => draw(t) });
