// The commands as tools: started like an assistant starts them, in a folder with a space and an umlaut, and from somewhere else.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client, type CallToolResult } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fieldsOf } from '../commands/fields.ts';
import { COMMANDS } from '../commands/index.ts';
import type { Edit } from '../engine/types.ts';
import { readEvents } from '../project/events.ts';
import { LIMIT } from '../render/sheet.ts';
import { change, makeRoot, readFile, type TestRoot } from './helpers.ts';

const STUDIO = resolve(import.meta.dirname, '..'), REPO = resolve(STUDIO, '..');
const TOOLS = COMMANDS.filter(c => c.tool);
let t: TestRoot, server = '';
before(async () => {
  // A copy of the tool inside of the test repository, because the server works on the repository it lies in.
  t = await makeRoot(); server = join(t.root, 'studio', 'cli', 'studio.mjs');
  cpSync(STUDIO, join(t.root, 'studio'), { recursive: true, filter: f => !/[\\/](node_modules|test)$/.test(f) });
  symlinkSync(join(REPO, 'node_modules'), join(t.root, 'node_modules'), 'junction');
});
after(() => t.done());

const env = Object.fromEntries(Object.entries(process.env).filter((x): x is [string, string] => x[1] !== undefined));
/** One assistant with a tools server of its own. */
async function open(name: string, mode: 'legacy' | 'auto' = 'auto'): Promise<{ client: Client; pid: number }> {
  const transport = new StdioClientTransport({ command: process.execPath, args: [server, 'mcp'], stderr: 'inherit', cwd: tmpdir(), env });
  const client = new Client({ name, version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(transport);
  return { client, pid: transport.pid! };
}
const call = async (client: Client, name: string, input: Record<string, unknown>, o: object = {}): Promise<CallToolResult> => await client.callTool({ name, arguments: input }, { timeout: 170_000, ...o }) as CallToolResult;
const textOf = (r: CallToolResult): string => r.content.flatMap(c => (c.type === 'text' ? [c.text] : [])).join('\n');
const editOf = (): Edit => JSON.parse(readFile(join(t.dir, 'edit.json'))) as Edit;
/** Every program that was started by this one, also by its children. One that has ended and waits for its parent to notice does not count. */
function family(pid: number): { pid: number; args: string }[] {
  const all = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,stat=,args='], { encoding: 'utf8' }).split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter(m => m !== null && !m[3]!.startsWith('Z')).map(m => ({ pid: +m![1]!, up: +m![2]!, args: m![4]! }));
  const find = (id: number): { pid: number; args: string }[] => all.filter(p => p.up === id && !p.args.startsWith('ps ')).flatMap(p => [p, ...find(p.pid)]);
  return find(pid);
}
const below = (pid: number): string[] => family(pid).map(x => x.args);
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return !/^Z/.test(execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).trim()); } catch { return false; } };

describe('mcp: the tools', { timeout: 600_000 }, () => {
  it('one list for both', async () => {
    const lists: unknown[] = [];
    for (const [name, mode] of [['claude-code', 'auto'], ['vscode-agent-host', 'auto'], ['claude-code', 'legacy'], ['vscode', 'legacy']] as const) {
      const { client } = await open(name, mode);
      try {
        const { tools } = await client.listTools(); lists.push(tools);
        assert.deepEqual(tools.map(x => x.name), TOOLS.map(c => c.name));
        for (const x of tools) {
          const c = TOOLS.find(y => y.name === x.name)!, fields = x.inputSchema.properties as Record<string, { description?: string }>;
          assert.equal(x.title, c.short); assert.match(c.short!, /^.{5,24}$/, `${x.name}: it stands in a narrow column`); assert.equal(x.description, c.about); assert.equal(x.annotations?.readOnlyHint, !c.writes); assert.equal(x.annotations?.openWorldHint, x.name === 'part', `${x.name}: only the parts come from outside`);
          assert.deepEqual(Object.keys(fields), fieldsOf(c).map(f => f.name)); assert.deepEqual([...(x.inputSchema.required ?? [])], fieldsOf(c).filter(f => f.needed).map(f => f.name));
          for (const [k, f] of Object.entries(fields)) assert.ok(f.description, `${x.name}/${k} has no description`);
          assert.doesNotMatch(JSON.stringify(x.inputSchema), /prefixItems/, `${x.name}: one assistant garbles tuples`);
        }
        const about = client.getInstructions(); assert.ok(about && about.length < 2000, `${about?.length} characters`); assert.match(about, /show/); assert.match(about, /person approves/);
        // The answers name them as well, and then somebody looks for a tool that is not there.
        assert.match(about, new RegExp(`${COMMANDS.filter(c => !c.tool && c.name !== 'mcp').map(c => c.name).join(', ').replace(/, (\w+)$/, ' and $1')} are no tools`));
      } finally { await client.close(); }
    }
    for (const l of lists.slice(1)) assert.deepEqual(l, lists[0]);
  });

  it('a change has a name', async () => {
    for (const mode of ['auto', 'legacy'] as const) for (const [name, who] of [['claude-code', 'claude-code'], ['vscode-agent-host', 'copilot'], ['copilot-cli', 'copilot'], ['somebody', 'assistant']] as const) {
      const { client } = await open(name, mode), n = readEvents(t.root, 'mini').length;
      try {
        const r = await call(client, 'op', { film: 'mini', why: 'Test', ops: [{ do: 'set', at: 'moves/s01.screen/tall/x', to: 200 + n }] });
        assert.ok(!r.isError, textOf(r)); assert.equal(editOf().moves.find(m => m.id === 's01.screen')!.tall.x, 200 + n);
        const e = readEvents(t.root, 'mini'); assert.equal(e.length, n + 1); assert.equal(e.at(-1)!.who, who, `${name}, ${mode}`);
        assert.equal((await call(client, 'op', { film: 'mini', who: 'you', ops: [{ do: 'set', at: 'volume/music', to: 0.1 }] })).isError, true, 'nobody can claim to be somebody else');
      } finally { await client.close(); }
    }
  });

  it('pictures reach the assistant', async () => {
    const { client } = await open('claude-code');
    try {
      const r = await call(client, 'look', { film: 'mini', at: Array.from({ length: 16 }, (_, i) => 0.2 + i / 3) }), parts = r.content;
      assert.ok(!r.isError, textOf(r)); assert.equal(r.structuredContent, undefined, 'one assistant would hide the text');
      assert.equal(parts[0]!.type, 'text');
      const pictures = parts.flatMap((c, i) => (c.type === 'image' ? [{ c, before: parts[i - 1]! }] : []));
      assert.equal(pictures.length, 14); assert.equal(textOf(r).match(/[^\s]*[\\/]out[\\/]look[\\/]/g)!.length >= 16, true, 'all 16 are named');
      for (const { c, before } of pictures) {
        const data = Buffer.from(c.data, 'base64');
        assert.ok(data.length <= LIMIT.bytes, `${data.length} bytes`); assert.match(c.mimeType, /^image\/(png|jpeg)$/); assert.equal(c.mimeType === 'image/png', data[0] === 137);
        if (data[0] === 137) assert.ok(data.readUInt32BE(16) <= LIMIT.edge && data.readUInt32BE(20) <= LIMIT.edge);
        assert.ok(before.type === 'text' && /s0[12] "/.test(before.text), 'the caption stands right before its picture');
      }
    } finally { await client.close(); }
  });

  it('errors reach the assistant, and the server goes on', async () => {
    const { client } = await open('vscode-agent-host');
    try {
      const r = await call(client, 'show', { film: 'mni' }), typed = await new Promise<string>(ok => { let out = ''; spawn(process.execPath, [server, 'show', 'mni'], { cwd: t.root, env: { ...env, COPILOT_CLI: '1' } }).stdout.on('data', d => { out += d; }).on('end', () => ok(out)); });
      assert.equal(r.isError, true); assert.equal(textOf(r).trim(), typed.trim()); assert.match(textOf(r), /Did you mean "mini"\?/);
      for (const [name, input, wanted] of [['look', { film: 'mini', formt: 'wide' }, /Did you mean "format"\?/], ['look', {}, /Which film\?/], ['op', { film: 'mini', ops: [{ do: 'chnage', at: 'x' }] }, /set, add or remove/]] as const) {
        const bad = await call(client, name, input); assert.equal(bad.isError, true); assert.match(textOf(bad), wanted); assert.match(textOf(bad), /\nFix: /);
      }
      assert.ok(!(await call(client, 'show', { film: 'mini' })).isError);
    } finally { await client.close(); }
  });

  // The client of the package skips lines it cannot read without a word, other clients may not. So this looks at the raw lines.
  it('stdout belongs to the protocol', async () => {
    const code = join(t.root, 'studio', 'render', 'look.ts'), quiet = readFile(code), meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'claude-code', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
    writeFileSync(code, `${quiet}\nconsole.log('hallo aus dem Server'); console.info('und so'); process.stdout.write('und ohne Zeilenende');\n`);          // a forgotten line, or a package that talks. Scenes cannot print, "console" is refused there
    try {
      for (const lines of [
        [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }, { id: 3, method: 'tools/call', params: { name: 'look', arguments: { film: 'mini', at: [1] } } }],
        [{ id: 1, method: 'server/discover', params: { _meta: meta } }, { id: 2, method: 'tools/list', params: { _meta: meta } }, { id: 3, method: 'tools/call', params: { name: 'look', arguments: { film: 'mini', at: [1] }, _meta: meta } }],
      ]) {
        const p = spawn(process.execPath, [server, 'mcp'], { cwd: tmpdir(), env, stdio: ['pipe', 'pipe', 'ignore'] }), ids: unknown[] = [];
        try {
          for (const l of lines) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...l }) + '\n');
          for await (const line of createInterface({ input: p.stdout })) {
            assert.match(line, /^\{"/, 'a foreign line');
            const m = JSON.parse(line) as { jsonrpc: string; id?: unknown; result?: { isError?: boolean; content?: { text?: string }[] } };
            assert.equal(m.jsonrpc, '2.0'); if (m.id !== undefined) ids.push(m.id);
            if (m.id === 3) { assert.ok(!m.result?.isError, m.result?.content?.[0]?.text); p.stdin.end(); }              // the assistant is gone, so the server has to end by itself
          }
          assert.deepEqual(ids.sort(), [1, 2, 3]);
          assert.equal(p.exitCode ?? ((await once(p, 'exit')) as [number | null])[0], 0);
        } finally { p.kill('SIGKILL'); }
      }
    } finally { writeFileSync(code, quiet); }
  });

  // After a git pull a package can be missing. Then nothing can be loaded, and the only thing that helps is one command.
  it('without its packages it says what helps', async () => {
    const bare = await makeRoot('empty');
    try {
      cpSync(join(t.root, 'studio'), join(bare.root, 'studio'), { recursive: true });
      mkdirSync(join(bare.root, 'node_modules', 'zod'), { recursive: true });           // empty, because Node would go on looking in every folder above
      for (const args of [['show'], [], ['mcp']]) {
        const p = spawn(process.execPath, [join(bare.root, 'studio', 'cli', 'studio.mjs'), ...args], { cwd: bare.root, env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = '';
        p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
        assert.equal(((await once(p, 'close')) as [number])[0], 1); assert.equal(out, ''); assert.match(err, /^A part of the studio is missing: .*package.*\nFix: npm ci\n$/, args.join());
      }
    } finally { await bare.done(); }
  });

  it('several at the same time', async () => {
    const [a, b] = await Promise.all([open('claude-code'), open('vscode-agent-host')]), n = readEvents(t.root, 'mini').length, ROUNDS = 6;
    try {
      const line = (i: number) => new Promise<number>(ok => { spawn(process.execPath, [server, 'op', 'mini', 'set', 'moves/s02.ask/wide/x', String(900 + i)], { cwd: t.root, env, stdio: 'ignore' }).on('close', code => ok(code ?? -1)); });
      const all = await Promise.all([
        (async () => { for (let i = 1; i <= ROUNDS; i++) assert.ok(!(await call(a.client, 'op', { film: 'mini', ops: [{ do: 'set', at: 'moves/s01.place/tall/y', to: 300 + i }] })).isError); })(),
        (async () => { for (let i = 1; i <= ROUNDS; i++) assert.ok(!(await call(b.client, 'op', { film: 'mini', ops: [{ do: 'set', at: 'moves/s02.field/tall/y', to: 800 + i }] })).isError); })(),
        (async () => { for (let i = 1; i <= 2; i++) assert.equal(await line(i), 0); })(),
      ]);
      assert.equal(all.length, 3);
      const moves = editOf().moves, at = (id: string) => moves.find(m => m.id === id)!;
      assert.deepEqual([at('s01.place').tall.y, at('s02.field').tall.y, at('s02.ask').wide.x], [300 + ROUNDS, 800 + ROUNDS, 902]);
      assert.equal(readEvents(t.root, 'mini').length, n + 2 * ROUNDS + 2); assert.ok(!existsSync(join(t.dir, '.lock')));
    } finally { await Promise.all([a.client.close(), b.client.close()]); }
  });

  it('a tools server that waits has no open port', async test => {
    const { client, pid } = await open('claude-code'), own = createServer().listen(0, '127.0.0.1'); await once(own, 'listening');
    try {
      assert.ok(!(await call(client, 'show', { film: 'mini' })).isError);
      const list = ['ss -Hltnp', 'lsof -nP -iTCP -sTCP:LISTEN'].map(x => { const [name, ...args] = x.split(' '); try { return execFileSync(name!, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } }).join('\n'), named = (id: number) => new RegExp(`\\b${id}\\b`).test(list);
      if (!named(process.pid)) return test.skip('neither ss nor lsof says here which program has an open port: the one of this test is not in their list either');
      assert.ok(!named(pid), `the server ${pid} has one:\n${list}`);
    } finally { own.close(); await client.close(); }
  });

  it('starts anywhere', async () => {
    const { client } = await open('claude-code');                                   // open() starts it in the folder for temporary files
    try { const r = await call(client, 'show', {}); assert.match(textOf(r), /mini.*"Mini"/); assert.match(t.root, /Eva Müller/); } finally { await client.close(); }
  });

  it('long work stays alive, and stops completely', async () => {
    const { client, pid } = await open('claude-code');
    try {
      const made = await call(client, 'new', { film: 'kurz', from: 'empty' }); assert.ok(!made.isError, textOf(made));      // for the photo
      // What is red without an MP4 is not exported. So the film goes back to what it was before the tests above have moved it, and its photo says that it claims nothing.
      cpSync(join(import.meta.dirname, 'fixtures', 'mini'), t.dir, { recursive: true }); change<{ assets: { fact?: string }[] }>(join(t.dir, 'assets', 'assets.json'), a => { a.assets[0]!.fact = 'none'; });
      const long = async (name: string, input: object): Promise<string> => {
        const times = [performance.now()], messages: string[] = [], onprogress = (p: { message?: string }) => { times.push(performance.now()); messages.push(p.message ?? ''); };
        const r = await call(client, name, { film: 'kurz', ...input }, { onprogress, resetTimeoutOnProgress: true, timeout: 60_000 }), longest = Math.max(...[...times.slice(1), performance.now()].map((x, i) => x - times[i]!));
        assert.ok(messages.length > 1 && messages.every(Boolean), name); assert.ok(longest < 8000, `${name}: ${(longest / 1000).toFixed(1)} s without a sign of life`); return textOf(r);
      };
      // An export talks all the time. This page keeps the photo waiting for ten seconds, and nobody says a word.
      writeFileSync(join(t.root, 'projects', 'kurz', 'assets', 'leise.html'), '<!doctype html><h1>Produkt</h1>'); writeFileSync(join(t.root, 'projects', 'kurz', 'assets', 'shots.json'), JSON.stringify({ version: 1, shots: [{ id: 'leise', url: 'projects/kurz/assets/leise.html', size: [400, 300], scale: 1, steps: [{ wait: 10 }] }] }));
      const [film, photo] = await Promise.all([long('export', { film: 'mini', format: 'tall', ahead: true }), long('shoot', {})]); assert.match(film, /mini-tall-de-draft\.mp4/); assert.match(photo, /leise: leise\.png/);
      assert.deepEqual(below(pid), []);

      const stop = new AbortController(); let working = false;
      const stopped = call(client, 'export', { film: 'mini', format: 'wide', ahead: true }, { signal: stop.signal, onprogress: () => { working ||= below(pid).some(x => /ffmpeg/.test(x)); if (working) stop.abort(); } });
      await assert.rejects(stopped);
      for (const end = Date.now() + 40_000; below(pid).length && Date.now() < end;) await sleep(250);
      assert.deepEqual(below(pid), [], 'no browser and no ffmpeg is left');
      assert.ok(!(await call(client, 'show', { film: 'mini' })).isError);
      assert.ok(!existsSync(join(t.dir, 'out', 'mini-wide-de-draft.mp4')));
    } finally { await client.close(); }
  });

  // An assistant that ends sends SIGINT, 100 ms later SIGTERM, and half a second after the first one it kills. Nobody else would close the browser then.
  it('a server that is stopped takes its programs with it', { skip: process.platform === 'win32' && 'there the programs end together' }, async () => {
    const p = spawn(process.execPath, [server, 'mcp'], { cwd: tmpdir(), env, stdio: ['pipe', 'pipe', 'inherit'] }), gone = once(p, 'exit'); p.stdout.resume();
    try {
      for (const l of [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/call', params: { name: 'look', arguments: { film: 'mini' } } }]) p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...l })}\n`);
      const mine = () => family(p.pid!); let seen: number[] = [];
      for (const end = Date.now() + 60_000; !mine().some(x => /headless|chrom/i.test(x.args)) && Date.now() < end;) await sleep(50);
      seen = mine().map(x => x.pid); assert.ok(seen.length, 'the browser has started');
      p.kill('SIGINT'); await sleep(100); p.kill('SIGTERM'); assert.deepEqual(await gone, [0, null], 'it ends by itself, after it has cleaned up');
      for (const end = Date.now() + 5000; seen.some(alive) && Date.now() < end;) await sleep(50);
      assert.deepEqual(seen.filter(alive), []);
    } finally { p.kill('SIGKILL'); }
  });
});
