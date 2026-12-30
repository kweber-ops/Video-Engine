import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

/** Reads only the heads of the MP4 boxes. Instagram, Facebook and YouTube ask for `moov` first and for no edit list (`elst`). */
export function mp4Layout(file: string): { moovFirst: boolean; editList: boolean } {
  const fd = openSync(file, 'r'), head = Buffer.alloc(16), top: string[] = [];
  let editList = false;
  const walk = (from: number, to: number, depth: number): void => {
    for (let at = from; at + 8 <= to;) {
      readSync(fd, head, 0, 16, at);
      const type = head.toString('latin1', 4, 8), short = head.readUInt32BE(0);
      const size = short === 1 ? Number(head.readBigUInt64BE(8)) : short === 0 ? to - at : short, skip = short === 1 ? 16 : 8;
      if (size < skip) throw new Error(`Broken MP4 box "${type}" at ${at} in ${file}`);
      if (depth === 0) top.push(type);
      if (type === 'elst') editList = true;
      if (type === 'moov' || type === 'trak' || type === 'edts') walk(at + skip, at + size, depth + 1);
      at += size;
    }
  };
  try { walk(0, fstatSync(fd).size, 0); } finally { closeSync(fd); }
  return { moovFirst: top.includes('moov') && top.indexOf('moov') < top.indexOf('mdat'), editList };
}
