// Google Drive, direct from the browser: Google Identity Services token client (no backend).
// Scopes: drive.file (create/update the app's own files) + drive.readonly (read Sage's request files).
import { SAGE_README } from './sageReadme';

export const ROOT_FOLDER = 'Sage Music';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';

export const SCOPES_STANDARD = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly';
export const SCOPES_FULL = 'https://www.googleapis.com/auth/drive';

export class NeedsAuth extends Error {
  constructor(msg = 'Google Drive sign-in needed') {
    super(msg);
  }
}

export interface DriveTree {
  rootId: string;
  beatsId: string;
  requestsId: string;
}

const LS = {
  clientId: 'qb.clientId',
  token: 'qb.token',
  scope: 'qb.scopeMode',
  tree: 'qb.tree',
};

export const getClientId = () => localStorage.getItem(LS.clientId) || '';
export const setClientId = (v: string) => localStorage.setItem(LS.clientId, v.trim());
export const getScopeMode = (): 'standard' | 'full' => (localStorage.getItem(LS.scope) === 'full' ? 'full' : 'standard');
export const setScopeMode = (m: 'standard' | 'full') => localStorage.setItem(LS.scope, m);

interface Tok {
  access_token: string;
  expires_at: number;
  scope: string;
}
function loadTok(): Tok | null {
  try {
    const t = JSON.parse(localStorage.getItem(LS.token) || 'null');
    return t && t.expires_at > Date.now() + 60_000 ? t : null;
  } catch {
    return null;
  }
}
export const hasValidToken = () => !!loadTok();
export const wasConnected = () => !!localStorage.getItem(LS.tree);
export function disconnect() {
  const t = loadTok();
  localStorage.removeItem(LS.token);
  localStorage.removeItem(LS.tree);
  try {
    if (t) (window as any).google?.accounts?.oauth2?.revoke?.(t.access_token, () => {});
  } catch {
    /* ignore */
  }
}

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((res, rej) => {
    const t = setTimeout(() => {
      gisPromise = null;
      rej(new Error('Google sign-in did not load. Check your connection and try again.'));
    }, 15000);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      clearTimeout(t);
      res();
    };
    s.onerror = () => {
      clearTimeout(t);
      gisPromise = null;
      rej(new Error('Could not load Google sign-in (offline?)'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Ask Google for an access token. Must be called from a tap the first time (popup). */
export async function requestToken(interactive = true): Promise<string> {
  const clientId = getClientId();
  if (!clientId) throw new NeedsAuth('Add your OAuth client ID in Settings first');
  await loadGis();
  const scope = getScopeMode() === 'full' ? SCOPES_FULL : SCOPES_STANDARD;
  return new Promise((resolve, reject) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope,
      prompt: interactive ? '' : 'none',
      callback: (r: any) => {
        if (r.error || !r.access_token) return reject(new NeedsAuth(r.error_description || r.error || 'Sign-in cancelled'));
        const tok: Tok = { access_token: r.access_token, expires_at: Date.now() + (Number(r.expires_in) || 3599) * 1000, scope: r.scope || scope };
        localStorage.setItem(LS.token, JSON.stringify(tok));
        resolve(tok.access_token);
      },
      error_callback: (e: any) => reject(new NeedsAuth(e?.message || e?.type || 'Sign-in window closed')),
    });
    client.requestAccessToken();
  });
}

function token(): string {
  const t = loadTok();
  if (!t) throw new NeedsAuth();
  return t.access_token;
}

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('offline');
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token()}` } });
  if (r.status === 401) {
    localStorage.removeItem(LS.token);
    throw new NeedsAuth('Google sign-in expired');
  }
  if (!r.ok) {
    let msg = `${r.status}`;
    try {
      const j = await r.json();
      msg += ' ' + (j.error?.message || '');
    } catch {
      /* ignore */
    }
    const e: any = new Error(`Drive error ${msg}`);
    e.status = r.status;
    throw e;
  }
  return r;
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
const qEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export interface DFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
}

export async function findChild(parentId: string, name: string, folder?: boolean): Promise<DFile | null> {
  const q = `name = '${qEsc(name)}' and '${parentId}' in parents and trashed = false${folder ? ` and mimeType = '${FOLDER}'` : ''}`;
  const r = await api(`${API}/files?${qs({ q, fields: 'files(id,name,mimeType,modifiedTime)', pageSize: '10', spaces: 'drive' })}`);
  const j = await r.json();
  return j.files?.[0] ?? null;
}

export async function listChildren(parentId: string): Promise<DFile[]> {
  const out: DFile[] = [];
  let pageToken = '';
  do {
    const p: Record<string, string> = { q: `'${parentId}' in parents and trashed = false`, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime)', pageSize: '200', spaces: 'drive' };
    if (pageToken) p.pageToken = pageToken;
    const j = await (await api(`${API}/files?${qs(p)}`)).json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

export async function createFolder(name: string, parentId: string): Promise<string> {
  const r = await api(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
  });
  return (await r.json()).id;
}

export async function ensureFolder(name: string, parentId: string): Promise<string> {
  const f = await findChild(parentId, name, true);
  return f ? f.id : createFolder(name, parentId);
}

type Body = string | ArrayBuffer | Blob;
const enc = new TextEncoder();
// Bodies are sent as plain bytes (not Blobs): simplest for fetch everywhere, and inspectable in tests.
async function toBytes(b: Body): Promise<Uint8Array> {
  if (typeof b === 'string') return enc.encode(b);
  if (b instanceof ArrayBuffer) return new Uint8Array(b);
  return new Uint8Array(await b.arrayBuffer());
}
function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export async function createFile(parentId: string, name: string, mime: string, body: Body): Promise<string> {
  const boundary = 'qb' + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, parents: [parentId], mimeType: mime });
  const multipart = concat([
    enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    await toBytes(body),
    enc.encode(`\r\n--${boundary}--`),
  ]);
  const r = await api(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body: multipart, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` } });
  return (await r.json()).id;
}

export async function updateFile(fileId: string, mime: string, body: Body): Promise<void> {
  await api(`${UPLOAD}/files/${fileId}?uploadType=media&fields=id`, { method: 'PATCH', body: concat([await toBytes(body)]), headers: { 'Content-Type': mime } });
}

/** Create or overwrite a file by name in a folder. */
export async function upsertFile(parentId: string, name: string, mime: string, body: Body): Promise<string> {
  const f = await findChild(parentId, name);
  if (f) {
    await updateFile(f.id, mime, body);
    return f.id;
  }
  return createFile(parentId, name, mime, body);
}

export async function readText(fileId: string): Promise<string> {
  return (await api(`${API}/files/${fileId}?alt=media`)).text();
}

export async function readJsonByName(parentId: string, name: string): Promise<any | null> {
  const f = await findChild(parentId, name);
  if (!f) return null;
  try {
    return JSON.parse(await readText(f.id));
  } catch {
    return null;
  }
}

export function cachedTree(): DriveTree | null {
  try {
    return JSON.parse(localStorage.getItem(LS.tree) || 'null');
  } catch {
    return null;
  }
}

/** My Drive / Sage Music / { Beats/, Requests/, beats-index.json, README.md } — create anything missing. */
export async function ensureTree(force = false): Promise<DriveTree> {
  const c = cachedTree();
  if (c && !force) return c;
  const rootId = await ensureFolder(ROOT_FOLDER, 'root');
  const beatsId = await ensureFolder('Beats', rootId);
  const requestsId = await ensureFolder('Requests', rootId);
  if (!(await findChild(rootId, 'beats-index.json'))) {
    await createFile(rootId, 'beats-index.json', 'application/json', JSON.stringify({ schema: 'quick-beats/index@1', updatedAt: new Date().toISOString(), beats: [] }, null, 2));
  }
  await upsertFile(rootId, 'README.md', 'text/markdown', SAGE_README);
  const t = { rootId, beatsId, requestsId };
  localStorage.setItem(LS.tree, JSON.stringify(t));
  return t;
}

/** Interactive connect from a tap: token + folder tree. */
export async function connect(): Promise<DriveTree> {
  await requestToken(true);
  return ensureTree(true);
}
