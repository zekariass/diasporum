/**
 * The private photo reveal between two matched people. One asks, the other
 * agrees, and both see each other's photos; neither can take it back until
 * the configured lock has passed. `compact` is the strip above a chat, which
 * only appears while there is something to do or wait for.
 */
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { usePhotoReveal, type RevealAction } from "../hooks/use-photo-reveal";
import type { MatchView, RevealView } from "../types/matchmaking-types";
import { lockLabel, timeLeft } from "../utils/reveal-time";

interface Step {
  action: RevealAction | "add-photo";
  label: string;
  quiet?: boolean;
  /** Asked again before it runs. */
  confirm?: { message: string; label: string };
}

interface Content {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  steps: Step[];
}

const ADD_PHOTO: Step = { action: "add-photo", label: "Add a photo" };

function contentFor(
  reveal: RevealView,
  name: string,
  needsPhoto: boolean,
): Content | null {
  const lock = lockLabel(reveal.lockSeconds);
  if (needsPhoto) {
    return {
      icon: "camera-outline",
      title: "Add a photo of yourself first",
      body: `Swapping works both ways, so ${name} needs something to see too. Your photo stays private until then.`,
      steps: [ADD_PHOTO],
    };
  }
  switch (reveal.state) {
    case "REQUEST_RECEIVED":
      return {
        icon: "images-outline",
        title: `${name} wants to swap photos`,
        body: `If you agree, you’ll both see each other’s photos. Neither of you can hide them again for ${lock}.`,
        steps: [
          { action: "accept", label: "Swap photos" },
          { action: "decline", label: "Not now", quiet: true },
        ],
      };
    case "REQUEST_SENT":
      return {
        icon: "time-outline",
        title: "Photo request sent",
        body: `Waiting for ${name}. You’ll both see each other’s photos if they agree.`,
        steps: [{ action: "cancel", label: "Take back request", quiet: true }],
      };
    case "REVEALED": {
      const left = timeLeft(reveal.lockedUntil);
      return {
        icon: "eye-outline",
        title: "You can see each other’s photos",
        body:
          left && !reveal.canHide
            ? `Either of you can hide them again in ${left}.`
            : "Either of you can hide them again at any time.",
        steps: reveal.canHide
          ? [
              {
                action: "hide",
                label: "Hide photos again",
                quiet: true,
                confirm: {
                  message: `This hides both galleries: ${name} stops seeing your photos and you stop seeing theirs.`,
                  label: "Hide both",
                },
              },
            ]
          : [],
      };
    }
    default:
      break;
  }
  switch (reveal.blockedBy) {
    case "PHOTOS_ALREADY_VISIBLE":
      return null;
    case "OWN_PHOTO_REQUIRED":
      return {
        icon: "camera-outline",
        title: "See each other’s photos",
        body: `Add a photo of yourself, then ask ${name} to swap. It stays private until they agree.`,
        steps: [ADD_PHOTO],
      };
    case "COOLDOWN": {
      const left = timeLeft(reveal.nextRequestAt);
      return {
        icon: "time-outline",
        title: "Photos are private",
        body: left
          ? `You can ask ${name} to swap photos again in ${left}.`
          : `You can ask ${name} again soon.`,
        steps: [],
      };
    }
    default:
      return {
        icon: "images-outline",
        title: "See each other’s photos",
        body: reveal.ownPhotosPublic
          ? `Your photos are already public. Ask ${name} to show you theirs.`
          : `Ask ${name} to swap. If they agree, you both see each other’s photos and neither can hide them again for ${lock}.`,
        steps: [{ action: "request", label: "Ask to swap photos" }],
      };
  }
}

export function RevealCard({
  match,
  onChange,
  compact = false,
}: {
  match: MatchView;
  onChange: (match: MatchView) => void;
  compact?: boolean;
}) {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { run, pending, error, needsPhoto } = usePhotoReveal(
    api,
    match.id,
    onChange,
  );
  const [confirming, setConfirming] = useState<RevealAction | null>(null);
  if (!match.reveal) return null;
  const content = contentFor(match.reveal, match.other.displayName, needsPhoto);
  if (!content) return null;
  if (compact && (match.reveal.state === "REVEALED" || match.reveal.blockedBy === "COOLDOWN"))
    return null;

  const start = (step: Step) => {
    if (step.action === "add-photo")
      return router.push("/(app)/matchmaking/edit-profile?tab=photos" as never);
    if (step.confirm && confirming !== step.action)
      return setConfirming(step.action);
    setConfirming(null);
    void run(step.action);
  };

  // Looked up each time: the other person may have changed things meanwhile.
  const confirmStep = content.steps.find((step) => step.action === confirming);
  const asking = confirmStep?.confirm;
  return (
    <View
      style={[
        compact ? styles.strip : styles.card,
        { backgroundColor: theme.brandSubtle },
      ]}
    >
      <View style={styles.heading}>
        <Ionicons name={content.icon} size={20} color={theme.brand} />
        <View style={styles.copy}>
          <ThemedText style={compact ? TextStyles.labelSmall : TextStyles.name}>
            {content.title}
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {asking ? asking.message : content.body}
          </ThemedText>
        </View>
      </View>
      {error ? (
        <ThemedText
          style={[TextStyles.caption, { color: theme.danger }]}
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : null}
      {content.steps.length ? (
        <View style={styles.steps}>
          {confirmStep && asking ? (
            <>
              <PrimaryButton
                label={asking.label}
                style={styles.step}
                loading={pending !== null}
                onPress={() => start(confirmStep)}
              />
              <PrimaryButton
                label="Keep showing"
                variant="ghost"
                style={styles.step}
                onPress={() => setConfirming(null)}
              />
            </>
          ) : (
            content.steps.map((step) => (
              <PrimaryButton
                key={step.action}
                label={step.label}
                variant={step.quiet ? "ghost" : "primary"}
                style={styles.step}
                loading={pending === step.action}
                disabled={pending !== null}
                onPress={() => start(step)}
              />
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 12 },
  strip: {
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    padding: 12,
    borderRadius: BorderRadius.md,
  },
  heading: { flexDirection: "row", gap: 10 },
  copy: { flex: 1, gap: 2 },
  steps: { flexDirection: "row", gap: Spacing.two },
  step: { flex: 1 },
});
