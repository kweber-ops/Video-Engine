// The code of the scene, only to read. The lines of the chosen movement are lit, a click opens them in VS Code.
import { memo, useEffect, useMemo, useRef } from 'react';
import { Button, Empty, Head } from '../parts.tsx';
import { get, openFile, useStore } from '../store.ts';

type Kind = 'comment' | 'text' | 'word' | 'number' | 'call' | '';
const TOKENS = /(\/\/.*$)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(const|let|if|else|return|for|of|in|new|export|default|function|import|from|true|false|null)\b|(\b\d+(?:\.\d+)?\b|\.\d+\b)|(\b(?:k\.)?[\w$]+(?=\())/g;
function tokens(line: string): [Kind, string][] {
  const out: [Kind, string][] = []; let from = 0;
  for (const m of line.matchAll(TOKENS)) {
    if (m.index > from) out.push(['', line.slice(from, m.index)]);
    out.push([m[1] ? 'comment' : m[2] ? 'text' : m[3] ? 'word' : m[4] ? 'number' : 'call', m[0]]); from = m.index + m[0].length;
  }
  return [...out, ['', line.slice(from)]];
}

/** Numbers of the lines that name this movement: 's01.mails' as it stands, or put together like `s01.far${i + 1}` or `s01.${id}`. */
function linesOf(code: string[], id: string, all: string[]): Set<number> {
  const full = code.flatMap((l, i) => (new RegExp(`['"\`]${id.replace(/\./g, '\\.')}['"\`]`).test(l) ? [i] : []));
  if (full.length) return new Set(full);
  const made = code.flatMap((l, i) => [...l.matchAll(/[`'"](s\d\d\.[\w]*)(?:\$\{|['"]\s*\+)/g)].map(m => ({ i, start: m[1]! }))).filter(m => id.startsWith(m.start));
  // `s01.${id}` fits to everything, so the longest beginning wins, and a beginning that fits to others as well only counts for the ones that have nothing better.
  const best = Math.max(0, ...made.map(m => m.start.length)), named = new Set(code.flatMap(l => [...l.matchAll(/['"`]([\w]+)['"`]/g)].map(m => m[1])));
  return new Set(made.filter(m => m.start.length === best && (all.length < 2 || m.start.length > 4 || named.has(id.slice(4)))).map(m => m.i));
}

const open = (line: number): void => { const { state, scene } = get(); void openFile(state!.scenes[scene]!.file, line); };
/** Stays as it is until its text or its light changes. While the film plays, another movement begins every half a second, and that must not draw the whole code again. */
const Line = memo(function Line({ n, parts, lit, bad }: { n: number; parts: [Kind, string][]; lit: boolean; bad: boolean }) {
  return <p data-lit={lit || undefined} data-bad={bad || undefined} title="Open this line in VS Code" onClick={() => open(n)}><i>{n}</i>{parts.map(([kind, text], i) => (kind ? <span key={i} className={kind}>{text}</span> : text))}</p>;
});

export function SceneCode() {
  const scene = useStore(s => s.scene), file = useStore(s => s.state!.scenes[s.scene]), id = useStore(s => s.selected ?? s.latest), issue = useStore(s => s.issue), box = useRef<HTMLDivElement>(null);
  const code = useMemo(() => (file?.code ?? '').trimEnd().split('\n'), [file?.code]), painted = useMemo(() => code.map(tokens), [code]);
  const lit = useMemo(() => (id.startsWith(`${scene}.`) ? linesOf(code, id, get().edit.moves.map(m => m.id)) : new Set<number>()), [code, id, scene]), wrong = issue?.scene === scene && issue.line ? issue.line : 0, bad = issue?.newer ? -1 : wrong - 1, first = bad >= 0 ? bad : Math.min(...lit);
  useEffect(() => {
    const el = box.current, line = el?.children[first] as HTMLElement | undefined; if (!el || !line) return;
    if (line.offsetTop < el.scrollTop || line.offsetTop + line.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = line.offsetTop - el.clientHeight / 3;
  }, [first, code]);
  if (!file) return <section className="panel code"><Head title="Scene" /><Empty><p>This scene has no code yet. The assistant writes it into scenes/{scene}.js.</p></Empty></section>;
  if (!file.code) return <section className="panel code"><Head title={`${scene}.js`}><Button onClick={() => open(wrong || 1)}>Open in VS Code</Button></Head><Empty><p>There is a mistake in {scene}.js, and the studio knows no older version of it. The picture says what is wrong.</p></Empty></section>;
  return (
    <section className="panel code" aria-label="Scene">
      <Head title={`${scene}.js`} fact={wrong > bad + 1 ? 'the last version that worked' : `${code.length} lines`}><Button onClick={() => open(wrong || (Number.isFinite(first) ? first + 1 : 1))}>Open in VS Code</Button></Head>
      <div className="lines-of-code" ref={box} tabIndex={0} role="region" aria-label={`Code of ${scene}.js`}>
        {painted.map((line, i) => <Line key={i} n={i + 1} parts={line} lit={lit.has(i)} bad={i === bad} />)}
      </div>
    </section>
  );
}
