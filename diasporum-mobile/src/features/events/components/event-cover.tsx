/**
 * EventCover — renders the event cover via GET /events/{id}/cover/download-url.
 * Unlike MediaImage (owner-only media URL), this endpoint performs the event
 * visibility check server-side so any permitted viewer can load the cover.
 * Retries once when the signed URL expires mid-display.
 */

import React, { useCallback, useEffect, useState } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useSession } from "@/core/session/session-provider";

import { useTheme } from "@/hooks/use-theme";
import { createEventApi } from "../services/event-api";

interface Props {
  eventId: string;
  /** Only fetches when the event actually has a cover. */
  coverMediaId: string | null;
  style?: object;
}

/** Signed cover URLs are short-lived but reused for a while, so scrolling back
 *  up a long list does not re-request every cover. An expired one is refreshed
 *  by the one-shot retry in `handleError`. */
const COVER_TTL_MS = 10 * 60 * 1000;
const coverCache = new Map<string, { uri: string; at: number }>();

function cachedCover(key: string): string | null {
  const hit = coverCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > COVER_TTL_MS) {
    coverCache.delete(key);
    return null;
  }
  return hit.uri;
}

/** Test seam: forget remembered cover URLs. */
export function resetEventCoverCache() {
  coverCache.clear();
}

interface Fetched {
  key: string;
  uri: string | null;
  failed: boolean;
  retried: boolean;
}

export function EventCover({ eventId, coverMediaId, style }: Props) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const key = `${eventId}:${coverMediaId ?? ""}`;
  const [fetched, setFetched] = useState<Fetched | null>(null);

  const current = fetched?.key === key ? fetched : null;
  const uri = current?.uri ?? cachedCover(key);
  const failed = current?.failed ?? false;
  const needsFetch = !!coverMediaId && !uri && !failed;

  useEffect(() => {
    if (!needsFetch) return;
    let cancelled = false;
    createEventApi(apiClient)
      .coverDownloadUrl(eventId)
      .then((r) => {
        coverCache.set(key, { uri: r.downloadUrl, at: Date.now() });
        if (!cancelled) setFetched({ key, uri: r.downloadUrl, failed: false, retried: false });
      })
      .catch(() => {
        if (!cancelled) setFetched({ key, uri: null, failed: true, retried: false });
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, eventId, key, needsFetch]);

  const handleError = useCallback(() => {
    if (current?.retried) {
      setFetched({ key, uri: null, failed: true, retried: true });
      return;
    }
    coverCache.delete(key);
    createEventApi(apiClient)
      .coverDownloadUrl(eventId)
      .then((r) => {
        coverCache.set(key, { uri: r.downloadUrl, at: Date.now() });
        setFetched({ key, uri: r.downloadUrl, failed: false, retried: true });
      })
      .catch(() => setFetched({ key, uri: null, failed: true, retried: true }));
  }, [current, apiClient, eventId, key]);

  if (!coverMediaId || failed) {
    return (
      <View
        style={[
          styles.placeholder,
          style,
          { backgroundColor: theme.categoryEventsSubtle },
        ]}
        accessibilityLabel="No event cover"
      >
        <Ionicons
          name="calendar-outline"
          size={26}
          color={theme.categoryEvents}
        />
      </View>
    );
  }
  if (!uri) {
    return (
      <View
        style={[
          styles.placeholder,
          style,
          { backgroundColor: theme.categoryEventsSubtle },
        ]}
        accessibilityLabel="Loading event cover"
      >
        <ActivityIndicator size="small" color={theme.brand} />
      </View>
    );
  }
  return (
    <Image transition={150}
      source={{ uri }}
      style={[styles.image, style]}
      contentFit="cover"
      accessibilityLabel="Event cover"
      onError={handleError}
    />
  );
}

const styles = StyleSheet.create({
  image: { width: "100%", aspectRatio: 16 / 9, borderRadius: 10 },
  placeholder: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
