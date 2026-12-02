/**
 * Serves apps/game/dist the way a static host will (Vercel, Cloudflare Pages): static files, 404.html for missing paths, and the
 * rules of dist/_headers (Cloudflare's format, the single source of truth for the headers; tools/ship/vercel-config.ts converts them). Used by `npm run ship:verify` and by Lighthouse so they test what visitors will get.
 *   npx tsx tools/ship/serve-dist.ts [port]      (default 4180)
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'apps/game/dist');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.map': 'application/json',
};

export interface Rule {
  pattern: string;
  headers: Array<[string, string]>;
}

/** Parses the Cloudflare `_headers` format: a path line, then indented "Name: value" lines; '#' starts a comment. */
export function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ pattern: line.trim(), headers: [] });
    else {
      const i = line.indexOf(':');
      if (i > 0 && rules.length > 0) rules[rules.length - 1]!.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

export function matches(pattern: string, path: string): boolean {
  if (pattern === '/*') return true;
  if (pattern.endsWith('/*')) return path.startsWith(pattern.slice(0, -1));
  return pattern === path;
}

export function headersFor(rules: Rule[], path: string): Array<[string, string]> {
  const out = new Map<string, string>();
  for (const r of rules) if (matches(r.pattern, path)) for (const [k, v] of r.headers) out.set(k, out.has(k) ? `${out.get(k)}, ${v}` : v);
  return [...out];
}

export function startServer(port: number): Promise<Server> {
  const rules = existsSync(join(dist, '_headers')) ? parseHeaders(readFileSync(join(dist, '_headers'), 'utf8')) : [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = decodeURIComponent(url.pathname);
    let file = normalize(join(dist, path.endsWith('/') ? `${path}index.html` : path));
    let status = 200;
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
      file = join(dist, '404.html');
      status = 404;
    }
    let body = readFileSync(file);
    const h: Record<string, string> = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' };
    // like Cloudflare, compress text-like files (the real host uses Brotli, which is smaller still)
    if (/\.(html|js|css|json|svg|txt|wasm|webmanifest)$/.test(file) && /gzip/.test(req.headers['accept-encoding'] ?? '')) {
      body = gzipSync(body);
      h['Content-Encoding'] = 'gzip';
    }
    h['Content-Length'] = String(body.length);
    for (const [k, v] of headersFor(rules, url.pathname)) h[k] = v;
    res.writeHead(status, h);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise((resolveListen) => server.listen(port, '127.0.0.1', () => resolveListen(server)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 4180);
  await startServer(port);
  console.log(`serving apps/game/dist with its _headers on http://127.0.0.1:${port}/`);
}
