import React, { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { FormInput } from "@/shared/components/form-input";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import {
  BottomActionBar,
  Card,
  EmptyState,
  InlineAlert,
  Notice,
  ScreenHeader,
  ServiceButton,
  serviceStyles,
} from "../components/service-ui";

const MAX_REVIEW_LENGTH = 4000;
const RATING_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function validateReview(rating: number, text: string) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return "Choose a rating from 1 to 5.";
  if (text.length > MAX_REVIEW_LENGTH)
    return "Review text cannot exceed 4000 characters.";
  return null;
}

export default function ReviewEditorScreen() {
  const { id, providerId } = useLocalSearchParams<{
    id: string;
    providerId: string;
  }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (saving) return;
    const validation = validateReview(rating, text);
    if (validation || !id || !providerId) {
      setError(validation ?? "The completed service engagement is missing.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.createReview(id, providerId, rating, text.trim() || undefined);
      router.replace(`/(app)/services/providers/${providerId}` as never);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not publish the review.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (!id || !providerId) {
    return (
      <ThemedView style={serviceStyles.root}>
        <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
          <ScreenHeader back title="Leave a review" />
          <EmptyState
            icon="star-outline"
            title="Nothing to review here"
            hint="Reviews are opened from a completed service. Go to your requests to find it."
            actionLabel="My requests"
            onAction={() =>
              router.replace("/(app)/services/requests/mine" as never)
            }
          />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const tooLong = text.length > MAX_REVIEW_LENGTH;

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back title="Leave a review" />
        <KeyboardAvoidingView
          style={serviceStyles.keyboard}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            contentContainerStyle={serviceStyles.content}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.intro}>
              <ThemedText style={styles.title}>How did it go?</ThemedText>
              <ThemedText themeColor="textSecondary">
                Your review helps others in the community choose the right
                provider.
              </ThemedText>
            </View>

            <Card>
              <View
                style={styles.stars}
                accessibilityRole="radiogroup"
                accessibilityLabel="Rating"
              >
                {[1, 2, 3, 4, 5].map((value) => {
                  const active = value <= rating;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityLabel={`${value} star${value === 1 ? "" : "s"}`}
                      accessibilityState={{ checked: rating === value }}
                      onPress={() => {
                        setRating(value);
                        setError(null);
                      }}
                      hitSlop={4}
                      style={({ pressed }) => [
                        styles.star,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons
                        name={active ? "star" : "star-outline"}
                        size={40}
                        color={active ? theme.warning : theme.textMuted}
                      />
                    </Pressable>
                  );
                })}
              </View>
              <ThemedText
                style={[
                  styles.ratingWord,
                  { color: rating ? theme.text : theme.textSecondary },
                ]}
                accessibilityLiveRegion="polite"
              >
                {rating ? RATING_WORDS[rating] : "Tap a star to rate"}
              </ThemedText>
            </Card>

            <FormInput
              label="Review text"
              placeholder="What went well? Would you recommend them? (optional)"
              value={text}
              onChangeText={setText}
              multiline
              maxLength={MAX_REVIEW_LENGTH}
              error={tooLong ? "Review text cannot exceed 4000 characters." : null}
              hint={`${text.length}/${MAX_REVIEW_LENGTH}`}
            />

            <Notice
              icon="eye-outline"
              body="Reviews are public and shown on the provider's profile. Only completed services can be reviewed."
            />

            <InlineAlert message={error} />
          </ScrollView>
          <BottomActionBar>
            <ServiceButton
              label="Publish review"
              icon="send"
              loading={saving}
              disabled={!rating || tooLong}
              onPress={() => void save()}
            />
          </BottomActionBar>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  intro: { gap: Spacing.one },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "800" },
  stars: {
    flexDirection: "row",
    justifyContent: "center",
    gap: Spacing.two,
  },
  star: { padding: 2 },
  pressed: { opacity: 0.6, transform: [{ scale: 0.92 }] },
  ratingWord: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
});
