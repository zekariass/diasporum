export type DeckDecision = "like" | "pass" | "later";

export interface Swipe {
  readonly x: number;
  readonly y: number;
  readonly velocityX: number;
  readonly velocityY: number;
}

/** Points per second above which a short, quick swipe counts. */
const FLING = 900;
/** A quick swipe still has to travel this far, so a twitch decides nothing. */
const FLING_DISTANCE = 40;

/**
 * Which way the card is being dragged: right = like, left = pass, up = later.
 * The larger movement wins, so a diagonal drag has one meaning. Down has none.
 */
export function swipeDirection(x: number, y: number): DeckDecision | null {
  "worklet";
  const up = Math.max(0, -y);
  const side = Math.abs(x);
  if (up === 0 && side === 0) return null;
  if (up >= side) return "later";
  return x > 0 ? "like" : "pass";
}

/**
 * The decision a released drag makes, or null when the card should spring
 * back: it went neither far nor fast enough, or was being thrown back.
 */
export function swipeDecision(
  swipe: Swipe,
  threshold: { readonly x: number; readonly y: number },
): DeckDecision | null {
  "worklet";
  const direction = swipeDirection(swipe.x, swipe.y);
  if (!direction) return null;
  const vertical = direction === "later";
  const distance = vertical ? -swipe.y : Math.abs(swipe.x);
  // Speed away from the resting place; negative while moving back to it.
  const speed = vertical
    ? -swipe.velocityY
    : swipe.velocityX * (swipe.x > 0 ? 1 : -1);
  if (speed < -FLING) return null;
  const far = distance > (vertical ? threshold.y : threshold.x);
  const thrown = speed > FLING && distance > FLING_DISTANCE;
  return far || thrown ? direction : null;
}
