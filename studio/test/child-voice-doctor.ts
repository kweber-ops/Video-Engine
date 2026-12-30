// Looks over this computer in a program of its own, for setup.test.ts: child-voice-doctor.ts <root>. The browser package reads its folder only once, when it is loaded.
import { doctor } from '../setup/doctor.ts';

console.log(JSON.stringify(await doctor(process.argv[2]!)));
