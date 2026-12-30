// The movements of the scene under the playhead, in the order in which they start, and what each one waits for.
import { memo, useEffect, useRef } from 'react';
import type { Film, Script } from '../../engine/types.ts';
import type { Role } from '../../project/events.ts';
import { onTick, select } from '../clock.ts';
import { wordOf } from '../lines.ts';
import { presetOf, quoted } from '../ops.ts';
import { Empty, Head, Mark } from '../parts.tsx';
import { useStore } from '../store.ts';

/** The word a movement waits for, or the second at which it starts. */
export function startOf(m: { cue?: string; at: number }, film: Film, script: Script): string {
  const word = wordOf(script, m.cue, film.lang); return word ? quoted(word) : `${m.at.toFixed(2)} s`;
}

const Row = memo(({ id, name, role, chosen, start, lang }: { id: string; name: string; role: Role; chosen: boolean; start: string; lang: string | undefined }) => (
  <li><button type="button" aria-pressed={chosen} onClick={() => select(id)}><Mark role={role} /><span>{name}</span><small lang={lang}>{start}</small></button></li>
));

export function Layers() {
  const film = useStore(s => s.timed)!, script = useStore(s => s.script), scene = useStore(s => s.scene), selected = useStore(s => s.selected), list = useRef<HTMLUListElement>(null);
  const moves = Object.values(film.moves).filter(m => m.id.startsWith(`${scene}.`)).sort((a, b) => a.at - b.at), kinds = useStore(s => s.kinds), shown = useStore(s => s.selected ?? s.latest), name = film.scenes.find(s => s.id === scene)?.name;
  // Lit while it moves, quiet as long as it has not started.
  useEffect(() => onTick(t => moves.forEach((m, i) => { const el = list.current?.children[i] as HTMLElement | undefined, is = t < m.at || t > m.end ? 'away' : t < m.at + presetOf(m.preset).dur ? 'moves' : 'stands'; if (el && el.dataset.is !== is) el.dataset.is = is; })), [film, scene]);
  const row = moves.findIndex(m => m.id === shown);
  useEffect(() => {                                                                 // the row that belongs to this moment stays in sight
    const el = list.current, li = el?.children[row] as HTMLElement | undefined; if (!el || !li) return;
    const top = li.offsetTop - el.offsetTop; if (top < el.scrollTop || top + li.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight / 2;
  }, [row]);
  return (
    <section className="panel layers" aria-label="Layers">
      <Head title="Layers" fact={`${moves.length} in ${quoted(name ?? '')}`} />
      {moves.length ? (
        <ul ref={list}>{moves.map(m => <Row key={m.id} id={m.id} name={m.name} role={kinds[m.id] ?? 'motion'} chosen={m.id === selected} start={startOf(m, film, script)} lang={m.cue && film.lang} />)}</ul>
      ) : <Empty><p>Nothing moves in this scene yet.</p></Empty>}
    </section>
  );
}
