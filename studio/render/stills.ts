// The still of a scene: the picture that a person approves before anything moves, and that later pictures are compared with.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Format } from '../engine/types.ts';
import { replaceFiles } from '../project/events.ts';
import { filmFor } from '../project/film.ts';
import { StudioError } from '../project/paths.ts';
import type { Project } from '../project/read.ts';
import { withStage } from './browser.ts';
import { sceneOf } from './look.ts';
import { compare, outdated, type Difference } from './sheet.ts';

export const stillFile = (p: Project, scene: string, format: Format): string => join(p.dir, 'stills', `${scene}.${format}.png`);

/** Draws the still of every scene, or of one. A file changes only if the picture looks different, so that an approval stays valid when nothing happened. */
export async function drawStills(p: Project, o: { format?: Format; scene?: string }): Promise<{ scene: string; format: Format; file: string; changed: boolean }[]> {
  const ids = scenesOf(p, o.scene), list: { scene: string; format: Format; file: string; png: Buffer }[] = [];
  for (const format of o.format ? [o.format] : ['tall', 'wide'] as const) (await picturesOf(p, format, ids)).forEach((png, i) => { list.push({ scene: ids[i]!, format, file: stillFile(p, ids[i]!, format), png }); });
  const changed = await outdated(list); mkdirSync(join(p.dir, 'stills'), { recursive: true });
  await replaceFiles(list.filter((_, i) => changed[i]).map((x): [string, Buffer] => [x.file, x.png]));
  return list.map(({ png: _, ...still }, i) => ({ ...still, changed: changed[i]! }));
}

/** How far a scene is from its still now. */
export const compareStill = async (p: Project, scene: string, format: Format): Promise<Difference> => (await compareStills(p, [scene], format))[0]!;

/** The same for several scenes of one format, with one browser. The answers have the order of `scenes`. */
export async function compareStills(p: Project, scenes: string[], format: Format): Promise<Difference[]> {
  const ids = scenes.flatMap(s => scenesOf(p, s)), none = ids.find(id => !existsSync(stillFile(p, id, format)));
  if (none) throw new StudioError('no-still', `There is no still of scene ${none} for ${format} yet (stills/${none}.${format}.png).`, `npx studio stills ${p.film}`);
  const now = await picturesOf(p, format, ids);
  return compare(ids.map((id, i) => [readFileSync(stillFile(p, id, format)), now[i]!]));
}

/** The scenes that can be drawn. A scene without a file is only planned, so it has no still yet. */
function scenesOf(p: Project, scene?: string): string[] {
  const film = filmFor(p, p.script.lang), all = scene === undefined ? film.scenes.map(s => s.id) : [sceneOf(film, scene).id], ids = all.filter(id => p.scenes[id]);
  if (!ids.length) throw new StudioError('scene-no-file', `${scene === undefined ? `The film "${p.film}" has no scene file yet` : `scenes/${scene}.js does not exist yet`}, so there is nothing to draw.`, `Write projects/${p.film}/scenes/${all[0] ?? 's01'}.js first.`);
  return ids;
}

/** The moment of the still of each scene, in the main language and at full size. All with one browser. */
function picturesOf(p: Project, format: Format, ids: string[]): Promise<Buffer[]> {
  const film = filmFor(p, p.script.lang), scenes = Object.fromEntries(Object.entries(p.scenes).filter(([id]) => id === 'shared' || ids.includes(id)));
  return withStage({ ...p, scenes }, { lang: p.script.lang, format }, async ([s]) => {
    const out: Buffer[] = []; for (const id of ids) out.push(await s!.png(sceneOf(film, id).still)); return out;
  });
}
