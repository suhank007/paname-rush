/**
 * The Support page's payment details (PayPal link and email, UPI ID and name) live outside git: environment variables, or the git-ignored
 * file `.env.support` at the repo root (one KEY=VALUE per line). `deploy.ts` fills them into dist/support.html, so they are on the
 * published site but never in the repository.
 */
export const SUPPORT_KEYS = ['PAYPAL_URL', 'PAYPAL_EMAIL', 'UPI_ID', 'UPI_NAME'] as const;
export type SupportDetails = Record<(typeof SUPPORT_KEYS)[number], string>;

/** KEY=VALUE lines; blank lines and # comments are skipped; one pair of surrounding quotes is removed. */
export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m?.[1]) out[m[1]] = (m[2] ?? '').replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** Environment variables win over the file. Returns what is missing instead of throwing, so the caller words the error. */
export function resolveSupportDetails(env: Record<string, string | undefined>, file: Record<string, string>): { details: SupportDetails | null; missing: string[]; problems: string[] } {
  const found: Partial<SupportDetails> = {};
  const missing: string[] = [];
  for (const k of SUPPORT_KEYS) {
    const v = env[k] ?? file[k];
    if (v) found[k] = v;
    else missing.push(k);
  }
  if (missing.length > 0) return { details: null, missing, problems: [] };
  const details = found as SupportDetails;
  const problems: string[] = [];
  if (!/^https:\/\/(www\.)?paypal\.com\//.test(details.PAYPAL_URL)) problems.push('PAYPAL_URL must be an https://www.paypal.com/ link');
  if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(details.UPI_ID)) problems.push('UPI_ID must look like name@bank');
  return { details, missing: [], problems };
}

/** Replaces every placeholder in support.html. The name goes into a link, so it is URL-encoded there; everything else is HTML-escaped. */
export function fillSupportPage(html: string, d: SupportDetails): string {
  const esc = (s: string): string => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return html
    .replaceAll('__PAYPAL_URL__', esc(d.PAYPAL_URL))
    .replaceAll('__PAYPAL_EMAIL__', esc(d.PAYPAL_EMAIL))
    .replaceAll('__UPI_ID__', esc(d.UPI_ID))
    .replaceAll('__UPI_NAME_ENC__', encodeURIComponent(d.UPI_NAME));
}
