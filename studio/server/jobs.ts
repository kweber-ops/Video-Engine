// Work that takes longer: the page starts the same commands that the assistants use, sees every line of them and can stop them.
import type { Ctx, Result } from '../commands/types.ts';
import { StudioError } from '../project/paths.ts';
import type { Job, JobName, Refusal } from './contract.ts';

export type Run = (name: string, input: unknown, ctx: Ctx) => Promise<Result>;
export interface Jobs { list(film: string): Job[]; start(film: string, name: string, input?: Record<string, unknown>): Job; stop(id: number): Promise<Job>; close(): Promise<void> }

const NAMES: Record<JobName, string> = { voice: 'The recording of the voice', stills: 'Taking the stills', shoot: 'Taking pictures of the program', check: 'The check', export: 'The export', site: 'The work on the product page' };
/** Each of these changes what the others read: a new recording in the middle of an export gives a film that nobody has asked for. */
const ALONE = new Set<JobName>(['voice', 'stills', 'shoot', 'check', 'export']);
const SHOWN = 60_000, PATIENCE = 10_000;

interface Entry { job: Job; stop: AbortController; ended: Promise<void>; over?: number }

/** `tell` hears about every change of a job. `run` is only another one in tests. */
export function createJobs(root: string, o: { run?: Run; tell(job: Job): void }): Jobs {
  const all: Entry[] = [], running = (e: Entry): boolean => e.over === undefined;
  const run: Run = o.run ?? (async (...x) => (await import('../commands/index.ts')).runCommand(...x));

  async function work({ job, stop: { signal } }: Entry): Promise<void> {
    const say = (line: string): void => { if (job.state === 'running' && !signal.aborted && line.trim()) { job.line = line.trim(); o.tell({ ...job }); } };
    let r: Result;
    try { r = await run(job.do, { ...job.input, film: job.film }, { root, who: 'you', say, signal }); } catch (e) { r = { ok: false, text: (e as Error).message }; }       // 'you': a click in the page is always the person, no matter who has started the server
    if (r.ok) { job.state = 'done'; job.line = firstLine(r.text); return; }
    if (signal.aborted) { job.state = 'stopped'; job.line = 'Stopped.'; return; }
    job.state = 'failed'; job.error = refusalOf(r); job.line = firstLine(job.error.text);
  }

  return {
    list: film => all.filter(e => e.job.film === film && (running(e) || Date.now() - e.over! < SHOWN)).map(e => ({ ...e.job })),
    start(film, name, input = {}) {
      if (!Object.hasOwn(NAMES, name)) throw new StudioError('malformed', `The studio page cannot start "${name}". Possible are ${Object.keys(NAMES).join(', ')}.`);
      const what = name as JobName, other = all.find(e => running(e) && e.job.film === film && (e.job.do === what || (ALONE.has(what) && ALONE.has(e.job.do))))?.job;
      if (other) throw new StudioError('busy', `${NAMES[other.do]} is still running${other.line ? `: ${other.line.replace(/\.$/, '')}` : ''}.${other.do === what ? '' : ' The two cannot run at the same time, because one changes what the other one reads.'}`, 'Wait until it is finished, or stop it.');
      const { film: _, ...rest } = input, job: Job = { id: all.length + 1, film, do: what, input: rest, at: new Date().toISOString(), state: 'running', line: '' };
      const entry: Entry = { job, stop: new AbortController(), ended: Promise.resolve() };
      all.push(entry); entry.ended = work(entry).finally(() => { entry.over = Date.now(); o.tell({ ...job }); });
      return { ...job };
    },
    async stop(id) {
      const e = all.find(x => x.job.id === id); if (!e) throw new StudioError('no-job', 'This job is not there any more. The studio was started again in the meantime.');
      if (running(e)) { e.job.line = 'Stopping'; e.stop.abort(); await within(e.ended); }
      return { ...e.job };
    },
    async close() { const left = all.filter(running); for (const e of left) e.stop.abort(); await within(Promise.all(left.map(e => e.ended))); },
  };
}

/** Commands put it into `data`, see refusal() there. */
function refusalOf(r: Result): Refusal {
  const { code, text, fix } = (r.data ?? {}) as Partial<Record<keyof Refusal, unknown>>, [said = '', help] = r.text.split('\nFix: '), is = (v: unknown): v is string => typeof v === 'string' && v !== '', way = is(fix) ? fix : help?.split('\n')[0];
  return { code: is(code) ? code : 'failed', text: is(text) ? text : said.trim(), ...(way ? { fix: way } : {}) };
}
const firstLine = (text: string): string => text.split('\n').find(l => l.trim())?.trim() ?? '';

/** A command cleans up before it ends. If it does not come to an end, nobody waits for it forever. */
async function within(ended: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([ended, new Promise(r => { timer = setTimeout(r, PATIENCE); })]); clearTimeout(timer);
}
