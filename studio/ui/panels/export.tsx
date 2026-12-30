// The finished files: what has been exported, what is still missing before it can be, and where an approved film lies.
import { Fragment } from 'react';
import type { Format } from '../../engine/types.ts';
import type { StudioState } from '../../server/contract.ts';
import { FORMAT, lacks, languageName, many, released, tooEarly, underWay } from '../gate.ts';
import { placeName } from '../ops.ts';
import { Button, Empty, Head } from '../parts.tsx';
import { openPanel, useStore } from '../store.ts';
import { Start } from './start.tsx';

type Draft = StudioState['drafts'][string];
export const about = (d: Draft): string => `${d.draft.seconds.toFixed(2)} s, ${d.draft.lufs.toFixed(1)} LUFS`;
/** "the plan, 6 facts and 5 stills": what was not approved yet when a film was made ahead. */
function without(list: string[]): string {
  const of = (what: string): string[] => { const n = list.filter(x => x.startsWith(`the ${what} `)).length; return n ? [many(n, what)] : []; };
  return [...list.filter(x => !/^the (fact|still) /.test(x)), ...of('fact'), ...of('still')].join(', ').replace(/, ([^,]*)$/, ' and $1');
}

/** What brings a film further that cannot be approved yet: export it, check it, or look at what the checks have found. While the studio is at it, nothing. */
export function further(s: StudioState, item: string) {
  const [lang = '', format] = item.split('.') as [string, Format], d = s.drafts[item], c = s.checks[item]; if (underWay(s, item)) return null;
  if (!d || d.old) return <Start job="export" input={{ format, lang }}>{d ? 'Export it again' : 'Export it'}</Start>;
  return !c?.ofDraft || c.old ? <Start job="check" input={{ format, lang }}>Run its checks</Start> : <Button onClick={() => openPanel('checks', { format, lang })}>Look at its checks</Button>;
}

/** Where a film stands: `file` if it is approved and released, otherwise `why` it is not, and `act`: what comes next. */
function useFilms() {
  const state = useStore(s => s.state!), { places } = state.brief, { languages } = state.script;
  return languages.flatMap(lang => (['tall', 'wide'] as Format[]).filter(f => places[f]).map(format => {
    const item = `${lang}.${format}`, d = state.drafts[item], approval = state.approvals.find(x => x.what === 'film' && x.item === item), missing = lacks(state, lang, format), good = approval?.state === 'ok', early = approval ? tooEarly(state, approval) : '', ahead = d?.draft.ahead ?? [], now = underWay(state, item);
    const why = good ? '' : !d ? now || 'Not exported yet.' : d.old ? now || 'The film has changed since.' : missing.length ? `${ahead.length ? `Made ahead, without ${without(ahead)}` : 'Something is not approved any more'}: only to look at.` : early || 'It waits for your yes.';
    const act = good || (now && (!d || d.old || missing.length)) ? null : missing.length ? (!d || d.old ? <Start job="export" quiet input={{ format, lang, ahead: true }}>{d ? 'Export it ahead again' : 'Export it ahead'}</Start> : <Button className="quiet" onClick={() => openPanel('checks', { format, lang })}>Look at its checks</Button>)
      : !d || early ? further(state, item) : <Button onClick={() => openPanel('approve')}>Approve it</Button>;
    return { item, lang, d, missing, good, why, act, name: `${FORMAT[format]}${languages.length > 1 ? `, ${languageName(lang)}` : ''}`, place: placeName(places[format]!), file: released(state.film, item) };
  }));
}

/** For the phone: only what can be watched. */
export function Drafts() {
  const films = useFilms().filter(f => f.d);
  return (
    <section className="panel" aria-label="Films">
      <Head title="Films" fact={films.length ? `${films.length} to watch` : undefined} />
      {films.length ? <ul className="table drafts">{films.map(({ item, name, d, why }) => <li key={item}><p><b>{name}</b>{about(d!)}<span>{why || 'Approved.'}</span></p><a className="button" href={d!.video} target="_blank" rel="noreferrer">Watch it</a></li>)}</ul> : <Empty><p>There is no film to watch yet. It is exported when you have approved the stills.</p></Empty>}
    </section>
  );
}

export function Export() {
  const state = useStore(s => s.state!), films = useFilms(), made = films.filter(f => f.d).length, fresh = films.filter(f => f.d && !f.d.old).length, done = films.filter(f => f.good).length, lack = [...new Map(state.script.languages.flatMap(lang => lacks(state, lang)).map(m => [m.name, m])).values()], open = films.filter(f => !f.d || f.d.old), several = films.length > 1, one = new Set(films.map(f => f.lang)).size < 2;
  return (
    <section className="panel" aria-label="Export">
      <Head title="Export" fact={done === films.length ? `${several ? 'all films are' : 'the film is'} approved` : fresh < made ? `${fresh} of ${many(films.length, 'film')} up to date` : made ? `${made} of ${many(films.length, 'film')} exported` : 'nothing exported yet'}>{!lack.length && open.length > 1 && one && <Start job="export" input={{ lang: open[0]!.lang }}>Export {open.length === 2 ? 'both' : 'all'}</Start>}</Head>
      {lack.length > 0 && <p className="lacks">Before a film can be released, this is still missing: {lack.map((m, i) => <Fragment key={m.name}>{i > 0 && (i === lack.length - 1 ? ' and ' : ', ')}<button type="button" className="go" onClick={() => openPanel(m.tab)}>{m.name}</button></Fragment>)}.</p>}
      <ul className="table drafts">
        {films.map(({ item, name, place, d, good, why, act, file }) => (
          <li key={item}>
            <p><b>{name}, {place}</b>{d && about(d)}<span>{good ? <>Approved: this film lies in <code>{file}</code></> : why}</span></p>
            {(d || act) && <div>{d && <a className="button" href={d.video} target="_blank" rel="noreferrer">Watch it</a>}{act}</div>}
          </li>
        ))}
      </ul>
      {done < films.length && <p className="hint">{lack.length ? 'A film that is exported ahead is only to look at: nothing can be released from it before the rest is approved.' : `An export takes about a minute, then ten checks look at the film. When you approve it, exactly this file goes into the folder renders.`}</p>}
    </section>
  );
}
