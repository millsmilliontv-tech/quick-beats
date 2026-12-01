import { useRef, useState } from 'preact/hooks';
import { TopBar, pickFiles } from './App';
import { Icon, CAT_COLORS } from './icons';
import * as S from '../state';
import { stepsFor, type PatternId, type Project, type Track, PATTERN_IDS } from '../lib/model';
import { planRender } from '../lib/timing';
import { auditionPad } from '../lib/audio/player';
import { preparedNow } from '../lib/audio/engine';
import { waveformPeaks, pcmLength } from '../lib/audio/dsp';
import { SPLICE_YOUR_SOUNDS } from '../lib/license';
import { keyShift, parseKeyString } from '../lib/parse';

const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((k) => [k, k + 'm']);

export function Build() {
  const p = S.project.value;
  const [mixer, setMixer] = useState(false);
  const [stepEdit, setStepEdit] = useState<{ trackId: string; i: number } | null>(null);
  if (!p) {
    return (
      <>
        <TopBar title="Build" />
        <main>
          <div class="card">
            <h2>No beat open</h2>
            <p class="small muted">Start a new beat, then add loops and one-shots from Sounds.</p>
            <button class="primary big" onClick={() => S.startProject()}>
              New beat
            </button>
          </div>
        </main>
      </>
    );
  }
  const missing = S.missingFor(p);
  const pat = S.editPattern.value;
  const plan = planRender(p);
  return (
    <>
      <TopBar title="">
        <input
          type="text"
          value={p.name}
          aria-label="Beat name"
          style={{ fontWeight: 700, background: 'transparent', border: 0, padding: '0 4px', minWidth: 0, flex: 1 }}
          onChange={(e) => S.edit((x) => (x.name = e.currentTarget.value.trim() || x.name))}
        />
        <button class="iconbtn ghost" aria-label="Undo" disabled={!S.canUndo.value} onClick={S.undo}>
          <Icon n="undo" />
        </button>
        <button class="iconbtn ghost" aria-label="Redo" disabled={!S.canRedo.value} onClick={S.redo}>
          <Icon n="redo" />
        </button>
        <button class="iconbtn ghost" aria-label="Mixer" onClick={() => setMixer(true)}>
          <Icon n="mix" />
        </button>
      </TopBar>
      <main>
        {missing.length > 0 && <MissingPanel names={missing.map((s) => s.originalName)} />}
        <div class="transport">
          <button class="playbtn" aria-label={S.playing.value ? 'Stop' : 'Play'} onClick={S.togglePlay} data-testid="play">
            <Icon n={S.playing.value ? 'stop' : 'play'} fill />
          </button>
          <div class="bpm">
            <button class="iconbtn" aria-label="Tempo down" onClick={() => S.edit((x) => { x.bpm = Math.max(50, x.bpm - 1); x.bpmLocked = true; })}>
              −
            </button>
            <input
              type="number"
              inputMode="decimal"
              value={p.bpm}
              aria-label="Project BPM"
              onChange={(e) => {
                const v = parseFloat(e.currentTarget.value);
                if (v >= 50 && v <= 200) S.edit((x) => { x.bpm = v; x.bpmLocked = true; });
              }}
            />
            <button class="iconbtn" aria-label="Tempo up" onClick={() => S.edit((x) => { x.bpm = Math.min(200, x.bpm + 1); x.bpmLocked = true; })}>
              +
            </button>
          </div>
          <div class="seg" role="group" aria-label="Play mode">
            <button class={S.playMode.value === 'pattern' ? 'on' : ''} onClick={() => (S.playMode.value = 'pattern')}>
              Pattern
            </button>
            <button class={S.playMode.value === 'song' ? 'on' : ''} onClick={() => (S.playMode.value = 'song')} data-testid="mode-song">
              Song
            </button>
          </div>
        </div>
        <div class="row wrap" style={{ marginTop: '10px' }}>
          <button class={p.matchKey ? 'on' : ''} aria-pressed={p.matchKey} onClick={() => S.edit((x) => (x.matchKey = !x.matchKey))}>
            Match key
          </button>
          <select value={p.key || ''} style={{ width: 'auto' }} aria-label="Project key" onChange={(e) => S.edit((x) => (x.key = e.currentTarget.value || null))}>
            <option value="">Key…</option>
            {KEYS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <label class="row grow small muted" style={{ minWidth: '160px' }}>
            Swing
            <input type="range" min={0} max={0.5} step={0.02} value={p.swing} aria-label="Swing" onChange={(e) => S.edit((x) => (x.swing = parseFloat(e.currentTarget.value)))} />
            <span style={{ width: '36px' }}>{Math.round(50 + p.swing * 50)}%</span>
          </label>
        </div>

        <div class="sec">Pattern</div>
        <div class="patterns" role="tablist">
          {PATTERN_IDS.map((id) => (
            <button key={id} role="tab" aria-selected={pat === id} class={pat === id ? 'on' : ''} onClick={() => (S.editPattern.value = id)} data-testid={'pattern-' + id}>
              {id === 'F' ? 'Fill' : id}
            </button>
          ))}
        </div>
        <div class="row wrap" style={{ marginTop: '6px' }}>
          {pat !== 'F' && (
            <div class="seg" aria-label="Pattern length">
              {[1, 2, 4, 8].map((b) => (
                <button key={b} class={p.patterns[pat].bars === b ? 'on' : ''} onClick={() => S.edit((x) => (x.patterns[pat].bars = b))}>
                  {b} bar{b > 1 ? 's' : ''}
                </button>
              ))}
            </div>
          )}
          <DuplicateMenu from={pat} />
        </div>

        <div class="sec">Tracks · {p.tracks.length}/6</div>
        {p.tracks.map((t) => (
          <TrackCard key={t.id} p={p} t={t} onStepEdit={(i) => setStepEdit({ trackId: t.id, i })} />
        ))}
        {p.tracks.length < 6 && (
          <button class="big" onClick={() => (S.tab.value = 'sounds')} data-testid="add-track">
            + Add sound
          </button>
        )}

        <SongPanel p={p} plan={plan} />
        <FinishPanel p={p} />
      </main>
      {mixer && <MixerSheet p={p} onClose={() => setMixer(false)} />}
      {stepEdit && <StepSheet p={p} {...stepEdit} onClose={() => setStepEdit(null)} />}
    </>
  );
}

function DuplicateMenu({ from }: { from: PatternId }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="row">
      <button onClick={() => setOpen(!open)} data-testid="duplicate">
        Copy {from === 'F' ? 'Fill' : from} to…
      </button>
      {open &&
        PATTERN_IDS.filter((x) => x !== from).map((to) => (
          <button key={to} class="chip" onClick={() => { S.duplicatePattern(from, to); setOpen(false); }} data-testid={'dup-to-' + to}>
            {to === 'F' ? 'Fill' : to}
          </button>
        ))}
    </div>
  );
}

function MissingPanel({ names }: { names: string[] }) {
  return (
    <div class="card hl" data-testid="missing-panel">
      <h2>Re-download {names.length} sound{names.length > 1 ? 's' : ''} from Splice</h2>
      <p class="small muted">These were removed from the phone after the beat went to Drive. Find them in Splice (search the name), download and share/import them: they relink automatically.</p>
      {names.map((n) => (
        <div class="namecopy" key={n}>
          <code>{n}</code>
          <button class="iconbtn" aria-label={'Copy ' + n} onClick={() => S.copyText(n)}>
            <Icon n="copy" />
          </button>
        </div>
      ))}
      <div class="row wrap" style={{ marginTop: '8px' }}>
        <button onClick={() => S.copyText(names.join('\n'))}>Copy all</button>
        <a href={SPLICE_YOUR_SOUNDS} target="_blank" rel="noopener">
          <button>Open Splice</button>
        </a>
        <button class="primary" onClick={pickFiles}>
          Import
        </button>
      </div>
    </div>
  );
}

function TrackCard({ p, t, onStepEdit }: { p: Project; t: Track; onStepEdit: (i: number) => void }) {
  const s = t.sampleId ? S.sampleMap.value.get(t.sampleId) : undefined;
  const pat = S.editPattern.value;
  const bars = pat === 'F' ? 1 : p.patterns[pat].bars;
  const [page, setPage] = useState(0);
  const [selPad, setSelPad] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const steps = stepsFor(structuredCloneSafe(p.patterns[pat]), t.id);
  const pg = Math.min(page, bars - 1);
  const ph = S.playhead.value;
  const local = ph >= 0 && S.playMode.value === 'pattern' ? ph % (bars * 16) : -1;
  const shift = p.matchKey && s?.key && p.key ? keyShift(parseKeyString(s.key), parseKeyString(p.key), 3) : null;
  const pressTimer = useRef<any>(null);
  const longPressed = useRef(false);

  const onStep = (i: number) => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    if (editMode) return onStepEdit(i);
    if (t.mode === 'chop' && !steps[i].on) S.updateStep(t.id, i, { pad: selPad });
    else S.toggleStep(t.id, i);
  };
  const half = { off: '½×', clean: '½× clean', tape: '½× tape' }[t.half];

  return (
    <div class="track" data-testid="track" data-name={s?.originalName}>
      <div class="head">
        <span class="cat" style={{ background: CAT_COLORS[s?.category || 'fx'] }} />
        <div class="name ellip">
          {t.name}
          <div class="small muted" style={{ fontWeight: 400 }}>
            {s?.bpm && t.mode !== 'shot' ? `${s.bpm}→${p.bpm} BPM` : s?.kind === 'oneshot' ? 'one-shot' : ''}
            {s?.key ? ` · ${s.key}` : ''}
            {p.matchKey && s?.key ? (shift === null ? ' · key too far' : shift ? ` · ${shift > 0 ? '+' : ''}${shift} st` : '') : ''}
            {s && !s.hasAudio ? ' · missing' : ''}
          </div>
        </div>
        <button class={'iconbtn ghost' + (editMode ? ' on' : '')} aria-pressed={editMode} aria-label="Edit steps (velocity, ratchet, reverse)" onClick={() => setEditMode(!editMode)}>
          ✎
        </button>
        <button class="iconbtn ghost danger" aria-label={'Remove ' + t.name} onClick={() => S.removeTrack(t.id)}>
          <Icon n="trash" />
        </button>
      </div>
      <div class="row wrap" style={{ marginTop: '6px' }}>
        <div class="seg" aria-label="Track mode">
          <button class={t.mode === 'loop' ? 'on' : ''} onClick={() => S.updateTrack(t.id, { mode: 'loop' })} title="Whole loop: a step plays or re-triggers the full loop">
            Loop
          </button>
          <button class={t.mode === 'chop' ? 'on' : ''} data-testid="mode-chop" onClick={() => (t.slices.length ? S.updateTrack(t.id, { mode: 'chop' }) : S.chopTrack(t.id, 'equal', 8))}>
            Chop
          </button>
          <button class={t.mode === 'shot' ? 'on' : ''} onClick={() => S.updateTrack(t.id, { mode: 'shot' })}>
            Shot
          </button>
        </div>
        <button
          class={t.half !== 'off' ? 'on' : ''}
          data-testid="half"
          aria-label="Half speed: off, clean (pitch kept), tape (pitch drops)"
          onClick={() => S.updateTrack(t.id, { half: t.half === 'off' ? 'clean' : t.half === 'clean' ? 'tape' : 'off', double: false })}
        >
          {half}
        </button>
        <button class={t.double ? 'on' : ''} aria-pressed={t.double} onClick={() => S.updateTrack(t.id, { double: !t.double, half: 'off' })}>
          2×
        </button>
      </div>
      {bars > 1 && (
        <div class="pager">
          {Array.from({ length: bars }, (_, b) => (
            <button key={b} class={pg === b ? 'on' : ''} onClick={() => setPage(b)}>
              Bar {b + 1}
            </button>
          ))}
        </div>
      )}
      <div class="grid" role="group" aria-label={'Steps for ' + t.name}>
        {steps.slice(pg * 16, pg * 16 + 16).map((st, k) => {
          const i = pg * 16 + k;
          const cls = ['step', k % 4 === 0 ? 'beat' : '', st.on ? 'on' : '', st.on && st.vel < 0.5 ? 'v1' : st.on && st.vel < 0.8 ? 'v2' : '', st.rev && st.on ? 'rev' : '', local === i ? 'ph' : ''].join(' ');
          return (
            <button
              key={i}
              class={cls}
              aria-label={`Step ${i + 1}${st.on ? ' on' : ''}`}
              aria-pressed={st.on}
              data-step={i}
              onPointerDown={() => {
                longPressed.current = false;
                clearTimeout(pressTimer.current);
                pressTimer.current = setTimeout(() => {
                  longPressed.current = true;
                  onStepEdit(i);
                }, 450);
              }}
              onPointerUp={() => clearTimeout(pressTimer.current)}
              onPointerLeave={() => clearTimeout(pressTimer.current)}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => onStep(i)}
            >
              {st.on && (st.ratchet > 1 || (t.mode === 'chop' && st.pad !== undefined)) && (
                <span class="mark">{st.ratchet > 1 ? 'x' + st.ratchet : (st.pad ?? 0) + 1}</span>
              )}
            </button>
          );
        })}
      </div>
      {t.mode === 'chop' && <ChopPanel p={p} t={t} sel={selPad} setSel={setSelPad} />}
    </div>
  );
}

function structuredCloneSafe<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

function ChopPanel({ p, t, sel, setSel }: { p: Project; t: Track; sel: number; setSel: (i: number) => void }) {
  const s = S.sampleMap.value.get(t.sampleId!)!;
  const prep = s ? preparedNow(p, t, s) : undefined;
  const peaks = prep ? waveformPeaks(prep, 256) : null;
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const start = useRef<{ x: number; y: number; i: number; moved: boolean } | null>(null);
  const padSel = Math.min(sel, Math.max(0, t.pads.length - 1));
  const pad = t.pads[padSel];

  const indexAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest('[data-pad]') as HTMLElement | null;
    return el ? parseInt(el.dataset.pad!, 10) : -1;
  };

  return (
    <div style={{ marginTop: '10px' }}>
      <div class="row wrap">
        <div class="seg" aria-label="Slices">
          {([4, 8, 16] as const).map((n) => (
            <button key={n} class={t.chopMode === 'equal' && t.chopCount === n ? 'on' : ''} onClick={() => S.chopTrack(t.id, 'equal', n)} data-testid={'slices-' + n}>
              {n}
            </button>
          ))}
          <button class={t.chopMode === 'transient' ? 'on' : ''} onClick={() => S.chopTrack(t.id, 'transient', t.chopCount)}>
            Hits
          </button>
        </div>
        <span class="small muted grow">Tap a pad to hear it. Drag pads to reorder.</span>
      </div>
      <div class="pads" data-testid="pads">
        {t.pads.map((pd, i) => {
          const sl = t.slices[pd.slice];
          let path = '';
          if (peaks && sl) {
            const a = Math.floor(sl.start * peaks.length), b = Math.max(a + 1, Math.ceil(sl.end * peaks.length));
            const seg = peaks.slice(a, b);
            path = Array.from(seg, (v, k) => `M${(k / seg.length) * 100} ${50 - v * 48}V${50 + v * 48}`).join('');
          }
          const cls = ['pad', padSel === i ? 'sel' : '', drag?.from === i ? 'dragging' : '', drag && drag.over === i && drag.from !== i ? 'target' : ''].join(' ');
          return (
            <button
              key={i + ':' + pd.slice}
              class={cls}
              data-pad={i}
              data-slice={pd.slice}
              aria-label={`Pad ${i + 1}, slice ${pd.slice + 1}`}
              onPointerDown={(e) => {
                start.current = { x: e.clientX, y: e.clientY, i, moved: false };
                (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              }}
              onPointerMove={(e) => {
                const st = start.current;
                if (!st) return;
                if (!st.moved && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 12) st.moved = true;
                if (st.moved) setDrag({ from: st.i, over: indexAt(e.clientX, e.clientY) });
              }}
              onPointerUp={(e) => {
                const st = start.current;
                start.current = null;
                if (st?.moved) {
                  const to = indexAt(e.clientX, e.clientY);
                  setDrag(null);
                  if (to >= 0 && to !== st.i) {
                    S.movePad(t.id, st.i, to);
                    setSel(to);
                  }
                } else {
                  setSel(i);
                  if (s?.hasAudio) auditionPad(p, s, t.id, i);
                }
              }}
              onPointerCancel={() => {
                start.current = null;
                setDrag(null);
              }}
            >
              {path && (
                <svg class="wave" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path d={path} stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" />
                </svg>
              )}
              {i + 1}
              <small>
                s{pd.slice + 1}
                {pd.dir !== 'fwd' ? (pd.dir === 'rev' ? ' ◀' : ' ↔') : ''}
                {pd.pitch ? ` ${pd.pitch > 0 ? '+' : ''}${pd.pitch}` : ''}
              </small>
            </button>
          );
        })}
      </div>
      {pad && (
        <div class="card" style={{ marginTop: '8px', marginBottom: 0 }}>
          <div class="row wrap">
            <b class="grow">Pad {padSel + 1}</b>
            <button class="iconbtn" aria-label="Move pad left" disabled={padSel === 0} onClick={() => { S.movePad(t.id, padSel, padSel - 1); setSel(padSel - 1); }}>
              ◀
            </button>
            <button class="iconbtn" aria-label="Move pad right" disabled={padSel >= t.pads.length - 1} onClick={() => { S.movePad(t.id, padSel, padSel + 1); setSel(padSel + 1); }}>
              ▶
            </button>
          </div>
          <div class="row wrap" style={{ marginTop: '6px' }}>
            <div class="seg" aria-label="Direction">
              {(['fwd', 'rev', 'pingpong'] as const).map((d) => (
                <button key={d} class={pad.dir === d ? 'on' : ''} onClick={() => S.edit((x) => (x.tracks.find((y) => y.id === t.id)!.pads[padSel].dir = d))}>
                  {{ fwd: 'Fwd', rev: 'Rev', pingpong: 'Ping-pong' }[d]}
                </button>
              ))}
            </div>
          </div>
          <label class="row small muted" style={{ marginTop: '4px' }}>
            Pitch
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={pad.pitch}
              aria-label="Pad pitch"
              onChange={(e) => S.edit((x) => (x.tracks.find((y) => y.id === t.id)!.pads[padSel].pitch = parseInt(e.currentTarget.value, 10)))}
            />
            <span style={{ width: '32px' }}>{pad.pitch > 0 ? '+' : ''}{pad.pitch}</span>
          </label>
          <p class="small muted" style={{ margin: '4px 0 0' }}>
            Tap an empty step to place this pad. {prep ? `${(pcmLength(prep) / prep.sr).toFixed(2)}s loop` : ''}
          </p>
        </div>
      )}
    </div>
  );
}

function StepSheet({ p, trackId, i, onClose }: { p: Project; trackId: string; i: number; onClose: () => void }) {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) return null;
  const st = stepsFor(structuredCloneSafe(p.patterns[S.editPattern.value]), trackId)[i];
  const set = (patch: any) => S.updateStep(trackId, i, patch);
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Step settings">
        <h3>
          {t.name}: step {i + 1}
        </h3>
        <div class="stack">
          <label class="small muted">
            Velocity {Math.round(st.vel * 100)}%
            <input type="range" min={0.1} max={1} step={0.05} value={st.vel} aria-label="Velocity" onChange={(e) => set({ vel: parseFloat(e.currentTarget.value) })} />
          </label>
          <div>
            <div class="lbl">Ratchet</div>
            <div class="seg">
              {([1, 2, 3, 4] as const).map((r) => (
                <button key={r} class={st.ratchet === r ? 'on' : ''} onClick={() => set({ ratchet: r })}>
                  {r === 1 ? 'off' : 'x' + r}
                </button>
              ))}
            </div>
          </div>
          <button class={st.rev ? 'on' : ''} aria-pressed={st.rev} onClick={() => set({ rev: !st.rev })}>
            Reverse
          </button>
          {t.mode === 'chop' && t.pads.length > 0 && (
            <div>
              <div class="lbl">Pad</div>
              <div class="chips">
                {t.pads.map((_, k) => (
                  <button key={k} class={'chip' + ((st.pad ?? 0) === k ? ' on' : '')} onClick={() => set({ pad: k })}>
                    {k + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div class="row">
            <button class="danger grow" onClick={() => { S.edit((x) => (stepsFor(x.patterns[S.editPattern.value], trackId)[i].on = false)); onClose(); }}>
              Turn off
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

function SongPanel({ p, plan }: { p: Project; plan: ReturnType<typeof planRender> }) {
  const lens: Project['lengthMode'][] = ['30', '60', '90', 'custom'];
  if (p.requestId) lens.push('request');
  return (
    <div class="card" style={{ marginTop: '14px' }}>
      <h2>Song</h2>
      <div class="lbl">Arrangement (repeats to fill the length). Tap a block to remove it.</div>
      <div class="chain" data-testid="chain">
        {p.chain.map((id, i) => (
          <button key={i} class="chip on" aria-label={`Remove ${id} at position ${i + 1}`} onClick={() => S.edit((x) => x.chain.splice(i, 1))}>
            {id === 'F' ? 'Fill' : id}
          </button>
        ))}
        {!p.chain.length && <span class="small muted">empty: plays A</span>}
      </div>
      <div class="row wrap" style={{ marginTop: '6px' }}>
        {PATTERN_IDS.map((id) => (
          <button key={id} class="chip" onClick={() => S.edit((x) => x.chain.push(id))} data-testid={'chain-add-' + id}>
            + {id === 'F' ? 'Fill' : id}
          </button>
        ))}
        <button class="chip ghost" onClick={() => S.edit((x) => (x.chain = ['A']))}>
          Reset
        </button>
      </div>
      <div class="lbl" style={{ marginTop: '10px' }}>
        Length
      </div>
      <div class="row wrap">
        <div class="seg">
          {lens.map((l) => (
            <button
              key={l}
              class={p.lengthMode === l ? 'on' : ''}
              onClick={() => S.edit((x) => { x.lengthMode = l; if (l !== 'custom' && l !== 'request') x.lengthSec = parseInt(l, 10); })}
            >
              {l === 'custom' ? 'Custom' : l === 'request' ? 'Fit request' : l + 's'}
            </button>
          ))}
        </div>
        {p.lengthMode === 'custom' && (
          <input type="number" style={{ width: '90px' }} value={p.lengthSec} aria-label="Length in seconds" onChange={(e) => { const v = parseInt(e.currentTarget.value, 10); if (v >= 5 && v <= 600) S.edit((x) => (x.lengthSec = v)); }} />
        )}
        <button class={p.fadeOut ? 'on' : ''} aria-pressed={p.fadeOut} onClick={() => S.edit((x) => (x.fadeOut = !x.fadeOut))}>
          Fade-out
        </button>
      </div>
      <p class="small muted" style={{ marginBottom: 0 }}>
        {plan.totalBars} bars at {p.bpm} BPM → {plan.renderSec.toFixed(1)}s{plan.fadeSec ? ` with a ${plan.fadeSec.toFixed(1)}s fade` : ''}.
      </p>
    </div>
  );
}

function FinishPanel({ p }: { p: Project }) {
  return (
    <div class="card">
      <h2>Finish</h2>
      <div class="lbl">Mood (for Sage)</div>
      <div class="chips" style={{ marginBottom: '10px' }}>
        {S.moods.value.map((m) => (
          <button key={m} class={'chip' + (p.moods.includes(m) ? ' on' : '')} aria-pressed={p.moods.includes(m)} onClick={() => S.edit((x) => (x.moods = x.moods.includes(m) ? x.moods.filter((y) => y !== m) : [...x.moods, m]))}>
            {m}
          </button>
        ))}
      </div>
      <button class="primary big" disabled={!p.tracks.length} onClick={S.finishBeat} data-testid="finish">
        Finish → WAV to Drive
      </button>
      <p class="small muted" style={{ marginBottom: 0 }}>
        Renders a 44.1 kHz/16-bit WAV and writes it to Sage Music/Beats with beat.json, a license sheet and a dispute kit. Raw samples are never uploaded.
      </p>
    </div>
  );
}

function MixerSheet({ p, onClose }: { p: Project; onClose: () => void }) {
  const set = (id: string, patch: Partial<Track>) => S.updateTrack(id, patch);
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Mixer">
        <div class="row">
          <h3 class="grow">Mixer</h3>
          <button class="iconbtn" aria-label="Close" onClick={onClose}>
            <Icon n="x" />
          </button>
        </div>
        {!p.tracks.length && <p class="muted">No tracks yet.</p>}
        {p.tracks.map((t) => (
          <div class="mixer-row" key={t.id}>
            <div class="row">
              <b class="grow ellip">{t.name}</b>
              <button class={'chip' + (t.mute ? ' on' : '')} onClick={() => set(t.id, { mute: !t.mute })} aria-pressed={t.mute}>
                M
              </button>
              <button class={'chip' + (t.solo ? ' on' : '')} onClick={() => set(t.id, { solo: !t.solo })} aria-pressed={t.solo}>
                S
              </button>
            </div>
            <label class="row small muted">
              Vol
              <input type="range" min={0} max={1.2} step={0.01} value={t.vol} aria-label={'Volume ' + t.name} onChange={(e) => set(t.id, { vol: parseFloat(e.currentTarget.value) })} />
            </label>
            <label class="row small muted">
              Pan
              <input type="range" min={-1} max={1} step={0.05} value={t.pan} aria-label={'Pan ' + t.name} onChange={(e) => set(t.id, { pan: parseFloat(e.currentTarget.value) })} />
            </label>
            <div class="row">
              <button class={'grow' + (t.lowCut ? ' on' : '')} aria-pressed={t.lowCut} onClick={() => set(t.id, { lowCut: !t.lowCut })}>
                Low-cut
              </button>
              <button class={'grow' + (t.duck ? ' on' : '')} aria-pressed={t.duck} onClick={() => set(t.id, { duck: !t.duck })}>
                Duck under drums
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
