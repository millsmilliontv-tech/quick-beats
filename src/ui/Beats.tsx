import { useState } from 'preact/hooks';
import { TopBar, pickFiles } from './App';
import { Icon } from './icons';
import * as S from '../state';
import type { BeatRecord, DriveStatus } from '../lib/model';
import { licenseStatus } from '../lib/beatfiles';
import { SPLICE_LIMITS, SPLICE_YOUR_SOUNDS, batches } from '../lib/license';
import { kick } from '../lib/sync';

export function StatusBadge({ s }: { s: DriveStatus }) {
  const label = { local: 'on phone', queued: 'waiting to upload', uploading: 'uploading…', 'in-drive': 'in Drive', 'needs-auth': 'reconnect Drive', error: 'upload failed: retrying' }[s];
  const cls = { local: '', queued: 'warn', uploading: 'warn', 'in-drive': 'ok', 'needs-auth': 'bad', error: 'bad' }[s];
  return (
    <span class={'badge ' + cls} data-testid="drive-status" data-status={s}>
      {label}
    </span>
  );
}

function LicBadge({ b }: { b: BeatRecord }) {
  const st = licenseStatus(b);
  const need = b.samples.filter((s) => !s.demo);
  const c = need.filter((s) => b.covered[s.originalName]).length;
  const map = { complete: ['ok', 'licensed'], partial: ['warn', `license ${c}/${need.length}`], missing: ['bad', 'needs certificate'], 'not-needed': ['ok', 'no samples to license'] } as const;
  return (
    <span class={'badge ' + map[st][0]} data-testid="license-status" data-status={st}>
      {map[st][1]}
    </span>
  );
}

export function Beats() {
  const [open, setOpen] = useState<string | null>(null);
  const list = S.beats.value;
  const needBeats = list.filter((b) => ['missing', 'partial'].includes(licenseStatus(b)));
  const needSamples = new Set(needBeats.flatMap((b) => b.samples.filter((s) => !s.demo && !b.covered[s.originalName]).map((s) => s.originalName)));
  return (
    <>
      <TopBar title="Beats & licenses">
        <button onClick={pickFiles} data-testid="import-cert">
          Add certificate
        </button>
      </TopBar>
      <main>
        <div class={'card' + (needBeats.length ? ' hl' : '')} data-testid="license-dashboard">
          <h2>License dashboard</h2>
          {needBeats.length ? (
            <p class="small" style={{ margin: 0 }}>
              <b>{needBeats.length}</b> beat{needBeats.length > 1 ? 's' : ''} and <b>{needSamples.size}</b> sample{needSamples.size > 1 ? 's' : ''} still need a Splice certificate.
            </p>
          ) : (
            <p class="small muted" style={{ margin: 0 }}>
              {list.length ? 'Every beat is covered.' : 'Finished beats show up here.'}
            </p>
          )}
        </div>
        {S.driveState.value !== 'connected' && list.some((b) => b.driveStatus !== 'in-drive') && (
          <div class="card">
            <p class="small" style={{ marginTop: 0 }}>
              Beats are saved on this phone and will upload when Drive is connected.
            </p>
            <button class="primary" onClick={S.driveState.value === 'no-client' ? () => (S.tab.value = 'settings') : S.connectDrive}>
              {S.driveState.value === 'no-client' ? 'Set up Drive' : 'Connect Drive'}
            </button>
          </div>
        )}
        <div class="list">
          {list.map((b) => (
            <div class="card" key={b.id} style={{ marginBottom: 0 }} data-testid="beat" data-name={b.name}>
              <div class="row" onClick={() => setOpen(open === b.id ? null : b.id)} role="button" aria-expanded={open === b.id}>
                <div class="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }} class="ellip">
                    {b.name}
                  </div>
                  <div class="row wrap small muted" style={{ marginTop: '4px', gap: '4px' }}>
                    <span>
                      {new Date(b.createdAt).toLocaleDateString()} · {Math.round(b.lengthSec)}s · {b.bpm} BPM
                    </span>
                    <StatusBadge s={b.driveStatus} />
                    <LicBadge b={b} />
                  </div>
                </div>
                <span class="iconbtn">{open === b.id ? '▴' : '▾'}</span>
              </div>
              {open === b.id && <BeatDetail b={b} />}
            </div>
          ))}
        </div>
      </main>
    </>
  );
}

function BeatDetail({ b }: { b: BeatRecord }) {
  const need = b.samples.filter((s) => !s.demo);
  const uncovered = need.filter((s) => !b.covered[s.originalName]);
  const groups = batches(uncovered.length ? uncovered : need);
  const p = S.projects.value.find((x) => x.id === b.projectId);
  return (
    <div style={{ marginTop: '10px' }} class="stack">
      {b.driveStatus !== 'in-drive' && b.driveError && <p class="small status-error">{b.driveError}</p>}
      {(b.driveStatus === 'error' || b.driveStatus === 'needs-auth') && (
        <button onClick={() => (b.driveStatus === 'needs-auth' ? S.connectDrive() : kick())}>{b.driveStatus === 'needs-auth' ? 'Reconnect Drive' : 'Retry now'}</button>
      )}
      {b.drivePath && <div class="small muted">Drive: {b.drivePath}</div>}
      {b.moods.length > 0 && <div class="chips">{b.moods.map((m) => <span class="badge" key={m}>{m}</span>)}</div>}

      {need.length > 0 && (
        <div class="card" style={{ background: 'var(--bg3)' }} data-testid="get-certificate">
          <h2>Get certificate {uncovered.length ? '' : '(done)'}</h2>
          <ol class="small" style={{ paddingLeft: '18px', margin: '0 0 8px' }}>
            <li>Copy the sample names.</li>
            <li>
              Open Splice in the browser (Library › Sounds). Select these samples and choose <b>Generate Certified License</b>. Not available in the Splice phone app.
            </li>
            <li>Splice downloads the PDF and emails you a copy. Share that PDF to Quick Beats (or tap Add certificate).</li>
          </ol>
          <p class="small muted">
            Splice limits: up to {SPLICE_LIMITS.perPdf} samples per PDF (older docs say 25), {SPLICE_LIMITS.per24h} licenses per 24 hours. Batches of {SPLICE_LIMITS.safeBatch} below to be safe.
          </p>
          {groups.map((g, i) => (
            <div key={i} style={{ marginTop: '8px' }}>
              <button class="primary" style={{ width: '100%' }} onClick={() => S.copyText(g.map((s) => s.originalName).join('\n'))} data-testid="copy-names">
                <span class="row" style={{ justifyContent: 'center' }}>
                  <Icon n="copy" /> Copy {g.length} name{g.length > 1 ? 's' : ''}
                  {groups.length > 1 ? ` (batch ${i + 1})` : ''}
                </span>
              </button>
            </div>
          ))}
          <div class="row" style={{ marginTop: '8px' }}>
            <a class="grow" href={SPLICE_YOUR_SOUNDS} target="_blank" rel="noopener">
              <button style={{ width: '100%' }}>Open Splice</button>
            </a>
            <button class="grow" onClick={pickFiles}>
              Add certificate PDF
            </button>
          </div>
        </div>
      )}

      <div>
        <div class="lbl">Samples (original filename = license ID)</div>
        {b.samples.map((s) => (
          <div class="namecopy" key={s.originalName}>
            <span style={{ width: '22px' }} class={s.demo || b.covered[s.originalName] ? 'status-in-drive' : 'status-error'}>
              {s.demo || b.covered[s.originalName] ? '✓' : '•'}
            </span>
            <code>{s.originalName}</code>
            <button class="iconbtn" aria-label={'Copy ' + s.originalName} onClick={() => S.copyText(s.originalName)}>
              <Icon n="copy" />
            </button>
          </div>
        ))}
      </div>
      {b.certificates.length > 0 && <div class="small muted">Certificates: {b.certificates.join(', ')}</div>}
      <div class="row">
        {p && (
          <button class="grow" onClick={() => S.openProject(p)}>
            Reopen to edit
          </button>
        )}
        <DownloadWav b={b} />
      </div>
    </div>
  );
}

function DownloadWav({ b }: { b: BeatRecord }) {
  const [url, setUrl] = useState<string | null>(null);
  if (b.driveStatus === 'in-drive') return null;
  return url ? (
    <a class="grow" href={url} download={`${b.folderName}.wav`}>
      <button style={{ width: '100%' }}>Save WAV</button>
    </a>
  ) : (
    <button class="grow" onClick={async () => setUrl(await S.lastWavUrl(b.id))}>
      Get WAV
    </button>
  );
}

export function CertReviewSheet() {
  const r = S.certReview.value!;
  const toggle = (k: string) => (S.certReview.value = { ...r, accepted: { ...r.accepted, [k]: !r.accepted[k] } });
  return (
    <div class="sheet-bg">
      <div class="sheet" role="dialog" aria-label="Certificate matches" data-testid="cert-review">
        <h3>Certificate: {r.fileName}</h3>
        {r.matches.map((m) => (
          <div class="card" key={m.beatId}>
            <h2>{m.beatName}</h2>
            {m.exact.map((n) => (
              <div class="namecopy" key={n}>
                <span class="status-in-drive">✓</span>
                <code>{n}</code>
              </div>
            ))}
            {m.fuzzy.map((f) => {
              const k = m.beatId + '|' + f.name;
              return (
                <div class="namecopy" key={k}>
                  <div class="grow">
                    <code>{f.name}</code>
                    <div class="small muted">
                      PDF says “{f.candidate}” ({Math.round(f.score * 100)}% match)
                    </div>
                  </div>
                  <button class={r.accepted[k] ? 'on' : ''} aria-pressed={!!r.accepted[k]} onClick={() => toggle(k)} data-testid="confirm-fuzzy">
                    {r.accepted[k] ? 'Confirmed' : 'Confirm'}
                  </button>
                </div>
              );
            })}
            {m.missing.length > 0 && <p class="small status-error">Not in this PDF: {m.missing.length} sample{m.missing.length > 1 ? 's' : ''}</p>}
          </div>
        ))}
        <div class="row">
          <button class="grow" onClick={() => (S.certReview.value = null)}>
            Cancel
          </button>
          <button class="primary grow" onClick={S.applyCertificate} data-testid="attach-cert">
            Attach to beat{r.matches.length > 1 ? 's' : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
