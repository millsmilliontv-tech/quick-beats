import { describe, it, expect } from 'vitest';
import { stepTime, stepDur, ratchetTimes, expandChain, planRender, barsFor, LookaheadScheduler } from '../../src/lib/timing';
import { newProject } from '../../src/lib/model';
import { songStep } from '../../src/lib/audio/engine';

describe('timing math', () => {
  it('step duration is a 16th note', () => {
    expect(stepDur(120)).toBeCloseTo(0.125);
    expect(stepDur(90)).toBeCloseTo(1 / 6);
  });
  it('swing delays only off-beat 16ths', () => {
    expect(stepTime(0, 120, 0.3)).toBe(0);
    expect(stepTime(1, 120, 0.3)).toBeCloseTo(0.125 + 0.0375);
    expect(stepTime(2, 120, 0.3)).toBeCloseTo(0.25);
    expect(stepTime(4, 120, 0.3, 10)).toBeCloseTo(10.5);
  });
  it('ratchets subdivide a step evenly', () => {
    const t = ratchetTimes(1, 120, 4);
    expect(t).toHaveLength(4);
    expect(t[1] - t[0]).toBeCloseTo(0.125 / 4);
    expect(t[3]).toBeLessThan(1 + 0.125);
  });
  it('bars needed for a length', () => {
    expect(barsFor(60, 120)).toBe(30);
    expect(barsFor(61, 120)).toBe(31);
  });
});

describe('arrangement', () => {
  it('repeats the chain to fill, cutting the last segment', () => {
    const segs = expandChain(['A', 'B', 'F'], (p) => (p === 'A' ? 2 : 1), 5);
    expect(segs.map((s) => s.pattern).join('')).toBe('ABFA');
    expect(segs.reduce((n, s) => n + s.bars, 0)).toBe(5);
    expect(segs[segs.length - 1]).toMatchObject({ pattern: 'A', startBar: 4, bars: 1 });
  });
  it('fill is always one bar', () => {
    expect(expandChain(['F'], () => 4, 3).every((s) => s.bars === 1)).toBe(true);
  });
  it('empty chain plays A', () => {
    expect(expandChain([], () => 1, 2).map((s) => s.pattern)).toEqual(['A', 'A']);
  });
  it('plans exact length with a fade-out', () => {
    const p = newProject();
    p.bpm = 90;
    p.lengthSec = 60;
    const plan = planRender(p);
    expect(plan.renderSec).toBe(60);
    expect(plan.totalBars).toBe(Math.ceil(60 / (240 / 90)));
    expect(plan.fadeSec).toBeGreaterThan(1);
    expect(plan.fadeSec).toBeLessThanOrEqual(4);
  });
  it('without fade rounds to whole bars plus a tail', () => {
    const p = newProject();
    p.bpm = 120;
    p.lengthSec = 30;
    p.fadeOut = false;
    const plan = planRender(p);
    expect(plan.totalBars).toBe(15);
    expect(plan.renderSec).toBeCloseTo(31);
  });
  it('maps absolute steps to pattern steps in song order', () => {
    const segs = expandChain(['A', 'B'], (p) => (p === 'A' ? 2 : 1), 6);
    expect(songStep(segs, 0)).toEqual({ pattern: 'A', local: 0 });
    expect(songStep(segs, 17)).toEqual({ pattern: 'A', local: 17 });
    expect(songStep(segs, 33)).toEqual({ pattern: 'B', local: 1 });
    expect(songStep(segs, 48)).toEqual({ pattern: 'A', local: 0 });
  });
});

describe('LookaheadScheduler', () => {
  it('schedules every step exactly once, in order, within the lookahead window', () => {
    let now = 0;
    const got: [number, number][] = [];
    const s = new LookaheadScheduler(() => now, () => 120, () => 0, (i, t) => got.push([i, t]), 0.1, 25);
    s.origin = 0.05;
    s.running = true;
    for (let k = 0; k < 200; k++) {
      s.tick();
      now += 0.025;
    }
    const idx = got.map((g) => g[0]);
    expect(idx).toEqual([...Array(idx.length).keys()]);
    for (const [i, t] of got) expect(t).toBeCloseTo(0.05 + i * 0.125);
    // nothing scheduled more than lookahead ahead of the clock at schedule time
    expect(got[got.length - 1][1]).toBeLessThan(now + 0.1);
  });
  it('skips steps that are already late (tab throttled) instead of bursting', () => {
    let now = 0;
    const got: number[] = [];
    const s = new LookaheadScheduler(() => now, () => 120, () => 0, (i) => got.push(i));
    s.origin = 0;
    s.running = true;
    s.tick();
    now = 5; // 5 s stall
    s.tick();
    expect(got.filter((i) => i > 2 && i < 39)).toHaveLength(0);
    expect(got[got.length - 1]).toBeGreaterThanOrEqual(40);
  });
  it('re-anchors on tempo change keeping position', () => {
    let bpm = 120;
    const s = new LookaheadScheduler(() => 0, () => bpm, () => 0, () => {});
    s.origin = 1;
    s.nextStep = 8;
    const before = s.origin + 8 * stepDur(120);
    bpm = 100;
    s.retime(120);
    expect(s.origin + 8 * stepDur(100)).toBeCloseTo(before);
  });
});
