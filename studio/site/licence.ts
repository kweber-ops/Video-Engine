// Which licence a part from 21st.dev has. Only these three may be used, everything else is refused.
export type Licence = 'MIT' | 'MIT-0' | 'Apache-2.0';
const ALLOWED = new Map<string, Licence>([['mit', 'MIT'], ['mit-0', 'MIT-0'], ['apache-2.0', 'Apache-2.0']]);

/** What the page of a part says, word for word. Two lines are no answer: the second one may come out of the description. */
export function licenceLine(markdown: string): string | null {
  const lines = markdown.match(/^- License: .*$/gm) ?? [];
  return lines.length === 1 ? lines[0]!.slice('- License: '.length).trim() : null;
}
export const licenceOf = (markdown: string): Licence | null => ALLOWED.get(licenceLine(markdown)?.toLowerCase() ?? '') ?? null;
