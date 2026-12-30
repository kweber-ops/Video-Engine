// What is spoken. A line is written here, its sound comes from the voice on this computer and has to be recorded after every change.
import { useEffect, useId, useRef, useState } from 'react';
import type { Lang, Line } from '../../engine/types.ts';
import { wordsOf } from '../../engine/words.ts';
import { onTick, pause, seek } from '../clock.ts';
import { many } from '../gate.ts';
import { leftIn, leftOf, recorded, rewrite, spell, type Recorded, type Spoken } from '../lines.ts';
import { quoted } from '../ops.ts';
import { Empty, Head, Hint, Icon, Slider, useFollow, Write } from '../parts.tsx';
import { before, change, hold, letGo, release, say, useStore } from '../store.ts';
import { Claims } from './fact.tsx';
import { Start } from './start.tsx';

const SPEED = { min: 0.5, max: 2, step: 0.01, digits: 2 };
let playing: HTMLAudioElement | null = null;
const listen = (file: string, broken: () => void): void => { pause(); playing?.pause(); playing = new Audio(file); playing.onerror = broken; void playing.play().catch(() => {}); };

export function Voice() {
  const film = useStore(s => s.timed)!, script = useStore(s => s.script), lang = useStore(s => s.lang), timing = useStore(s => s.state!.timing[s.lang]), urls = useStore(s => s.state!.urls), problems = useStore(s => s.state!.problems), scene = useStore(s => s.scene), box = useRef<HTMLElement>(null), [open, setOpen] = useState('');
  const lines = film.lines.map(l => ({ l, is: recorded(l, timing, problems, lang), left: leftOf(film, l) })), record = lines.filter(x => x.is !== 'recorded').length, long = lines.filter(x => x.left < 0).length;
  useFollow(box, scene);
  // The line that is spoken right now. This changes while the film plays, so it goes past React.
  useEffect(() => onTick(t => { for (const li of box.current?.querySelectorAll<HTMLElement>('[data-is]') ?? []) { const l = film.lines.find(x => x.id === li.dataset.line)!; li.toggleAttribute('data-now', t >= l.at && t < l.at + l.dur); } }), [film]);
  if (!lines.length) return <section className="panel"><Head title="Voice" /><Empty><p>Nobody speaks in this film. Tell the assistant if it should have a voice.</p></Empty></section>;
  const fact = `${record === lines.length ? 'nothing is recorded yet' : record ? `${record} of ${lines.length} lines to record` : `${many(lines.length, 'line')}, all recorded`}${long ? `, ${long} too long` : ''}`;
  return (
    <section className="panel" aria-label="Voice" ref={box}>
      <Head title="Voice" fact={<Hint of={fact}>Enter keeps it, Escape brings the old words back</Hint>}>{record > 0 && <Start job="voice" input={{ lang }}>Record {record === lines.length ? 'the voice' : record > 1 ? `these ${record} lines` : 'this line'}</Start>}</Head>
      {film.scenes.map(s => {
        const mine = lines.filter(x => x.l.scene === s.id);
        return mine.length > 0 && <section key={s.id} className="by-scene" aria-current={s.id === scene || undefined}><h3><button type="button" className="go" onClick={() => seek(s.from)}>{s.name}<small>{s.from.toFixed(2)} s</small></button></h3>
          <ul className="table lines-of-voice">{mine.map(x => <Row key={x.l.id} {...x} line={script.lines.find(l => l.id === x.l.id)!} lang={lang} main={script.lang} file={urls[`voice ${timing?.lines[x.l.id]?.file}`] ?? ''} open={open === x.l.id} onOpen={() => setOpen(x.l.id)} />)}</ul></section>;
      })}
    </section>
  );
}

const NEEDS: Record<Recorded, string> = { recorded: '', old: 'has to be recorded again', missing: 'not recorded yet' };

function Row({ l, line, is, left, lang, main, file, open, onOpen }: { l: Spoken; line: Line; is: Recorded; left: number; lang: Lang; main: Lang; file: string; open: boolean; onOpen(): void }) {
  const [broken, setBroken] = useState(''), bad = !!file && broken === file, more = useId();
  const write = (v: string) => hold(rewrite(before().script, l.id, lang, v));
  const keep = (v: string) => { if (wordsOf(v).length) { write(v); release(); } else { letGo(); say({ bad: true, text: 'A line needs at least one word, so the old one is back.', fix: 'If nobody should say it, write a note: the assistant takes it out.' }); } };
  return (
    <li data-line={l.id} data-is={is} data-open={open || undefined} onFocus={onOpen}>
      {file ? <button type="button" className="icon-button" aria-label={`Listen to ${quoted(l.text)}`} title={is === 'old' ? 'Listen to the old recording' : 'Listen'} onClick={() => listen(file, () => setBroken(file))}><Icon name="play" /></button> : <span />}
      <div>
        <Write id={`line-${l.id}`} label={`Line at ${l.at.toFixed(2)} s: ${quoted(l.text)}`} lang={lang} value={line.text[lang] ?? ''} onFocus={() => { pause(); seek(l.at); }} onHold={write} onDone={keep} onDrop={letGo} aria-describedby={more} />
        {lang !== main && <p className="main-text" lang={main}>{line.text[main]}</p>}
        <p className="state" id={more}><span>{l.at.toFixed(2)} s</span><span>{l.guess ? `about ${l.dur.toFixed(1)}` : l.dur.toFixed(2)} s long</span><span data-bad={left < 0 || undefined}>{leftIn(left, l.guess)}</span>{is !== 'recorded' && <b>{NEEDS[is]}</b>}</p>
        {left < 0 && <p className="hint">Use fewer words, let the voice speak faster, or start it earlier. A longer scene moves everything after it, and then the plan and those stills are approved again.</p>}
        {bad && <p className="hint">This recording cannot be played. <Start job="voice" input={{ lang, line: [l.id], again: true }}>Record it again</Start></p>}
        {open && <How line={line} lang={lang} is={is} />}
      </div>
      <Claims at={`lines/${l.id}`} fact={line.fact} words={l.text} />
    </li>
  );
}

/** How the voice says it: other letters for a word that it does not know, and the speed. */
function How({ line, lang, is }: { line: Line; lang: Lang; is: Recorded }) {
  const text = line.text[lang] ?? '', id = useId(), [no, setNo] = useState(''), count = (s: string) => many(wordsOf(s).length, 'word');
  const keep = (v: string) => { if (v && wordsOf(v).length !== wordsOf(text).length) { setNo(`The line has ${count(text)}, this has ${count(v)}. Both need the same number, because each word has its second.`); return; } setNo(''); change([spell(line, lang, v)]); };
  return (
    <div className="how">
      <label htmlFor={id}>Say it like this</label><Write id={id} label="Say it like this" className="field" lang={lang} value={line.say?.[lang] ?? text} title="For names and foreign words. Write them the way they sound" onHold={() => setNo('')} onDone={keep} onDrop={() => setNo('')} aria-invalid={!!no} aria-describedby={`${id}no`} />
      {no && <p className="trouble" role="alert" id={`${id}no`}>{no}</p>}
      <Slider label="Speed" title="1 is the normal speed of this voice" value={line.speed?.[lang] ?? 1} scale={SPEED} onHold={v => hold([{ do: 'set', at: `lines/${line.id}/speed/${lang}`, to: v === 1 ? null : v }])} onDone={release} />
      {is !== 'recorded' && <Start job="voice" input={{ lang, line: [line.id] }}>Record only this line</Start>}
    </div>
  );
}
