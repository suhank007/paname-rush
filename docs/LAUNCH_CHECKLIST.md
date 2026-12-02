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
