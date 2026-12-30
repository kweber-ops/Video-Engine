// Runs in the browser: loads scene files and says which line is broken.
import { FilmError } from '../engine/error.ts';
import type { Scene } from '../engine/types.ts';

export interface SceneIssue { scene: string; message: string; code: string; line?: number; column?: number; t?: number }

export async function loadScenes(urls: Record<string, string>): Promise<{ scenes: Scene[]; issues: SceneIssue[] }> {
  const scenes: Scene[] = [], issues: SceneIssue[] = [];
  await Promise.all(Object.entries(urls).map(async ([id, url]) => {
    try {
      const m = await import(/* @vite-ignore */ url) as { default?: Partial<Scene> };
      if (m.default?.id !== id || typeof m.default.draw !== 'function') throw new FilmError('scene-shape', `The file has to end in: export default { id: '${id}', draw(t, k) { … } }`, id);
      scenes.push(m.default as Scene);
    } catch (e) { issues.push(issueOf(e, id)); }
  }));
  return { scenes, issues };
}

/** Scene, line and second of an error that came out of a scene, or out of what the scenes share. */
export function issueOf(e: unknown, scene = ''): SceneIssue {
  const x = e as Partial<FilmError> & { message?: string; stack?: string; t?: number; scene?: string }, at = /scenes\/(s\d\d|shared)\.js[^\s):]*:(\d+):(\d+)/.exec(x.stack ?? '');
  return { scene: at?.[1] === 'shared' ? 'shared' : x.scene ?? at?.[1] ?? scene, message: x.message ?? String(e), code: x.code ?? 'scene-error', ...(at ? { line: +at[2]!, column: +at[3]! } : {}), ...(x.t === undefined ? {} : { t: x.t }) };
}
