import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CRAZYGAMES_PRIVACY_URL, CRAZYGAMES_SDK_URL, forCrazyGamesPrivacy, removeExactly, withContactAddress, withCrazyGamesSdk, withoutShareTags, withoutSupportLinks } from './crazygames-edit';

const here = dirname(fileURLToPath(import.meta.url));
const game = join(here, '../../apps/game');
const read = (p: string): string => readFileSync(join(game, p), 'utf8');

describe('removeExactly', () => {
  it('removes every match when the count is right', () => {
    expect(removeExactly('a-b-c', /-/, 2, 'dashes')).toBe('abc');
  });
  it('stops with a message when the count is not', () => {
    expect(() => removeExactly('a-b-c', /-/, 1, 'dashes')).toThrow('dashes: expected 1 match, found 2');
    expect(() => removeExactly('abc', /-/, 1, 'dashes')).toThrow('found 0');
  });
});

describe('the Support page is cut out of every page that links to it', () => {
  it.each([
    ['index.html', 'index.html'],
    ['public/about.html', 'about.html'],
    ['public/changelog.html', 'changelog.html'],
    ['public/privacy.html', 'privacy.html'],
  ] as const)('%s', (path, page) => {
    const before = read(path);
    expect(before).toContain('support');
    const after = withoutSupportLinks(page, before);
    expect(after).not.toMatch(/support\.html|btnSupport/);
    // on the pages where only a link goes, nothing else went with it: every line that does not mention Support is as it was
    // (privacy and the changelog lose whole sections and are checked by name in the next test)
    if (page === 'index.html' || page === 'about.html') {
      const kept = before.split('\n').filter((l) => !/support\.html|btnSupport/.test(l));
      const untouched = after.split('\n').filter((l) => before.split('\n').includes(l));
      expect(untouched).toEqual(expect.arrayContaining(kept));
    }
  });

  it('leaves no heading, paragraph or entry about gifts behind', () => {
    const privacy = withoutSupportLinks('privacy.html', read('public/privacy.html'));
    expect(privacy).not.toMatch(/Supporting the game|Soutenir le jeu|PayPal|UPI/);
    // the sections around them are still there, in both languages
    for (const h of ['Advertising', 'Children', 'Publicité', 'Enfants']) expect(privacy).toContain(`<h2>${h}</h2>`);
    const log = withoutSupportLinks('changelog.html', read('public/changelog.html'));
    expect(log).not.toMatch(/Support the game|Support page|Support button|PayPal|UPI|support-about-updates/);
    // the entry keeps what is still true: the About and Updates pages
    expect(log).toContain('<h2>About and Updates pages</h2>');
    expect(log).toContain('About says what the game is');
  });

  it('takes the link out of the credits template in the game script, and nothing else', () => {
    const bundle = 'x`<a href="privacy.html" target="_blank" rel="noopener">${$(`footer.privacy`)}</a><a href="support.html" target="_blank" rel="noopener">${$(`footer.support`)}</a></div>`y';
    expect(withoutSupportLinks('bundle', bundle)).toBe('x`<a href="privacy.html" target="_blank" rel="noopener">${$(`footer.privacy`)}</a></div>`y');
  });

  it('stops when the game script has no such link any more', () => {
    expect(() => withoutSupportLinks('bundle', 'nothing here')).toThrow('found 0');
  });
});

describe('the share-preview tags', () => {
  it('are all taken out of index.html, and the rest of the head stays', () => {
    const before = read('index.html');
    const after = withoutShareTags(before);
    expect(after).not.toMatch(/og:|twitter:/);
    expect(after).toContain('<meta name="description"');
    expect(after).toContain('<meta name="theme-color"');
  });
});

describe('the CrazyGames SDK', () => {
  it('is loaded in the head of index.html, once, before the game script', () => {
    // the shape Vite writes: one module script in the head
    const built = '<head>\n    <meta charset="utf-8" />\n    <script type="module" crossorigin src="./assets/index-x.js"></script>\n    <link rel="stylesheet" href="./assets/a.css" />\n  </head>';
    const out = withCrazyGamesSdk(built);
    expect(out.match(/crazygames-sdk-v3\.js/g)).toHaveLength(1);
    expect(out.indexOf(CRAZYGAMES_SDK_URL)).toBeLessThan(out.indexOf('<script type="module"'));
    expect(out).toContain(`<script src="${CRAZYGAMES_SDK_URL}"></script>`);
  });
  it('stops the build when there is no game script to go before, or more than one', () => {
    expect(() => withCrazyGamesSdk('<head></head>')).toThrow('found 0');
    expect(() => withCrazyGamesSdk('<script type="module"></script><script type="module"></script>')).toThrow('found 2');
  });
});

describe('the privacy page of the CrazyGames build', () => {
  const page = (): string => forCrazyGamesPrivacy(withoutSupportLinks('privacy.html', read('public/privacy.html')));

  it('no longer says what stops being true there: the Vercel host, no third-party script, nothing sent anywhere', () => {
    const out = page();
    expect(out).not.toMatch(/Vercel|third-party scripts|script tiers|only loads its own files|charge uniquement ses propres fichiers|sends no information about you/);
  });
  it('says, in both languages, that CrazyGames hosts the game and that its SDK is told when a race starts and stops', () => {
    const out = page();
    expect(out).toContain('the game loads the CrazyGames SDK');
    expect(out).toContain('le jeu charge le SDK de CrazyGames');
    expect(out).toContain('hosted and delivered by CrazyGames');
    expect(out).toContain('hébergé et diffusé par CrazyGames');
    expect(out.match(new RegExp(CRAZYGAMES_PRIVACY_URL, 'g'))).toHaveLength(2); // one link per language
  });
  it('keeps every other section, and the contact address placeholder for the next step', () => {
    const out = page();
    for (const h of ['What we collect', 'What is stored on your device', 'Our hosting provider', 'Advertising', 'Children', 'Your rights', 'Ce que nous collectons', 'Notre hébergeur', 'Publicité', 'Enfants', 'Vos droits']) {
      expect(out).toContain(`<h2>${h}</h2>`);
    }
    expect(out).toContain('__CONTACT_EMAIL__');
  });
  it('stops the build when a paragraph has changed, rather than shipping a half-true page', () => {
    expect(() => forCrazyGamesPrivacy('<p>nothing</p>')).toThrow('found 0');
  });
});

describe('the contact address', () => {
  it('fills every placeholder on the privacy page', () => {
    const out = withContactAddress(read('public/privacy.html'), 'someone@example.com');
    expect(out).not.toContain('__CONTACT_EMAIL__');
    expect(out).toContain('someone@example.com');
  });
  it('refuses something that is not an address', () => {
    expect(() => withContactAddress('x', 'not an address')).toThrow('not an email');
  });
});
