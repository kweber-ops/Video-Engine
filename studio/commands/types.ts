// What a command is. The command line, the tools of the assistants and the studio page all start the same ones.
import type { z } from 'zod';
import type { Who } from '../project/events.ts';

export interface Ctx { root: string; who: Who; say(line: string): void; signal?: AbortSignal }
export interface Picture { path: string; caption: string }
export interface Result { ok: boolean; text: string; data?: unknown; pictures?: Picture[] }

export interface Command<I = any> {
  name: string; title: string;
  short?: string;                                                                 // two or three words: what the chat of an assistant shows while it uses the tool
  about: string;                                                                  // what it does, when to use it, what comes back. Both assistants and `studio help` show it
  input: z.ZodObject;
  args: string[];                                                                 // inputs that may stand without a name on the command line, in this order
  writes: boolean;
  tool: boolean;                                                                  // false: only on the command line
  words?(words: string[], options: Record<string, unknown>, root: string): unknown;           // own reading of the command line
  run(input: I, ctx: Ctx): Promise<Result>;
}
