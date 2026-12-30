// Starts one of the longer jobs: the same commands that the assistants use.
import type { ReactNode } from 'react';
import type { JobName } from '../../server/contract.ts';
import { Button } from '../parts.tsx';
import { startJob, useStore } from '../store.ts';

/** Only one job runs at a time. A phone starts none, there the button is not shown. */
export function Start({ job, input, main, quiet, children }: { job: JobName; input?: Record<string, unknown>; main?: boolean; quiet?: boolean; children: ReactNode }) {
  const busy = useStore(s => s.state!.jobs.some(j => j.state === 'running'));
  return <Button className={`start ${quiet ? 'quiet' : ''}`} main={main} disabled={busy} title={busy ? 'Something else is running. Wait until it is done, or stop it.' : undefined} onClick={() => void startJob(job, input)}>{children}</Button>;
}
