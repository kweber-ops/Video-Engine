// What the code of a part reaches for. It runs twice: as a program on this computer while the page is built, and in the browser of every visitor.
// This stops slips and the plain ways out, and a name put together from plain pieces such as 'constr' + 'uctor'. It does not stop somebody who hides the name from the reader, for example in ['con', 'structor'].join(''). So a part wants to be read before the page is built.

export interface Node { type: string; start: number; [key: string]: unknown }
/** at: where it stands in the code. */
export interface Reach { at: number; text: string; fix: string }

const COMPUTER = /^(process|require|module|exports|global|globalThis|eval|Function|Buffer|Reflect)$/, LOADS = /^(fetch|XMLHttpRequest|WebSocket|EventSource|Worker)$/;
/** Properties that lead to the same places: the way back to Function through a constructor, and the long way round through the prototype of everything. */
const BACK = /^(constructor|getBuiltinModule|getOwnPropertyDescriptors?|getPrototypeOf|setPrototypeOf|definePropert(y|ies)|__(proto__|lookup(Getter|Setter)__|define(Getter|Setter)__))$/;
/** Properties that make a piece of the page out of a text. What stands in page.json could then run as a program. */
export const AS_HTML = /^(dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|srcdoc)$/i;

const OUT = 'Take it out. What the part shows comes in through its props, from page.json, a picture as "asset:<name>".';
const computer = (name: string): [string, string] => [`"${name}" leads to this computer: a part runs here as a program while the page is built.`, /^(require|module|exports)$/.test(name) ? 'Write an import at the top instead, and "export default" in front of the part.' : OUT];
const loads = (name: string): [string, string] => [`"${name}" loads something while somebody reads the page. The page brings everything along: that keeps it fast, and nobody learns who reads it.`, OUT];
const asHtml = (name: string): [string, string] => [`"${name}" makes a piece of the page out of a text, and such a text can do more than be read.`, 'Write the elements here and put the text between them: <p>{text}</p>. Rules for the look stand between <style> and </style>.'];

/** What only describes types is gone before the part runs, and with it the names that it declares. */
const gone = (n: Node): boolean => !!n.declare || n.importKind === 'type' || n.exportKind === 'type' || /^TS(?!(Enum|Module)\w*$|\w*Expression$|TypeAssertion$|ImportEqualsDeclaration$|ExportAssignment$|ParameterProperty$)/.test(n.type);
/** The names in what is declared: a, { a, b: c = 1 }, [d, ...e]. */
const names = (n: Node | null | undefined): string[] => (!n ? [] : n.type === 'Identifier' ? [n.name as string] : ((n.properties ?? n.elements) as (Node | null)[] | undefined)?.flatMap(names) ?? names((n.value ?? n.left ?? n.argument ?? n.parameter) as Node | undefined));

/** The text of a name that is put together from plain pieces, such as 'a' + `b`, or '' if a part of it is only known while the part runs. */
const fold = (n: Node | undefined): string => {
  if (!n) return '';
  if (n.type === 'Literal') return typeof n.value === 'string' ? n.value : '';
  if (n.type === 'TemplateLiteral') return (n.expressions as Node[]).length ? '' : (n.quasis as Node[]).map(q => (q.value as { cooked?: string }).cooked ?? '').join('');
  if (n.type === 'BinaryExpression' && n.operator === '+') { const l = fold(n.left as Node), r = fold(n.right as Node); return l && r ? l + r : ''; }
  return '';
};

export function reaches(program: Node): Reach[] {
  const out: Reach[] = [], add = (n: Node, [text, fix]: [string, string]): void => { out.push({ at: n.start, text, fix }); };
  // Which names are declared where: each block, function and file with its own. Whether a name is one of them is known only at the end.
  const own = new Map<Node, string[]>(), used: { name: string; n: Node; up: Node[] }[] = [], declare = (where: Node, ...patterns: unknown[]): void => { own.set(where, [...(own.get(where) ?? []), ...patterns.flatMap(x => names(x as Node))]); };

  const walk = (n: Node, up: Node[], key: string): void => {
    if (gone(n)) return;
    const near = up.at(-1), source = (n.source as Node | null | undefined)?.value, block = up.findLast(x => /^(Program|BlockStatement|StaticBlock|SwitchStatement|TSModuleBlock)$|^For|Function/.test(x.type))!;
    if (/^(VariableDeclarator|(Function|Class)Declaration)$/.test(n.type)) declare(block, n.id);
    if (/Function/.test(n.type)) declare(n, ...n.params as Node[]);
    if (/^(Function|Class)Expression$/.test(n.type)) declare(n, n.id);
    if (n.type === 'CatchClause') declare(n, n.param);
    if (/^Import\w*Specifier$/.test(n.type)) declare(block, n.local);

    if (n.type === 'ImportExpression') add(n, [`It loads ${typeof source === 'string' ? `"${source}"` : 'something'} with import(), in the middle of the code.`, 'New packages are not installed for a part: write this piece with plain elements and the classes of the page. A file of your own beside the part comes in with a normal import at the top.']);
    if (n.type === 'MetaProperty' && (n.meta as Node).name === 'import') add(n, ['"import.meta" leads to files of this computer, and what stands in them would be in the page for everybody to read.', OUT]);
    if (/^Export/.test(n.type) && source) add(n, [`It passes on what stands in "${String(source)}".`, 'Take this line out. What the part needs comes in with a normal import at the top.']);
    if (n.type === 'TSImportEqualsDeclaration') { add(n, computer('require')); return; }

    const isName = /^(JSX)?Identifier$/.test(n.type), name = isName ? n.name as string : fold(n);
    if (key === 'name' && name === 'script' && near!.type === 'JSXOpeningElement') add(n, asHtml(name));
    // x.name, { name: … } and <a name="…"> name a property and nothing that stands on its own.
    const property = isName && ((/^(property|key)$/.test(key) && !near!.computed) || near!.type === 'JSXAttribute');
    // A property whose name is worked out, obj['con' + …], stands where a plain one would, as the property or the key of something computed.
    const computedKey = !isName && !!name && !!near!.computed && /^(property|key)$/.test(key);
    if (property ? near!.type !== 'MethodDefinition' : computedKey) { if (BACK.test(name)) add(n, computer(name)); if (AS_HTML.test(name)) add(n, asHtml(name)); }
    else if (!property && !/^(id|label|imported|exported)$/.test(key) && (n.type === 'Identifier' || key === 'object' || /^[A-Z]/.test(name)) && (COMPUTER.test(name) || LOADS.test(name))) used.push({ name, n, up });

    for (const [k, v] of Object.entries(n)) for (const x of Array.isArray(v) ? v : [v]) if (typeof (x as Node | null)?.type === 'string') walk(x as Node, [...up, n], k);
  };
  walk(program, [], '');
  for (const { name, n, up } of used) if (!up.some(x => own.get(x)?.includes(name))) add(n, LOADS.test(name) ? loads(name) : computer(name));
  return out;
}
