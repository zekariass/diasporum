import { useCallback, useEffect, useMemo, useState } from "react";

import { useJoinedCommunities } from "@/features/communities/hooks/use-joined-communities";
import { loadEventsCommunity, saveEventsCommunity } from "../services/events-community-preference";

export interface EventsCommunityChoice {
  id: string;
  name: string;
  /** The viewer's home (default) community. */
  home: boolean;
}

/**
 * The communities Discover can be narrowed to. Events are only listed for a
 * community the viewer belongs to (the server answers NOT_A_MEMBER otherwise),
 * so the choices are exactly the joined ones, the home community first. `null`
 * means "All my communities". The choice is remembered on the device and quietly
 * dropped if the viewer has since left that community.
 */
export function useEventsCommunity() {
  const { communities, defaultCommunityId } = useJoinedCommunities();
  const [stored, setStored] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    void loadEventsCommunity().then((id) => {
      if (!live) return;
      if (id) setStored(id);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  const choices = useMemo<EventsCommunityChoice[]>(() => {
    const all = communities.map((c) => ({ id: c.id, name: c.name, home: c.id === defaultCommunityId }));
    return [...all.filter((c) => c.home), ...all.filter((c) => !c.home)];
  }, [communities, defaultCommunityId]);

  const selectedId = stored && choices.some((c) => c.id === stored) ? stored : null;
  const selected = choices.find((c) => c.id === selectedId) ?? null;

  const select = useCallback((id: string | null) => {
    setStored(id);
    setReady(true);
    void saveEventsCommunity(id);
  }, []);

  /** `ready` flips once the remembered choice has been read (so Discover loads once, not twice). */
  return { choices, selectedId, selected, select, ready };
}
