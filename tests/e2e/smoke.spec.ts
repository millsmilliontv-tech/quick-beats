// End-to-end smoke: import -> chop & rearrange -> program steps -> finish -> files in (fake) Drive ->
// license matched -> cleanup -> relink. Synthetic WAVs only (no Splice audio in the repo).
import { test, expect, type Page } from '@playwright/test';
import { FakeDrive, makePdf } from './fakeDrive';
import { encodeWav } from '../../src/lib/audio/dsp';
import { drumLoop, keysLoop, kickShot } from '../../src/lib/audio/synth';

const CLIENT_ID = '123-test.apps.googleusercontent.com';
const FILES = [
  { name: 'OS_TB_92_drum_loop_dusty.wav', mimeType: 'audio/wav', buffer: Buffer.from(encodeWav(drumLoop(92, 2))) },
  { name: 'SO_TB_100_keys_loop_night_Am.wav', mimeType: 'audio/wav', buffer: Buffer.from(encodeWav(keysLoop(100, 2))) },
  { name: 'TB_kick_one_shot_round.wav', mimeType: 'audio/wav', buffer: Buffer.from(encodeWav(kickShot())) },
];

async function setup(page: Page, drive: FakeDrive) {
  await drive.install(page);
  await page.addInitScript(() => {
    localStorage.setItem('qb.undoMs', '2500');
  });
}

function seedSage(drive: FakeDrive) {
  // Sage already made the folder and dropped a request (files it owns: the app can read, not edit).
  const root = drive.folder('Sage Music', 'root', true);
  const reqs = drive.folder('Requests', root.id, true);
  drive.add({
    name: 'req-ep12.json',
    mimeType: 'application/json',
    parents: [reqs.id],
    foreign: true,
    data: Buffer.from(JSON.stringify({ id: 'req-ep12', videoTitle: 'Episode 12 Land', lengthSec: 12, mood: ['reflective'], bpmRange: { min: 88, max: 96 }, due: '2026-12-03' })),
  });
}

// Flow tests run without the service worker: WebKit won't let Playwright intercept requests from SW-controlled
// pages, which would bypass the fake Drive. The SW has its own tests below (share target, offline).
test.describe('app flows', () => {
test.use({ serviceWorkers: 'block' });

test('first sound within 3 taps of opening (demo beat)', async ({ page }) => {
  const drive = new FakeDrive();
  await setup(page, drive);
  await page.goto('./');
  await page.getByRole('button', { name: 'Skip' }).click(); // tap 1
  await page.getByTestId('demo-beat').click(); // tap 2
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Stop', { timeout: 30_000 });
  // the playhead moves
  await expect(page.locator('.step.ph').first()).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Play');
  // no horizontal scroll at this viewport
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('full flow: import → chop → steps → finish → Drive → license → cleanup → relink', async ({ page }) => {
  test.setTimeout(180_000);
  const drive = new FakeDrive();
  seedSage(drive);
  await setup(page, drive);
  await page.goto('./');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByTestId('drive-card')).toBeVisible();

  // Connect Drive via Settings (client ID entered in the app, no redeploy)
  await page.locator('nav [data-tab="settings"]').click();
  await page.locator('#cid').fill(CLIENT_ID);
  await page.getByTestId('save-connect').click();
  await expect(page.getByTestId('drive-state')).toHaveText('Drive connected');
  expect(drive.path('Sage Music', 'Beats')).toBeTruthy();
  expect(drive.json('Sage Music', 'beats-index.json')).toMatchObject({ beats: [] });
  expect(drive.path('Sage Music', 'README.md')!.data.toString()).toContain('beats-index.json');

  // Home lists Sage's request; build for it
  await page.locator('nav [data-tab="home"]').click();
  await expect(page.getByTestId('drive-connected')).toHaveText('Drive connected');
  await expect(page.getByText('Episode 12 Land')).toBeVisible();
  await page.getByRole('button', { name: 'Build for this request' }).click();

  // GRAB: import via picker (share target path covered separately)
  await page.locator('#file-input').setInputFiles(FILES);
  await expect(page.getByTestId('sample-row')).toHaveCount(3, { timeout: 20_000 });
  const keysRow = page.locator('[data-testid=sample-row][data-name="SO_TB_100_keys_loop_night_Am.wav"]');
  await expect(keysRow).toContainText('100 BPM');
  await expect(keysRow).toContainText('Am');
  await expect(keysRow).toContainText('Keys Loop Night');
  // duplicate detection
  await page.locator('#file-input').setInputFiles([FILES[0]]);
  await expect(page.getByText('1 already in library')).toBeVisible();
  await expect(page.getByTestId('sample-row')).toHaveCount(3);

  for (const f of FILES) await page.locator(`[data-testid=sample-row][data-name="${f.name}"] [data-testid=add-to-beat]`).click();

  // BUILD
  await page.locator('nav [data-tab="build"]').click();
  await expect(page.getByTestId('track')).toHaveCount(3);
  // request preset BPM range midpoint (88-96 -> 92) and length 12s
  await expect(page.getByLabel('Project BPM')).toHaveValue('92');

  // Chop the keys loop into 8 and drag pad 1 onto pad 4
  const keys = page.locator('[data-testid=track][data-name="SO_TB_100_keys_loop_night_Am.wav"]');
  await keys.getByTestId('mode-chop').click();
  const pads = keys.locator('[data-pad]');
  await expect(pads).toHaveCount(8, { timeout: 20_000 });
  const before = await pads.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.slice));
  expect(before).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
  await pads.nth(0).evaluate((e) => e.scrollIntoView({ block: 'center' })); // clear of the fixed nav + toasts
  const a = (await pads.nth(0).boundingBox())!;
  const b = (await pads.nth(3).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 8, b.y + b.height / 2);
  await page.mouse.up();
  await expect.poll(() => pads.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.slice).join(''))).toBe('12304567');
  // per-pad direction + pitch
  await keys.getByRole('button', { name: 'Ping-pong' }).click();
  await expect(pads.nth(3)).toContainText('↔');

  // Program steps on the kick: add steps 3 and 7; velocity/ratchet via the step editor
  const kick = page.locator('[data-testid=track][data-name="TB_kick_one_shot_round.wav"]');
  await kick.locator('[data-step="2"]').click();
  await kick.locator('[data-step="6"]').click();
  await expect(kick.locator('[data-step="2"]')).toHaveAttribute('aria-pressed', 'true');
  await kick.getByRole('button', { name: /Edit steps/ }).click();
  await kick.locator('[data-step="6"]').click();
  await page.getByRole('dialog', { name: 'Step settings' }).getByRole('button', { name: 'x3' }).click();
  await page.getByRole('dialog', { name: 'Step settings' }).getByRole('button', { name: 'Done' }).click();
  await expect(kick.locator('[data-step="6"] .mark')).toHaveText('x3');

  // Half-speed toggle cycles clean -> tape -> off
  const drums = page.locator('[data-testid=track][data-name="OS_TB_92_drum_loop_dusty.wav"]');
  await drums.getByTestId('half').click();
  await expect(drums.getByTestId('half')).toHaveText('½× clean');
  await drums.getByTestId('half').click();
  await expect(drums.getByTestId('half')).toHaveText('½× tape');
  await drums.getByTestId('half').click();

  // Undo/redo
  await kick.getByRole('button', { name: /Edit steps/ }).click(); // leave edit mode: taps toggle again
  await kick.locator('[data-step="12"]').click();
  await expect(kick.locator('[data-step="12"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(kick.locator('[data-step="12"]')).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(kick.locator('[data-step="12"]')).toHaveAttribute('aria-pressed', 'true');

  // Patterns: copy A -> B, chain A B
  await page.getByTestId('duplicate').click();
  await page.getByTestId('dup-to-B').click();
  await page.getByTestId('chain-add-B').click();
  await expect(page.getByTestId('chain')).toContainText('AB');

  // Play a moment (song mode)
  await page.getByTestId('mode-song').click();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveAttribute('aria-label', 'Stop', { timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.getByTestId('play').click();

  // FINISH
  await expect(page.getByRole('button', { name: 'reflective' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'dark', exact: true }).click();
  await page.getByTestId('finish').click();
  const beat = page.getByTestId('beat').first();
  await expect(beat.getByTestId('drive-status')).toHaveAttribute('data-status', 'in-drive', { timeout: 60_000 });

  // Files written to Drive
  const beatsFolder = drive.path('Sage Music', 'Beats')!;
  const folder = [...drive.files.values()].find((f) => f.parents.includes(beatsFolder.id))!;
  expect(folder.name).toMatch(/^\d{4}-\d{2}-\d{2}_episode-12-land$/);
  const wav = drive.child(folder.id, 'episode-12-land.wav')!;
  expect(wav.data.subarray(0, 4).toString()).toBe('RIFF');
  expect(wav.data.readUInt16LE(34)).toBe(16);
  expect(wav.data.readUInt32LE(24)).toBe(44100);
  expect(wav.data.length).toBeGreaterThan(44 + 11.9 * 44100 * 4);
  let peak = 0;
  for (let o = 44; o < wav.data.length; o += 2) peak = Math.max(peak, Math.abs(wav.data.readInt16LE(o)));
  expect(peak / 32768).toBeGreaterThan(0.8); // normalized to -1 dBFS, not silence
  // fade-out: the last 50 ms is near silent
  let tail = 0;
  for (let o = wav.data.length - 4410 * 2; o < wav.data.length; o += 2) tail = Math.max(tail, Math.abs(wav.data.readInt16LE(o)));
  expect(tail / 32768).toBeLessThan(0.05);
  const bj = JSON.parse(drive.child(folder.id, 'beat.json')!.data.toString());
  expect(bj).toMatchObject({ name: 'Episode 12 Land', bpm: 92, lengthSec: 12, requestId: 'req-ep12', license: { status: 'missing', total: 3 } });
  expect(bj.moods).toEqual(expect.arrayContaining(['reflective', 'dark']));
  expect(bj.samples.map((s: any) => s.originalName).sort()).toEqual(FILES.map((f) => f.name).sort());
  expect(drive.child(folder.id, 'license-sheet.html')!.data.toString()).toContain('OS_TB_92_drum_loop_dusty.wav');
  expect(drive.child(folder.id, 'dispute-kit.txt')!.data.toString()).toContain('NON-EXCLUSIVE');
  const idx = drive.json('Sage Music', 'beats-index.json');
  expect(idx.beats).toHaveLength(1);
  expect(idx.beats[0]).toMatchObject({ name: 'Episode 12 Land', requestId: 'req-ep12', licenseStatus: 'missing' });
  // Request marked fulfilled (Sage's file is read-only to drive.file -> sidecar status file)
  const status = drive.json('Sage Music', 'Requests', 'req-ep12.status.json');
  expect(status).toMatchObject({ id: 'req-ep12', status: 'fulfilled' });
  expect(status.beatPath).toContain('episode-12-land.wav');
  // Raw samples never uploaded
  for (const f of FILES) expect([...drive.files.values()].some((x) => x.name === f.name)).toBe(false);

  // CLEANUP: source loops removed from the phone after the undo window
  await expect(page.getByText(/Removing 3 source loops/)).toBeVisible();
  await page.locator('nav [data-tab="sounds"]').click();
  await expect(page.locator('[data-testid=sample-row] >> text=re-download').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Missing', exact: true }).click();
  await expect(page.getByTestId('sample-row')).toHaveCount(3);

  // LICENSE: share the certificate PDF back (one name has a typo -> confirm tap)
  await page.locator('nav [data-tab="beats"]').click();
  await beat.getByRole('button', { name: /Episode 12 Land/ }).click();
  await expect(beat.getByTestId('copy-names')).toContainText('Copy 3 names');
  const pdf = makePdf([
    'Splice Certified License',
    'Licensee: Olusegun Morrison',
    'OS_TB_92_drum_loop_dusty.wav',
    'SO_TB_100_keys_loop_night_Am.wav',
    'TB_kick_one_shoot_round.wav',
  ]);
  await page.locator('#file-input').setInputFiles([{ name: 'splice-license.pdf', mimeType: 'application/pdf', buffer: pdf }]);
  const review = page.getByTestId('cert-review');
  await expect(review).toBeVisible({ timeout: 30_000 });
  await review.getByTestId('confirm-fuzzy').click();
  await review.getByTestId('attach-cert').click();
  await expect(beat.getByTestId('license-status')).toHaveAttribute('data-status', 'complete');
  await expect.poll(() => drive.child(folder.id, 'splice-license.pdf')?.data.subarray(0, 5).toString(), { timeout: 30_000 }).toBe('%PDF-');
  await expect.poll(() => JSON.parse(drive.child(folder.id, 'beat.json')!.data.toString()).license.status, { timeout: 30_000 }).toBe('complete');
  await expect.poll(() => drive.json('Sage Music', 'beats-index.json').beats[0].licenseStatus).toBe('complete');

  // REOPEN: shows exactly what to re-download; re-importing relinks automatically
  await beat.getByRole('button', { name: 'Reopen to edit' }).click();
  const missing = page.getByTestId('missing-panel');
  await expect(missing).toContainText('Re-download 3 sounds');
  for (const f of FILES) await expect(missing).toContainText(f.name);
  await page.locator('#file-input').setInputFiles(FILES);
  await expect(page.getByText('3 relinked')).toBeVisible();
  await page.locator('nav [data-tab="build"]').click();
  await expect(page.getByTestId('missing-panel')).toHaveCount(0);
});

});

test('share target: manifest, service worker and POST handoff', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Web Share Target is Android/Chromium-only');
  await page.goto('./');
  const manifest = await (await page.request.get('./manifest.webmanifest')).json();
  expect(manifest.share_target).toMatchObject({ method: 'POST', enctype: 'multipart/form-data' });
  expect(manifest.share_target.params.files[0].accept).toEqual(expect.arrayContaining(['audio/*', 'application/pdf']));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Simulate Android's share: POST multipart to the share-target URL through the service worker.
  await page.evaluate(async () => {
    const fd = new FormData();
    const bytes = new Uint8Array(44 + 8820);
    const v = new DataView(bytes.buffer);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + 8820, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, 8820, true);
    fd.append('files', new File([bytes], 'XX_SHARE_120_perc_loop.wav', { type: 'audio/wav' }));
    const r = await fetch('./share-target', { method: 'POST', body: fd, redirect: 'manual' });
    return r.type;
  });
  await page.goto('./?share=1');
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible()) await skip.click();
  await page.locator('nav [data-tab="sounds"]').click();
  await expect(page.locator('[data-testid=sample-row][data-name="XX_SHARE_120_perc_loop.wav"]')).toBeVisible({ timeout: 15_000 });
});

test('works offline after first load', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit offline+SW emulation is unreliable on Windows');
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('nav.tabs')).toBeVisible();
  await context.setOffline(false);
});
