/**
 * Advertising: advertiser campaigns and creatives, admin review, budget funding,
 * viewer-targeted delivery, impression/click counting and spend accrual.
 * <p>Other modules embed sponsored slots through {@link com.diasporum.backend.ads.AdsApi}
 * only. Targeting is evaluated against the viewer and the community they are
 * browsing (never the advertiser's profile); interest targeting requires the
 * viewer's opt-in. See {@code docs/ads/system-design.md}.
 * <p><b>Boundary:</b> other modules may depend only on this module's root
 * public API. Access to {@code internal.*} packages is forbidden;
 * architecture tests enforce it.
 */
package com.diasporum.backend.ads;
