// The twelve roles and what each one has really changed. One stroke is one change, the newest on the left, lit for two minutes.
import type { StudioEvent } from '../../project/events.ts';
import { Head, Mark, useNow } from '../parts.tsx';
import { ago, recent, ROLE_NAMES, ROLES } from '../roles.ts';
import { useStore, WHO } from '../store.ts';

/** Who has changed something in the last two minutes, the newest first. */
export const atWork = (events: StudioEvent[], now: number): StudioEvent['who'][] => [...new Set(events.filter(e => recent(e, now)).reverse().map(e => e.who))];
/** "Claude Code and Copilot are working". A file that was changed outside of the studio has nobody's name, so it only counts if there is no name at all. */
export function saysWho(events: StudioEvent[], now: number): string {
  const all = atWork(events, now), who = all.filter(w => w !== 'unknown'), names = who.map((w, i) => (i ? WHO[w].replace(/^(You|The)/, x => x.toLowerCase()) : WHO[w])), last = events.at(-1);
  if (who.length) return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}` : names[0]!} ${who.length > 1 || who[0] === 'you' ? 'are' : 'is'} working`;
  return all.length ? 'Changed outside of the studio' : last ? `Last change ${ago(last.at, now)}` : 'Nothing has been changed yet';
}
const by = (who: StudioEvent['who']): string => (who === 'unknown' ? ', outside of the studio' : ` by ${WHO[who].replace(/^(You|The)/, x => x.toLowerCase())}`);

const MOST = 8;
export function Agents() {
  const events = useStore(s => s.state!.events), now = useNow(), busy = new Set(events.filter(e => recent(e, now)).map(e => e.role)).size;
  return (
    <section className="panel agents" aria-label="Agents">
      <Head title="Agents" fact={busy ? `${busy} changed` : saysWho(events, now)} />
      <ul>
        {ROLE_NAMES.map(role => {
          const mine = events.filter(e => e.role === role).reverse(), last = mine[0];
          return (
            <li key={role} title={`${role}: ${ROLES[role].does}. ${last ? `${mine.length} ${mine.length > 1 ? 'changes' : 'change'}, the last one ${ago(last.at, now)}${by(last.who)}` : 'Nothing changed yet'}`}>
              <Mark role={role} lit={mine.length > 0} /><span>{role}</span><em>{ROLES[role].does}</em><b>{mine.slice(0, MOST).map(e => <i key={`${e.n} ${e.at}`} data-lit={recent(e, now) || undefined} style={{ background: ROLES[role].color }} />)}</b><small>{mine.length || ''}</small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
