// Which fact some words claim. Every claim needs one, "none" is for words that claim nothing.
import { Icon } from '../parts.tsx';
import { change, useStore } from '../store.ts';

/** `at`: 'texts/where' or 'lines/l4'. The short name stands there, the list shows what each fact says. */
export function Claims({ at, fact, words }: { at: string; fact: string; words: string }) {
  const facts = useStore(s => s.state!.facts), cut = (s: string) => (s.length > 70 ? `${s.slice(0, 68).trimEnd()}…` : s);
  return (
    <span className="claims" title={facts.find(f => f.id === fact)?.text ?? 'These words claim nothing, so they need no source'}>
      <span aria-hidden="true">{fact === 'none' ? 'no claim' : fact}<Icon name="down" /></span>
      <select aria-label={`The fact that “${words}” claims`} value={fact} onChange={e => change([{ do: 'set', at: `${at}/fact`, to: e.target.value }])}>
        <option value="none">These words claim nothing</option>{facts.map(f => <option key={f.id} value={f.id}>{f.id}: {cut(f.text)}</option>)}
        {fact !== 'none' && !facts.some(f => f.id === fact) && <option value={fact}>{fact}: is not in facts.md</option>}
      </select>
    </span>
  );
}
