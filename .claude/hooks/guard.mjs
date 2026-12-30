// Runs before the tool calls of Claude Code and of GitHub Copilot. Both read it from .claude/settings.json.
// 1. Refuses changes by hand to files that only the studio writes, and everything that reaches for an approval.
// 2. Lets a plain "npx studio ..." and the tools of the studio run without a question.
// 3. Has the person asked before "setup" and "phone", in every mode of the assistant: one loads programs from the internet, the other opens the studio to the network.
//    The same before "shoot", if a photo opens a page that is not on this computer, because it clicks and types there.
// 4. Stops "npx studio" while the studio is not installed, and outside of this repository: npx would then download a foreign package of the same name.
// It stops slips, not intent. What protects an approval is its signature.
import fs from 'node:fs';
import path from 'node:path';

const BY_STUDIO = 'This file is written only by the studio. Change it with the tool "op" or with "npx studio op". To read it use "npx studio show" or cat.';
const BY_CAMERA = 'Where words stand in a photo is measured by the studio. Take the photo again: npx studio shoot <film> <photo>';
const BY_CHECKS = 'What an export and the checks found is written only by the studio. Repair what is red, then run "npx studio check" again.';
const BY_PERSON = 'Only a person approves, with a PIN on the studio page. Tell the person what is ready and ask them to look at it.';
const BY_YOU = 'setup loads programs from the internet, phone opens the studio to your network. Only you decide that.';
const BY_ADDRESS = 'A photo of this film opens a page that is not on this computer, and may click and type there. Only you decide that.';
const ELSEWHERE = 'This is not the folder of the studio. Go to its main folder first and repeat the command. From here npx looks for a foreign package of the same name.';
const MISSING = 'The studio is not installed in this folder. Run "npm ci" first. Without it npx looks for a foreign package of the same name.';

const FILE = String.raw`(?:(?:\*|script|edit|approved|timing\.[\w-]+|assets[\/\\]+words)\.json|events\.jsonl)(?![\w.-])`;
const RESULT = String.raw`(?:[\w-]+-draft(?:\.checks)?|page\.(?:checks|build))\.json(?![\w.-])`;                      // in projects/<film>/out
const BEFORE = String.raw`(?:^|[\/\\"'\s=:(<>])`;
const LOCKED = new RegExp(String.raw`${BEFORE}(?:projects[\/\\]+[^\/\\"']+[\/\\]+(?:${FILE}|out[\/\\]+${RESULT})|studio\.keys\.json(?![\w.-]))`, 'i');
const NAME = new RegExp(String.raw`${BEFORE}(?:[^\s"']*[\/\\])?(?:${FILE}|${RESULT})`, 'i');                                 // edit.json, ../edit.json, $F/edit.json
const APPROVE = /approved\.json|studio\.keys\.json|\/api\/(?:approve|revoke|key)\b/i;
const ADDRESS = /\/api\/(?:approve|revoke|key)\b/i;
/** Commands that only read. What they write with ">" is looked at separately. */
const READS = /^(?:[\s({!]|if\b|then\b|else\b|do\b|while\b)*(?:cat|head|tail|less|more|jq|grep|rg|cut|wc|ls|stat|file|diff|cmp|nl|test|\[|echo|printf|type|npx studio|find(?!.*\s-(?:delete|exec|ok|fprint|fls))|sed(?!.*\s(?:-[a-z]*i|--in-place))|git (?:add|diff|log|show|status|blame|grep|ls-files)|Get-Content|Get-Item|Get-ChildItem|Select-String|Test-Path)(?=\s|$)/i;
/** Text that is given to cat, and the message of a commit, may name every file. */
const TEXT = /(\bcat\b[^\n|;&]*<<-?\s*(["']?)(\w+)\2[^\n|]*)\n[\s\S]*?\n[ \t]*\3(?!\w)/g;
const MESSAGE = /\bgit\s+(?:commit|tag)\b|\bgh\s+(?:pr|issue|release)\b/;

const WORD = String.raw`(?:[\p{L}\p{N}_.,:=@%+\/-]+|"[^"$\x60\\\r\n!]*"|'[^'\r\n]*')`;                         // nothing that a shell would run or replace
const PLAIN = String.raw`(?:[\p{L}\p{N}_.,:=@+\/-]+|"[^"$\x60\\\r\n!&|<>^%()]*")`;                             // for npx.cmd: PowerShell drops quotes on the way there, and cmd would run what follows an &
const STUDIO = new RegExp(String.raw`^(?:npx (?:--no-install )?studio(?: ${WORD})*|npx\.cmd (?:--no-install )?studio(?: ${PLAIN})*)$`, 'u');
const ASK = /^[\s(]*(?:\w+=\S*\s+)*(?:(?:npx|npm)(?:\.cmd)?\s+(?:exec\s+)?(?:-\S+\s+)*studio|(?:node\s+)?\S*(?:studio[\/\\]cli[\/\\]studio\.mjs|\.bin[\/\\]studio(?:\.\w+)?))\s+["']?(?:setup|phone)\b/;
/** The studio as a tool. The names stand here one by one, because another server may be called studio as well. */
const TOOL = /^(?:mcp__studio__|studio-)(?:show|new|op|note|voice|sound|look|stills|shoot|check|export|review|site|part|doctor)$/;
const NPX = /(?:^|[\s;&|(])npx(?:\.cmd)?\s+(?:-\S+\s+)*studio(?=\s|$)/;

/** Every file that a tool call names, also in a list of changes: replacements[].filePath, edits[].file_path, files[]. */
const filesOf = v => Object.entries(v ?? {}).flatMap(([k, x]) => (typeof x === 'string' ? (/^(?:file_?path|path|notebook_path)$/i.test(k) ? [x] : [])
  : k === 'files' && Array.isArray(x) ? x.flatMap(f => (typeof f === 'string' ? [f] : filesOf(f))) : typeof x === 'object' ? filesOf(x) : []));

const refuse = text => ['deny', APPROVE.test(text) ? BY_PERSON : /words\.json/i.test(text) ? BY_CAMERA : new RegExp(FILE, 'i').test(text) ? BY_STUDIO : BY_CHECKS];

/** A folder may have several names, for example behind a link. */
const real = p => { try { return fs.realpathSync.native(p); } catch { return p; } };
const inside = (dir, p) => { const way = path.relative(real(dir), real(p)); return way !== '..' && !way.startsWith(`..${path.sep}`) && !path.isAbsolute(way); };

/** Whether "shoot" would open a page that is not on this computer. */
const goesOut = (root, film) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'projects', film, 'assets', 'shots.json'), 'utf8').replace(/^\uFEFF/, '')).shots
      .some(s => /^https?:/i.test(s.url) && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(s.url).hostname));
  } catch { return false; }                                                                                    // no list or a broken one: shoot says so itself and opens nothing
};

function decide(e) {
  let a = e.tool_input ?? {};
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = { patch: a }; } }                        // Copilot sends a patch as plain text
  const tool = String(e.tool_name ?? ''), root = process.env.CLAUDE_PROJECT_DIR || e.cwd || process.cwd(), cwd = e.cwd || root;
  if (TOOL.test(tool)) return tool.endsWith('shoot') && goesOut(root, String(a.film)) ? ['ask', BY_ADDRESS] : ['allow', 'studio tool'];

  if (typeof a.command !== 'string') {
    const patch = [...String(a.patch ?? a.input ?? '').matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)].map(m => m[1].trim());
    const file = [...filesOf(a), ...patch].find(f => LOCKED.test(f) || LOCKED.test(path.resolve(cwd, f)));
    return file === undefined ? null : refuse(file);
  }

  const command = a.command.trim();
  if (NPX.test(command) && !fs.existsSync(path.join(root, 'node_modules', '.bin', 'studio'))) return ['deny', MISSING];
  if (NPX.test(command) && !inside(root, cwd)) return ['deny', ELSEWHERE];
  if (STUDIO.test(command)) return ASK.test(command) ? ['ask', BY_YOU] : /\sstudio shoot\s/.test(command) && command.split(/[\s"']+/).some(w => goesOut(root, w)) ? ['ask', BY_ADDRESS] : ['allow', 'studio command'];
  const own = s => s.replaceAll(root, '.').replaceAll(root.replaceAll('\\', '/'), '.');                         // the repository may itself lie in a folder "projects"
  const shell = own(command).replace(TEXT, '$1').split(MESSAGE)[0];
  const inFilm = /\bprojects\b/i.test(shell) || /^projects[\/\\]/i.test(path.relative(root, cwd));
  const names = s => LOCKED.test(s) || ADDRESS.test(s) || (inFilm && NAME.test(s));
  const parts = shell.split(/&&|\|\||[;|\n]/), bad = parts.find(s => names(READS.test(s) ? s.split('>').slice(1).join('>') : s));
  return bad !== undefined ? refuse(bad) : parts.some(s => ASK.test(s)) ? ['ask', BY_YOU] : null;
}

/** Claude Code reads the inner form, Copilot documents the outer one. */
const say = (permissionDecision, permissionDecisionReason) =>
  fs.writeSync(1, JSON.stringify({ permissionDecision, permissionDecisionReason, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
try {
  const d = decide(JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, '')));
  if (d) say(...d);                                                                                            // no answer: the assistant asks or decides, as its mode says
} catch (err) {
  say('deny', `The guard of the studio could not read its input: ${err.message}`);
}
