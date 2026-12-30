// A wish for the assistant. It stands on top when the assistant looks at the film the next time.
import { useState } from 'react';
import { clock } from '../clock.ts';
import { keep, kept } from '../memory.ts';
import { noteOf } from '../ops.ts';
import { Button } from '../parts.tsx';
import { get, post, refused, say, useStore } from '../store.ts';

export function Note() {
  const film = useStore(s => s.state!.film), key = `note ${film}`, [text, setText] = useState(() => kept<string>('session', key) ?? ''), [about, setAbout] = useState(''), [busy, setBusy] = useState(false);
  const write = (v: string) => { setText(v); keep('session', key, v || null); };   // half a note is still there when the page is loaded again
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); const a = await post('/api/note', { film, text, ...(about ? { about } : {}) }); setBusy(false);
    if ('error' in a) refused(a.error); else { write(''); say({ text: 'The note is sent. The assistant reads it first.' }); }
  };
  return (
    <form className="note" onSubmit={e => { e.preventDefault(); void send(); }}>
      <textarea rows={1} aria-label="Note for the assistant" placeholder="Note for the assistant" value={text} onFocus={() => setAbout(`${get().scene} at ${clock.t.toFixed(2)}`)} onChange={e => write(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
      {text.trim() && <div><small>{about && `About ${noteOf(`${about}: `, get().script.scenes).about}`}</small><Button type="submit" disabled={busy}>Send the note</Button></div>}
    </form>
  );
}
