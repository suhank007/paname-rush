/**
 * Builds a release and publishes apps/game/dist to Vercel as a static site (production).
 *   CONTACT_EMAIL=you@example.com npm run deploy                 (project name defaults to paname-rush)
 *   (the Support page's PayPal and UPI details come from .env.support, which is git-ignored: PAYPAL_URL, PAYPAL_EMAIL, UPI_ID, UPI_NAME)
 *   VERCEL_PROJECT=my-name SITE_URL=https://my-domain.example CONTACT_EMAIL=... npm run deploy
 *   add --dry-run to print the steps without building or uploading
 * Needs the Vercel CLI signed in (`vercel login`, one time). The build is made here and uploaded as it is: Vercel does not build the
 * project, so the map data and models that are not in any repository are the ones that ship. The security and caching headers come
 * from apps/game/public/_headers, converted into the deployment's vercel.json.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillSupportPage, parseEnvFile, resolveSupportDetails, type SupportDetails } from './support-page';
import { vercelJson } from './vercel-config';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dry = process.argv.includes('--dry-run');
const project = process.env['VERCEL_PROJECT'] ?? 'paname-rush';
const site = (process.env['SITE_URL'] ?? `https://${project}.vercel.app`).replace(/\/+$/, '');
const email = process.env['CONTACT_EMAIL'];
if (!email) {
  console.error('Set CONTACT_EMAIL (it is shown publicly on the privacy page).');
  process.exit(2);
}
if (!/^https:\/\//.test(site)) {
  console.error('SITE_URL must start with https://');
  process.exit(2);
}
const staging = join(root, '.vercel-deploy');

/** The Support page's payment details live outside git (see support-page.ts): environment variables, or the git-ignored .env.support. */
const readSupport = (): SupportDetails => {
  const f = join(root, '.env.support');
  const r = resolveSupportDetails(process.env, existsSync(f) ? parseEnvFile(readFileSync(f, 'utf8')) : {});
  if (!r.details) {
    console.error(`Missing ${r.missing.join(', ')} for the Support page: set them as environment variables or in .env.support (git-ignored, one KEY=VALUE per line).`);
    process.exit(2);
  }
  if (r.problems.length > 0) {
    console.error(`Support page details: ${r.problems.join('; ')}.`);
    process.exit(2);
  }
  return r.details;
};
const support = dry ? undefined : readSupport();

const run = (cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; capture?: boolean } = {}): string => {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  if (dry) return '';
  // no stdin (the Vercel CLI once waited on it after a finished upload) and a time limit for each step
  const r = spawnSync(cmd, args, { cwd: opts.cwd ?? root, env: opts.env ?? process.env, stdio: opts.capture ? ['ignore', 'pipe', 'inherit'] : ['ignore', 'inherit', 'inherit'], encoding: 'utf8', timeout: 15 * 60 * 1000 });
  if (r.status !== 0) process.exit(r.status ?? 1);
  return opts.capture ? (r.stdout ?? '') : '';
};

// the release ships the one stage, Paris: its map (gzipped chunks) and its two routes; not the hidden arrondissement tracks or the small dev map
run('npm', ['run', 'build'], { env: { ...process.env, SITE_URL: site, WITH_WORLD: '1', WITH_CLASSIC: '0', GZ_WORLD: '1', WORLD_IDS: 'paris,paris-gp,paris-seine' } });
console.log('\nfilling in the contact address on the privacy page');
if (!dry) {
  const f = join(root, 'apps/game/dist/privacy.html');
  writeFileSync(f, readFileSync(f, 'utf8').replaceAll('__CONTACT_EMAIL__', email));
}
console.log('\nfilling in the payment details on the support page');
if (!dry && support) {
  const f = join(root, 'apps/game/dist/support.html');
  writeFileSync(f, fillSupportPage(readFileSync(f, 'utf8'), support));
}
run('npx', ['tsx', 'tools/ship/check.ts', '--strict']);
run('npx', ['tsx', 'tools/ship/verify.ts']);

console.log(`\nstaging the release in ${staging.replace(root + '/', '')} (the .vercel folder with the project link is kept)`);
if (!dry) {
  mkdirSync(staging, { recursive: true });
  for (const f of readdirSync(staging)) if (f !== '.vercel') rmSync(join(staging, f), { recursive: true, force: true });
  cpSync(join(root, 'apps/game/dist'), staging, { recursive: true });
  writeFileSync(join(staging, 'vercel.json'), vercelJson(readFileSync(join(root, 'apps/game/dist/_headers'), 'utf8')));
  rmSync(join(staging, '_headers'), { force: true }); // Cloudflare's file: Vercel reads vercel.json, and there is no reason to publish it
}
if (dry || !existsSync(join(staging, '.vercel/project.json'))) run('vercel', ['link', '--yes', '--project', project], { cwd: staging });
const out = run('vercel', ['deploy', '--prod', '--yes'], { cwd: staging, capture: true });
const url = /https:\/\/[^\s]+\.vercel\.app/.exec(out)?.[0];
console.log(dry ? '\n(dry run: nothing was built or uploaded)' : `\nDeployed: ${url ?? '(see the output above)'}\nExpected public address: ${site}`);
