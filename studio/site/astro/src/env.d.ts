/// <reference types="astro/client" />
// Three files that studio/site/build.ts writes for each film. See astro.config.ts.
declare module 'studio:page' { const data: import('../../data.ts').SiteData; export default data; }
declare module 'studio:film' { export const film: import('../../../engine/types.ts').Film; export const scenes: import('../../../engine/types.ts').Scene[]; }
declare module 'studio:parts' { export const parts: Record<string, (props: Record<string, unknown>) => unknown>; }
