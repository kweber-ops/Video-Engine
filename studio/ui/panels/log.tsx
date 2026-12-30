// Live: who changed what, and when. Replay: what happens in the film, in film order, running along with the playhead.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Film } from '../../engine/types.ts';
import type { Role, StudioEvent } from '../../project/events.ts';
import { onTick, seek } from '../clock.ts';
import { many } from '../gate.ts';
import { noteOf, quoted } from '../ops.ts';
import { Button, Choice, Empty, Head, Mark, useNow } from '../parts.tsx';
import { ago } from '../roles.ts';
import { set, useStore, WHO } from '../store.ts';

/** Changes of the same person that follow each other within five minutes belong together. */
function groups(events: StudioEvent[]): StudioEvent[][] {
  const out: StudioEvent[][] = [];
  for (const e of [...events].reverse()) { const g = out.at(-1), last = g?.at(-1); if (g && last && last.who === e.who && Date.parse(last.at) - Date.parse(e.at) < 300_000) g.push(e); else out.push([e]); }
  return out;
}

/** `few`: only the newest ones, until somebody wants to see all. */
function Live({ few }: { few: boolean }) {
  const events = useStore(s => s.state!.events), notes = useStore(s => s.state!.notes), scenes = useStore(s => s.script.scenes), now = useNow(), [all, setAll] = useState(!few), list = useMemo(() => groups(all ? events : events.slice(-10)), [events, all]);
  const words = (e: StudioEvent): string => { const { about, text } = e.do === 'note' ? noteOf(e.text, scenes) : { about: '', text: e.text }; return about ? `About ${about}: ${text}` : text; };
  if (!list.length && !notes.length) return <Empty><p>Nothing has been changed yet. Every change of you and of the assistants will stand here.</p></Empty>;
  return <div className="entries">
    {notes.length > 0 && <section className="open"><h3>{notes.length > 1 ? `${notes.length} notes wait` : 'A note waits'} for the assistant</h3><ul>{notes.map(n => <li key={`${n.n} ${n.at}`}><Mark role="review" /><p>{words(n)}</p></li>)}</ul></section>}
    {list.map(g => <section key={`${g[0]!.n} ${g[0]!.at}`}><h3>{WHO[g[0]!.who]}<time dateTime={g[0]!.at}>{ago(g[0]!.at, now)}</time></h3><ul>{g.map(e => <li key={`${e.n} ${e.at}`} title={`${words(e)} (${e.role}, ${ago(e.at, now)})`}><Mark role={e.role} /><p>{words(e)}</p></li>)}</ul></section>)}
    {!all && events.length > 10 && <Button onClick={() => setAll(true)}>Show all {events.length} changes</Button>}
  </div>;
}

interface Entry { t: number; role: Role; text: string }
function script(film: Film, kinds: Record<string, Role>): Entry[] {
  const beat = 60 / film.bpm, single = new Map(film.effects.map(e => [e.id.split('#')[0]!, e]));
  return [
    ...film.scenes.flatMap((s, i): Entry[] => [...(i ? [{ t: s.from, role: 'cuts' as const, text: `cut on beat ${Math.round(s.from / beat)}` }] : []), { t: s.from, role: 'scenes', text: `scene ${i + 1}, ${s.name}` }]),
    ...film.lines.map((l): Entry => ({ t: l.at, role: 'voice', text: quoted(l.text) })),
    ...Object.values(film.moves).map((m): Entry => ({ t: Math.max(0, m.at), role: kinds[m.id] ?? 'motion', text: m.name })),
    ...[...single.keys()].map((id): Entry => { const e = film.effects.find(x => x.id.split('#')[0] === id)!; return { t: e.at, role: 'sound', text: e.kind }; }),
    ...film.holds.map((h): Entry => ({ t: h.from, role: 'rhythm', text: `time to read until ${h.to.toFixed(2)} s` })),
  ].sort((a, b) => a.t - b.t);
}

function Replay() {
  const film = useStore(s => s.timed)!, kinds = useStore(s => s.kinds), list = useMemo(() => script(film, kinds), [film, kinds]), box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let old = -2; const el = box.current!;
    return onTick(t => {
      const i = list.findLastIndex(e => e.t <= t + 1e-3); if (i === old) return;
      [...el.children].forEach((li, k) => { const is = k > i ? 'ahead' : list[k]!.t > t - 0.5 ? 'now' : 'past'; if ((li as HTMLElement).dataset.is !== is) (li as HTMLElement).dataset.is = is; }); old = i;
      const li = el.children[Math.max(0, i)] as HTMLElement | undefined; if (li) el.scrollTop = li.offsetTop - el.clientHeight * 0.6;
    });
  }, [list]);
  return <ul className="replay" ref={box}>{list.map((e, i) => <li key={i}><button type="button" onClick={() => seek(e.t)}><Mark role={e.role} /><small>{e.role}</small><span>{e.text}</span><time>{e.t.toFixed(2)} s</time></button></li>)}</ul>;
}

export function Log({ replay: can = true }: { replay?: boolean }) {
  const events = useStore(s => s.state!.events.length), replay = useStore(s => s.replay) && can;
  return (
    <section className="panel log" aria-label="Log">
      <Head title="Log" fact={replay ? 'in film order' : events === 300 ? 'the last 300 changes' : many(events, 'change')}>{can && <Choice label="What the log shows" value={replay ? 'replay' : 'live'} options={[['live', 'Live', 'Who changed what'], ['replay', 'Replay', 'What happens in the film']]} onChange={v => set({ replay: v === 'replay' })} />}</Head>
      {replay ? <Replay /> : <Live few={!can} />}
    </section>
  );
}
