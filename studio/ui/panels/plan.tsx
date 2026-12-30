// The film on one page, to be read before it is approved: what it is for, what is said and shown, and where every claim comes from.
import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Film, Script } from '../../engine/types.ts';
import { plainWord, wordsOf } from '../../engine/words.ts';
import { visit } from '../clock.ts';
import { languageName } from '../gate.ts';
import { placeName, quoted } from '../ops.ts';
import { get, useStore, type Shown } from '../store.ts';

interface Block { kind: 'head' | 'list' | 'text'; rows: string[] }
/** The brief is Markdown. Headings, lists and bold words are all it needs. */
function blocksOf(text: string): Block[] {
  const out: Block[] = []; let open = false;
  for (const raw of text.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const row = raw.trim(), kind = /^#+\s/.test(row) ? 'head' : /^([-*+]|\d+[.)])\s/.test(row) ? 'list' : 'text', last = out.at(-1);
    if (!row) { open = false; continue; }
    const words = kind === 'text' ? row : row.replace(/^(#+|[-*+])\s+/, '');
    if (kind === 'text' && open && last && last.kind !== 'head') last.rows[last.rows.length - 1] += ` ${words}`;      // the line before goes on
    else if (kind === 'list' && last?.kind === 'list') last.rows.push(words);
    else out.push({ kind, rows: [words] });
    open = true;
  }
  return out;
}
const bold = (s: string): ReactNode => s.split(/\*\*(.+?)\*\*/).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));

type Said = { fact: string; text: string };
/** Lines that follow each other and make the same claim are read as one. */
const together = (lines: Said[]): Said[] => lines.reduce<Said[]>((out, l) => { const last = out.at(-1); return last?.fact === l.fact ? [...out.slice(0, -1), { ...last, text: `${last.text} ${l.text}` }] : [...out, l]; }, []);
const said = (film: Film, script: Script, scene: string): Said[] => film.lines.filter(l => l.scene === scene).sort((a, b) => a.at - b.at).map(l => ({ fact: script.lines.find(x => x.id === l.id)!.fact, text: l.text }));

/** The texts of a scene, at the end those of the brand. The picture knows them; until the page has looked at it, the code of the scene has to do. */
const onScreen = (texts: Film['texts'], scene: string, shown: Shown, code: string): string[] => Object.keys(texts).sort((a, b) => +a.startsWith('brand.') - +b.startsWith('brand.')).filter(id => (shown[scene] ? id in shown[scene] : new RegExp(`(['"\`])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`).test(code)));

const plain = (s: string): string => ` ${wordsOf(s).map(plainWord).join(' ')} `;
/** Where a claim is made: in the lines, and in the texts that say something else than the voice. */
function usesOf(film: Film, texts: Film['texts'], script: Script, fact: string): string[] {
  const spoken = film.scenes.flatMap(s => together(said(film, script, s.id)).filter(x => x.fact === fact).map(x => x.text)), heard = spoken.map(plain).join('');
  return [...spoken, ...Object.values(texts).filter(t => t.fact === fact).map(t => t.text).filter(t => !heard.includes(plain(t)))];
}

export function Plan() {
  const { brief, facts, approvals, scenes: code, brand, kit } = useStore(s => s.state!), script = useStore(s => s.script), film = useStore(s => s.timed)!, lang = useStore(s => s.lang), shown = useStore(s => s.shown), scene = useStore(s => s.scene);
  const words = useMemo(() => get().film!.texts, [script, lang, brand]);             // `timed` stays the same when a text changes, so it knows only the old words
  const [lit, setLit] = useState(''), box = useRef<HTMLDivElement>(null), timer = useRef(0);
  const places = (['tall', 'wide'] as const).filter(f => brief.places[f]).map(f => `${f} for ${brief.places[f] === 'website' ? 'the website' : placeName(brief.places[f]!)}`);
  /** Goes to a fact like to a footnote. */
  const open = (id: string) => { box.current!.querySelector(`[data-fact="${id}"]`)?.scrollIntoView({ block: 'center' }); setLit(id); clearTimeout(timer.current); timer.current = window.setTimeout(() => setLit(''), 2500); };
  /** Stands behind everything that is said or shown, on the same line as its last word: the fact, or why there is none. */
  const source = (id: string) => {
    const f = facts.find(x => x.id === id), [name, why] = id === 'none' ? ['no claim', 'These words claim nothing, so they need no source'] : id === 'brand' ? ['brand kit', `These words stand in ${kit}`] : ['source missing', `${id} is not in facts.md`];
    return f ? <button type="button" className="footnote" title={f.text} aria-label={`Fact ${id}`} onClick={() => open(id)}>{id}</button> : <>{'\u00a0'}<small className="source" title={why} data-bad={name === 'source missing' || undefined}>{name}</small></>;
  };
  return (
    <div className="plan" ref={box}>
      <header><h3>{script.title}</h3><p>{[`${film.duration} s`, `product by ${script.productBy} s`, places.join(' and '), film.lines.length ? `spoken in ${languageName(lang)}` : 'without a voice'].filter(Boolean).join(', ')}</p></header>
      <div className="brief">{blocksOf(brief.body).map((b, i) => (b.kind === 'list' ? <ul key={i}>{b.rows.map((r, j) => <li key={j}>{bold(r)}</li>)}</ul> : b.kind === 'head' ? <h4 key={i}>{bold(b.rows[0]!)}</h4> : <p key={i}>{bold(b.rows[0]!)}</p>))}</div>
      <ol>
        {film.scenes.map(s => {
          const lines = together(said(film, script, s.id)), texts = onScreen(words, s.id, shown, code[s.id]?.code ?? '');
          return (
            <li key={s.id} aria-current={s.id === scene || undefined}>
              <button type="button" className="go" title="Show it on the stage" onClick={() => visit(s.from)}><time>{s.from.toFixed(2)} s</time>{s.name}</button>
              {lines.length > 0 && <p className="said" lang={lang}>“{lines.map((w, i) => { const cut = w.text.lastIndexOf(' ') + 1; return <Fragment key={i}>{i > 0 && ' '}{w.text.slice(0, cut)}<span>{w.text.slice(cut)}{i === lines.length - 1 && '”'}{source(w.fact)}</span></Fragment>; })}</p>}
              {texts.length > 0 && <p className="on-screen"><small>On screen</small>{texts.map(id => <Fragment key={id}> <span data-long={words[id]!.text.length > 30 || undefined}><span lang={lang}>{words[id]!.text}</span>{source(words[id]!.fact)}</span></Fragment>)}</p>}
            </li>
          );
        })}
      </ol>
      <table>
        <caption>{facts.length ? 'Every claim and its source' : 'There are no facts yet. Every claim needs one.'}</caption>
        {facts.length > 0 && <thead><tr><th scope="col">Fact</th><th scope="col">Claim</th><th scope="col">Source</th><th scope="col">Used in</th></tr></thead>}
        <tbody>
          {facts.map(f => {
            const uses = usesOf(film, words, script, f.id), item = approvals.find(a => a.what === 'fact' && a.item === f.id), fresh = item?.state === 'open' && approvals.some(a => a.what === 'plan' && a.state !== 'open');
            return <tr key={f.id} data-fact={f.id} data-lit={lit === f.id || undefined}><th scope="row">{f.id}</th><td lang={script.lang}>{f.text}{fresh && <em>{item.why}</em>}</td><td>{f.source}</td><td>{uses.length ? uses.map((u, i) => <span key={i} lang={lang}>{quoted(u)}</span>) : 'Not used in the film'}</td></tr>;
          })}
        </tbody>
      </table>
    </div>
  );
}
