// The texts in the picture, scene by scene. Whoever writes here sees every letter in the picture at once.
import { useEffect, useRef } from 'react';
import type { Text } from '../../engine/types.ts';
import { pause, seek } from '../clock.ts';
import { look } from '../film.ts';
import { quoted } from '../ops.ts';
import { Empty, Head, Hint, useFollow, Write } from '../parts.tsx';
import { hold, letGo, release, say, useStore } from '../store.ts';
import { Claims } from './fact.tsx';

const ROLE = { headline: 'Headline', label: 'Label', ui: 'On a screen', cta: 'Button', note: 'Note' };

export function Texts() {
  const { texts } = useStore(s => s.script), lang = useStore(s => s.lang), main = useStore(s => s.script.lang), scenes = useStore(s => s.timed!.scenes), shown = useStore(s => s.shown), scene = useStore(s => s.scene), selected = useStore(s => s.selected), brand = useStore(s => s.film!.texts), kit = useStore(s => s.state!.kit), box = useRef<HTMLElement>(null);
  const taken = new Set<string>(), groups = scenes.map(s => ({ ...s, list: Object.keys(shown[s.id] ?? {}).filter(id => !taken.has(id) && taken.add(id)) })), rest = texts.filter(t => !taken.has(t.id)), order = new Map(texts.map((t, i) => [t.id, i])), rank = (id: string) => order.get(id) ?? texts.length;
  useFollow(box, scene, taken.size);
  if (!texts.length) return <section className="panel"><Head title="Texts" /><Empty><p>The film has no texts yet. Tell the assistant what it should say.</p></Empty></section>;
  const row = (id: string, at?: { t: number; move?: string }) => {
    const t = texts.find(x => x.id === id); if (t) return <Row key={id} text={t} lang={lang} main={main} at={at?.t} lit={!!selected && at?.move === selected} />;
    return brand[id] && <li key={id} title={`This text belongs to the brand. It is the same in every film for this brand, and it stands in ${kit}`}><p lang={lang}>{brand[id].text}</p><small>from the brand</small></li>;
  };
  return (
    <section className="panel" aria-label="Texts" ref={box}>
      <Head title="Texts" fact={<Hint of={`${texts.length} in the picture`}>Enter keeps it, Shift and Enter begin a new line</Hint>} />
      {groups.map(g => g.list.length > 0 && (
        <section key={g.id} className="by-scene" aria-current={g.id === scene || undefined}><h3><button type="button" className="go" onClick={() => seek(g.still)}>{g.name}<small>{g.from.toFixed(2)} s</small></button></h3><ul className="table texts">{g.list.sort((a, b) => rank(a) - rank(b)).map(id => row(id, shown[g.id]![id]))}</ul></section>
      ))}
      {rest.length > 0 && <section className="by-scene"><h3>{taken.size ? 'Not seen in the picture' : 'All texts'}</h3><ul className="table texts">{rest.map(t => row(t.id))}</ul></section>}
    </section>
  );
}

function Row({ text: { id, role, fact, text }, lang, main, at, lit }: { text: Text; lang: string; main: string; at: number | undefined; lit: boolean }) {
  const now = text[lang] ?? '', path = `texts/${id}/text/${lang}`, li = useRef<HTMLLIElement>(null);
  useEffect(() => { if (lit) li.current!.scrollIntoView({ block: 'nearest' }); }, [lit]);
  /** Goes to a second where the text can be read, unless it is in the picture already. */
  const show = () => { pause(); if (at !== undefined && !look()?.texts.some(x => x.id === id && x.o > 0.5)) seek(at); };
  const keep = (v: string) => { if (v) { hold([{ do: 'set', at: path, to: v }]); release(); } else { letGo(); say({ bad: true, text: 'A text cannot be empty, so the old one is back.', fix: 'If it should go, write a note: the assistant takes it out of the scene.' }); } };
  return (
    <li ref={li} data-lit={lit || undefined}>
      <div><Write id={`text-${id}`} label={`${ROLE[role]}: ${quoted(now)}`} lang={lang} lines value={now} onFocus={show} onHold={v => hold([{ do: 'set', at: path, to: v }])} onDone={keep} onDrop={letGo} />{lang !== main && <p className="main-text" lang={main}>{text[main]}</p>}</div>
      <small>{ROLE[role]}</small><Claims at={`texts/${id}`} fact={fact} words={now} />
    </li>
  );
}
