/** The dating bio. It is kept apart from the main Diasporum profile. */
import React from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export const BIO_LIMIT = 500;

export function DatingBioField({
  value,
  onChange,
  label,
}: {
  value: string | null;
  onChange: (value: string) => void;
  /** Shown above the field where the page has no question of its own. */
  label?: string;
}) {
  const theme = useTheme();
  const { session } = useSession();
  const text = value ?? "";
  const main = session?.profile?.bio?.trim();
  return (
    <View style={styles.field}>
      {label ? (
        <ThemedText style={TextStyles.labelSmall}>{label}</ThemedText>
      ) : null}
      <View
        style={[
          styles.wrap,
          {
            backgroundColor: theme.surfaceRaised,
            borderColor: theme.borderDefault,
          },
        ]}
      >
        <TextInput
          value={text}
          onChangeText={onChange}
          multiline
          maxLength={BIO_LIMIT}
          textAlignVertical="top"
          placeholder="What makes you laugh? What are you hoping to find?"
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Dating bio"
          style={[TextStyles.body, styles.input, { color: theme.text }]}
        />
        <ThemedText
          style={[TextStyles.caption, styles.counter]}
          themeColor="textSecondary"
        >
          {`${text.length}/${BIO_LIMIT}`}
        </ThemedText>
      </View>
      {!text.trim() && main ? (
        <Pressable
          onPress={() => onChange(main.slice(0, BIO_LIMIT))}
          accessibilityRole="button"
          accessibilityLabel="Start from my Diasporum bio"
          hitSlop={8}
        >
          <ThemedText style={[TextStyles.labelSmall, { color: theme.brand }]}>
            Start from my Diasporum bio
          </ThemedText>
        </Pressable>
      ) : null}
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        Only shown in Dating. Leave out your full name or workplace if you want
        to stay private.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two },
  wrap: { minHeight: 160, borderWidth: 1, borderRadius: BorderRadius.md },
  input: { minHeight: 158, padding: Spacing.three, paddingBottom: 40 },
  counter: { position: "absolute", right: Spacing.three, bottom: Spacing.two },
});
