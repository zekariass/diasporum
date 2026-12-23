/**
 * What the member just decided on a profile screen, for the list underneath
 * to apply when they come back. Re-loading the list instead would lose their
 * place in it.
 */
export type ProfileDecision = "LIKED" | "LIKE_CANCELLED" | "GONE";

const decisions = new Map<string, ProfileDecision>();

export function recordDecision(handle: string, decision: ProfileDecision): void {
  decisions.set(handle, decision);
}

/** Returns the decisions made since the last call and forgets them. */
export function takeDecisions(): [string, ProfileDecision][] {
  const taken = [...decisions];
  decisions.clear();
  return taken;
}
