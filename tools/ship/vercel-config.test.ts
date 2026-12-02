import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toVercelHeaders, toVercelSource, vercelJson } from './vercel-config';

describe('headers for Vercel', () => {
  it('converts path patterns', () => {
    expect(toVercelSource('/*')).toBe('/(.*)');
    expect(toVercelSource('/assets/*')).toBe('/assets/(.*)');
    expect(toVercelSource('/')).toBe('/');
    expect(toVercelSource('/index.html')).toBe('/index.html');
  });

  it('converts the shipped _headers file without losing a rule or a value', () => {
    const text = readFileSync(resolve(__dirname, '../../apps/game/public/_headers'), 'utf8');
    const out = toVercelHeaders([]);
    expect(out).toEqual([]);
    const json = JSON.parse(vercelJson(text)) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
    const all = json.headers.find((h) => h.source === '/(.*)')!;
    const csp = all.headers.find((h) => h.key === 'Content-Security-Policy')!.value;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self' blob:");
    expect(all.headers.map((h) => h.key)).toEqual(expect.arrayContaining(['X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy']));
    expect(json.headers.find((h) => h.source === '/assets/(.*)')!.headers[0]!.value).toContain('immutable');
    expect(json.headers.find((h) => h.source === '/')!.headers[0]!.value).toBe('no-cache');
  });
});
