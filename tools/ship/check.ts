/**
 * Release readiness check on apps/game/dist (run `npm run build` first). Prints what is blocking a deploy and what still needs
 * you. Exit code 1 on any ERROR; with --strict the "needs you" items fail too (the deploy script uses --strict).
 *   npx tsx tools/ship/check.ts [--strict]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = join(root, 'apps/game/dist');
const strict = process.argv.includes('--strict');
const errors: string[] = [];
const todo: string[] = [];
const ok: string[] = [];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('apps/game/dist/index.html is missing: run `npm run build` first');
  process.exit(1);
}
const files = walk(dist);
const rel = (p: string): string => relative(dist, p);
const has = (f: string): boolean => existsSync(join(dist, f));

// ---- required files
for (const f of ['index.html', '404.html', '_headers', 'robots.txt', 'site.webmanifest', 'privacy.html', 'changelog.html', 'about.html', 'support.html', 'support.js', 'support/paypal-qr.jpg', 'support/upi-qr.jpg', 'licenses.txt', 'og.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']) {
  if (!has(f)) errors.push(`missing ${f}`);
}
const count = (dir: string, ext: string): number => (has(dir) ? readdirSync(join(dist, dir)).filter((f) => f.endsWith(ext)).length : 0);
if (count('models/props', '.glb') < 6) errors.push(`only ${count('models/props', '.glb')} of 6 prop models in dist/models/props`);
if (count('models/peds', '.glb') < 8) errors.push(`only ${count('models/peds', '.glb')} of 8 pedestrian models in dist/models/peds`);
if (count('models/cars', '.glb') < 12) errors.push(`only ${count('models/cars', '.glb')} of 12 cars (9 garage cars and 3 patrol cars) in dist/models/cars`);
if (!has('models/police/mounted.glb')) errors.push('missing models/police/mounted.glb (the mounted officer)');
if (!has('brand/cover.jpg')) errors.push('missing brand/cover.jpg (the cover art shown after the Bivonix ident)');
if (!has('models/police/bike.glb')) errors.push('missing models/police/bike.glb (the police motorcycle)');
if (has('textures/facade_kit.png') || has('textures/facade_kit_emissive.png')) errors.push('the PNG atlases (2 MB) ship in dist/textures: only the WebP files should');
if (!has('textures/facade_kit.webp') || !has('textures/facade_kit_emissive.webp')) errors.push('missing the facade kit atlas in dist/textures');
const districts = has('districts') ? readdirSync(join(dist, 'districts')).filter((d) => has(`districts/${d}/track.json`)) : [];
if (has('districts/world-paris/world.manifest.json')) {
  // the release: the Paris map and its two routes (the arrondissement tracks are not shipped)
  for (const id of ['world-paris', 'world-paris-gp', 'world-paris-seine']) if (!has(`districts/${id}/track.json`)) errors.push(`missing districts/${id}/track.json`);
  if (count('districts/world-paris/chunks', '.bin') < 1000) errors.push(`only ${count('districts/world-paris/chunks', '.bin')} map chunks in dist/districts/world-paris/chunks`);
} else if (districts.length < 21) errors.push(`only ${districts.length} districts in dist/districts (expected the 20 arrondissements plus the Concorde route, and the test circuit)`);

// ---- things that must not ship
const junk = files.filter((f) => /\.(map|blend1?|psd|kra|xcf)$/.test(f));
if (junk.length > 0) errors.push(`files that should not ship: ${junk.slice(0, 5).map(rel).join(', ')}${junk.length > 5 ? ' ...' : ''}`);
const adSrc = readFileSync(join(root, 'apps/game/src/ui/adSlot.ts'), 'utf8');
if (/enabled:\s*true/.test(adSrc)) errors.push('ADS.enabled is true: ad code must not ship until privacy.html, consent and the CSP are updated (see adSlot.ts)');
else ok.push('ads are off (stub only)');

// ---- headers
if (has('_headers')) {
  const h = readFileSync(join(dist, '_headers'), 'utf8');
  for (const needle of ['Content-Security-Policy', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'X-Frame-Options']) {
    if (!h.includes(needle)) errors.push(`_headers has no ${needle}`);
  }
  if (/unsafe-eval(?!')/.test(h.replace("'wasm-unsafe-eval'", ''))) errors.push("the CSP allows 'unsafe-eval'");
}

// ---- size budgets
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = /src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
if (entry) {
  const gz = gzipSync(readFileSync(join(dist, entry))).length;
  const kb = gz / 1024;
  if (gz > 2 * 1024 * 1024) errors.push(`initial JS is ${kb.toFixed(0)} kB gzipped (budget 2,048 kB)`);
  else ok.push(`initial JS ${kb.toFixed(0)} kB gzipped (budget 2,048 kB)`);
} else errors.push('could not find the entry script in index.html');
const total = files.reduce((n, f) => n + statSync(f).size, 0);
ok.push(`dist is ${(total / 1048576).toFixed(1)} MB in ${files.length} files`);
if (total > 96 * 1048576) errors.push(`dist is ${(total / 1048576).toFixed(0)} MB: Vercel's free plan takes 100 MB per deployment`);
// the first race downloads: page + code + one district + shared models/textures
const dl = (p: string): number => (has(p) ? statSync(join(dist, p)).size : 0);
const oneDistrict = has('districts/09-opera-grands-boulevards') ? walk(join(dist, 'districts/09-opera-grands-boulevards')).reduce((n, f) => n + statSync(f).size, 0) : 0;
ok.push(`first race download is about ${((dl(entry ?? '') + dl('textures/facade_kit.webp') + dl('textures/facade_kit_emissive.webp') + oneDistrict + walk(join(dist, 'models/cars')).reduce((n, f) => n + statSync(f).size, 0) + dl('models/police/mounted.glb') + dl('models/police/bike.glb')) / 1048576).toFixed(1)} MB before compression (code, atlas, one district, the cars and the mounted officer)`);

// ---- placeholders that need the owner
const privacy = has('privacy.html') ? readFileSync(join(dist, 'privacy.html'), 'utf8') : '';
if (privacy.includes('__CONTACT_EMAIL__')) todo.push('privacy.html still says __CONTACT_EMAIL__: set CONTACT_EMAIL (the deploy script fills it in)');
const supportPage = has('support.html') ? readFileSync(join(dist, 'support.html'), 'utf8') : '';
if (/__(PAYPAL|UPI)_/.test(supportPage)) todo.push('support.html still has __PAYPAL_*/__UPI_* placeholders: the deploy script fills them in from .env.support');
if (/__SITE_URL__/.test(html)) errors.push('index.html still contains __SITE_URL__ (the build did not run the site-url plugin)');
if (!/rel="canonical"/.test(html)) todo.push('no canonical link: build with SITE_URL=https://your-domain so the social preview and canonical address are absolute');

console.log('\nShip check');
for (const m of ok) console.log(`  ok     ${m}`);
for (const m of todo) console.log(`  NEEDS YOU  ${m}`);
for (const m of errors) console.log(`  ERROR  ${m}`);
if (errors.length > 0 || (strict && todo.length > 0)) {
  console.log(`\n${errors.length} error(s)${strict ? `, ${todo.length} item(s) needing you` : ''}: not ready to deploy`);
  process.exit(1);
}
console.log(todo.length > 0 ? `\nready to deploy once the ${todo.length} item(s) above are done` : '\nready to deploy');
