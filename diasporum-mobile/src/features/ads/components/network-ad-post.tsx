/**
 * A Google (AdMob) native ad in the home feed, laid out like a post so it sits
 * in the thread: the advertiser's icon in the avatar column, their name, the
 * ad's text, Google's media view, and the ad's own call to action.
 *
 * What Google's policies require, and this keeps: an "Ad" label at the top,
 * the AdChoices icon (the SDK draws it in a corner), the ad's own assets left
 * unedited, and taps handled by the SDK. Unlike members' ads it has no like,
 * comment, share or save row: a Google ad isn't a post and nothing on it may
 * look like engagement. Nothing renders until an ad has loaded, and a slot
 * Google can't fill simply stays empty.
 */
import React, { useMemo } from "react";
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import {
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaView,
  useNativeAd,
} from "react-native-google-mobile-ads";

import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";

/** Matches the post row's avatar, as on members' sponsored posts. */
const AVATAR_SIZE = 40;
const MEDIA_RADIUS = 12;
const MEDIA_MAX_HEIGHT = 320;
const MIN_RATIO = 0.56;
const MAX_RATIO = 1.91;

interface Props {
  adUnitId: string;
  /** Consent gathered and the SDK started (see useNetworkAds). */
  ready: boolean;
  /** Ask for personalised ads; otherwise non-personalised only. */
  personalised: boolean;
  style?: StyleProp<ViewStyle>;
}

export function NetworkAdPost({ adUnitId, ready, personalised, style }: Props) {
  const theme = useTheme();
  // A new object would make the hook drop the ad and load another.
  const requestOptions = useMemo(
    () => ({ requestNonPersonalizedAdsOnly: !personalised, startVideoMuted: true }),
    [personalised],
  );
  const { status, nativeAd } = useNativeAd({ adUnitId, requestOptions, autoLoad: ready });
  if (status !== "loaded" || !nativeAd) return null;

  const name = nativeAd.advertiser ?? nativeAd.headline;
  const ratio = nativeAd.mediaContent?.aspectRatio;
  const mediaRatio = ratio && ratio > 0 ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio)) : MAX_RATIO;

  return (
    <NativeAdView
      nativeAd={nativeAd}
      testID="network-ad"
      style={[styles.row, { backgroundColor: theme.background, borderBottomColor: theme.border }, style]}
    >
      <View style={styles.avatarCol}>
        {nativeAd.icon ? (
          <NativeAsset assetType={NativeAssetType.ICON}>
            <Image
              source={{ uri: nativeAd.icon.url }}
              style={[styles.avatar, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}
              accessibilityIgnoresInvertColors
            />
          </NativeAsset>
        ) : (
          <View style={[styles.avatar, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]} />
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.header}>
          <NativeAsset assetType={nativeAd.advertiser ? NativeAssetType.ADVERTISER : NativeAssetType.HEADLINE}>
            <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
              {name}
            </Text>
          </NativeAsset>
          <View style={[styles.adBadge, { borderColor: theme.textSecondary }]}>
            <Text style={[styles.adBadgeText, { color: theme.textSecondary }]}>Ad</Text>
          </View>
        </View>

        {nativeAd.advertiser ? (
          <NativeAsset assetType={NativeAssetType.HEADLINE}>
            <Text style={[styles.title, { color: theme.text }]} numberOfLines={3}>
              {nativeAd.headline}
            </Text>
          </NativeAsset>
        ) : null}
        {nativeAd.body ? (
          <NativeAsset assetType={NativeAssetType.BODY}>
            <Text style={[styles.text, { color: theme.text }]} numberOfLines={6}>
              {nativeAd.body}
            </Text>
          </NativeAsset>
        ) : null}

        {nativeAd.mediaContent ? (
          <NativeMediaView
            resizeMode="cover"
            style={[styles.media, { aspectRatio: mediaRatio, backgroundColor: theme.backgroundElement }]}
          />
        ) : null}

        {nativeAd.callToAction ? (
          <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
            <Text
              style={[
                styles.cta,
                { color: theme.text, borderColor: theme.border, backgroundColor: theme.surfaceRaised },
              ]}
              numberOfLines={1}
            >
              {nativeAd.callToAction}
            </Text>
          </NativeAsset>
        ) : null}
      </View>
    </NativeAdView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 12,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatarCol: { width: AVATAR_SIZE, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  body: { flex: 1, minWidth: 0, gap: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 20, paddingRight: 24 },
  name: { fontSize: 15, fontWeight: "600", lineHeight: 20, flexShrink: 1 },
  adBadge: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4 },
  adBadgeText: { fontSize: 11, fontWeight: "600", lineHeight: 15 },
  title: { fontSize: 15, fontWeight: "600", lineHeight: 20 },
  text: { fontSize: 15, fontWeight: "400", lineHeight: 22 },
  media: { width: "100%", maxHeight: MEDIA_MAX_HEIGHT, borderRadius: MEDIA_RADIUS, overflow: "hidden" },
  cta: {
    alignSelf: "flex-start",
    overflow: "hidden",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
});
