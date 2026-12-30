import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins classes; of two that say the same, the last one counts. Almost every part from 21st.dev expects this under "@/lib/utils". */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));

/** A text as HTML in which short compounds such as "KI-Anbieter" stay on one line. Browsers break after every hyphen. */
export const whole = (text: string): string => text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/(?<![\p{L}-])\p{L}+(?:-\p{L}+)+(?![\p{L}-])/gu, w => (w.length < 16 ? `<span class="whitespace-nowrap">${w}</span>` : w));
