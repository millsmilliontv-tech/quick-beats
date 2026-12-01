import { useEffect, useState } from 'preact/hooks';
import { TopBar, pickFiles } from './App';
import { Icon, CAT_COLORS } from './icons';
import { samples, addTrack, project, updateSample, removeSample, clearUnused, unusedSamples, copyText, isIOS, toast } from '../state';
import { previewSample, stopPreview } from '../lib/audio/player';
import { CATEGORIES, type Category, roundBpm } from '../lib/parse';
import type { Sample } from '../lib/model';
import { storageEstimate } from '../lib/db';

const BPM_BANDS: { label: string; min: number; max: number }[] = [
  { label: '≤85', min: 0, max: 85.9 },
  { label: '86–100', min: 86, max: 100.9 },
  { label: '101–120', min: 101, max: 120.9 },
  { label: '121+', min: 121, max: 999 },
];

export function Sounds() {
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'fav' | 'recent' | 'missing'>('all');
  const [cat, setCat] = useState<Category | null>(null);
  const [band, setBand] = useState<number | null>(null);
  const [key, setKey] = useState<string>('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Sample | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    storageEstimate().then(setEst);
    return () => stopPreview();
  }, [samples.value.length]);

  let list = samples.value;
  if (view === 'fav') list = list.filter((s) => s.favorite);
  if (view === 'recent') list = [...list].sort((a, b) => b.addedAt - a.addedAt).slice(0, 20);
  if (view === 'missing') list = list.filter((s) => !s.hasAudio);
  else if (view !== 'all' || q || cat || band !== null || key) list = list.filter((s) => s.hasAudio || view === 'fav');
  if (cat) list = list.filter((s) => s.category === cat);
  if (band !== null) list = list.filter((s) => s.bpm && s.bpm >= BPM_BANDS[band].min && s.bpm <= BPM_BANDS[band].max);
  if (key) list = list.filter((s) => s.key === key);
  if (q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    list = list.filter((s) => words.every((w) => (s.originalName + ' ' + s.displayName + ' ' + s.category + ' ' + (s.key || '')).toLowerCase().includes(w)));
  }
  const keys = [...new Set(samples.value.map((s) => s.key).filter(Boolean))].sort() as string[];
  const grouped = view === 'all' && !q;
  const unused = unusedSamples().length;

  const play = async (s: Sample) => {
    if (playingId === s.id) {
      stopPreview();
      setPlayingId(null);
      return;
    }
    if (!s.hasAudio) {
      toast('This sound was cleaned up: re-download it from Splice');
      return;
    }
    setPlayingId(s.id);
    try {
      await previewSample(s, () => setPlayingId((cur) => (cur === s.id ? null : cur)));
    } catch {
      setPlayingId(null);
      toast("Couldn't play this file");
    }
  };

  const row = (s: Sample) => (
    <div class={'item' + (s.hasAudio ? '' : ' missing')} key={s.id} data-testid="sample-row" data-name={s.originalName}>
      <button class="iconbtn" aria-label={playingId === s.id ? 'Stop' : 'Play ' + s.displayName} onClick={() => play(s)}>
        <Icon n={playingId === s.id ? 'stop' : 'play'} fill />
      </button>
      <div class="grow" onClick={() => setDetail(s)} role="button" style={{ minWidth: 0 }}>
        <div class="t ellip">{s.displayName}</div>
        <div class="s">
          <span class="cat" style={{ background: CAT_COLORS[s.category], marginTop: '3px' }} />
          <span>{s.category}</span>
          {s.bpm ? <span class={'badge' + (s.bpmSource === 'estimate' ? ' warn' : '')}>{s.bpmSource === 'estimate' ? '~' : ''}{s.bpm} BPM</span> : null}
          {s.key && <span class="badge">{s.key}</span>}
          <span class="badge">{s.kind === 'loop' ? 'loop' : 'one-shot'}</span>
          {s.demo && <span class="badge acc">demo</span>}
          {!s.hasAudio && <span class="badge bad">re-download</span>}
        </div>
      </div>
      <button class={'iconbtn ghost' + (s.favorite ? ' fav' : '')} aria-label="Favorite" aria-pressed={s.favorite} onClick={() => updateSample(s.id, { favorite: !s.favorite })}>
        <Icon n="star" fill={s.favorite} />
      </button>
      <button class="iconbtn primary" aria-label={'Add ' + s.displayName + ' to beat'} disabled={!s.hasAudio} onClick={() => addTrack(s)} data-testid="add-to-beat">
        <Icon n="plus" />
      </button>
    </div>
  );

  return (
    <>
      <TopBar title="Sounds">
        <button class="primary" onClick={pickFiles} data-testid="import-sounds">
          Import
        </button>
      </TopBar>
      <main>
        {project.value && (
          <p class="small muted" style={{ marginTop: 0 }}>
            Adding to <b>{project.value.name}</b> ({project.value.tracks.length}/6 tracks). Tap + to add.
          </p>
        )}
        <input type="search" placeholder="Search names, key, category…" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Search sounds" />
        <div class="hscroll" style={{ marginTop: '8px' }}>
          {(['all', 'fav', 'recent', 'missing'] as const).map((v) => (
            <button key={v} class={'chip' + (view === v ? ' on' : '')} onClick={() => setView(v)}>
              {{ all: 'All', fav: 'Favorites', recent: 'Recently added', missing: 'Missing' }[v]}
            </button>
          ))}
        </div>
        <div class="hscroll" style={{ marginTop: '6px' }}>
          {CATEGORIES.map((c) => (
            <button key={c} class={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(cat === c ? null : c)}>
              {c}
            </button>
          ))}
        </div>
        <div class="hscroll" style={{ marginTop: '6px' }}>
          {BPM_BANDS.map((b, i) => (
            <button key={b.label} class={'chip' + (band === i ? ' on' : '')} onClick={() => setBand(band === i ? null : i)}>
              {b.label}
            </button>
          ))}
          {keys.length > 0 && (
            <select value={key} onChange={(e) => setKey(e.currentTarget.value)} style={{ width: 'auto', minHeight: '36px' }} aria-label="Key filter">
              <option value="">Any key</option>
              {keys.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          )}
        </div>

        {samples.value.length === 0 && (
          <div class="drop" style={{ marginTop: '16px' }}>
            <p>No sounds yet.</p>
            <p class="small muted">
              {isIOS()
                ? 'In Splice: Download › Save to Files. Then tap Import and open On My Device › Splice › Samples.'
                : 'In Splice: Download › Share › Quick Beats. Or tap Import and pick files from Download/Splice.'}
            </p>
            <button class="primary" onClick={pickFiles}>
              Import sounds
            </button>
          </div>
        )}

        {grouped ? (
          CATEGORIES.map((c) => {
            const items = list.filter((s) => s.category === c);
            if (!items.length) return null;
            return (
              <div key={c}>
                <div class="sec">
                  {c} · {items.length}
                </div>
                <div class="list">{items.map(row)}</div>
              </div>
            );
          })
        ) : (
          <div class="list" style={{ marginTop: '12px' }}>
            {list.map(row)}
            {!list.length && samples.value.length > 0 && <p class="muted small">Nothing matches.</p>}
          </div>
        )}

        <div class="card" style={{ marginTop: '18px' }}>
          <div class="row">
            <div class="grow">
              <b>Storage</b>
              <div class="small muted">
                {samples.value.filter((s) => s.hasAudio).length} sounds on this phone
                {est ? ` · ${(est.usage / 1e6).toFixed(0)} MB used of ${(est.quota / 1e9).toFixed(1)} GB` : ''}
              </div>
            </div>
            <button disabled={!unused} onClick={clearUnused} data-testid="clear-unused">
              Clear {unused || ''} unused
            </button>
          </div>
          {est && est.quota > 0 && (
            <div class="meter" style={{ marginTop: '8px' }}>
              <div style={{ width: Math.min(100, (100 * est.usage) / est.quota).toFixed(1) + '%' }} />
            </div>
          )}
        </div>
      </main>
      {detail && <SampleSheet s={samples.value.find((x) => x.id === detail.id) || detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function SampleSheet({ s, onClose }: { s: Sample; onClose: () => void }) {
  const [bpm, setBpm] = useState(String(s.bpm ?? ''));
  const alts = [...new Set([...(s.bpmAlternatives || []), s.bpm ? roundBpm(s.bpm * 2) : 0, s.bpm ? roundBpm(s.bpm / 2) : 0])].filter((x) => x >= 50 && x <= 200 && x !== s.bpm);
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Sound details">
        <h3>{s.displayName}</h3>
        <div class="lbl">Original filename (license ID, never renamed)</div>
        <div class="namecopy">
          <code>{s.originalName}</code>
          <button class="iconbtn" aria-label="Copy filename" onClick={() => copyText(s.originalName)}>
            <Icon n="copy" />
          </button>
        </div>
        <div class="stack" style={{ marginTop: '12px' }}>
          {s.kind === 'loop' && (
            <div>
              <div class="lbl">
                Tempo {s.bpmSource === 'estimate' ? '(estimated from length: tap to correct)' : s.bpmSource === 'name' ? '(from filename)' : ''}
              </div>
              <div class="row wrap">
                {alts.map((a) => (
                  <button class="chip" key={a} onClick={() => { updateSample(s.id, { bpm: a, bpmSource: 'user' }); setBpm(String(a)); }}>
                    {a}
                  </button>
                ))}
                <input type="number" inputMode="decimal" style={{ width: '100px' }} value={bpm} onInput={(e) => setBpm(e.currentTarget.value)} aria-label="BPM" />
                <button onClick={() => { const v = parseFloat(bpm); if (v >= 40 && v <= 250) updateSample(s.id, { bpm: v, bpmSource: 'user' }); }}>
                  Set BPM
                </button>
              </div>
            </div>
          )}
          <div>
            <div class="lbl">Type</div>
            <div class="seg">
              <button class={s.kind === 'loop' ? 'on' : ''} onClick={() => updateSample(s.id, { kind: 'loop' })}>
                Loop
              </button>
              <button class={s.kind === 'oneshot' ? 'on' : ''} onClick={() => updateSample(s.id, { kind: 'oneshot' })}>
                One-shot
              </button>
            </div>
          </div>
          <div>
            <div class="lbl">Category</div>
            <div class="chips">
              {CATEGORIES.map((c) => (
                <button key={c} class={'chip' + (s.category === c ? ' on' : '')} onClick={() => updateSample(s.id, { category: c })}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div class="small muted">
            {s.duration.toFixed(2)}s · {(s.size / 1e6).toFixed(1)} MB · {s.key || 'no key'} · added {new Date(s.addedAt).toLocaleDateString()}
          </div>
          <div class="row">
            <button class="danger grow" onClick={() => { removeSample(s.id); onClose(); }}>
              Remove from phone
            </button>
            <button class="primary grow" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
