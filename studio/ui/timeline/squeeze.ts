// A word that is longer than the time it is spoken in gets narrower, and its neighbours a little less, so that a line still looks like one line.
const pen = document.createElement('canvas').getContext('2d')!;
let zoom = 0;                                                                       // there is only one score on the page

export function squeeze(line: HTMLElement): void {
  const words = [...line.querySelectorAll<HTMLElement>('.word')]; if (!zoom || !words.length) return;
  pen.font = getComputedStyle(words[0]!).font;
  const fits = words.map(w => Math.max(0.6, Math.min(1, (Number(w.dataset.room) * zoom - 3) / pen.measureText(w.textContent!).width)));
  words.forEach((w, i) => w.style.setProperty('--squeeze', Math.min(...fits.map((f, k) => f + 0.15 * Math.abs(i - k))).toFixed(3)));
}

/** After another zoom, and when the fonts have come. */
export function squeezeAll(tape: HTMLElement, z = zoom): void { zoom = z; for (const line of tape.querySelectorAll<HTMLElement>('.line')) squeeze(line); }
