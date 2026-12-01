import { tab, toasts, busy, onboarded, certReview, beats, handleFiles, type Tab } from '../state';
import { Icon } from './icons';
import { Home } from './Home';
import { Sounds } from './Sounds';
import { Build } from './Build';
import { Beats, CertReviewSheet } from './Beats';
import { Settings } from './Settings';
import { Onboarding } from './Onboarding';
import { licenseStatus } from '../lib/beatfiles';

let fileInput: HTMLInputElement | null = null;
/** Open the multi-file picker (audio + certificate PDFs). */
export function pickFiles() {
  fileInput?.click();
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'sounds', label: 'Sounds', icon: 'sounds' },
  { id: 'build', label: 'Build', icon: 'build' },
  { id: 'beats', label: 'Beats', icon: 'beats' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export function App() {
  const t = tab.value;
  const needLicense = beats.value.some((b) => ['missing', 'partial'].includes(licenseStatus(b)));
  return (
    <>
      <input
        id="file-input"
        type="file"
        multiple
        accept="audio/*,.wav,.aif,.aiff,.mp3,.flac,.m4a,application/pdf,.pdf"
        style={{ display: 'none' }}
        ref={(el) => { fileInput = el; }}
        onChange={(e) => {
          const el = e.currentTarget;
          const files = [...(el.files || [])];
          el.value = '';
          handleFiles(files);
        }}
      />
      {t === 'home' && <Home />}
      {t === 'sounds' && <Sounds />}
      {t === 'build' && <Build />}
      {t === 'beats' && <Beats />}
      {t === 'settings' && <Settings />}
      <nav class="tabs" aria-label="Main">
        {TABS.map((x) => (
          <button key={x.id} class={t === x.id ? 'active' : ''} onClick={() => (tab.value = x.id)} aria-current={t === x.id ? 'page' : undefined} data-tab={x.id}>
            <Icon n={x.icon} />
            {x.label}
            {x.id === 'beats' && needLicense && <span class="dot" aria-label="certificates missing" />}
          </button>
        ))}
      </nav>
      <div class="toasts" role="status" aria-live="polite">
        {toasts.value.map((x) => (
          <div class="toast" key={x.id}>
            <span class="grow">{x.text}</span>
            {x.action && (
              <button
                onClick={() => {
                  x.action!.run();
                  toasts.value = toasts.value.filter((y) => y.id !== x.id);
                }}
              >
                {x.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
      {certReview.value && <CertReviewSheet />}
      {busy.value && (
        <div class="busy" role="alert" aria-busy="true">
          <div>
            <div class="spin" />
            {busy.value}
          </div>
        </div>
      )}
      {!onboarded.value && <Onboarding />}
    </>
  );
}

export function TopBar({ title, children }: { title: string; children?: any }) {
  return (
    <header class="topbar">
      {title && <h1>{title}</h1>}
      {children}
    </header>
  );
}
