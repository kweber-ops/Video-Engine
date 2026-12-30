// Records lines in a program of its own, for voice.test.ts: child-voice.ts <root> <language> [line…]
import { readProject } from '../project/read.ts';
import { recordVoice } from '../voice/record.ts';

const [root, lang, ...line] = process.argv.slice(2);
const { lines } = await recordVoice(readProject(root!, 'mini'), lang!, line.length ? { line } : {});
console.log(lines.map(l => `${l.id} ${l.state}`).join(', '));
