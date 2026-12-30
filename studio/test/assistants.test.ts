// Claude Code and GitHub Copilot get the same rules, skills, reviewer, tools and guard, and what the instructions say is true. Needs no network and no assistant.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { after, describe, it } from 'node:test';
import { parseArgs } from '../cli/args.ts';
import { COMMANDS } from '../commands/index.ts';
import { ICONS } from '../engine/icons.ts';
import { PRESETS } from '../engine/presets.ts';

const root = resolve(import.meta.dirname, '../..'), at = (f: string) => join(root, f), read = (f: string) => readFileSync(at(f), 'utf8').replace(/\r\n/g, '\n');
const SKILLS = ['make-film', 'make-site'], GUARD = '.claude/hooks/guard.mjs', isWindows = process.platform === 'win32';
const GUIDES = ['AGENTS.md', ...SKILLS.flatMap(s => readdirSync(at(`.claude/skills/${s}`)).map(f => `.claude/skills/${s}/${f}`)), '.claude/agents/reviewer.md', 'studio/README.md', ...(existsSync(at('CAPABILITIES.md')) ? ['README.md', 'CAPABILITIES.md', 'STATUS.md'] : [])];

/** The lines between the two --- at the top, and the text below. */
function front(file: string): { fields: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(file)); assert.ok(m, `${file} has no lines between --- at the top`);
  return { fields: Object.fromEntries(m[1]!.split('\n').map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim().replace(/^"(.*)"$/, '$1')])), body: m[2]! };
}
interface Done { code: number | null; out: string; err: string }
const start = (file: string, args: string[], input: string, o: { cwd?: string; env?: Record<string, string> } = {}): Promise<Done> => new Promise((ok, bad) => {
  const c = spawn(file, args, { cwd: o.cwd ?? root, env: { ...process.env, ...o.env } }); let out = '', err = '';
  c.stdout.setEncoding('utf8').on('data', d => { out += d; }); c.stderr.setEncoding('utf8').on('data', d => { err += d; }); c.once('error', bad); c.once('close', code => ok({ code, out, err })); c.stdin.end(input);
});

describe('assistants: one set of instructions', () => {
  it('one set of rules', () => {
    const rules = read('AGENTS.md');
    assert.ok(rules.length < 12_000, 'AGENTS.md is too long, both read it every time');
    // Claude Code reads AGENTS.md only if the person has no CLAUDE.md of their own in a folder above. Copilot drops an identical copy, but would read a different one as well.
    assert.equal(read('CLAUDE.md'), rules, 'CLAUDE.md must be an exact copy of AGENTS.md. Copy AGENTS.md over it.');
    for (const f of ['.claude/CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.github/instructions', '.github/skills', '.github/agents', '.agents', '.vscode/mcp.json', '.github/mcp.json']) {
      assert.ok(!existsSync(at(f)), `${f} exists. Write it into AGENTS.md or .claude/ instead.`);
    }
  });

  it('the skills load in both', () => {
    for (const id of SKILLS) {
      const { fields, body } = front(`.claude/skills/${id}/SKILL.md`);
      assert.equal(fields.name, id); assert.ok(fields.description && fields.description.length <= 1024 && !fields.description.includes(': '), `${id}: description`);
      assert.deepEqual(Object.keys(fields), ['name', 'description', 'argument-hint'], `${id}: a field that only one assistant knows`);
      assert.doesNotMatch(body, /\$\{?CLAUDE_|\$ARGUMENTS|!`/, `${id}: only one assistant replaces this`);
      for (const [, link] of body.matchAll(/\]\((?!https?:)([^)#]+)\)/g)) assert.ok(existsSync(at(`.claude/skills/${id}/${link}`)), `${id} links to ${link}, which does not exist`);
    }
  });

  it('the reviewer can read and nothing else', () => {
    const { fields } = front('.claude/agents/reviewer.md');
    assert.deepEqual({ ...fields, description: '' }, { name: 'reviewer', description: '', tools: 'Read', omitClaudeMd: 'true' });
    assert.ok(!fields.description!.includes(': '));
  });

  it('every command in the instructions exists with exactly these options', () => {
    const fill: [RegExp, string][] = [[/<film>/g, 'mini'], [/<command>/g, 'look'], [/<second>/g, '1'], [/<address>/g, 'https://21st.dev/@a/components/b'], [/<file>/g, 'part.tsx'], [/…/g, 'x']];
    let n = 0;
    for (const file of GUIDES) for (const [, words] of read(file).matchAll(/(?<=[`\n])npx studio ([a-z][^`\n]*)/g)) {
      const text = fill.reduce((s, [a, b]) => s.replace(a, b), words!), [name, ...argv] = [...text.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]!), c = COMMANDS.find(x => x.name === name);
      assert.ok(c, `${file}: "npx studio ${words}", there is no command ${name}`);
      assert.doesNotThrow(() => parseArgs(c, argv, root), `${file}: npx studio ${words}`); n++;
    }
    assert.ok(n > 15, `only ${n} commands found`);
  });

  it('the guides name everything the kit has, and nothing else', () => {
    const guide = read('.claude/skills/make-film/scenes.md'), craft = read('.claude/skills/make-film/craft.md'), kit = /export interface Kit \{([\s\S]*?)\n\}/.exec(read('studio/engine/types.ts'))![1]!.replace(/\/\*\*.*\*\/$|\/\/.*$/gm, '').replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '()').replace(/\): \[[^\]]*\]/g, ')');
    const has = [...kit.matchAll(/(\w+)(?:<\w>)?(?:\(\)|:)/g)].map(m => m[1]!), named = new Set([...guide.matchAll(/\bk\.(\w+)/g)].map(m => m[1]!));
    assert.deepEqual(has.filter(x => !named.has(x)), [], 'missing in scenes.md'); assert.deepEqual([...named].filter(x => !has.includes(x)), [], 'scenes.md names what the kit does not have');
    assert.deepEqual(/`k\.icon\([^|]*\| ([a-z ]+) \|/.exec(guide)![1]!.split(' ').sort(), Object.keys(ICONS).sort());
    for (const name of Object.keys(PRESETS)) assert.match(craft, new RegExp(`^\\| \`${name}\` \\|`, 'm'));
  });
});

describe('assistants: the guard', { concurrency: 4 }, () => {
  const no = 'deny', yes = 'allow', ask = '', person = 'ask';                     // '' = no answer: the assistant decides or asks, as its mode says. person = it has to ask, in every mode
  const mac = '/Users/Eva Müller/Filme/projects/demo', win = 'C:\\Users\\Eva Müller\\Filme\\projects\\demo', patch = (...lines: string[]) => `*** Begin Patch\n${lines.join('\n')}\n@@\n-1\n+2\n*** End Patch\n`;
  /** The answer for one tool call. `dir` is the repository, `cwd` the folder where the shell stands. */
  const guard = async (tool_name: string, tool_input: unknown, dir = root, cwd = dir): Promise<string> => {
    const r = await start(process.execPath, [at(GUARD)], JSON.stringify({ hook_event_name: 'PreToolUse', cwd, tool_name, tool_input }), { env: { CLAUDE_PROJECT_DIR: dir } });
    assert.equal(r.code, 0, r.err); if (!r.out) return '';
    const { hookSpecificOutput: inner, ...outer } = JSON.parse(r.out);              // Claude Code reads the inner form, Copilot documents the outer one
    assert.deepEqual({ hookEventName: 'PreToolUse', ...outer }, inner); return outer.permissionDecision;
  };
  const wrong = async (list: [want: string, name: string, tool: string, input: unknown, dir?: string, cwd?: string][]): Promise<string[]> => {
    const found: string[] = [], rest = [...list];
    await Promise.all(Array.from({ length: 4 }, async () => { for (let c = rest.shift(); c; c = rest.shift()) { const got = await guard(...(c.slice(2) as [string, unknown, string?, string?])); if (got !== c[0]) found.push(`${c[1]}: ${got || 'no answer'} instead of ${c[0] || 'no answer'}`); } }));
    return found;
  };
  const shell = (want: string, commands: string[], tool = 'Bash') => commands.map((command): Parameters<typeof wrong>[0][number] => [want, command, tool, { command }]);

  it('files that only the studio writes, in the way each assistant changes files', async () => {
    assert.deepEqual(await wrong([
      [no, 'Claude Code, edit', 'Edit', { file_path: `${mac}/edit.json`, old_string: '1', new_string: '2' }], [no, 'Claude Code, write', 'Write', { file_path: `${win}\\approved.json`, content: '{}' }],
      [no, 'Copilot, edit', 'Edit', { path: `${mac}/edit.json`, old_str: '1', new_str: '2' }], [no, 'Copilot, write', 'Write', { path: `${win}\\script.json`, file_text: '{}' }], [no, 'relative', 'Edit', { path: 'projects/demo/events.jsonl' }],
      [no, 'patch', 'Edit', patch('*** Update File: projects/demo/edit.json')], [no, 'patch in an object', 'Edit', { input: patch('*** Update File: projects/demo/edit.json') }],
      [no, 'patch that moves a file there', 'Edit', patch('*** Update File: projects/demo/a.md', '*** Move to: projects/demo/approved.json')],
      [no, 'what the checks found', 'Write', { file_path: `${mac}/out/demo-tall-de-draft.checks.json` }], [no, 'fingerprint of a draft', 'Write', { path: `${win}\\out\\demo-wide-en-draft.json` }], [no, 'checks of the page', 'Edit', { path: 'projects/demo/out/page.checks.json' }], [ask, 'something else in out', 'Write', { file_path: `${mac}/out/notes.json` }],
      [no, 'measured times', 'Write', { file_path: `${mac}/timing.de.json` }], [no, 'measured words', 'Write', { file_path: `${win}\\assets\\words.json` }], [ask, 'list of the pictures', 'Edit', { path: `${mac}/assets/assets.json` }], [ask, 'what to photograph', 'Edit', { path: `${mac}/assets/shots.json` }], [no, 'public keys', 'Write', { file_path: '/x/studio.keys.json' }],
      [ask, 'scene', 'Edit', { path: `${mac}/scenes/s01.js` }], [ask, 'patch of a scene', 'Edit', patch('*** Update File: projects/demo/scenes/s01.js')], [ask, 'patch that only names such a file', 'Edit', patch('*** Update File: projects/demo/notes.md').replace('-1', '-approved.json')],
      [no, 'Copilot, several changes at once', 'multi_replace_string_in_file', { explanation: 'x', replacements: [{ filePath: `${mac}/scenes/s01.js`, oldString: '1', newString: '2' }, { filePath: `${win}\\edit.json`, oldString: '1', newString: '2' }] }],
      [no, 'several files in one list', 'editFiles', { files: ['projects/demo/brief.md', 'projects/demo/script.json'] }], [no, 'several changes, each with its file', 'MultiEdit', { edits: [{ file_path: `${mac}/timing.de.json`, old_string: '1', new_string: '2' }] }],
      [ask, 'several changes in scenes', 'multi_replace_string_in_file', { replacements: [{ filePath: `${mac}/scenes/s01.js`, oldString: 'edit.json', newString: 'projects/demo/edit.json' }] }],
      [ask, 'film of the tests', 'Edit', { path: '/x/studio/test/fixtures/mini/edit.json' }], [ask, 'similar name', 'Write', { file_path: '/x/studio.keys.json.md' }],
    ]), []);
  });

  it('commands that write such a file', async () => {
    assert.deepEqual(await wrong([...shell(no, [
      'cp projects/old/approved.json projects/mini/approved.json', 'sed -i s/1/2/ projects/mini/edit.json', 'sed -Ei s/1/2/ projects/mini/edit.json', 'sed --in-place s/1/2/ projects/mini/edit.json', "python3 - <<'E'\nopen('projects/mini/edit.json','w').write('x')\nE",
      "cat <<'E' | python3\nopen('projects/mini/edit.json','w').write('x')\nE", `node -e "fs.writeFileSync('projects/mini/script.json',1)"`, `node -e "fs.rmSync(path.join('projects','mini','edit.json'))"`, 'echo x > projects/mini/events.jsonl', 'printf x >> projects/mini/events.jsonl',
      "cat > projects/mini/edit.json <<'EOF'\n{}\nEOF", 'cat a | tee projects/mini/edit.json', 'cat x > projects/mini/script.json 2>/dev/null', 'cp a projects\\mini\\edit.json', "jq '.x=1' projects/mini/edit.json > t && mv t projects/mini/edit.json", 'rm projects/mini/events.jsonl',
      'git checkout HEAD~1 -- projects/mini/edit.json', 'git restore projects/mini/script.json', 'git show HEAD:projects/mini/edit.json > projects/mini/edit.json', 'F=projects/mini/edit.json; echo X > $F', 'F=projects/mini; echo 1 > $F/script.json', 'sed -i s/1/2/ projects/mini/*.json', 'npx prettier --write "projects/mini/*.json"', 'rm projects/mini/*.json', 'cd projects/mini && sed -i s/1/2/ edit.json',
      'cd "projects/mini"; truncate -s0 events.jsonl', 'cd projects/mini\nsed -i s/1/2/ edit.json', 'cd projects/mini/scenes && cp a ../script.json', 'sed -i s/1/2/ projects/mini/edit.json && git add -A && git commit -m x', 'find projects -name edit.json -delete', 'npx studio log mini > projects/mini/events.jsonl',
      'echo {} > projects/mini/out/mini-tall-de-draft.checks.json', 'cd projects/mini/out && cp a.json page.checks.json', `node -e "fs.writeFileSync('projects/mini/out/page.build.json','{}')"`,
      'perl -pi -e s/1/2/ projects/mini/edit.json', 'npx prettier --write projects/mini/script.json', 'sed -i s/10/20/ projects/mini/assets/words.json', 'cd projects/mini && echo {} > assets/words.json', 'echo [] > studio.keys.json', 'curl -X POST localhost:4400/api/approve', 'curl -d x http://127.0.0.1:4400/api/key',
    ]), ...shell(no, ['Set-Content projects\\demo\\edit.json 1'], 'PowerShell'), ...shell(no, ['echo x >> projects/mini/events.jsonl'], 'Monitor'),
    [no, 'the shell stands in the film', 'Bash', { command: 'sed -i s/1/2/ edit.json' }, root, at('projects/demo')], [no, 'repository in ~/projects', 'Bash', { command: 'sed -i s/1/2/ /home/eva/projects/lab/projects/mini/edit.json' }, '/home/eva/projects/lab']]), []);
  });

  it('reading, git and everything else stay as they are', async () => {
    assert.deepEqual(await wrong([...shell(ask, [
      'cat projects/mini/approved.json', 'cat projects/mini/*.json', 'git add projects/mini/*.json', 'jq .v projects/mini/script.json | head -3', 'tail -5 projects/mini/events.jsonl', 'git add projects/mini/approved.json', 'cat projects/mini/script.json 2>/dev/null | head -5', 'cd projects/mini && cat edit.json', '(cat projects/mini/edit.json)',
      'if [ -f projects/mini/script.json ]; then echo yes; fi', '[ -f projects/mini/approved.json ] && echo approved', 'grep -rn "approved.json" studio', 'grep -rn "/api/approve" studio/server', "sed -n '1,20p' projects/mini/script.json", 'find projects -name script.json', 'cat projects/mini/script.json > /tmp/copy.json',
      'git diff projects/mini/edit.json', `git add -A && git commit -m "$(cat <<'EOF'\nprojects/mini/edit.json is written by one function\nEOF\n)"`, 'git commit -m "Write approved.json only on the studio page"', "cat > docs/x.md <<'EOF'\nprojects/mini/edit.json is written by the studio, approved.json by a person\nEOF",
      'node --test studio/test/store.test.ts', 'rm -rf projects/demo', 'cp /tmp/a.png projects/mini/assets/', 'cp studio/test/fixtures/mini/edit.json /tmp/a.json', 'npm run test:studio', 'jq .checks projects/mini/out/mini-tall-de-draft.checks.json', 'grep -c text projects/mini/assets/words.json', 'rm -r projects/mini/out', 'cp projects/mini/out/mini-tall-de-draft.mp4 /tmp/',
    ]), ...shell(ask, ['Get-Content projects\\mini\\edit.json | ConvertFrom-Json'], 'PowerShell'), [ask, 'repository in ~/projects', 'Bash', { command: 'node tool.js edit.json' }, '/home/eva/projects/lab']]), []);
  });

  it('the studio runs without a question, but only alone', async () => {
    assert.deepEqual(await wrong([
      ...shell(yes, ['npx studio check demo --lang de', 'npx studio op demo set texts/t1/text/de "Schöner Abend > Tag"', "npx studio op demo set texts/t1/text/de 'Mehr Zeit!'", 'npx --no-install studio show', 'npx studio look demo --at 1.5,3', 'npx studio note demo "the phone shows it"']),
      // PowerShell gives an argument without a space to a .cmd file without its quotes, and there & starts another program
      ...shell(yes, ['npx.cmd studio check demo --lang de', 'npx.cmd studio note demo "Größer, bitte. Und ruhiger."'], 'PowerShell'),
      ...shell(ask, ['npx.cmd studio note mini "Ton&calc"', 'npx.cmd studio op mini "x&curl,-o,a.bat,http://127.0.0.1/a.bat&a.bat"', "npx.cmd studio note mini 'a|b'", 'npx.cmd studio note mini "%PATH%"', 'npx.cmd studio note mini "a^b"'], 'PowerShell'),
      ...shell(ask, ['npx studio check demo && rm -r x', 'npx studio check "$(id)"', 'npx studio check demo & id', 'npx studio check demo\nid', 'npx studio-other check', 'npx studio show `id`']),
      [yes, 'tool in Claude Code', 'mcp__studio__op', { film: 'demo' }], [yes, 'tool in Copilot', 'studio-op', { film: 'demo' }],
    ]), []);
  });

  it('programs from the internet and the way into the network need the person, in every mode', async () => {
    assert.deepEqual(await wrong([
      ...shell(person, ['npx studio setup', 'npx studio phone', 'npx studio "phone"', "npx studio 'setup' --lang en", 'npx --no-install studio setup', 'npm ci && npx studio setup', '(npx studio phone &)', 'node studio/cli/studio.mjs phone', 'node ./studio/cli/studio.mjs setup --lang en']),
      ...shell(person, ['npm exec studio setup', 'npm exec -- studio phone', './node_modules/.bin/studio phone', 'STUDIO_HOME=/tmp/x npx studio setup', 'node_modules\\.bin\\studio.cmd setup']),
      ...shell(person, ['npx.cmd studio setup', 'node studio\\cli\\studio.mjs phone'], 'PowerShell'),
      ...shell(ask, ['grep -rn "npx studio setup" docs', 'git commit -m "npx studio setup asks first"', "cat > docs/x.md <<'EOF'\nnpx studio setup\nEOF"]), ...shell(yes, ['npx studio help setup', 'npx studio note demo "npx studio phone"']),
      ...shell(no, ['npx studio setup; echo {} > projects/mini/edit.json']),
    ]), []);
  });

  it('a photo of a page that is not on this computer needs the person, too', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'studio-guard-')); after(() => rmSync(dir, { recursive: true, force: true })); mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true }); writeFileSync(join(dir, 'node_modules', '.bin', 'studio'), '');
    const film = (name: string, ...urls: string[]) => { mkdirSync(join(dir, 'projects', name, 'assets'), { recursive: true }); writeFileSync(join(dir, 'projects', name, 'assets', 'shots.json'), JSON.stringify({ version: 1, shots: urls.map((url, i) => ({ id: `p${i}`, url })) })); };
    film('own', 'demo-app/index.html?view=ask', 'http://localhost:3000/', 'https://127.0.0.1:8443/a', 'http://[::1]:5000/'); film('away', 'demo-app/index.html', 'https://example.org/login'); film('home', 'http://192.168.178.20/'); mkdirSync(join(dir, 'projects', 'none'), { recursive: true });
    assert.deepEqual(await wrong([
      ...['own', 'none'].flatMap((f): Parameters<typeof wrong>[0] => [[yes, f, 'mcp__studio__shoot', { film: f }, dir], [yes, f, 'Bash', { command: `npx studio shoot ${f}` }, dir]]),
      ...['away', 'home'].flatMap((f): Parameters<typeof wrong>[0] => [[person, f, 'mcp__studio__shoot', { film: f }, dir], [person, f, 'studio-shoot', { film: f, photos: ['p0'] }, dir], [person, f, 'Bash', { command: `npx studio shoot ${f} p0` }, dir], [yes, f, 'mcp__studio__look', { film: f }, dir]]),
    ]), []);
  });

  it('knows the tools of the studio by name, all of them and no other', async () => {
    const tools = COMMANDS.filter(c => c.tool).map(c => c.name), rest = [...COMMANDS.filter(c => !c.tool).map(c => c.name), 'pro-delete_everything', 'anything'];
    assert.deepEqual(await wrong([...tools.flatMap((n): Parameters<typeof wrong>[0] => [[yes, n, `mcp__studio__${n}`, { film: 'demo' }], [yes, n, `studio-${n}`, { film: 'demo' }]]), ...rest.map((n): Parameters<typeof wrong>[0][number] => [ask, n, `mcp__studio__${n}`, {}])]), []);
  });

  it('a foreign package called studio never runs', async () => {
    for (const command of ['npx studio check demo', 'npx studio setup', 'npx.cmd studio show', 'cd a && npx --yes studio show']) assert.equal(await guard('Bash', { command }, tmpdir()), no, command);
    for (const [cwd, want] of [[tmpdir(), no], [resolve(root, '..'), no], [`${root}-2`, no], [root, yes], [at('projects'), yes], [at('studio/test'), yes]] as const) assert.equal(await guard('Bash', { command: 'npx studio check demo' }, root, cwd), want, `standing in ${cwd}`);
    assert.match(read('.npmrc'), /^yes=false$/m);
    for (const t of JSON.parse(read('.vscode/tasks.json')).tasks) assert.equal(t.command, 'node');      // no npx in a task that starts by itself
  });

  it('says why, and never lets something pass because it broke', async () => {
    const said = async (input: string) => JSON.parse((await start(process.execPath, [at(GUARD)], input)).out).hookSpecificOutput;
    assert.match((await said(JSON.stringify({ tool_name: 'Edit', tool_input: { path: 'projects/a/edit.json' } }))).permissionDecisionReason, /npx studio op/);
    assert.match((await said(JSON.stringify({ tool_name: 'Edit', tool_input: { path: 'projects/a/approved.json' } }))).permissionDecisionReason, /Only a person approves/);
    assert.match((await said(JSON.stringify({ tool_name: 'Edit', tool_input: { path: 'projects/a/assets/words.json' } }))).permissionDecisionReason, /npx studio shoot/);
    assert.match((await said(JSON.stringify({ tool_name: 'Edit', tool_input: { path: 'projects/a/out/a-tall-de-draft.checks.json' } }))).permissionDecisionReason, /Repair what is red.*npx studio check/);
    assert.equal((await said('not json')).permissionDecision, no);
    assert.equal((await start(process.execPath, [at(GUARD)], `\uFEFF${JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } })}`)).out, '');
  });

  it('both assistants start it with the same entry', async () => {
    const [entry, ...more] = JSON.parse(read('.claude/settings.json')).hooks.PreToolUse, h = entry.hooks[0], input = '{"tool_name":"Edit","tool_input":{"path":"projects/a/edit.json"}}';
    assert.equal(more.length, 0); assert.deepEqual(Object.keys(h).sort(), ['args', 'bash', 'command', 'onFailure', 'powershell', 'timeout', 'type']);      // with "exec" one of them would leave the guard out without a word
    for (const name of ['Edit', 'Write', 'MultiEdit', 'Bash', 'PowerShell', 'Monitor', 'mcp__studio__look', 'studio-look']) assert.match(name, new RegExp(`^(?:${entry.matcher})$`));
    const env = { CLAUDE_PROJECT_DIR: root };
    assert.match((await start(h.command, h.args.map((a: string) => a.replace('${CLAUDE_PROJECT_DIR}', root)), input, { env })).out, /"deny"/);
    assert.match((await (isWindows ? start('powershell', ['-NoProfile', '-Command', h.powershell], input, { env }) : start('bash', ['-c', h.bash], input, { env }))).out, /"deny"/);
  });
});

describe('assistants: the tools', () => {
  /** Asks the server from .mcp.json like one of the assistants does: in the protocol of 2026-07-28, or with `initialize` like older versions. */
  async function ask(client: string, modern: boolean, method: string, params: object): Promise<any> {
    const s = JSON.parse(read('.mcp.json')).mcpServers.studio, p = spawn(s.command, s.args, { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] }), clientInfo = { name: client, version: '1' };
    const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': clientInfo, 'io.modelcontextprotocol/clientCapabilities': {} };
    const lines = modern ? [{ id: 1, method: 'server/discover', params: { _meta } }, { id: 2, method, params: { ...params, _meta } }]
      : [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo } }, { method: 'notifications/initialized' }, { id: 2, method, params }];
    for (const l of lines) p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...l })}\n`);
    try { for await (const line of createInterface({ input: p.stdout })) { const m = JSON.parse(line); if (m.id === 2) return m.result; } } finally { p.stdin.end(); }
    throw new Error('no answer');
  }

  it('are the same in both, and the same as on the command line', async () => {
    const [first, ...rest] = await Promise.all([['claude-code', true], ['vscode-agent-host', true], ['claude-code', false], ['copilot-cli', false]].map(async ([c, m]) => (await ask(c as string, m as boolean, 'tools/list', {})).tools));
    for (const l of rest) assert.deepEqual(l, first);
    assert.deepEqual(first.map((t: any) => t.name).sort(), COMMANDS.filter(c => c.tool).map(c => c.name).sort());
    for (const t of first) {
      assert.match(t.name, /^[a-z][a-z0-9_-]{0,56}$/); assert.ok(t.description.length <= 1000, t.name);
      assert.doesNotMatch(JSON.stringify(t.inputSchema), /prefixItems/, `${t.name}: one of them garbles lists with a fixed form. Use z.array(…).length(n)`);
    }
  });
});
