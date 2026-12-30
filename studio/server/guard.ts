// Decides who gets an answer. Any web page can send requests to a program on this computer, and in a home network any device can.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIPv4 } from 'node:net';

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';                                  // without those that look alike, because somebody may have to type it
/** Five bits for each letter. */
export const newToken = (length: number): string => Array.from(randomBytes(length), b => LETTERS[b % 32]).join('');
/** Something that shows that somebody was let in, but does not give away the token itself. */
export const passFor = (token: string, what: string): string => createHmac('sha256', token).update(what).digest('base64url').slice(0, 22);
const digest = (t: string): Buffer => createHash('sha256').update(t).digest();
/** Takes the same time, no matter how much of it is right. */
export const isSame = (given: unknown, real: string): boolean => typeof given === 'string' && timingSafeEqual(digest(given), digest(real));

/** The path of an address as it was sent, or null if a part of it leads somewhere else than it says. `new URL()` would quietly turn /files/demo/../../package.json into /package.json. */
export function pathOf(url = ''): string | null {
  const path = url.split(/[?#]/)[0]!;
  if (path[0] !== '/') return null;
  try { return path.slice(1).split('/').map(decodeURIComponent).every((p, i, all) => (p || i === all.length - 1) && p !== '.' && p !== '..' && !/[\\/\0]/.test(p)) ? path : null; } catch { return null; }
}

/** Another web page can give this computer a name of its own and would then count as the same page. A number cannot be faked like that, and a phone uses the number of this computer. */
export function isOurName(req: IncomingMessage, phone: boolean): boolean {
  const name = (req.headers.host ?? '').replace(/:\d+$/, '');
  return name === 'localhost' || name === '127.0.0.1' || (phone && isIPv4(name));
}

/** The browser that photographs the product carries this in its name. In the studio everything that is clicked and typed counts as done by the person, so it is not let in, no matter which page has sent it there. */
export const PHOTOGRAPHER = 'StudioPhotographer';
export const isPhotographer = (req: IncomingMessage): boolean => (req.headers['user-agent'] ?? '').includes(PHOTOGRAPHER);

/** Our own page, or a person who opens the studio. A program on another port of this computer is "same-site", and that is not enough. */
export function isOurPage(req: IncomingMessage, path: string): boolean {
  const site = req.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none' || (path === '/' && req.headers['sec-fetch-mode'] === 'navigate');
}

/** For everything that changes something. A browser always says from which page a change comes. */
export const mayWrite = (req: IncomingMessage, token: string): boolean =>
  (req.headers.origin === undefined || req.headers.origin === `http://${req.headers.host}`) && isSame(req.headers['x-studio-token'], token);
