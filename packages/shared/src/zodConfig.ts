import { z } from 'zod';

/**
 * Must be the first import of the package (index.ts): zod decides whether it may compile fast parsers when a schema is created,
 * by probing `new Function('')`. Under a Content-Security-Policy without 'unsafe-eval' (the shipped one) that probe is reported
 * as a violation: harmless, but it shows up in DevTools and in Lighthouse. In the browser we switch the fast path off up front;
 * Node tools and tests keep it.
 */
if (typeof (globalThis as { document?: unknown }).document !== 'undefined') z.config({ jitless: true });
