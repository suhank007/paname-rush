import { t } from '../i18n/i18n';

/**
 * Ad slot stub (Phase 8). NO ad code ships: nothing is loaded from any network and the slot stays hidden.
 *
 * Why a stub: a portal or ad network will want a fixed place for a banner. It sits on the race-finished card only, never during
 * a race, and is hidden unless `ADS.enabled` is switched on. `?adsdemo=1` shows a labelled dashed box so the layout can be checked.
 *
 * To wire a real provider later, ALL of these must change together (otherwise the game breaks its own promises):
 *   1. `public/privacy.html` (EN and FR): say that ads are shown, by whom, what they collect, and how to refuse;
 *   2. consent: an EU/UK consent prompt before any ad script runs (GDPR / ePrivacy);
 *   3. `public/_headers`: widen the Content-Security-Policy for the provider's script, frame and connect hosts;
 *   4. `docs/LAUNCH_CHECKLIST.md`: re-run the Lighthouse and ship checks.
 */
export const ADS = { enabled: false } as const;

export function mountAdSlot(el: HTMLElement | null): void {
  if (!el) return;
  const demo = new URLSearchParams(location.search).get('adsdemo') === '1';
  if (!ADS.enabled && !demo) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  if (demo) {
    el.classList.add('demo');
    el.textContent = t('ad.label');
  }
  // a real provider's container would be created inside `el` here
}
