/**
 * Builds the CrazyGames version of the game into dist-crazygames/ (index.html at the top, 1,500 files at most). The Vercel build is not touched:
 * this makes its own output folder and only reads apps/game/public.
 *
 *   CONTACT_EMAIL=you@example.com npm run ship:crazygames           (add `-- --skip-sync` to reuse what is in apps/game/public)
 *
 * What differs from the release in apps/game/dist, and why:
 *  - The map's 1,523 chunk files are bundled into packs of up to 3 x 3 chunks (about 120 files), and the manifest says where each chunk sits.
 *    The game reads a chunk from its pack when the manifest gives an offset (apps/game/src/world/chunkPacks.ts); nothing else about the map changes.
 *  - Only what the game runs on is in it: the Paris map and its two routes, plus the test circuit, as in the release. The arrondissement tracks
 *    and the dev map of the centre are left out, as they are in the release.
 *  - No Support page (it carries payment details that belong to the Vercel site), no share-preview image and tags, and no files that only a
 *    Cloudflare or Vercel host reads (_headers, 404.html, robots.txt).
 *  - The CrazyGames SDK is loaded before the game, and the game tells it when a race starts and stops. CrazyGames measures the initial download up
 *    to the first of those events; without it, it counts the whole build (73 MB, limit 50). The privacy page says so, in both languages.
 * Everything the player sees, hears and drives is the same: all nine cars and the police, all audio, all models, the credits and licences.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { WorldManifestSchema } from '@paname/shared';
import { CRAZYGAMES_SDK_URL, forCrazyGamesPrivacy, withContactAddress, withCrazyGamesSdk, withoutShareTags, withoutSupportLinks } from './crazygames-edit';
import { packChunks } from './pack-chunks';
import { parseEnvFile } from './support-page';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const game = join(root, 'apps/game');
const out = join(root, 'dist-crazygames');
/** The host's limit on files in a build. */
const FILE_LIMIT = 1500;
/** A pack is a square of this many chunks on a side: 9 chunks, about 0.4 MB. */
const TILE = 3;
/** The tracks the release ships (see tools/ship/deploy.ts): the Paris map, its two routes and the test circuit. */
const SHIPPED = ['test', 'world-paris', 'world-paris-gp', 'world-paris-seine'];

const email = process.env['CONTACT_EMAIL'];
if (!email) {
  console.error('Set CONTACT_EMAIL (it is shown on the privacy page, as in the Vercel release).');
  process.exit(2);
}
const skipSync = process.argv.includes('--skip-sync');

const run = (cmd: string, args: string[], cwd = root, env: NodeJS.ProcessEnv = process.env): void => {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], timeout: 15 * 60 * 1000 });
  if (r.status !== 0) {
    console.error(`\n${cmd} ${args.join(' ')} failed (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
const rm = (rel: string): void => rmSync(join(out, rel), { recursive: true, force: true });
const edit = (rel: string, fn: (text: string) => string): void => {
  const f = join(out, rel);
  writeFileSync(f, fn(readFileSync(f, 'utf8')));
};
const fail = (msg: string): never => {
  console.error(`\nFAIL: ${msg}`);
  process.exit(1);
};

// ---- 1. build the game into dist-crazygames
if (!skipSync) {
  run('npm', ['run', 'assets:sync']);
  run('npm', ['run', 'ship:licenses']);
} else if (!existsSync(join(game, 'public/licenses.txt'))) fail('apps/game/public/licenses.txt is missing: run without --skip-sync');
if (!existsSync(join(game, 'public/districts/world-paris/world.manifest.json'))) fail('the Paris map is not in apps/game/public/districts: run without --skip-sync');
run('npx', ['tsc', '-p', '.'], game);
rmSync(out, { recursive: true, force: true });
// no SITE_URL: this build has no canonical address of its own
run('npx', ['vite', 'build', '--outDir', '../../dist-crazygames', '--emptyOutDir'], game, { ...process.env, SITE_URL: '' });

// ---- 2. leave out what the host or the game does not need
console.log('\nleaving out what this build does not need');
for (const f of ['_headers', '404.html', 'robots.txt', 'og.png', 'support.html', 'support.js', 'support']) rm(f);
for (const f of walk(out)) if (f.endsWith('.DS_Store')) rmSync(f);
const districts = join(out, 'districts');
for (const d of readdirSync(districts, { withFileTypes: true })) if (d.isDirectory() && !SHIPPED.includes(d.name)) rm(`districts/${d.name}`);
edit('districts/index.json', (t) => {
  const kept = (JSON.parse(t) as Array<{ id: string }>).filter((e) => SHIPPED.includes(e.id));
  if (kept.map((e) => e.id).sort().join() !== [...SHIPPED].sort().join()) fail(`districts/index.json lists ${kept.map((e) => e.id).join(', ')}, expected ${SHIPPED.join(', ')}`);
  return JSON.stringify(kept, null, 2);
});

// ---- 3. the pages: no way to the Support page, no share tags, the contact address on the privacy page
edit('index.html', (t) => withCrazyGamesSdk(withoutShareTags(withoutSupportLinks('index.html', t))));
edit('about.html', (t) => withoutSupportLinks('about.html', t));
edit('changelog.html', (t) => withoutSupportLinks('changelog.html', t));
edit('privacy.html', (t) => withContactAddress(forCrazyGamesPrivacy(withoutSupportLinks('privacy.html', t)), email));
const bundles = readdirSync(join(out, 'assets')).filter((f) => /^index-.*\.js$/.test(f));
if (bundles.length !== 1) fail(`expected one game script in assets/, found ${bundles.length}`);
edit(`assets/${bundles[0]}`, (t) => withoutSupportLinks('bundle', t));

// ---- 4. bundle the map's chunk files into packs
console.log('\nbundling the map chunks into packs');
const world = join(out, 'districts/world-paris');
const manifest = WorldManifestSchema.parse(JSON.parse(readFileSync(join(world, 'world.manifest.json'), 'utf8')));
const { packs, chunks } = packChunks(manifest.chunks, manifest.chunkSize, TILE, (f) => readFileSync(join(world, f)));
mkdirSync(join(world, 'packs'), { recursive: true });
for (const p of packs) writeFileSync(join(world, p.file), p.data);
rmSync(join(world, 'chunks'), { recursive: true, force: true });
const packed = WorldManifestSchema.parse({ ...manifest, chunks });
writeFileSync(join(world, 'world.manifest.json'), JSON.stringify(packed));
console.log(`${chunks.length} chunks in ${packs.length} packs (${(Math.max(...packs.map((p) => p.data.length)) / 1024).toFixed(0)} KB the largest)`);

// ---- 5. check the result
console.log('\nchecking the build');
const files = walk(out).map((f) => relative(out, f));
const problems: string[] = [];

if (!files.includes('index.html')) problems.push('index.html is not at the top level');
if (files.length > FILE_LIMIT) problems.push(`${files.length} files, over the limit of ${FILE_LIMIT}`);

// The CrazyGames upload page decides from a file's first two bytes that it is gzip (1f 8b) or Brotli (ce b2) and then unzips the whole file in
// the browser to measure it. A file that starts that way but is not one stream (a pack made of several) fails the upload.
for (const f of files) {
  const head = readFileSync(join(out, f)).subarray(0, 2);
  if ((head[0] === 0x1f && head[1] === 0x8b) || (head[0] === 0xce && head[1] === 0xb2)) problems.push(`${f}: starts like a gzip or Brotli file, which the CrazyGames upload page would try to unzip`);
}

// every chunk is in its pack, whole, and unzips to the size the manifest recorded
const packData = new Map(packs.map((p) => [p.file, p.data]));
let checked = 0;
for (const c of packed.chunks) {
  const data = readFileSync(join(world, c.file));
  if (!packData.has(c.file) || c.off === undefined || c.len === undefined || c.off + c.len > data.length) {
    problems.push(`chunk ${c.file}: not inside its pack`);
    continue;
  }
  const raw = gunzipSync(data.subarray(c.off, c.off + c.len));
  if (raw.length !== c.bytes) problems.push(`chunk at ${c.x},${c.z}: unzips to ${raw.length} bytes, the manifest says ${c.bytes}`);
  checked++;
}
console.log(`${checked} of ${packed.chunks.length} chunks unzip to the size the manifest records`);

// every file the pages name is there, and nothing points at the root of the host (the game sits in a folder on the host)
const textFiles = files.filter((f) => /\.(html|js|json|webmanifest|txt)$/.test(f) && !f.startsWith('districts/world-paris/'));
for (const f of files.filter((n) => n.endsWith('.html'))) {
  const html = readFileSync(join(out, f), 'utf8');
  for (const m of html.matchAll(/(?:href|src)="([^"]+)"|url\(['"]?([^'")]+)/g)) {
    const ref = (m[1] ?? m[2])!;
    if (/^(https?:|mailto:|data:|#|javascript:)/.test(ref)) continue;
    if (ref.startsWith('/')) {
      problems.push(`${f}: "${ref}" points at the root of the host`);
      continue;
    }
    const target = resolve(dirname(join(out, f)), ref.split(/[?#]/)[0]!);
    if (!existsSync(target)) problems.push(`${f}: "${ref}" is not in the build`);
  }
}

// the SDK is loaded once, before the game script, and the game script is the one that reports gameplay to it (without that report
// CrazyGames counts the whole build against its 50 MB limit, and the Paris map alone is 61 MB)
const indexHtml = readFileSync(join(out, 'index.html'), 'utf8');
const sdkAt = indexHtml.indexOf(`<script src="${CRAZYGAMES_SDK_URL}"></script>`);
if (sdkAt < 0 || indexHtml.split(CRAZYGAMES_SDK_URL).length !== 2) problems.push('index.html: the CrazyGames SDK script is not there exactly once');
else if (sdkAt > indexHtml.indexOf('<script type="module"')) problems.push('index.html: the CrazyGames SDK loads after the game script');
if (!readFileSync(join(out, 'assets', bundles[0]!), 'utf8').includes('gameplayStart')) problems.push(`assets/${bundles[0]}: the game does not report gameplay start to CrazyGames`);
// the privacy page must not claim what the SDK makes untrue
const privacy = readFileSync(join(out, 'privacy.html'), 'utf8');
if (/Vercel|third-party scripts|script tiers|only loads its own files|charge uniquement ses propres fichiers|sends no information about you/.test(privacy)) problems.push('privacy.html: still says the game is hosted by Vercel, loads no third-party script, or sends nothing anywhere');

// nothing of the Support page, no placeholder left, none of the payment details
const forbidden: Array<[string, RegExp]> = [
  ['a link to the Support page', /support\.html|btnSupport/],
  ['a placeholder', /__(PAYPAL|UPI|CONTACT)_/],
  ['a mention of the Support page or of gifts by PayPal or UPI', /Support the game|Support page|Support button|Supporting the game|Soutenir le jeu|PayPal|\bUPI\b/],
];
const secrets: string[] = [];
const envFile = join(root, '.env.support');
if (existsSync(envFile)) for (const v of Object.values(parseEnvFile(readFileSync(envFile, 'utf8')))) if (v.length >= 6) secrets.push(v);
for (const f of textFiles) {
  const t = readFileSync(join(out, f), 'utf8');
  for (const [what, re] of forbidden) if (re.test(t)) problems.push(`${f}: has ${what}`);
  for (const s of secrets) if (t.includes(s)) problems.push(`${f}: has one of the payment details`);
}
if (files.some((f) => f.startsWith('support'))) problems.push('support files are in the build');

if (problems.length > 0) {
  console.error(problems.slice(0, 30).map((p) => `  - ${p}`).join('\n'));
  fail(`${problems.length} problem${problems.length === 1 ? '' : 's'} found`);
}

// ---- 6. the numbers
const byFolder = new Map<string, number>();
for (const f of files) byFolder.set(f.includes('/') ? f.split('/')[0]! : '(top level)', (byFolder.get(f.includes('/') ? f.split('/')[0]! : '(top level)') ?? 0) + 1);
const bytes = files.reduce((n, f) => n + statSync(join(out, f)).size, 0);
console.log(`\nFiles by folder:\n${[...byFolder].sort((a, b) => b[1] - a[1]).map(([d, n]) => `  ${String(n).padStart(5)}  ${d}`).join('\n')}`);
console.log(`\nOK: ${files.length} files (limit ${FILE_LIMIT}), ${(bytes / 1e6).toFixed(1)} MB, index.html at the top level\nWrote ${relative(root, out)}/`);
