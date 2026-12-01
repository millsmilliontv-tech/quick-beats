import { TopBar, pickFiles } from './App';
import { Icon } from './icons';
import { beats, connectDrive, driveState, isIOS, iosTipSeen, dismissIosTip, loadRequests, playDemoBeat, project, projects, requests, samples, startProject, tab, openProject } from '../state';
import { licenseStatus } from '../lib/beatfiles';
import { StatusBadge } from './Beats';

export function DriveCard() {
  const st = driveState.value;
  if (st === 'connected') return null;
  return (
    <div class="card hl" data-testid="drive-card">
      <h2>Connect Google Drive</h2>
      {st === 'no-client' ? (
        <>
          <p class="muted small">One-time setup (about 5 minutes) so finished beats land in Drive for Sage. Follow SETUP_GOOGLE.md, then paste your OAuth client ID in Settings.</p>
          <button class="primary" onClick={() => (tab.value = 'settings')}>
            Open Settings
          </button>
        </>
      ) : (
        <>
          <p class="muted small">{st === 'needs-auth' ? 'Google sign-in expired. Uploads wait until you reconnect.' : 'Beats upload to My Drive / Sage Music.'}</p>
          <button class="primary" onClick={connectDrive}>
            {st === 'needs-auth' ? 'Reconnect Drive' : 'Connect Google Drive'}
          </button>
        </>
      )}
    </div>
  );
}

export function Home() {
  const empty = samples.value.length === 0;
  const missingLic = beats.value.filter((b) => ['missing', 'partial'].includes(licenseStatus(b)));
  const cur = project.value;
  return (
    <>
      <TopBar title="">
        <span class="logo grow" style={{ fontSize: '20px' }}>
          Quick Beats
        </span>
        {driveState.value === 'connected' && (
          <span class="badge ok" data-testid="drive-connected">
            Drive connected
          </span>
        )}
      </TopBar>
      <main>
        <DriveCard />
        {isIOS() && !iosTipSeen.value && (
          <div class="card">
            <h2>iPhone tip</h2>
            <p class="small muted">
              In Splice: Download › Save to Files. Then tap Import and open <b>On My Device › Splice › Samples</b> (go back one level if Files opens iCloud Drive). For the most reliable audio, use Quick Beats in a Safari tab.
            </p>
            <button onClick={dismissIosTip}>Got it</button>
          </div>
        )}
        {empty && (
          <div class="card">
            <h2>Hear it first</h2>
            <p class="small muted">Plays a beat made from built-in synth sounds (not Splice), so you can try everything right away.</p>
            <button class="primary big" onClick={playDemoBeat} data-testid="demo-beat">
              <span class="row" style={{ justifyContent: 'center' }}>
                <Icon n="play" fill /> Play a demo beat
              </span>
            </button>
          </div>
        )}
        <div class="row">
          <button class="primary grow" style={{ minHeight: '56px' }} onClick={() => startProject()} data-testid="new-beat">
            New beat
          </button>
          <button class="grow" style={{ minHeight: '56px' }} onClick={pickFiles} data-testid="import">
            Import sounds
          </button>
        </div>
        {cur && (
          <div class="item" style={{ marginTop: '10px' }} onClick={() => openProject(cur)} role="button">
            <div class="grow">
              <div class="t ellip">Continue: {cur.name}</div>
              <div class="s">
                {cur.tracks.length} tracks · {cur.bpm} BPM{cur.requestId ? ' · for request' : ''}
              </div>
            </div>
            <span class="iconbtn">
              <Icon n="build" />
            </span>
          </div>
        )}

        <div class="sec row">
          <span class="grow">Requests from Sage</span>
          {driveState.value === 'connected' && (
            <button class="chip ghost" onClick={() => loadRequests(true)}>
              Refresh
            </button>
          )}
        </div>
        {driveState.value !== 'connected' ? (
          <p class="small muted">Connect Drive to see requests Sage drops in Sage Music/Requests.</p>
        ) : requests.value.length === 0 ? (
          <p class="small muted">No open requests.</p>
        ) : (
          <div class="list" data-testid="requests">
            {requests.value.map((r) => (
              <div class="card" key={r.id} style={{ marginBottom: 0 }}>
                <div class="t" style={{ fontWeight: 700 }}>
                  {r.videoTitle}
                </div>
                <div class="row wrap small muted" style={{ margin: '4px 0 8px' }}>
                  <span class="badge acc">{r.lengthSec}s</span>
                  {r.mood.map((m) => (
                    <span class="badge" key={m}>
                      {m}
                    </span>
                  ))}
                  {r.bpmMin && (
                    <span class="badge">
                      {r.bpmMin}–{r.bpmMax ?? r.bpmMin} BPM
                    </span>
                  )}
                  {r.due && <span class="badge warn">due {String(r.due).slice(0, 10)}</span>}
                </div>
                {r.notes && <p class="small muted" style={{ margin: '0 0 8px' }}>{r.notes}</p>}
                <button class="primary" onClick={() => startProject(r)}>
                  Build for this request
                </button>
              </div>
            ))}
          </div>
        )}

        {missingLic.length > 0 && (
          <div class="card" style={{ marginTop: '12px' }} onClick={() => (tab.value = 'beats')} role="button">
            <b>{missingLic.length}</b> beat{missingLic.length > 1 ? 's' : ''} still need a Splice certificate <span class="muted">› Beats</span>
          </div>
        )}

        {beats.value.length > 0 && <div class="sec">Recent beats</div>}
        <div class="list">
          {beats.value.slice(0, 4).map((b) => (
            <div class="item" key={b.id} onClick={() => (tab.value = 'beats')} role="button">
              <div class="grow">
                <div class="t ellip">{b.name}</div>
                <div class="s">
                  {Math.round(b.lengthSec)}s · {b.bpm} BPM · <StatusBadge s={b.driveStatus} />
                </div>
              </div>
            </div>
          ))}
        </div>
        {projects.value.length > 1 && (
          <>
            <div class="sec">Projects</div>
            <div class="list">
              {projects.value
                .filter((p) => p.id !== cur?.id)
                .slice(0, 6)
                .map((p) => (
                  <div class="item" key={p.id} onClick={() => openProject(p)} role="button">
                    <div class="grow">
                      <div class="t ellip">{p.name}</div>
                      <div class="s">
                        {p.tracks.length} tracks · {p.bpm} BPM {p.beatId ? '· finished' : ''}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </>
        )}
      </main>
    </>
  );
}
