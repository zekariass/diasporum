/**
 * AppAlert — themed replacement for the native `Alert.alert` dialog.
 * Centered elevated card on the app scrim with a tone icon, title, message
 * and stacked pill actions. Use `useAppAlert` for imperative ergonomics:
 *
 *   const alert = useAppAlert();
 *   alert.show({ tone: "error", title: "Couldn't translate", message: "…" });
 *   …
 *   <AppAlert {...alert.alertProps} />
 *
 * For non-blocking confirmations prefer the Toast component instead.
 */
import React, { useCallback, useMemo, useState } from "react";
import type { ComponentProps } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { TextStyles } from "@/shared/theme/text-styles";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { StaticColors } from '@/constants/theme';
import { t } from "@/core/i18n";

type IconName = ComponentProps<typeof Ionicons>["name"];

export type AppAlertTone = "info" | "success" | "warning" | "error";

export interface AppAlertAction {
  label: string;
  onPress?: () => void;
  /** Filled brand/error button vs quiet `backgroundElement` button. */
  style?: "primary" | "destructive" | "cancel" | "default";
  accessibilityLabel?: string;
}

export interface AppAlertOptions {
  title: string;
  message?: string;
  tone?: AppAlertTone;
  /** Overrides the default tone icon. */
  icon?: IconName;
  /** Defaults to a single primary "OK". */
  actions?: AppAlertAction[];
}

interface AppAlertProps extends AppAlertOptions {
  visible: boolean;
  /** Every action runs through this (before the action's own onPress). */
  onDismiss: () => void;
  /**
   * Backdrop tap and hardware back. Defaults to `onDismiss`; pass a no-op to
   * make the alert answerable only through its actions.
   */
  onBackdropPress?: () => void;
  testID?: string;
}

const TONE_ICON: Record<AppAlertTone, IconName> = {
  info: "information-circle",
  success: "checkmark-circle",
  warning: "warning",
  error: "alert-circle",
};

const TONE_COLOR = {
  info: { fg: "info", bg: "infoSurface" },
  success: { fg: "success", bg: "successSurface" },
  warning: { fg: "warning", bg: "warningSurface" },
  error: { fg: "error", bg: "errorSurface" },
} as const;

const defaultActions = (): AppAlertAction[] => [{ label: t("common.ok"), style: "primary" }];

export function AppAlert({
  visible,
  title,
  message,
  tone = "info",
  icon,
  actions = defaultActions(),
  onDismiss,
  onBackdropPress,
  testID,
}: AppAlertProps) {
  const backdrop = onBackdropPress ?? onDismiss;
  const theme = useTheme();
  const toneColors = TONE_COLOR[tone];
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={backdrop}
    >
      <View style={styles.root} testID={testID}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]}
          onPress={backdrop}
          accessibilityRole="button"
          accessibilityLabel={t("common.dismissAlert")}
        />
        <View
          accessibilityViewIsModal
          accessibilityRole="alert"
          style={[
            styles.card,
            {
              backgroundColor: theme.elevated,
              borderColor: theme.border,
            },
          ]}
        >
          <View
            style={[
              styles.iconTile,
              { backgroundColor: theme[toneColors.bg] },
            ]}
          >
            <Ionicons
              name={icon ?? TONE_ICON[tone]}
              size={28}
              color={theme[toneColors.fg]}
            />
          </View>
          <ThemedText
            style={[TextStyles.headline, styles.title]}
            accessibilityRole="header"
          >
            {title}
          </ThemedText>
          {message ? (
            <ThemedText
              style={[TextStyles.body, styles.message]}
              themeColor="textSecondary"
            >
              {message}
            </ThemedText>
          ) : null}
          {/* Long choice lists scroll inside the card instead of overflowing it. */}
          <ScrollView
            style={styles.actionsScroll}
            contentContainerStyle={styles.actions}
            bounces={false}
          >
            {actions.map((action, index) => {
              const filled =
                action.style === "destructive" || action.style === "primary";
              const fill =
                action.style === "destructive" ? theme.danger : theme.brand;
              return (
                <Pressable
                  key={`${index}:${action.label}`}
                  onPress={() => {
                    onDismiss();
                    action.onPress?.();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={action.accessibilityLabel ?? action.label}
                  style={({ pressed }) => [
                    styles.action,
                    {
                      backgroundColor: filled
                        ? fill
                        : theme.backgroundElement,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <ThemedText
                    style={[
                      TextStyles.button,
                      filled
                        ? // Text on error/primary fill follows the ActionSheet
                          // confirm rule: white (light) / black (dark).
                          { color: theme.textOnBrand }
                        : { color: theme.text },
                    ]}
                  >
                    {action.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export interface AppAlertState extends AppAlertOptions {
  visible: boolean;
  onDismiss: () => void;
}

/** Local imperative alert state — spread `alertProps` onto `<AppAlert>`. */
export function useAppAlert() {
  const [state, setState] = useState<AppAlertOptions | null>(null);
  const show = useCallback((options: AppAlertOptions) => setState(options), []);
  const dismiss = useCallback(() => setState(null), []);
  const alertProps: AppAlertState = useMemo(
    () => ({
      ...(state ?? { title: "" }),
      visible: state !== null,
      onDismiss: dismiss,
    }),
    [state, dismiss],
  );
  return { show, dismiss, alertProps };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    maxHeight: "90%",
    alignItems: "center",
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.three,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.25,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 16,
  },
  iconTile: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.two,
  },
  title: { textAlign: "center" },
  message: {
    textAlign: "center",
    marginTop: Spacing.one,
  },
  actionsScroll: { alignSelf: "stretch", flexGrow: 0, marginTop: Spacing.three },
  actions: { gap: Spacing.two },
  action: {
    minHeight: 48,
    borderRadius: 9999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
  },
  pressed: { opacity: 0.7 },
});
