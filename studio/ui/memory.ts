// What comes back by itself. VS Code sends the tab to the start page whenever its task runs, so this page may begin again at any moment.
// 'local' is for the next visit: film, second, selection, view. 'session' is for this tab: changes that are not written yet, the steps for undo, half typed text.
type Where = 'local' | 'session';
const storage = (w: Where): Storage => (w === 'local' ? localStorage : sessionStorage);

/** null forgets it. */
export function keep(where: Where, key: string, value: unknown): void {
  try { if (value === null) storage(where).removeItem(`studio ${key}`); else storage(where).setItem(`studio ${key}`, JSON.stringify(value)); } catch { /* a private window keeps nothing */ }
}
export function kept<T>(where: Where, key: string): T | null {
  try { return JSON.parse(storage(where).getItem(`studio ${key}`) ?? 'null') as T | null; } catch { return null; }
}
/** Where a person was in a film. */
export interface Spot { t: number; selected: string | null }
