// The film with sound: a click on its picture puts the player where the picture was. The words stand below the film and never on it.
export function player(box: HTMLElement): void {
  const link = box.querySelector('a')!, picture = box.querySelector('picture')!, row = box.nextElementSibling!, line = row.querySelector<HTMLElement>('.said')!;
  link.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const w = matchMedia('(orientation: portrait)').matches ? 'tall' : 'wide', v = document.createElement('video'), words = link.dataset[`${w}words`]; v.controls = v.playsInline = true;
    v.crossOrigin = 'anonymous'; v.src = link.dataset[w]!;                          // in the studio the page counts as a page from nowhere, and without this it would get no subtitles
    v.onplaying = () => { picture.remove(); };                                      // on a slow line the picture stays until the film is there
    v.onended = () => { row.classList.add('done'); };                               // the button in the last picture of the film is only painted, so the real one comes now
    if (words) subtitles(v, words, link.dataset.label!, row, line);
    link.replaceWith(v); v.focus(); void v.play();
  });
}

/** They are off as long as the film can be heard. A switch turns them on, and so does turning off the sound or the menu of the browser. Only a film that fills the whole screen shows them itself, because there is nothing below it. */
function subtitles(v: HTMLVideoElement, src: string, label: string, row: Element, line: HTMLElement): void {
  const t = document.createElement('track'), b = document.createElement('button'); let on = false;
  t.kind = 'subtitles'; t.srclang = document.documentElement.lang; t.label = label; t.src = src; v.append(t); b.type = 'button'; b.className = 'link'; b.textContent = label; row.append(b);
  const say = (): void => { line.textContent = [...t.track.activeCues ?? []].map(c => (c as VTTCue).text).join('\n'); };
  const turn = (to: boolean): void => { on = to; b.setAttribute('aria-pressed', String(on)); line.hidden = !on; t.track.mode = on && document.fullscreenElement === v ? 'showing' : 'hidden'; say(); };
  turn(false); t.track.oncuechange = say; b.onclick = () => { turn(!on); };
  v.onvolumechange = () => { if (v.muted && !on) turn(true); }; v.onfullscreenchange = () => { turn(on); };
  v.textTracks.onchange = () => { if (t.track.mode === 'showing' && document.fullscreenElement !== v) turn(true); };
}
