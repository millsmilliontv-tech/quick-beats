import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { boot, takeSharedFiles } from './state';
import { installAudioLifecycle } from './lib/audio/context';

installAudioLifecycle();
render(<App />, document.getElementById('app')!);
boot();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e));
  // When the SW finishes a share while the app is open, it posts a message: pick the files up.
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'shared') takeSharedFiles();
  });
}
