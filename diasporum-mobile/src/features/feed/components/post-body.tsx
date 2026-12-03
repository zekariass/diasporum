/**
 * PostBody — post title + body text for feed rows and post detail.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §4.
 *
 *  - `postBody` 15/22 in feeds, `postBodyFocus` 17/25 on detail; +2 pt line
 *    height for Ethiopic / Arabic; paragraph direction from the first strong
 *    character (an Arabic post right-aligns inside the LTR app).
 *  - Feeds clamp to 8 LINES (never characters) with "Show more" that expands
 *    in place. Overflow is measured by an invisible, unclamped copy laid out
 *    once per post (cached), so the visible text never jumps.
 *  - Explicit tags missing from the body render inline as "#tag #tag".
 */
import React, { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type TextLayoutEvent,

} from "react-native";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { userTextStyle } from "@/shared/utils/intl";
import { FeedStrings } from "../strings";
import { HashtagText } from "./hashtag-text";

/** postId → body exceeds the clamp. Survives remounts during scrolling. */
const overflowCache = new Map<string, boolean>();
function remember(id: string, value: boolean) {
  if (overflowCache.size >= 500 && !overflowCache.has(id)) {
    const oldest = overflowCache.keys().next().value;
    if (oldest !== undefined) overflowCache.delete(oldest);
  }
  overflowCache.set(id, value);
}

/** Tags not already written in the body (case-insensitive, any script). */
export function tagsMissingFromBody(tags: string[], body: string | null): string[] {
  if (!tags.length) return [];
  const present = new Set(
    Array.from((body ?? "").matchAll(/#([\p{L}\p{N}_]{2,50})/gu), (m) =>
      m[1].toLocaleLowerCase(),
    ),
  );
  return tags.filter((t) => !present.has(t.toLocaleLowerCase()));
}

export function PostBody({
  postId,
  title,
  body,
  tags = [],
  variant = "feed",
}: {
  postId: string;
  title?: string | null;
  body?: string | null;
  tags?: string[];
  variant?: "feed" | "detail";
}) {
  const theme = useTheme();
  const focus = variant === "detail";
  const clamp = focus ? undefined : SocialLayout.feedBodyLines;
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState<boolean | undefined>(() =>
    overflowCache.get(postId),
  );

  const base = focus ? TextStyles.postBodyFocus : TextStyles.postBody;
  const bodyStyle = useMemo(
    () => [base, userTextStyle(body, base.lineHeight as number)],
    [base, body],
  );
  const titleStyle = useMemo(
    () => [TextStyles.name, userTextStyle(title, TextStyles.name.lineHeight as number)],
    [title],
  );
  const extraTags = useMemo(() => tagsMissingFromBody(tags, body ?? null), [tags, body]);

  const onMeasure = useCallback(
    (e: TextLayoutEvent) => {
      if (!clamp) return;
      const over = e.nativeEvent.lines.length > clamp;
      remember(postId, over);
      setOverflows(over);
    },
    [clamp, postId],
  );

  const needsMeasure = !!clamp && !!body && overflows === undefined;

  return (
    <View style={styles.wrap}>
      {title ? (
        <ThemedText style={titleStyle} numberOfLines={focus ? undefined : 2}>
          {title}
        </ThemedText>
      ) : null}
      {body ? (
        <View>
          <HashtagText
            body={body}
            compact={!focus}
            style={bodyStyle}
            numberOfLines={clamp && !expanded ? clamp : undefined}
          />
          {needsMeasure ? (
            <View
              style={styles.measure}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <HashtagText
                body={body}
                compact
                style={bodyStyle}
                onTextLayout={onMeasure}
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {clamp && overflows ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          hitSlop={8}
          accessibilityRole="button"
          style={styles.more}
        >
          <ThemedText style={[TextStyles.secondary, { color: theme.primary }]}>
            {expanded ? FeedStrings.showLess : FeedStrings.showMore}
          </ThemedText>
        </Pressable>
      ) : null}
      {extraTags.length > 0 ? (
        <ThemedText style={[TextStyles.secondary, { color: theme.primary }]}>
          {extraTags.map((t, i) => (
            <ThemedText
              key={t}
              style={[TextStyles.secondary, { color: theme.primary }]}
              onPress={() =>
                router.push({
                  pathname: "/(app)/posts/tag/[tag]",
                  params: { tag: t.toLocaleLowerCase() },
                })
              }
              accessibilityRole="link"
              accessibilityLabel={`Hashtag ${t}`}
            >
              {`${i > 0 ? " " : ""}#${t}`}
            </ThemedText>
          ))}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  measure: { position: "absolute", left: 0, right: 0, top: 0, opacity: 0 },
  more: { alignSelf: "flex-start", paddingTop: 2 },
});
