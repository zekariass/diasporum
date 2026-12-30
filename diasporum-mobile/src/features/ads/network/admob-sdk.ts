/**
 * Starts the Google Mobile Ads SDK, at most once per app run and only when a
 * feed actually has a slot for a Google ad, so members who never get one never
 * load it.
 *
 * First Google's consent flow (UMP): in the EEA, UK and other places that
 * need it, it shows the consent form once, plus Apple's tracking prompt on
 * iOS when that message is set up in AdMob. Ads are only requested when the
 * SDK says it may. Any failure means no Google ads this time; the next feed
 * load tries again.
 */
let started: Promise<boolean> | null = null;

export function startNetworkAds(): Promise<boolean> {
  if (!started) {
    started = (async () => {
      // Required here, not imported at the top: the native module loads only
      // for members who are actually offered a Google ad.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ads: typeof import("react-native-google-mobile-ads") = require("react-native-google-mobile-ads");
      const consent = await ads.AdsConsent.gatherConsent();
      if (!consent.canRequestAds) return false;
      await ads.default().initialize();
      return true;
    })().catch(() => {
      started = null;
      return false;
    });
  }
  return started;
}

/** Test hook: forget the started SDK. */
export function resetNetworkAdsForTests(): void {
  started = null;
}
