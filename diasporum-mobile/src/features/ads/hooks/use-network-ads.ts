/**
 * Whether Google ads can be requested on this screen, and whether they may be
 * personalised. Does nothing (and loads nothing from Google) until the server
 * has given the feed at least one slot for a Google ad.
 *
 * Personalised only when the member turned on personalised ads in the app's
 * Ad preferences; otherwise Google is asked for non-personalised ads. Google's
 * own consent choice (where the law needs one) applies on top of that.
 */
import { useEffect, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { startNetworkAds } from "../network/admob-sdk";
import { createAdsApi } from "../services/ads-api";

export interface NetworkAds {
  ready: boolean;
  personalised: boolean;
}

export function useNetworkAds(slots: number): NetworkAds {
  const { apiClient } = useSession();
  const api = useMemo(() => createAdsApi(apiClient), [apiClient]);
  const wanted = slots > 0;
  const [state, setState] = useState<NetworkAds>({ ready: false, personalised: false });

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    void Promise.all([
      startNetworkAds(),
      api.preferences().then((p) => p.interestTargeting === true, () => false),
    ]).then(([ready, personalised]) => {
      if (!cancelled) setState({ ready, personalised });
    });
    return () => {
      cancelled = true;
    };
  }, [api, wanted]);

  return wanted ? state : { ready: false, personalised: false };
}
