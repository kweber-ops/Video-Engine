// Play, time, sound, undo and zoom.
import { useEffect, useRef } from 'react';
import { clock, onTick, seek, toggle } from './clock.ts';
import { Button, Icon, IconButton } from './parts.tsx';
import { redo, set, undo, useStore } from './store.ts';

export function PlayButton() {
  const playing = useStore(s => s.playing);
  return <button type="button" className="play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (space)' : 'Play (space)'} onClick={toggle}><Icon name={playing ? 'pause' : 'play'} /></button>;
}

export function Time() {
  const el = useRef<HTMLElement>(null), duration = useStore(s => s.film?.duration ?? 0);
  useEffect(() => { const text = document.createTextNode(''); el.current!.append(text); const off = onTick(t => { text.data = `${t.toFixed(2)} s`; }); return () => { off(); text.remove(); }; }, []);
  return <p className="time"><b ref={el} />of {duration.toFixed(2)} s</p>;
}

/** Says in one line why something cannot be heard. */
function useSilence(): string | null {
  const mix = useStore(s => s.mix), silent = useStore(s => s.silent), lines = useStore(s => s.script.lines.length);
  if (silent) return silent.text.replace(/(?:[A-Za-z]:)?[\\/].*?[\\/]projects[\\/][^\\/]+[\\/]/g, '');      // the line is short, so a file is named from the folder of the film on
  if (!mix) return 'The sound is being mixed';
  if (!mix.missing.length) return null;
  return mix.missing.length === lines ? 'No voice yet, the words are estimated' : `${mix.missing.length} of ${lines} lines are not recorded yet`;
}

/** Zoom goes from the whole film to single words, in equal steps for the eye. */
export const MOST = 240;
export function Transport({ whole }: { whole: number }) {
  const on = useStore(s => s.sound), back = useStore(s => s.undo.length), forth = useStore(s => s.redo.length), zoom = useStore(s => s.zoom), silence = useSilence();
  const now = Math.min(MOST, Math.max(whole, zoom)), p = whole < MOST ? Math.log(now / whole) / Math.log(MOST / whole) : 0;
  return (
    <div className="transport">
      <PlayButton /><Time />
      <IconButton icon={on ? 'sound' : 'mute'} label={on ? 'Sound off' : 'Sound on'} on={on} onClick={() => set({ sound: !on })} />
      <IconButton icon="undo" label="Undo" disabled={!back} onClick={undo} /><IconButton icon="redo" label="Do it again" disabled={!forth} onClick={redo} />
      <p className="silence" key={silence} role="status" title={silence ?? undefined}>{silence}</p>
      <label className="zoom">Zoom<input type="range" min={0} max={1} step={0.01} value={p} aria-valuetext={p < 0.01 ? 'the whole film' : `${Math.round(now)} pixels for a second`} style={{ '--p': p }} onChange={e => set({ zoom: e.target.valueAsNumber < 0.01 ? 0 : whole * (MOST / whole) ** e.target.valueAsNumber })} /></label>
      <Button className="whole-film" aria-pressed={now <= whole + 0.5} onClick={() => set({ zoom: now <= whole + 0.5 ? 110 : 0 })}>Whole film</Button>
    </div>
  );
}

/** For the phone: the scenes as a bar, and a finger moves through the film. */
export function TimeBar() {
  const film = useStore(s => s.timed)!, head = useRef<HTMLElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => onTick(t => { head.current!.style.left = `${t / film.duration * 100}%`; input.current!.value = String(t); input.current!.setAttribute('aria-valuetext', `${t.toFixed(2)} s`); }), [film.duration]);
  return (
    <div className="time-bar">
      {film.scenes.map(s => <i key={s.id} style={{ flexGrow: s.to - s.from }} />)}
      <b ref={head} />
      <input ref={input} type="range" aria-label="Time" min={0} max={film.duration} step={0.01} defaultValue={clock.t} onChange={e => seek(e.target.valueAsNumber)} />
    </div>
  );
}
