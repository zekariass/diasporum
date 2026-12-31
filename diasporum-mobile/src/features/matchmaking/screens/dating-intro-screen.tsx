import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Card } from "@/shared/components/concept-kit";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { DatingHeader } from "../components/dating-header";
import { DatingScreen, IconTile } from "../components/dating-kit";
import { loadWizardDraft } from "../utils/wizard-progress";

type IconName = keyof typeof Ionicons.glyphMap;

const FEATURES: { icon: IconName; text: string }[] = [
  {
    icon: "shield-checkmark-outline",
    text: "Start with a nickname and an avatar. Your photos stay private until you show them",
  },
  {
    icon: "heart-half-outline",
    text: "Browse people by country and community. Mutual likes open a chat",
  },
  {
    icon: "checkmark",
    text: "Adults only, with reciprocal preference matching",
  },
  {
    icon: "flag-outline",
    text: "Report or block at any time — your safety comes first",
  },
];

/** Dedicated Dating introduction shown when the user has no Dating profile. */
export default function DatingIntroScreen() {
  const theme = useTheme();
  const { session } = useSession();
  const [resumable, setResumable] = useState(false);

  // A saved onboarding draft means this is a continuation, not a first visit —
  // e.g. the app was closed mid-setup before the draft reached the server.
  useEffect(() => {
    let active = true;
    void loadWizardDraft(session?.me?.id).then((draft) => {
      if (active && draft) setResumable(true);
    });
    return () => {
      active = false;
    };
  }, [session?.me?.id]);

  const orb = (icon: IconName, color: string, backgroundColor: string) => (
    <View style={[styles.orb, { backgroundColor, borderColor: theme.surface }]}>
      <Ionicons name={icon} size={40} color={color} />
    </View>
  );

  return (
    <DatingScreen>
      <DatingHeader title="Dating" />
      <ScrollView contentContainerStyle={styles.content}>
        <View
          style={styles.hero}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {orb("person", theme.categoryEvents, theme.categoryEventsSubtle)}
          <View
            style={[
              styles.heart,
              { backgroundColor: theme.brand, borderColor: theme.surface },
            ]}
          >
            <Ionicons name="heart" size={56} color={theme.textOnBrand} />
          </View>
          {orb("person", theme.categoryJobs, theme.categoryJobsSubtle)}
        </View>

        <View style={styles.copy}>
          <ThemedText
            style={[TextStyles.largeTitle, styles.centred]}
            accessibilityRole="header"
          >
            Find meaningful connections
          </ThemedText>
          <ThemedText
            style={[TextStyles.secondary, styles.centred]}
            themeColor="textSecondary"
          >
            Create your Dating profile to discover people, express interest and
            connect with others in the Diasporum community. Dating is optional,
            and you can pause at any time.
          </ThemedText>
        </View>

        <Card style={styles.features}>
          {FEATURES.map((feature) => (
            <View key={feature.text} style={styles.feature}>
              <IconTile icon={feature.icon} />
              <ThemedText
                style={[TextStyles.secondary, styles.featureText]}
                themeColor="textSecondary"
              >
                {feature.text}
              </ThemedText>
            </View>
          ))}
        </Card>
      </ScrollView>
      <View style={styles.footer}>
        <PrimaryButton
          label={resumable ? "Complete your profile" : "Create Dating Profile"}
          onPress={() => router.push("/(app)/matchmaking/setup" as never)}
        />
      </View>
    </DatingScreen>
  );
}

const HEART = 128;
const ORB = 104;

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    gap: Spacing.four,
  },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  // The page-coloured borders cut the circles apart where they overlap.
  orb: {
    width: ORB,
    height: ORB,
    borderRadius: ORB / 2,
    borderWidth: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  heart: {
    width: HEART,
    height: HEART,
    borderRadius: HEART / 2,
    borderWidth: 6,
    marginHorizontal: -26,
    zIndex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { gap: Spacing.two },
  centred: { textAlign: "center" },
  features: { padding: Spacing.three, gap: Spacing.three },
  feature: { flexDirection: "row", alignItems: "center", gap: 12 },
  featureText: { flex: 1 },
  footer: { paddingHorizontal: Spacing.four, paddingVertical: Spacing.three },
});
