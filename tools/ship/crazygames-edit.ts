/**
 * The text edits that turn the release into the CrazyGames build (tools/ship/crazygames.ts). Every edit says how many times it must match:
 * a page that changes shape stops the build with a message, rather than shipping a dead link or a half-edited page.
 */

/** Removes every match of `pattern` and checks there were exactly `expected` of them. */
export function removeExactly(text: string, pattern: RegExp, expected: number, what: string): string {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
  const re = new RegExp(pattern.source, flags);
  const found = text.match(re)?.length ?? 0;
  if (found !== expected) throw new Error(`${what}: expected ${expected} match${expected === 1 ? '' : 'es'}, found ${found}. The page has changed: update tools/ship/crazygames-edit.ts.`);
  return text.replace(re, '');
}

/** Replaces `search` and checks it was there exactly `expected` times. */
export function replaceExactly(text: string, search: string, replacement: string, expected: number, what: string): string {
  const found = text.split(search).length - 1;
  if (found !== expected) throw new Error(`${what}: expected ${expected} match${expected === 1 ? '' : 'es'}, found ${found}. The page has changed: update tools/ship/crazygames-edit.ts.`);
  return text.split(search).join(replacement);
}

/**
 * The Support page (PayPal and UPI) stays out of this build: its payment details belong to the Vercel site, and the page would be a broken
 * shell without them. These take out every way to it. `page` is the file the text belongs to.
 */
export type SupportPage = 'index.html' | 'about.html' | 'changelog.html' | 'privacy.html' | 'bundle';

export function withoutSupportLinks(page: SupportPage, text: string): string {
  switch (page) {
    case 'index.html':
      // the chip in the footer of the home screen
      return removeExactly(text, /[ \t]*<a class="chip" id="btnSupport"[^>]*>[^<]*<\/a>\r?\n?/, 1, 'index.html: the Support chip');
    case 'about.html':
      return removeExactly(text, /<a href="support\.html">Support<\/a>/, 1, 'about.html: the Support link in the menu');
    case 'changelog.html': {
      const menu = removeExactly(text, /<a href="support\.html">Support<\/a>/, 1, 'changelog.html: the Support link in the menu');
      // the 4 December entry announced the Support page and the About and Updates pages: it keeps the second part
      const entry = removeExactly(menu, /[ \t]*<p><b>Support the game\.<\/b>[^\n]*<\/p>\r?\n/, 1, 'changelog.html: the paragraph that announces the Support page');
      const retitled = replaceExactly(entry, '<h2>Support, About and Updates pages</h2>', '<h2>About and Updates pages</h2>', 1, 'changelog.html: the entry title');
      return replaceExactly(retitled, '<article id="support-about-updates">', '<article id="about-updates">', 1, 'changelog.html: the entry anchor');
    }
    case 'privacy.html':
      // a section in each language (its heading and its paragraph) about how the Support page's gifts are paid
      return removeExactly(text, /[ \t]*<h2>(?:Supporting the game|Soutenir le jeu)<\/h2>\r?\n[ \t]*<p>[^\n]*<a href="support\.html">[^\n]*<\/p>\r?\n(?:\r?\n)?/, 2, 'privacy.html: the sections about the Support page');
    case 'bundle':
      // the credits screen builds its footer in script; this is the link in that template
      return removeExactly(text, /<a href="support\.html"[^>]*>\$\{[^}]*\}<\/a>/, 1, 'the game script: the Support link in the credits');
  }
}

/** The preview image and card tags are for a site that is shared on its own; inside another site's page they point at nothing. */
export function withoutShareTags(html: string): string {
  return removeExactly(html, /[ \t]*<meta (?:property="og:|name="twitter:)[^>]*>\r?\n?/, 10, 'index.html: the share-preview tags');
}

/** Where the CrazyGames SDK is loaded from (https://docs.crazygames.com/sdk/intro/). */
export const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
export const CRAZYGAMES_PRIVACY_URL = 'https://www.crazygames.com/privacy-policy';

/**
 * Loads the CrazyGames SDK before the game script. CrazyGames measures the initial download up to the first gameplay-start event the game
 * sends through it; without the SDK it counts the whole build, which is over its 50 MB limit (see apps/game/src/platform/crazygames.ts).
 */
export function withCrazyGamesSdk(html: string): string {
  return replaceExactly(html, '<script type="module"', `<script src="${CRAZYGAMES_SDK_URL}"></script>\n    <script type="module"`, 1, 'index.html: the game script tag');
}

/** Like replaceExactly, but for a paragraph found by pattern. */
function rewriteExactly(text: string, pattern: RegExp, replacement: string, what: string): string {
  const found = text.match(new RegExp(pattern.source, 'g'))?.length ?? 0;
  if (found !== 1) throw new Error(`${what}: expected 1 match, found ${found}. The page has changed: update tools/ship/crazygames-edit.ts.`);
  return text.replace(pattern, () => replacement);
}

/**
 * The privacy page for the Vercel site says the files come from that site, that Vercel hosts it, and that the game loads no third-party
 * script and sends nothing anywhere. On CrazyGames none of that holds: CrazyGames hosts the files, and the game loads its SDK, which is told
 * when a race starts and stops. This is the page for that build, in both languages.
 */
export function forCrazyGamesPrivacy(html: string): string {
  const policy = `<a href="${CRAZYGAMES_PRIVACY_URL}">`;
  let out = html;
  out = rewriteExactly(
    out,
    /<p>Nothing while you play\.[^\n]*<\/p>/,
    `<p>Nothing of our own while you play. There are no accounts, no sign-in, no analytics of ours, no tracking pixels, no advertising identifiers and no cookies set by the game. On CrazyGames, the game's files are served by CrazyGames, and the game loads the CrazyGames SDK, a script from CrazyGames that tells CrazyGames when you start and stop playing. What CrazyGames does with that, and with the technical data of your visit, is covered by ${policy}its privacy policy</a>. The game sends nothing else about you or your play anywhere. We only see the combined figures CrazyGames shows its developers, such as the number of players and the average playing time.</p>`,
    'privacy.html: the paragraph on what is collected (English)',
  );
  out = rewriteExactly(
    out,
    /<p>Rien pendant que vous jouez\.[^\n]*<\/p>/,
    `<p>Rien de notre côté pendant que vous jouez. Il n’y a ni compte, ni connexion, ni outil de mesure d’audience de notre part, ni pixel de suivi, ni identifiant publicitaire, ni cookie déposé par le jeu. Sur CrazyGames, les fichiers du jeu sont servis par CrazyGames, et le jeu charge le SDK de CrazyGames, un script de CrazyGames qui lui indique quand vous commencez et arrêtez de jouer. Ce que CrazyGames fait de ces informations, et des données techniques de votre visite, relève de ${policy}sa politique de confidentialité</a>. Le jeu n’envoie rien d’autre sur vous ou sur votre partie. Nous ne voyons que les chiffres agrégés que CrazyGames montre à ses développeurs, comme le nombre de joueurs et la durée de jeu moyenne.</p>`,
    'privacy.html: the paragraph on what is collected (French)',
  );
  out = rewriteExactly(
    out,
    /<p>The site is delivered by a hosting provider \(Vercel\)\.[^\n]*<\/p>/,
    '<p>On CrazyGames, the game is hosted and delivered by CrazyGames, which processes technical request data such as your IP address and browser type in order to deliver the game and protect its service. We do not receive that data and we do not use it to profile you.</p>',
    'privacy.html: the paragraph on the host (English)',
  );
  out = rewriteExactly(
    out,
    /<p>Le site est diffusé par un hébergeur \(Vercel\)\.[^\n]*<\/p>/,
    '<p>Sur CrazyGames, le jeu est hébergé et diffusé par CrazyGames, qui traite des données techniques de connexion, comme votre adresse IP et le type de navigateur, pour fournir le jeu et protéger son service. Nous ne recevons pas ces données et nous ne nous en servons pas pour vous profiler.</p>',
    'privacy.html: the paragraph on the host (French)',
  );
  out = rewriteExactly(
    out,
    /<p>The game currently shows no advertising[^\n]*<\/p>/,
    '<p>The game shows no advertising of its own. Any advertising on CrazyGames is run by CrazyGames, under its own rules and privacy policy, and not by us. If we ever add advertising of our own, this page will be updated first and, where the law requires it, you will be asked for your consent before any advertising technology runs.</p>',
    'privacy.html: the paragraph on advertising (English)',
  );
  out = rewriteExactly(
    out,
    /<p>Le jeu n’affiche actuellement aucune publicité[^\n]*<\/p>/,
    '<p>Le jeu n’affiche aucune publicité de lui-même. Toute publicité sur CrazyGames est gérée par CrazyGames, selon ses propres règles et sa propre politique de confidentialité, et non par nous. Si nous ajoutions un jour de la publicité de notre côté, cette page serait mise à jour au préalable et, lorsque la loi l’exige, votre consentement vous serait demandé avant toute technologie publicitaire.</p>',
    'privacy.html: the paragraph on advertising (French)',
  );
  return out;
}

/** The privacy page names a contact address; the deploy fills it in, and so does this build. */
export function withContactAddress(html: string, email: string): string {
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email)) throw new Error('CONTACT_EMAIL is not an email address');
  const out = html.replaceAll('__CONTACT_EMAIL__', email);
  if (out.includes('__CONTACT_EMAIL__')) throw new Error('privacy.html still has a contact placeholder');
  return out;
}
