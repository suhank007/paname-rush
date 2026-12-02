import { parseHeaders, type Rule } from './serve-dist';

export interface VercelHeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

/** "/*" -> "/(.*)", "/assets/*" -> "/assets/(.*)"; an exact path stays as it is. */
export function toVercelSource(pattern: string): string {
  if (pattern === '/*') return '/(.*)';
  if (pattern.endsWith('/*')) return `${pattern.slice(0, -1)}(.*)`;
  return pattern;
}

/** Converts the `_headers` rules (the single source of truth) to the `headers` section of a Vercel `vercel.json`. */
export function toVercelHeaders(rules: readonly Rule[]): VercelHeaderRule[] {
  return rules.filter((r) => r.headers.length > 0).map((r) => ({ source: toVercelSource(r.pattern), headers: r.headers.map(([key, value]) => ({ key, value })) }));
}

export const vercelJson = (headersFile: string): string => JSON.stringify({ headers: toVercelHeaders(parseHeaders(headersFile)) }, null, 2);
