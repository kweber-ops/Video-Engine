import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {KnowledgeApp, type KnowledgeAppView} from './KnowledgeApp';
import {question} from './data';

// Starts the demo app in the browser. Its states by address: ?view=sources|ask|answer&q=...
const params = new URLSearchParams(window.location.search);
const initialView = (params.get('view') as KnowledgeAppView) || 'ask';
const initialQuery = params.get('q') ?? (initialView === 'ask' ? '' : question);
const staticShot = params.has('shot');

const App: React.FC = () => {
  const [view, setView] = useState<KnowledgeAppView>(initialView);
  const [query, setQuery] = useState(initialQuery);
  return (
    <KnowledgeApp
      view={view}
      query={query}
      inputFocused={view === 'ask'}
      showCaret={staticShot && view === 'ask'}
      onQueryChange={staticShot ? undefined : setQuery}
      onSubmit={() => setView('answer')}
      onNavigate={setView}
    />
  );
};

createRoot(document.getElementById('root')!).render(<App />);
