# Launch checklist

What is left between this repository and a live game. Items marked **you** cannot be done without you (an account, an address,
your eyes or hands on a device); everything else is already built and checked (`npm run ship:check`, `npm run ship:verify`).

## 1. Before you deploy

| # | Who | Step |
|---|---|---|
| 1 | **you** | **Play it.** `npm run build && npm run preview`, then http://127.0.0.1:4173/ . Try a few districts, night and rain, the garage, both languages. |
| 2 | **you** | **Real devices.** A phone (touch layout, fullscreen, performance on low quality) and a gamepad (feel, button mapping). Only emulation was tested. |
| 3 | **you** | **Sound.** The audio is synthesised; check levels and balance on real speakers and headphones (Settings has the sliders). |
| 4 | **you** | **Native French review.** Send `docs/FRENCH_REVIEW.md` (all 169 interface strings and all 72 spoken lines, side by side) to a native speaker; apply the corrections in `apps/game/src/i18n/i18n.ts` and `shouts.ts`; regenerate with `npm run i18n:export`. |
| 5 | done | **Contact address** for the privacy page: ankitparihar@bivonix.com (given 2026-12-02; it is public on the live site). |
| 6 | optional | **Your own domain** instead of the free `*.vercel.app` address (`SITE_URL`). |
| 7 | **you** | **Name check.** Search trademark registers for "Paname Rush" in the countries you care about before you promote it. The code and assets use no real brand, but the name itself has not been cleared (not legal advice). |
| 8 | **you** | **Keep the licence paperwork**: your Higgsfield plan terms (commercial use, you confirmed it on 2026-12-01) and the dates in `docs/ASSET_LOG.md`. |

## 2. Deploy (Vercel, static site)

One time: `vercel login` (the CLI is already signed in on this Mac). Then, each release:

```
CONTACT_EMAIL=you@example.com npm run deploy -- --dry-run     # prints the steps
CONTACT_EMAIL=you@example.com npm run deploy
```

The project name defaults to `paname-rush` (public address `https://paname-rush.vercel.app` if that name is free; Vercel tells you the real one). To use your own domain, add it in the Vercel dashboard (Project, Settings, Domains) and redeploy with `SITE_URL=https://your-domain`.

`npm run deploy` builds with your address baked in, fills in the contact address, runs `ship:check --strict`, runs `ship:verify` (the built game in real Chrome under the production headers), stages the finished build in `.vercel-deploy/` with a `vercel.json` made from `apps/game/public/_headers`, links the Vercel project the first time, and uploads it to production. Vercel does **not** build the project: the finished build is uploaded as it is, so the map data and models, which are not in any repository, are the ones that ship.

## 3. After the first deploy

- Open the live address in Chrome on desktop and on a phone; play one race in English and one in French.
- Open `/privacy.html`, the Credits screen (Setup, "Credits") and `/licenses.txt`.
- Paste the address into a social-preview checker (for example the Facebook Sharing Debugger or opengraph.xyz) to see the card made from `og.png`.
- Run Lighthouse on the live address (Chrome DevTools, Lighthouse tab). On the release build served locally it scored Accessibility 100, Best Practices 100, SEO 100 and Performance 74; the performance number was measured with software graphics, so expect better on a real GPU.

## 4. If you add advertising later

The game has an ad-slot stub only (`apps/game/src/ui/adSlot.ts`, shown on the race-finished card, off by default, never during a race). Before any ad code ships, **all** of these must change together: the privacy page (EN and FR) must say that ads are shown and by whom; a consent prompt must run before any ad script in the EU and UK; `apps/game/public/_headers` must allow the provider's hosts in the Content-Security-Policy; and `ship:check` and `ship:verify` must pass again. The check refuses to pass while `ADS.enabled` is true.

## 5. Known limits at launch

- Performance, controls and sound have not been verified on a real phone, a real gamepad or by ear.
- The French is mine, unreviewed by a native speaker.
- The kiosk and the other reference-sheet props (bench, bistro set, bookseller box, bin) are not placed in the game; the tuk-tuk drivers on the people sheet are not remodelled.
- Shopfront types are random per building, not matched to the real shops (the OSM cafés and bakeries are not used).
- Multiplayer (Phase 7) was not built.

## 6. A build for CrazyGames

CrazyGames takes at most [1,500 files and 250 MB in total](https://docs.crazygames.com/requirements/technical/), with an initial download of 50 MB or less. The release has 1,698 files, 1,523 of them map chunks, so it does not fit as it is. This makes a second build and leaves the Vercel one alone.

```
CONTACT_EMAIL=you@example.com npm run ship:crazygames          # about 10 s; add  -- --skip-sync  to reuse apps/game/public
```

It writes `dist-crazygames/` (index.html at the top level; 351 files, 73.6 MB at the last build), and checks itself: file count, `index.html`, every chunk unzips to its recorded size, every file the pages name exists, nothing points at the root of the host, no Support text or payment detail is left.

What differs from the release in `apps/game/dist`:

- **The map chunks are bundled** into 184 packs of up to 3 x 3 chunks (about 330 KB each). Each pack starts with an 8-byte label (`PNPACK01`), because the CrazyGames upload page treats any file that starts with the gzip signature as one gzip stream and unzips it in the browser to measure it; a pack is several streams, and Chrome fails on those ("Junk found after end of compressed data"). The build refuses to finish if any file starts with the gzip or Brotli signature. The manifest gives each chunk its pack, offset and length; the game reads them with `PackCache` (`apps/game/src/world/chunkPacks.ts`), only when the manifest has those fields, so the Vercel build still reads one file per chunk. Every chunk unzips to the same bytes as in the release.
- **No Support page** (it carries the PayPal and UPI details, which belong to the Vercel site), no links to it, and the privacy and updates pages lose the text about it. No share-preview image or tags, and none of the files only a Vercel or Cloudflare host reads (`_headers`, `404.html`, `robots.txt`).
- **The CrazyGames SDK is loaded before the game, and the game reports gameplay to it** (`apps/game/src/platform/crazygames.ts`: a start when a race begins or resumes, a stop on pause, results or back to the menu). This is what makes the size rule pass. Without the SDK, CrazyGames judges the **whole build** against 50 MB, and this one is 73.6 MB (the map is 61). With it, they measure the initial download up to the first gameplay start: 13.0 MB here, measured by serving the build from a subfolder and counting every byte fetched until the countdown ends (16.8 MB after 20 s of driving), so it is also under the 20 MB that mobile-homepage eligibility needs. The other builds have no SDK script, and every call is then a no-op.
- **The privacy page is rewritten for this host**, in both languages: CrazyGames hosts and serves the game, its SDK is told when a race starts and stops, and it points to CrazyGames' privacy policy. The Vercel page says the opposite (Vercel hosts it, no third-party script, nothing is sent), and the build refuses to ship if those claims are still there.
- Everything else is byte-identical to the release: all audio, models, textures, fonts, the Draco decoder, the terrain and the three routes.

Checked with the real SDK script on localhost (its `local` environment): it initialises, then logs gameplay start at 13.0 MB when the race begins, stop on pause, start on resume, stop on the next pause; no console errors. Not done: a run on CrazyGames' own servers (their Preview tool on the developer portal is the real test), the SDK's `muteAudio` setting and the loading start/stop events (both only needed at Full Launch), and ads (not allowed in Basic Launch). Test the folder from a subfolder of any plain static host; do not use `ship:serve`, which applies the Vercel security headers.

**Uploading.** On the portal's HTML5 upload, open `dist-crazygames` in Finder, select everything inside it (Cmd+A) and drag that onto the upload area, so the list shows `index.html`, `assets/...` and so on, with no `dist-crazygames/` in front. It does not take archives ("Archive files are not supported": no zip). The first upload of this build failed with "Failed to upload some files"; the packs starting with the gzip signature (above) were one real cause. If it fails again, the reason is in the browser's developer console (Cmd+Option+J): the page logs `Failed to upload <file>` with the server's message for each file that fails, and the Network tab shows the `request-presigned-url` and `check-presigned-url-upload` responses.

