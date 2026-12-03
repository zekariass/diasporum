/**
 * On-demand content translation — provider-backed translation with a durable
 * per-content cache ({@code content_translations}, V31). Source text is
 * resolved through the owning module's public API (feed posts via
 * {@code FeedApi}); this module owns language validation, caching and
 * provider calls only.
 * <p><b>Boundary:</b> other modules may depend only on this module's root
 * public API/events. Access to {@code internal.*} packages is forbidden;
 * architecture tests enforce it.
 */
package com.diasporum.backend.translation;
