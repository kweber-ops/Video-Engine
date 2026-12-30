// What the person wants from the assistant, written in the studio: a wish, or why something is not approved yet. It stays open until somebody answers it.
import { addEvent, readEvents, type StudioEvent, type Who } from './events.ts';
import { StudioError } from './paths.ts';

const LONGEST = 2000;

/** `about` says what it belongs to: 's01', 's01.tall', 's02 at 3.2'. */
export async function addNote(root: string, film: string, text: string, about = '', who: Who = 'you'): Promise<StudioEvent> {
  const clean = text.trim();
  if (!clean) throw new StudioError('empty-note', 'The note is empty.', 'Write what you want to have changed.');
  if (clean.length > LONGEST) throw new StudioError('long-note', `The note has ${clean.length} characters, at most ${LONGEST} fit.`, 'Write two notes.');
  return addEvent(root, film, { who, role: 'review', do: 'note', text: about ? `${about}: ${clean}` : clean });
}

/** Two computers may give two notes the same number, so the time belongs to its name. */
const nameOf = (e: Partial<StudioEvent> | null = {}): string => `${e?.n} ${e?.at}`;

/** The oldest first. */
export function openNotes(root: string, film: string): StudioEvent[] {
  const all = readEvents(root, film), answered = new Set(all.filter(e => e.do === 'answer').map(e => nameOf(e.to as Partial<StudioEvent>)));
  return all.filter(e => e.do === 'note' && !answered.has(nameOf(e)));
}

/** Closes note `n` and says what was done about it. */
export async function answerNote(root: string, film: string, n: number, text: string, who: Who): Promise<StudioEvent> {
  const open = openNotes(root, film), note = open.find(e => e.n === n), clean = text.trim();
  if (!note) throw new StudioError('no-note', `There is no open note ${n}.${open.length ? ` Open are ${open.map(e => e.n).join(', ')}.` : ' None is open.'}`);
  if (!clean) throw new StudioError('empty-note', `Say in one sentence what was done about note ${n}.`);
  return addEvent(root, film, { who, role: 'review', do: 'answer', text: clean, to: { n, at: note.at } });
}
