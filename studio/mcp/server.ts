// The commands of the studio as tools for both assistants. Each chat starts its own server, so nothing here may count on being the only one.
// stdout belongs to the protocol. Everything else goes to stderr, and that has to be so before any other code is loaded: a single foreign line would end the connection.
const send = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr) as typeof process.stdout.write;          // console.log goes through here as well

const [{ readFileSync }, { extname, resolve }, { Writable }, { CLIENT_INFO_META_KEY, McpServer }, { serveStdio, StdioServerTransport }, { COMMANDS, runCommand }, { whoFromClient }] = await Promise.all([
  import('node:fs'), import('node:path'), import('node:stream'), import('@modelcontextprotocol/server'), import('@modelcontextprotocol/server/stdio'), import('../commands/index.ts'), import('../commands/who.ts'),
]);
type Picture = import('../commands/types.ts').Picture;
type Answer = import('../commands/types.ts').Result;

const root = resolve(import.meta.dirname, '../..');                                 // not the current folder: every assistant starts programs somewhere else
const { version } = JSON.parse(readFileSync(resolve(root, 'studio/package.json'), 'utf8')) as { version: string };
const LIMIT = { pictures: 14, bytes: 480_000, edge: 2000 }, BEAT = 4000;            // more pictures or larger ones are dropped or blurred on the way, and a client that hears nothing gives up

const INSTRUCTIONS = `The video studio makes short product films, tall (1080 x 1920) and wide (1920 x 1080), and the product page that belongs to each film. These tools are the commands of "npx studio": where a text says "npx studio voice mini --lang de", that is the tool voice with { "film": "mini", "lang": "de" }. What "npx studio help voice" says stands in the description of the tool voice. Only open, phone, setup and help are no tools: use them in a terminal, phone and setup only when the person has said yes.

1. Begin with show: it lists the films, and with a film everything about it. Do first what open notes of the person ask for, and answer each one with note.
2. An answer ends with "Next:". That is the order of the work: plan (new, op), voice, look, stills, movements (op), sound, export with its checks, review, then the page (site). If the person has asked you to go on without them, follow the line below it instead: it names what can be made ahead.
3. You cannot see or hear the film, so use look after every change, in both formats, and sound for the loudness. Say that something is done only after you have looked at it.
4. Only a person approves the plan, the stills, the film and the page, in the studio and with a PIN. There is no tool for it. Never ask for the PIN. When an approval is missing, tell the person what to look at.
5. script.json and edit.json are changed only with op. By hand you write brief.md, facts.md, scenes/*.js and assets/ in projects/<film>/, and for the page page.json and site/parts/.
6. Every spoken line and every text names a fact from facts.md, or "none" if it claims nothing. Invent no numbers, customers or quotes.
7. A red check is right: change the film, not the check. An error says after "Fix:" what helps.

The skills make-film and make-site in .claude/skills/ say what makes a film and a page good, AGENTS.md what always counts. Do not use a browser tool for the film, it only sees an empty canvas.`;

/** Width and height from the first bytes of a PNG or JPEG, or null if it is something else. */
function sizeOf(b: Buffer): [number, number] | null {
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) if (b[i] === 0xff && b[i + 1]! >= 0xc0 && b[i + 1]! <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1]!)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  return null;
}

/** The picture, or null if it is too large. Another chat may also be drawing the same file anew at this moment. */
function bytesOf(path: string): Buffer | null {
  try { const data = readFileSync(path), size = data.length <= LIMIT.bytes ? sizeOf(data) : null; return size && Math.max(...size) <= LIMIT.edge ? data : null; } catch { return null; }
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
/** The text, then each picture right behind its caption, because neither assistant shows which file a picture comes from. What does not fit is named with its path. */
function contentOf(r: Answer): Content[] {
  const list = r.pictures ?? [], out: Content[] = [], left: Picture[] = [];
  for (const [i, x] of list.entries()) {
    const data = out.length < 2 * LIMIT.pictures ? bytesOf(x.path) : null;
    if (!data) { left.push(x); continue; }
    out.push({ type: 'text', text: `Picture ${i + 1} of ${list.length}: ${x.caption}` }, { type: 'image', data: data.toString('base64'), mimeType: extname(x.path) === '.png' ? 'image/png' : 'image/jpeg' });
  }
  const more = left.length ? `\n\n${left.length} more ${left.length > 1 ? 'pictures do' : 'picture does'} not fit into this answer. Open ${left.length > 1 ? 'them' : 'it'} yourself, or ask for fewer at once:\n${left.map(x => x.path).join('\n')}` : '';
  return [{ type: 'text', text: r.text + more }, ...out];
}

const stop = new AbortController();
const running = new Set<Promise<unknown>>();

const connection = serveStdio(() => {
  const server = new McpServer({ name: 'studio', version }, { instructions: INSTRUCTIONS });
  for (const c of COMMANDS.filter(x => x.tool)) {
    // The kit would answer a wrong input with a list of codes. Our own check says it in words, as on the command line, so the input goes through as it is.
    const own = c.input['~standard'], inputSchema = { '~standard': { ...own, validate: (value: unknown) => ({ value }) } } as unknown as typeof c.input;
    const outside = c.name === 'part';                                              // it reads a page of 21st.dev, everything else stays on this computer
    server.registerTool(c.name, { title: c.short, description: c.about, inputSchema, annotations: { readOnlyHint: !c.writes, destructiveHint: false, openWorldHint: outside } }, async (input, ctx) => {
      const { signal, envelope, _meta } = ctx.mcpReq, client = (envelope as Record<string, { name?: string } | undefined> | undefined)?.[CLIENT_INFO_META_KEY]?.name ?? server.server.getClientVersion()?.name;       // newer programs name themselves with every call, older ones once at the beginning
      const progressToken = _meta?.progressToken; let n = 0, line = `${c.short} …`;
      const tell = (): void => { if (progressToken !== undefined) ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken, progress: ++n, message: line } }).catch(() => { /* nobody listens any more */ }); };
      const beat = setInterval(tell, BEAT), work = runCommand(c.name, input, { root, who: whoFromClient(client), say: text => { line = text; tell(); beat.refresh(); }, signal: AbortSignal.any([signal, stop.signal]) });
      running.add(work);
      try {
        const r = await work, content = contentOf(r);
        return { content, isError: !r.ok && content.length === 1 };                 // one assistant throws the pictures of an error away, so a red check with pictures is a normal answer that begins with FAILED
      } finally { clearInterval(beat); running.delete(work); }
    });
  }
  return server;
}, {
  transport: new StdioServerTransport(process.stdin, new Writable({ write(chunk: Buffer, _encoding, done) { send(chunk, () => { done(); }); } })),
  onerror: e => { console.error(`[studio] ${e.message}`); },
});

/** The assistant is gone or wants us to stop. The work cleans up behind itself: browser, ffmpeg and half files. It has a moment for that, then everything ends. */
let ending = false;
async function end(patience: number): Promise<void> {
  if (ending) return;
  ending = true; stop.abort(); setTimeout(() => { process.exit(0); }, patience).unref();
  await Promise.allSettled([...running]); await connection.close();
  process.exit(0);
}
process.stdin.once('end', () => { void end(5000); }).once('close', () => { void end(5000); });
process.stdout.on('error', () => { void end(5000); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => { void end(350); });          // half a second later it would be killed, and then nobody closes the browser
export {};
