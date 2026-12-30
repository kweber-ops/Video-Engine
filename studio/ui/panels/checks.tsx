// What the rules and the ten checks have found. A finding leads to its second, and its fix to the place where it can be made.
import type { Problem } from '../../engine/types.ts';
import type { StudioState } from '../../server/contract.ts';
import { visit } from '../clock.ts';
import { FORMAT, verdict, type Check } from '../gate.ts';
import { copy, leadOf, leadOfId, PATHS, type Lead } from '../lead.ts';
import { Button, Empty, Head, Icon, useNow } from '../parts.tsx';
import { ago } from '../roles.ts';
import { get, say, useStore } from '../store.ts';
import { Start } from './start.tsx';

const NO: Check[] = [], ICON = { ok: 'done', open: 'ring', bad: 'warn' } as const, ORDER = { bad: 0, open: 1, ok: 2 };

const helps = (p: Problem & { fix?: string }) => p.fix;

/** On the phone nothing can be changed, so there it is only a name. */
function Leads({ to: { name, go }, path }: { to: Lead; path: string }) {
  const phone = useStore(s => s.state!.phone);
  return phone ? <>{name}</> : <button type="button" className="go" title={path} onClick={go}>{name}</button>;
}
/** "with op" is for the assistant. The signs beside a link stay on its line. */
function Fix({ text }: { text: string }) {
  const parts = text.replace(/ with op\b/g, '').split(PATHS), leads = parts.map((p, i) => (i % 2 ? leadOf(p) : null));
  return parts.map((part, i) => {
    const lead = leads[i]; if (lead) return <span key={i} className="tied">{/\($/.test(parts[i - 1]!) && '('}<Leads to={lead} path={part} />{/^[).,]+/.exec(parts[i + 1]!)?.[0]}</span>;
    return i % 2 ? part : (leads[i - 1] ? part.replace(/^[).,]+/, '') : part).slice(0, leads[i + 1] && part.endsWith('(') ? -1 : undefined);
  });
}

/** A finding begins with its second: that leads there. */
function Finding({ at, text, fix }: Check['items'][number]) {
  const when = at === undefined ? '' : /^[\d.]+( to [\d.]+)? s(?=: )/.exec(text)?.[0];
  return <li>{at !== undefined && <button type="button" className="go" onClick={() => visit(at)}>{when || `${at.toFixed(2)} s`}</button>} <span>{text.slice(when ? when.length + 2 : 0)}</span> <Fix text={fix} /></li>;
}

function Row({ is: c }: { is: Check }) {
  const list = (of: Check['items']) => <ul>{of.map((x, i) => <Finding key={i} {...x} />)}</ul>;
  return (
    <li data-is={c.state}><Icon name={ICON[c.state]} /><p><b>{c.name}</b>{c.found}</p>
      {c.items.length > 0 && list(c.items)}
      {!!c.hints?.length && <div className="worth"><p>Not wrong, but worth a look</p>{list(c.hints)}</div>}
    </li>
  );
}
const Rows = ({ of }: { of: Check[] }) => of.length > 0 && <ul className="table findings">{of.map(c => <Row key={c.id} is={c} />)}</ul>;

/** Everything that is not green or wants a look, in the words of the files, so that the assistant can begin at once. */
function forAssistant({ film, script }: StudioState, format: string, lang: string, checks: Check[]): string {
  const { problems } = get().state!, bad = checks.filter(c => c.state !== 'ok'), hints = checks.flatMap(c => c.hints ?? []), about = `the film ${film} (${format}${script.languages.length > 1 ? `, ${lang}` : ''})`;
  return [
    ...(problems.length || bad.length ? [`This is not right yet in ${about}. Please repair it:`, ...problems.map(p => `- ${[p.text, helps(p)].filter(Boolean).join(' ')}`)] : []),
    ...bad.flatMap(c => [`- ${c.name} (${c.state === 'bad' ? 'red' : 'open'}): ${c.found}`, ...c.items.map(x => `  - ${x.text} Fix: ${x.fix}`)]),
    ...(hints.length ? [`This is not wrong in ${about}, but worth a look:`, ...hints.map(x => `- ${x.text} ${x.fix}`)] : []),
    `Then check it again: npx studio check ${film} --format ${format}${script.languages.length > 1 ? ` --lang ${lang}` : ''}`,
  ].join('\n');
}
async function handOver(text: string): Promise<void> {
  if (await copy(text)) say({ text: 'Copied. Paste it into the chat with your assistant.' }); else say({ bad: true, text: 'This browser does not allow the page to copy.', fix: `The assistant finds the same with: npx studio show ${get().state!.film}` });
}

export function Checks() {
  const problems = useStore(s => s.state!.problems), format = useStore(s => s.format), lang = useStore(s => s.lang), done = useStore(s => s.state!.checks[`${s.lang}.${s.format}`]), phone = useStore(s => s.state!.phone), now = useNow(), checks = done?.checks ?? NO, look = checks.filter(c => c.state !== 'ok' || c.hints?.length).sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  return (
    <section className="panel" aria-label="Checks">
      <Head title="Checks" fact={done ? `${verdict(checks)}, ${ago(done.at, now)}` : `not run yet for ${FORMAT[format].toLowerCase()}`}><Start job="check" input={{ format, lang }}>{done ? 'Check again' : 'Run the checks'}</Start></Head>
      {done?.old && <p className="hint">The film has changed since. What stands here is about the film from before.</p>}
      {problems.length > 0 && <ul className="table findings">{problems.map((p, i) => { const lead = leadOfId(p.where); return <li key={i} data-is={p.level === 'stop' ? 'bad' : 'open'}><Icon name="warn" /><p><b>{p.text}</b><Fix text={helps(p) ?? ''} />{lead && <> Look at <Leads to={lead} path={p.where} /></>}</p></li>; })}</ul>}
      <Rows of={look} />
      {!phone && (problems.length > 0 || look.length > 0) && <p className="hand-over"><Button onClick={() => void handOver(forAssistant(get().state!, format, lang, checks))}>Copy this for the assistant</Button></p>}
      <Rows of={checks.filter(c => !look.includes(c))} />
      {!checks.length && !problems.length && <Empty><p>Ten checks look at the finished film: edges, sizes, reading time, colours, sound and more. They need about a minute.</p></Empty>}
    </section>
  );
}
