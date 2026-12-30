// Runs only the browser part of the set-up, in a program of its own, for setup.test.ts. The browser package reads its folder only once, when it is loaded.
import type { StudioError } from '../project/paths.ts';
import { installBrowser } from '../setup/setup.ts';

const said: string[] = [];
const error = await installBrowser({ say: t => { said.push(t); } }).then(() => null, (e: StudioError) => ({ code: e.code, message: e.message, fix: e.fix }));
console.log(JSON.stringify({ said, error }));
