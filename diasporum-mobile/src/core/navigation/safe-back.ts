/**
 * Guarded back navigation — prevents dispatching GO_BACK when the current
 * stack has no previous entry (unhandled-action dev warning + no-op UX).
 */

import { router } from 'expo-router';

export function safeBack(): void {
  if (router.canGoBack()) router.back();
}

/**
 * Back-or-home — for pushed feature screens where a dead back button would
 * leave the user stranded (deep link / notification entry with no history).
 */
export function safeBackOrHome(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(app)/(tabs)');
}
