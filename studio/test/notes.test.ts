import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { readEvents } from '../project/events.ts';
import { addNote, answerNote, openNotes } from '../project/notes.ts';
import { makeRoot, type TestRoot } from './helpers.ts';

describe('notes', () => {
  let r: TestRoot;
  before(async () => { r = await makeRoot(); });
  after(() => r.done());

  it('a note stays open until somebody answers it', async () => {
    const a = await addNote(r.root, 'mini', '  Die Überschrift ist zu klein. ', 's01.tall'), b = await addNote(r.root, 'mini', 'Ruhigere Musik');
    assert.deepEqual(openNotes(r.root, 'mini').map(e => [e.n, e.text, e.who]), [[a.n, 's01.tall: Die Überschrift ist zu klein.', 'you'], [b.n, 'Ruhigere Musik', 'you']]);
    await answerNote(r.root, 'mini', a.n, 'It has 84 px now.', 'copilot');
    assert.deepEqual(openNotes(r.root, 'mini').map(e => e.n), [b.n]);
    const last = readEvents(r.root, 'mini', 1)[0]!;
    assert.deepEqual([last.do, last.to, last.who, last.text], ['answer', { n: a.n, at: a.at }, 'copilot', 'It has 84 px now.']);
  });

  it('two notes that got the same number on two computers stay two notes', async () => {
    const two = await makeRoot(), line = (at: string, text: string) => `${JSON.stringify({ n: 7, at, who: 'you', role: 'review', do: 'note', text })}\n`;
    appendFileSync(join(two.dir, 'events.jsonl'), line('2026-12-01T10:00:00.000Z', 'from the first') + line('2026-12-01T11:00:00.000Z', 'from the second'));
    await answerNote(two.root, 'mini', 7, 'done', 'claude-code');
    assert.deepEqual(openNotes(two.root, 'mini').map(e => e.text), ['from the second']);
    await answerNote(two.root, 'mini', 7, 'done as well', 'claude-code');
    assert.deepEqual(openNotes(two.root, 'mini'), []);
    await two.done();
  });

  it('says what is wrong', async () => {
    await assert.rejects(addNote(r.root, 'mini', '  '), { code: 'empty-note' });
    await assert.rejects(addNote(r.root, 'mini', 'x'.repeat(2001)), { code: 'long-note' });
    const [open] = openNotes(r.root, 'mini');
    await assert.rejects(answerNote(r.root, 'mini', 999, 'done', 'claude-code'), (e: Error) => e.message.includes(`Open are ${open!.n}.`));
    await assert.rejects(answerNote(r.root, 'mini', open!.n, '', 'claude-code'), { code: 'empty-note' });
    await answerNote(r.root, 'mini', open!.n, 'done', 'claude-code');
    await assert.rejects(answerNote(r.root, 'mini', open!.n, 'again', 'claude-code'), (e: Error) => e.message.includes('None is open.'));
  });
});
