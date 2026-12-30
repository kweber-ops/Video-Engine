// Tries a wrong PIN in a process of its own, for approve.test.ts. Input: one JSON text. Output: the codes of the refusals as JSON.
import { approve } from '../project/approve.ts';
import type { StudioError } from '../project/paths.ts';
import { readProject } from '../project/read.ts';

const { root, home, pin, times } = JSON.parse(process.argv[2]!) as { root: string; home: string; pin: string; times: number };
const codes: string[] = [];
for (let i = 0; i < times; i++) codes.push(await approve(readProject(root, 'mini'), [{ what: 'plan', item: 'plan' }], pin, home).then(() => 'ok', (e: StudioError) => e.code));
console.log(JSON.stringify(codes));
