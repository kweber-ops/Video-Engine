// The twelve roles. Each one has a colour mark that is the same everywhere, and its name always stands beside it or in its tooltip.
import type { Role, StudioEvent } from '../project/events.ts';

export const ROLES: Record<Role, { color: string; does: string }> = {
  scenes: { color: '#b06af1', does: 'the plan of the film' }, shots: { color: '#cc83b3', does: 'pictures and renderings' },
  type: { color: '#e0a450', does: 'texts in the picture' }, cuts: { color: '#63e8ff', does: 'where a scene ends' },
  motion: { color: '#e76601', does: 'how things arrive and where they stand' }, sound: { color: '#f9d106', does: 'effects, music and volume' },
  voice: { color: '#fdf3e0', does: 'spoken lines and when they start' }, camera: { color: '#159d7c', does: 'where the picture looks' },
  color: { color: '#ff4978', does: 'colours of the brand kit' }, rhythm: { color: '#b0fe8f', does: 'beat and time to read' },
  code: { color: '#a5b5eb', does: 'the files of the scenes' }, review: { color: '#48db9f', does: 'notes, checks and approvals' },
};
export const ROLE_NAMES = Object.keys(ROLES) as Role[];

/** A role is at work if it has changed something in the last two minutes. */
const RECENT = 120_000;
export const recent = (e: StudioEvent, now: number): boolean => now - Date.parse(e.at) < RECENT;

/** "15 s ago", "3 min ago", then hours and days. */
export function ago(at: string, now: number): string {
  const s = Math.max(0, (now - Date.parse(at)) / 1000);
  return s < 60 ? `${Math.max(1, Math.round(s))} s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86_400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} days ago`;
}
