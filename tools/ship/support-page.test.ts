import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fillSupportPage, parseEnvFile, resolveSupportDetails, type SupportDetails } from './support-page';

// made-up details: the real ones never go in the repository
const FAKE: SupportDetails = { PAYPAL_URL: 'https://www.paypal.com/qrcodes/p2pqrc/EXAMPLE', PAYPAL_EMAIL: 'someone@example.com', UPI_ID: '1234567890@examplebank', UPI_NAME: 'EXAMPLE PERSON' };
const here = dirname(fileURLToPath(import.meta.url));
const page = readFileSync(join(here, '../../apps/game/public/support.html'), 'utf8');

describe('reading the payment details file', () => {
  it('reads KEY=VALUE lines and skips comments, blanks and quotes', () => {
    const f = parseEnvFile('# a note\n\nPAYPAL_EMAIL = "a@b.c"\nUPI_NAME=TWO WORDS\n  UPI_ID=x@y  \n#COMMENTED=1\n');
    expect(f).toEqual({ PAYPAL_EMAIL: 'a@b.c', UPI_NAME: 'TWO WORDS', UPI_ID: 'x@y' });
  });
  it('lets environment variables win over the file', () => {
    const r = resolveSupportDetails({ UPI_ID: 'env@bank' }, { ...FAKE, UPI_ID: 'file@bank' });
    expect(r.details?.UPI_ID).toBe('env@bank');
    expect(r.details?.PAYPAL_EMAIL).toBe('someone@example.com');
  });
  it('names what is missing', () => {
    const r = resolveSupportDetails({}, { PAYPAL_URL: FAKE.PAYPAL_URL });
    expect(r.details).toBeNull();
    expect(r.missing).toEqual(['PAYPAL_EMAIL', 'UPI_ID', 'UPI_NAME']);
  });
  it('rejects a PayPal link that is not PayPal and a UPI ID that is not one', () => {
    expect(resolveSupportDetails({}, { ...FAKE, PAYPAL_URL: 'https://evil.example/pay' }).problems).toHaveLength(1);
    expect(resolveSupportDetails({}, { ...FAKE, UPI_ID: 'not a upi id' }).problems).toHaveLength(1);
    expect(resolveSupportDetails({}, FAKE).problems).toEqual([]);
  });
});

describe('support.html', () => {
  it('has no placeholder left once it is filled', () => {
    const out = fillSupportPage(page, FAKE);
    expect(out).not.toMatch(/__(PAYPAL|UPI)_/);
    expect(out).toContain('someone@example.com');
    expect(out).toContain('1234567890@examplebank');
  });
  it('builds a UPI link a payment app understands, with the name encoded', () => {
    const out = fillSupportPage(page, FAKE);
    const href = /href="(upi:\/\/pay[^"]+)"/.exec(out)?.[1]?.replaceAll('&amp;', '&');
    expect(href).toBeDefined();
    const u = new URL(href ?? '');
    expect(u.searchParams.get('pa')).toBe('1234567890@examplebank');
    expect(u.searchParams.get('pn')).toBe('EXAMPLE PERSON');
    expect(u.searchParams.get('cu')).toBe('INR');
  });
  it('points the PayPal button at the PayPal link and copies the right text', () => {
    const out = fillSupportPage(page, FAKE);
    expect(out).toContain('href="https://www.paypal.com/qrcodes/p2pqrc/EXAMPLE"');
    expect(out).toContain('data-copy="someone@example.com"');
    expect(out).toContain('data-copy="1234567890@examplebank"');
  });
  it('escapes what goes into the page', () => {
    const out = fillSupportPage(page, { ...FAKE, PAYPAL_EMAIL: 'a"><script>x</script>@b.c' });
    expect(out).not.toContain('<script>x</script>');
  });
  it('loads its script from the site (the security policy forbids inline scripts)', () => {
    expect(page).toMatch(/<script src="support\.js" defer><\/script>/);
    expect(page.replace(/<script src="support\.js" defer><\/script>/, '')).not.toMatch(/<script/);
  });
});
