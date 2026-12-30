// Reads the code of the scenes and finds what would break the one rule: the picture depends only on the second.
import { readFileSync } from 'node:fs';
import { parseSync } from 'vite';
import type { Problem } from '../engine/types.ts';
import type { Project } from './read.ts';

type Node = { type: string; start: number; end: number; [key: string]: unknown };
/** All that a scene may use without declaring it. It says what is allowed and not what is forbidden, because a browser has hundreds of names that lead to the clock, the network or the page around the picture. */
const FREE = ['Math', 'Number', 'String', 'Boolean', 'Array', 'Object', 'Map', 'Set', 'JSON', 'Error', 'parseFloat', 'parseInt', 'isNaN', 'isFinite', 'undefined', 'NaN', 'Infinity'];
/** They are the same for the whole page, also for the part of it that takes the PIN: who changes JSON.stringify hears what is sent. So a scene uses them only where they stand. These may be handed on, as in list.map(Number), and values may stand everywhere. */
const HANDED = ['Number', 'String', 'Boolean', 'parseFloat', 'parseInt', 'isNaN', 'isFinite'], VALUES = ['undefined', 'NaN', 'Infinity'];
/** What a scene may take out of Object. The rest can change what belongs to all. */
const OF_OBJECT = ['keys', 'values', 'entries', 'fromEntries', 'groupBy', 'hasOwn', 'is', 'create', 'freeze'];
/** What the best known of the other names would bring in. */
const OUTSIDE = new Map(Object.entries({
  Date: 'the clock', performance: 'the clock', Temporal: 'the clock', Intl: 'the clock and the language of the computer', setTimeout: 'a timer', setInterval: 'a timer', requestAnimationFrame: 'a timer', queueMicrotask: 'a timer', crypto: 'random numbers',
  fetch: 'the network', XMLHttpRequest: 'the network', WebSocket: 'the network', Image: 'a file of its own', document: 'the page', window: 'the page', globalThis: 'the page', self: 'the page', localStorage: 'the memory of the browser', require: 'another file',
}));
/** Properties that lead from the drawing to the page around it, like all that begin with two underscores. And what a scene may read but not write: a method is the same for the whole page, and the kit hands the pictures of the page to drawImage. */
const AWAY = ['canvas', 'ownerDocument', 'defaultView', 'constructor', 'prototype'], READ = ['call', 'apply', 'bind', 'drawImage'];
const leads = (what: string): string => `"${what}" leads out of the drawing. The picture may depend only on t and k.`;
const parse = (code: string) => { const { program, errors } = parseSync('scene.js', code, { sourceType: 'module', preserveParens: false }); return { program: program as unknown as Node, errors }; };

export function sceneIssues(p: Project, only?: string[]): Problem[] {
  const out: Problem[] = [];
  for (const [id, file] of Object.entries(p.scenes)) {
    if (only && !only.includes(id)) continue;
    const code = readFileSync(file, 'utf8'), line = (at: number) => code.slice(0, at).split('\n').length;
    const add = (what: string, at: number, text: string) => out.push({ code: what, where: `${id}.js:${line(at)}`, text: `scenes/${id}.js, line ${line(at)}: ${text}`, level: 'stop' });
    const { program, errors } = parse(code);
    if (errors.length) { const e = errors[0]!; add('scene-syntax', e.labels?.[0]?.start ?? 0, e.message); continue; }

    let found = false;
    for (const s of program.body as Node[]) {
      if (s.source) add('scene-import', s.start, 'A scene imports nothing. Everything it needs is in the kit k.');
      if (s.type === 'VariableDeclaration' && s.kind !== 'const') add('scene-memory', s.start, `"${s.kind as string}" outside of draw remembers something from the picture before. Move it into draw, or use const.`);
      const d = s.type === 'ExportDefaultDeclaration' ? s.declaration as Node : null, props = d?.type === 'ObjectExpression' ? d.properties as Node[] : [];
      const value = (name: string) => (props.find(x => ((x.key as Node | undefined)?.name ?? (x.key as Node | undefined)?.value) === name)?.value as Node | undefined);
      if (d) found = value('id')?.value === id && !!value('draw');
    }
    if (!found) add('scene-shape', 0, `The file has to end in: export default { id: '${id}', draw(t, k) { ${id === 'shared' ? 'return { … };' : '…'} } }`);
    const own = declared(program);
    walk(program, (n, up, key) => {
      const parent = up.at(-1), above = up.at(-2), name = n.name as string, isOwn = (x: unknown) => up.some(y => own.get(y)?.includes(x as string));
      if (n.type === 'ImportExpression' || n.type === 'MetaProperty') add('scene-import', n.start, 'A scene imports nothing. Everything it needs is in the kit k.');
      if (n.async || n.await || (n.type === 'AwaitExpression' && !up.some(x => x.async))) add('scene-impure', n.start, `"${n.async ? 'async' : 'await'}" brings in a timer. The picture may depend only on t and k.`);
      const taken = takes(n, parent);
      if (taken) {
        const what = plain(taken, n.computed), source = (n.object ?? above?.init ?? above?.right) as Node | undefined, from = source?.type === 'Identifier' && FREE.includes(source.name as string) && !isOwn(source.name) ? source.name as string : '';
        const wrong = isAway(what) ? leads(what) + (what === 'canvas' ? ' Its size is k.W and k.H.' : '')
          : from === 'Math' && what === 'random' ? '"Math.random" gives another number each time. Use k.rnd(i).'
          : from && !what ? whole(from)
          : (from || READ.includes(what)) && isWritten(n, up, key) ? `"${from && `${from}.`}${what}" belongs to the whole page, not to this scene. Leave it as it is, and keep what is your own under another name, in a const.`
          : from === 'Object' && !OF_OBJECT.includes(what) ? `"Object.${what}" can change what belongs to the whole page. Of Object a scene uses only ${OF_OBJECT.join(', ')}. Two objects become one with { ...a, ...b }.` : '';
        if (wrong) add('scene-impure', taken.start, wrong);
      }
      const label = ((key === 'property' || key === 'key') && !parent!.computed) || key === 'label' || /Specifier$|^MetaProperty$/.test(parent?.type ?? '');
      if (n.type !== 'Identifier' || label || isOwn(name)) return;
      if (!FREE.includes(name)) add('scene-impure', n.start, OUTSIDE.has(name) ? `"${name}" brings in ${OUTSIDE.get(name)}. The picture may depend only on t and k.` : `"${name}" is not declared here. Besides its own names a scene may use only t, k, ${FREE.slice(0, -1).join(', ')} and ${FREE.at(-1)}.`);
      // Math.sin, new Map(), list.map(Number), x instanceof Map and const { sin } = Math
      else if (!VALUES.includes(name) && key !== 'object' && key !== 'callee' && !(key === 'arguments' && HANDED.includes(name)) && !(key === 'right' && parent!.operator === 'instanceof')
        && !(/^(init|right)$/.test(key) && ((parent!.id ?? parent!.left) as Node | null)?.type === 'ObjectPattern' && (parent!.type !== 'AssignmentExpression' || above!.type === 'ExpressionStatement'))) add('scene-impure', n.start, whole(name));
    });
  }
  return out;
}

/** The same scene for a browser. Up there nobody can read a name that is only put together while the scene runs, such as k.ctx['can' + 'vas']. So here each of them first goes through a function that looks at it. It stands at the end, so that every line keeps its number. */
export function guarded(code: string): string {
  const { program, errors } = parse(code), names = new Set<unknown>(), put: [number, string][] = []; let look = '$';
  if (errors.length) return code;                                                 // it does not run, and the browser says why
  walk(program, n => { names.add(n.name); }); while (names.has(look)) look += '$';                    // a name that the scene does not know, so it cannot put something else there
  walk(program, (n, up, key) => {
    const taken = takes(n, up.at(-1)); if (!taken || !n.computed || plain(taken, true) || typeof taken.value === 'number') return;
    put.push([taken.start, `${look}((`], [taken.end, isWritten(n, up, key) ? '), 1)' : '))']);
  });
  return !put.length ? code : `${put.sort((a, b) => b[0] - a[0]).reduce((s, [at, text]) => s.slice(0, at) + text + s.slice(at), code)}
function ${look}(n, set) { if (typeof n === 'number') return n; n = \`\${n}\`; if (!(${JSON.stringify(AWAY)}.includes(n) || n.startsWith('__') || (set && ${JSON.stringify(READ)}.includes(n)))) return n; const e = new Error(\`${leads('${n}')}\`); Error.captureStackTrace?.(e, ${look}); throw e; }
`;
}

const whole = (name: string): string => `"${name}" belongs to the whole page. Use it only where it stands and with the plain name of what you need, such as Math.sin(t) or Number(x).`;
const isAway = (what: string): boolean => AWAY.includes(what) || what.startsWith('__');
/** x.name, x['name'] and { name } = x take a property out of x, and a field of a class puts one into whatever its constructor gives back. This is where its name stands. */
const takes = (n: Node, parent: Node | undefined): Node | null => (n.type === 'MemberExpression' ? n.property as Node : n.type === 'PropertyDefinition' || (n.type === 'Property' && parent?.type === 'ObjectPattern') ? n.key as Node : null);
const isWritten = (n: Node, up: Node[], key: string): boolean => {
  const parent = up.at(-1), type = parent?.type ?? '';
  return n.type === 'PropertyDefinition' || parent?.operator === 'delete' || /^(UpdateExpression|ArrayPattern|RestElement)$/.test(type) || (key === 'left' && /^(Assignment|ForIn|ForOf)/.test(type)) || (key === 'value' && up.at(-2)?.type === 'ObjectPattern');
};

/** The name of a property as it stands in the code, or '' if it is worked out only while the scene runs. */
function plain(n: Node, computed: unknown): string {
  const parts = n.quasis as { value: { cooked: string } }[] | undefined;
  return String((n.type === 'Identifier' ? !computed && n.name : parts ? parts.length === 1 && parts[0]!.value.cooked : n.value) || '');
}

/** Which names are declared where: each block, function and file with its own. */
function declared(program: Node): Map<Node, string[]> {
  const own = new Map<Node, string[]>(), add = (where: Node, ...patterns: unknown[]) => own.set(where, [...(own.get(where) ?? []), ...patterns.flatMap(x => names(x as Node))]);
  const names = (n: Node | null | undefined): string[] => (!n ? [] : n.type === 'Identifier' ? [n.name as string] : ((n.properties ?? n.elements) as Node[] | undefined)?.flatMap(names) ?? names((n.value ?? n.left ?? n.argument) as Node));
  walk(program, (n, up) => {
    // The first value of a parameter does not see what is declared in the body, and what stands behind `switch` does not see the names of the cases.
    const body = up.findLast((x, i) => /^(Program|StaticBlock)$/.test(x.type) || /^(Function|Arrow)/.test(up[i - 1]?.type ?? ''))!, block = up.findLast(x => x === body || /^(Block|Switch|For\w*)Statement$/.test(x.type)), blocks = (block?.cases ?? [block]) as Node[];
    if (n.type === 'VariableDeclaration') for (const x of n.kind === 'var' ? [body] : blocks) add(x, ...(n.declarations as Node[]).map(d => d.id));
    if (/^(Function|Class)Declaration$/.test(n.type)) for (const x of blocks) add(x, n.id);
    if (/^(Function|Arrow|Class)\w*Expression$|^FunctionDeclaration$/.test(n.type)) add(n, n.id, ...((n.params as Node[] | undefined) ?? []));
    if (n.type === 'CatchClause') add(n, n.param);
  });
  return own;
}

/** Goes through all parts of the code. up: everything a part lies in, from the file to its parent. */
function walk(n: Node, visit: (n: Node, up: Node[], key: string) => void, up: Node[] = [], key = ''): void {
  visit(n, up, key); up.push(n);
  for (const [k, v] of Object.entries(n)) for (const x of Array.isArray(v) ? v : [v]) if (typeof (x as Node | null)?.type === 'string') walk(x as Node, visit, up, k);
  up.pop();
}
