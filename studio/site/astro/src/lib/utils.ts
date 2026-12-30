import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Own } from '../../../data.ts';
import { COMPOUND } from '../../../geometry.ts';

/** Joins classes; of two that say the same, the last one counts. Almost every part from 21st.dev expects this under "@/lib/utils". */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));

/** A text as HTML in which short compounds such as "KI-Anbieter" stay on one line, with the mark that follows them and what a no-break space ties to them. Browsers break after every hyphen. */
export const whole = (text: string, most = 16): string => text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/(?<![\p{L}-])(?:\S+\u00a0)*(\p{L}+(?:-\p{L}+)+)(?![\p{L}-])[.,:!?…]*/gu, (all, word: string) => (word.length < most ? `<span class="whitespace-nowrap">${all}</span>` : all));
/** The same for a headline. Its letters are so large that a phone has room for very short ones only. */
export const head = (text: string): string => whole(text, COMPOUND);

/** A headline on which the text goes on in the same line needs a full stop. Without one it keeps a line of its own. */
export const ends = (title: string): boolean => /[.?!:…]$/.test(title);

/** The ground of a section, and the grounds of the sections beside it into which it melts. */
export const own = (x: Partial<Own>): string => (['wide', 'tall'] as const).flatMap(w => (['ground', 'above', 'below'] as const).flatMap(k => (x[k] ? [`--${w}-${k}:${x[k][w]}`] : []))).join(';');
