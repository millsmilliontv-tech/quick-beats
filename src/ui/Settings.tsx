import { useState } from 'preact/hooks';
import { TopBar } from './App';
import * as S from '../state';
import * as drive from '../lib/drive';
import { stretchEngine } from '../lib/audio/stretch';
import { APP_VERSION } from '../lib/beatfiles';

const REPO = 'https://github.com/millsmilliontv-tech/quick-beats';

export function Settings() {
  const [cid, setCid] = useState(drive.getClientId());
  const [scope, setScope] = useState(drive.getScopeMode());
  const [moodText, setMoodText] = useState(S.moods.value.join(', '));
  const st = S.driveState.value;
  return (
    <>
      <TopBar title="Settings" />
      <main>
        <div class="card">
          <h2>Google Drive</h2>
          <p class="small muted" style={{ marginTop: 0 }}>
            Status:{' '}
            <b data-testid="drive-state">{{ 'no-client': 'not set up', disconnected: 'not connected', connected: 'Drive connected', 'needs-auth': 'sign-in expired' }[st]}</b>
          </p>
          <label class="lbl" for="cid">
            OAuth client ID (from Google Cloud: see{' '}
            <a href={`${REPO}/blob/main/SETUP_GOOGLE.md`} target="_blank" rel="noopener">
              SETUP_GOOGLE.md
            </a>
            )
          </label>
          <input id="cid" type="text" placeholder="1234…apps.googleusercontent.com" value={cid} onInput={(e) => setCid(e.currentTarget.value)} autoComplete="off" spellcheck={false} />
          <div class="lbl" style={{ marginTop: '10px' }}>
            Access
          </div>
          <div class="seg">
            <button class={scope === 'standard' ? 'on' : ''} onClick={() => setScope('standard')}>
              Standard
            </button>
            <button class={scope === 'full' ? 'on' : ''} onClick={() => setScope('full')}>
              Full Drive
            </button>
          </div>
          <p class="small muted">
            Standard = the app's own files + read-only (it can read Sage's requests and marks them fulfilled with a small status file). Full Drive also lets it edit Sage's request files in place.
          </p>
          <div class="row wrap">
            <button
              class="primary"
              onClick={() => {
                const v = cid.trim();
                if (v && !/\.apps\.googleusercontent\.com$/.test(v)) {
                  S.toast('That does not look like a Web client ID (…apps.googleusercontent.com)');
                  return;
                }
                drive.setClientId(v);
                drive.setScopeMode(scope);
                S.refreshDriveState();
                if (v) S.connectDrive();
                else S.toast('Saved');
              }}
              data-testid="save-connect"
            >
              Save & connect
            </button>
            {st !== 'no-client' && st !== 'disconnected' && (
              <button
                onClick={() => {
                  drive.disconnect();
                  S.refreshDriveState();
                  S.toast('Disconnected');
                }}
              >
                Disconnect
              </button>
            )}
          </div>
        </div>

        <div class="card">
          <h2>Clean-up</h2>
          <label class="row">
            <span class="grow">Delete source loops from the phone after a beat is safely in Drive (15s undo)</span>
            <button class={S.autoDelete.value ? 'on' : ''} aria-pressed={S.autoDelete.value} onClick={() => S.setSetting('autoDelete', !S.autoDelete.value)} data-testid="auto-delete">
              {S.autoDelete.value ? 'On' : 'Off'}
            </button>
          </label>
          <p class="small muted">The beat keeps every sample's original filename, so reopening shows exactly what to re-download and relinks it automatically.</p>
        </div>

        <div class="card">
          <h2>Mood tags</h2>
          <input type="text" value={moodText} onInput={(e) => setMoodText(e.currentTarget.value)} aria-label="Mood tags, comma separated" />
          <button
            style={{ marginTop: '8px' }}
            onClick={() => {
              const list = moodText.split(',').map((m) => m.trim().toLowerCase()).filter(Boolean);
              if (list.length) S.setSetting('moods', [...new Set(list)]);
              S.toast('Moods saved');
            }}
          >
            Save moods
          </button>
        </div>

        <div class="card">
          <h2>Help</h2>
          <ul class="small" style={{ paddingLeft: '18px', margin: 0 }}>
            <li>Android: install (Chrome menu › Add to Home screen) so Quick Beats appears in Splice's Share menu.</li>
            <li>iPhone: in Splice, Download › Save to Files, then Import here from On My Device › Splice › Samples. Safari tab use is most reliable for audio.</li>
            <li>
              Docs:{' '}
              <a href={REPO} target="_blank" rel="noopener">
                README
              </a>
            </li>
          </ul>
          <button style={{ marginTop: '8px' }} onClick={() => { S.onboarded.value = false; }}>
            Show intro again
          </button>
        </div>
        <p class="small muted">
          Quick Beats {APP_VERSION} · stretch engine: {stretchEngine() || 'not used yet'}
        </p>
      </main>
    </>
  );
}
