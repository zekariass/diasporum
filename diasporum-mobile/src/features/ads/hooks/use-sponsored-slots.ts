/**
 * useSponsoredSlots — loads eligible ads for one placement in the community the
 * viewer is browsing, and reports impressions/clicks back.
 *
 * Ads are best-effort: any failure leaves the list empty and never surfaces an
 * error to the surrounding screen. Impressions are reported once per slot per
 * load; the backend still enforces frequency caps and ignores forged refs.
 *
 * `networkSlots` is how many further slots the server lets the app fill with a
 * Google ad (0 unless its ADS_NETWORK_FILL switch is on, and always 0 without
 * an AdMob ad unit for this build).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking } from "react-native";
import { router } from "expo-router";

import { useSession } from "@/core/session/session-provider";
import { createAdsApi } from "../services/ads-api";
import { adDestination } from "../utils/ad-destination";
import { nativeAdUnitId } from "../network/admob-units";
import { adKey } from "../utils/sponsored-rows";
import type { AdPlacementCode, AdServeResponse, AdSlot } from "../types/ads-types";

const MAX_NETWORK_SLOTS = 5;

/** Google slots the server allows, for a provider this app can show. */
function networkSlotsOf(res: AdServeResponse | null | undefined): number {
  const fill = res?.networkFill;
  if (!fill || fill.provider !== "ADMOB" || typeof fill.slots !== "number") return 0;
  return Math.max(0, Math.min(MAX_NETWORK_SLOTS, Math.floor(fill.slots)));
}

interface Options {
  /** Number of slots to request (backend clamps to 1..5). */
  limit?: number;
  /** Change to force a reload, e.g. on pull-to-refresh. */
  reloadKey?: unknown;
  /** Skip loading entirely (e.g. the surface is hidden). */
  enabled?: boolean;
}

export function useSponsoredSlots(
  placement: AdPlacementCode,
  communityId: string | null | undefined,
  { limit = 1, reloadKey, enabled = true }: Options = {},
) {
  const { apiClient } = useSession();
  const api = useMemo(() => createAdsApi(apiClient), [apiClient]);
  const [slots, setSlots] = useState<AdSlot[]>([]);
  const [network, setNetwork] = useState<{ communityId: string; slots: number } | null>(null);
  const reported = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled || !communityId) return;
    let cancelled = false;
    reported.current = new Set();
    // Promise.resolve().then also captures synchronous throws, so ads can
    // never break the host screen.
    Promise.resolve()
      .then(() => api.serve(placement, communityId, limit))
      .then((res) => {
        if (cancelled) return;
        setSlots(Array.isArray(res?.items) ? res.items : []);
        setNetwork({ communityId, slots: networkSlotsOf(res) });
      })
      .catch(() => {
        if (cancelled) return;
        setSlots([]);
        setNetwork(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, placement, communityId, limit, reloadKey, enabled]);

  /** Call when the slot becomes (at least half) visible. */
  const reportImpression = useCallback(
    (slot: AdSlot) => {
      const key = adKey(slot);
      if (reported.current.has(key)) return;
      reported.current.add(key);
      void Promise.resolve()
        .then(() => api.recordImpression(slot))
        .catch(() => {});
    },
    [api],
  );

  /** Records the click, then opens the promoted listing or the CTA URL. */
  const open = useCallback(
    (slot: AdSlot) => {
      void Promise.resolve()
        .then(() => api.recordClick(slot))
        .catch(() => {});
      const destination = adDestination(slot);
      if (destination.kind === "route") {
        router.push(destination.href as never);
      } else if (destination.kind === "external") {
        void Linking.openURL(destination.url).catch(() => {});
      }
    },
    [api],
  );

  // Never show slots served for a different community (or while disabled):
  // the previous community's ads stay in state until the next load resolves.
  const visible = useMemo(
    () =>
      enabled && communityId
        ? slots.filter((s) => s.communityId === communityId)
        : [],
    [enabled, communityId, slots],
  );

  const networkSlots =
    enabled && communityId && network?.communityId === communityId && nativeAdUnitId()
      ? network.slots
      : 0;

  return { slots: visible, networkSlots, reportImpression, open };
}
