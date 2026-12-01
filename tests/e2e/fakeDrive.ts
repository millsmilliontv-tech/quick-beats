// In-memory Google Drive + Google Identity Services stand-in, wired in with page.route().
import type { Page, Route } from '@playwright/test';

export interface FFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  data: Buffer;
  foreign?: boolean; // created by someone else (Sage): drive.file scope can't edit it
}

const FOLDER = 'application/vnd.google-apps.folder';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };

export class FakeDrive {
  files = new Map<string, FFile>();
  calls: string[] = [];
  private n = 0;
  token = 'test-token';

  add(f: Omit<FFile, 'id'> & { id?: string }): FFile {
    const file = { id: f.id || `f${++this.n}`, ...f } as FFile;
    this.files.set(file.id, file);
    return file;
  }
  folder(name: string, parent = 'root', foreign = false) {
    return this.add({ name, mimeType: FOLDER, parents: [parent], data: Buffer.alloc(0), foreign });
  }
  child(parentId: string, name: string) {
    return [...this.files.values()].find((f) => f.parents.includes(parentId) && f.name === name);
  }
  path(...names: string[]): FFile | undefined {
    let cur = 'root';
    let f: FFile | undefined;
    for (const n of names) {
      f = this.child(cur, n);
      if (!f) return undefined;
      cur = f.id;
    }
    return f;
  }
  json(...names: string[]) {
    const f = this.path(...names);
    return f ? JSON.parse(f.data.toString('utf8')) : undefined;
  }

  private query(q: string): FFile[] {
    const name = /name = '((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\(.)/g, '$1');
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    const mime = /mimeType = '([^']+)'/.exec(q)?.[1];
    return [...this.files.values()].filter((f) => (!name || f.name === name) && (!parent || f.parents.includes(parent)) && (!mime || f.mimeType === mime));
  }

  async install(page: Page) {
    // Google Identity Services stand-in. Injected as an init script too, because WebKit doesn't let
    // Playwright route <script> element loads; the app skips loading GIS when window.google exists.
    await page.addInitScript((token) => {
      (window as any).google = { accounts: { oauth2: {
        initTokenClient: (c: any) => ({ requestAccessToken: () => setTimeout(() => c.callback({ access_token: token, expires_in: 3599, scope: c.scope }), 20) }),
        revoke: (_t: string, cb?: () => void) => cb && cb(),
      } } };
    }, this.token);
    await page.route('https://accounts.google.com/gsi/client', (r) =>
      r.fulfill({
        contentType: 'text/javascript',
        headers: CORS,
        body: `window.google={accounts:{oauth2:{initTokenClient:function(c){return{requestAccessToken:function(){setTimeout(function(){c.callback({access_token:${JSON.stringify(this.token)},expires_in:3599,scope:c.scope})},20)}}},revoke:function(t,cb){cb&&cb()}}}};`,
      }),
    );
    await page.route((url) => url.hostname === 'www.googleapis.com', (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      return this.handle(r);
    });
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    this.calls.push(`${method} ${url.pathname}${url.search.includes('uploadType') ? '?' + url.searchParams.get('uploadType') : ''}`);
    const headers = await req.allHeaders(); // headers() omits Authorization on WebKit
    if (headers['authorization'] !== `Bearer ${this.token}`) return route.fulfill({ headers: CORS, status: 401, json: { error: { message: 'bad token' } } });
    const m = /^\/(upload\/)?drive\/v3\/files(?:\/([^/]+))?$/.exec(url.pathname);
    if (!m) return route.fulfill({ headers: CORS, status: 404, json: { error: { message: 'unknown endpoint' } } });
    const [, upload, id] = m;
    if (method === 'GET' && !id) {
      const files = this.query(url.searchParams.get('q') || '').map(({ id, name, mimeType }) => ({ id, name, mimeType }));
      return route.fulfill({ headers: CORS, json: { files } });
    }
    if (method === 'GET' && id) {
      const f = this.files.get(id);
      if (!f) return route.fulfill({ headers: CORS, status: 404, json: { error: { message: 'not found' } } });
      if (url.searchParams.get('alt') === 'media') return route.fulfill({ headers: CORS, body: f.data, contentType: f.mimeType });
      return route.fulfill({ headers: CORS, json: { id: f.id, name: f.name, mimeType: f.mimeType } });
    }
    if (method === 'POST' && !upload) {
      const meta = JSON.parse(req.postData() || '{}');
      const f = this.add({ name: meta.name, mimeType: meta.mimeType || 'application/octet-stream', parents: meta.parents || ['root'], data: Buffer.alloc(0) });
      return route.fulfill({ headers: CORS, json: { id: f.id } });
    }
    if (method === 'POST' && upload) {
      const body = req.postDataBuffer()!;
      const boundary = /boundary=([^;]+)/.exec(headers['content-type'] || '')![1];
      const parts = splitMultipart(body, boundary);
      const meta = JSON.parse(parts[0].body.toString('utf8'));
      const f = this.add({ name: meta.name, mimeType: meta.mimeType, parents: meta.parents, data: parts[1].body });
      return route.fulfill({ headers: CORS, json: { id: f.id } });
    }
    if (method === 'PATCH' && upload && id) {
      const f = this.files.get(id);
      if (!f) return route.fulfill({ headers: CORS, status: 404, json: { error: { message: 'not found' } } });
      if (f.foreign) return route.fulfill({ headers: CORS, status: 403, json: { error: { message: 'The user has not granted the app write access to the file' } } });
      f.data = req.postDataBuffer() || Buffer.alloc(0);
      return route.fulfill({ headers: CORS, json: { id } });
    }
    return route.fulfill({ headers: CORS, status: 400, json: { error: { message: 'unsupported' } } });
  }
}

function splitMultipart(body: Buffer, boundary: string): { body: Buffer }[] {
  const delim = Buffer.from(`--${boundary}`);
  const out: { body: Buffer }[] = [];
  let pos = body.indexOf(delim);
  while (pos >= 0) {
    const next = body.indexOf(delim, pos + delim.length);
    if (next < 0) break;
    const part = body.subarray(pos + delim.length, next);
    const hdrEnd = part.indexOf('\r\n\r\n');
    if (hdrEnd >= 0) {
      let content = part.subarray(hdrEnd + 4);
      if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2);
      out.push({ body: content });
    }
    pos = next;
  }
  return out;
}

/** Minimal valid one-page PDF with the given text lines (Helvetica). */
export function makePdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = ['BT', '/F1 10 Tf', '40 800 Td', '14 TL', ...lines.map((l) => `(${esc(l)}) '`), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
