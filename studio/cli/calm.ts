// How often the command line says the same thing again.

/** An export counts its pictures every two seconds, so that nobody thinks it stands still. Whoever watches a terminal sees each of these lines.
 *  A program that keeps all it reads, and has to read it later, gets a line that only counts on or only repeats itself once in 20 seconds. */
export function calm(write: (line: string) => void, terminal: boolean, now: () => number = Date.now): (line: string) => void {
  let last = '', at = 0;
  return line => {
    const same = line.replace(/^\s*\d+(?=%? of )/, '#'), time = now(); if (!terminal && same === last && time - at < 20_000) return;
    last = same; at = time; write(line);
  };
}
