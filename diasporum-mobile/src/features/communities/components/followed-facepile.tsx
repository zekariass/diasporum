/** Figma "Facepile": up to three followed members with the sentence beside it. */
import React from "react";
import { StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { Avatar } from "@/shared/components/social/avatar";
import { Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { CommunityOverview } from "../types/community-types";
import { followedLabel } from "../utils/community-format";

export function FollowedFacepile({ overview }: { overview: CommunityOverview }) {
  const label = followedLabel(overview);
  if (!label) return null;
  return (
    <View style={styles.row} testID="followed-facepile">
      <View style={styles.faces}>
        {overview.followedPreview.map((p, i) => (
          <View key={p.userId} style={i > 0 && styles.overlap}>
            <Avatar name={p.displayName ?? p.username} mediaId={p.avatarMediaId} userId={p.userId} size={24} ring />
          </View>
        ))}
      </View>
      <ThemedText style={[TextStyles.caption, styles.label]} themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  faces: { flexDirection: "row", alignItems: "center" },
  overlap: { marginLeft: -6 },
  label: { flexShrink: 1 },
});
