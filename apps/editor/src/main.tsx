import { createRoot } from 'react-dom/client';
import { loadExample } from './host.ts';
import { EditorStore } from './store.ts';
import { App } from './ui/App.tsx';
import './style.css';

const root = createRoot(document.getElementById('app')!);
root.render(<p className="loading">Opening your project</p>);
// Ask the browser not to clear projects when space runs low. It may refuse, so the project file stays the real backup.
void navigator.storage?.persist?.().catch(() => {});
root.render(<App store={await EditorStore.start(loadExample)} />);
