// The studio page begins here.
import { createRoot } from 'react-dom/client';
import type { Start } from '../server/contract.ts';
import { App } from './app.tsx';
import './film.ts';
import { connect, get, subscribe } from './store.ts';
import { wear } from './theme.ts';
import './theme.css';

declare global { interface Window { studio: Start } }

const root = createRoot(document.getElementById('root')!);
let ready = false;
/** Nothing is shown before the fonts are there, otherwise every line would jump. A slow font does not hold up the page for long. */
async function dress(): Promise<void> {
  const { state } = get(); if (!state) { if (get().refusal) root.render(<App />); return; }
  document.title = [state.script.title, state.folder, 'studio'].filter(Boolean).join(', ');
  const worn = wear(state.brand, state.urls); if (ready) return;
  await Promise.race([worn, new Promise(r => setTimeout(r, 1000))]); if (!ready) { ready = true; root.render(<App />); }
}
subscribe(() => void dress());
connect(window.studio);
