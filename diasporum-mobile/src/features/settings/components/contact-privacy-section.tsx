/**
 * Who can follow and message you, who can add you to group chats, and whether your Premium badge shows. Only the
 * privacy settings the server enforces are offered here.
 */
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { useMemberBenefits } from "@/features/billing/hooks/use-member-benefits";
import { findBenefit } from "@/features/billing/utils/plan-benefits";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet } from "@/shared/components/option-sheet";
import { GroupLabel, SettingsRow } from "@/shared/components/settings-row";
import { Toggle } from "@/shared/components/toggle";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import {
  createPrivacyApi,
  DM_PERMISSIONS,
  type ContactPrivacy,
} from "../services/privacy-api";

export function ContactPrivacySection() {
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createPrivacyApi(apiClient), [apiClient]);
  const [privacy, setPrivacy] = useState<ContactPrivacy | null>(null);
  const [picking, setPicking] = useState(false);
  const premium = !!findBenefit(useMemberBenefits()?.benefits, "PREMIUM_BADGE");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get()
      .then(setPrivacy)
      .catch((cause) => setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your privacy settings."));
  }, [api]);

  const save = async (changes: Partial<ContactPrivacy>) => {
    if (!privacy) return;
    const before = privacy;
    setPrivacy({ ...privacy, ...changes });
    setError(null);
    try {
      await api.update(changes);
    } catch (cause) {
      setPrivacy(before);
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not change that setting.");
    }
  };

  const permission = DM_PERMISSIONS.find((o) => o.id === privacy?.dmPermission);

  return (
    <View style={styles.root}>
      <GroupLabel>WHO CAN REACH YOU</GroupLabel>
      {error ? (
        <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.pad, { color: theme.danger }]}>
          {error}
        </ThemedText>
      ) : null}
      <SettingsRow
        icon="person-add-outline"
        title="Allow followers"
        subtitle="Other members can follow you"
        trailing={
          <Toggle value={!!privacy?.allowFollowers} disabled={!privacy} accessibilityLabel="Allow followers"
            onValueChange={(v) => void save({ allowFollowers: v })} />
        }
      />
      <SettingsRow
        icon="chatbubble-outline"
        title="Direct messages"
        value={permission?.label}
        onPress={privacy ? () => setPicking(true) : undefined}
      />
      <SettingsRow
        icon="mail-unread-outline"
        title="Message requests"
        subtitle="Others can ask before they message you"
        trailing={
          <Toggle value={!!privacy?.allowMessageRequests} disabled={!privacy} accessibilityLabel="Message requests"
            onValueChange={(v) => void save({ allowMessageRequests: v })} />
        }
      />
      {FEATURE_FLAGS.groupChats ? (
        <SettingsRow
          icon="people-outline"
          title={t("groups.privacyGroupAdd")}
          subtitle={t("groups.privacyGroupAddDetail")}
          trailing={
            <Toggle value={privacy?.allowGroupAddByFollowing ?? true} disabled={!privacy}
              accessibilityLabel={t("groups.privacyGroupAdd")}
              onValueChange={(v) => void save({ allowGroupAddByFollowing: v })} />
          }
        />
      ) : null}
      {premium ? (
        <>
          <GroupLabel>{t("premium.group")}</GroupLabel>
          <SettingsRow
            icon="diamond-outline"
            title={t("premium.showBadge")}
            subtitle={t("premium.showBadgeDetail")}
            trailing={
              <Toggle value={!!privacy?.showPremiumBadge} disabled={!privacy} accessibilityLabel={t("premium.showBadge")}
                onValueChange={(v) => void save({ showPremiumBadge: v })} />
            }
          />
        </>
      ) : null}
      <OptionSheet
        visible={picking}
        title="Who can message you directly"
        options={DM_PERMISSIONS.map((o) => ({ id: o.id, label: o.label, sublabel: o.sublabel }))}
        value={privacy?.dmPermission}
        onSelect={(id) => {
          setPicking(false);
          if (id) void save({ dmPermission: id as ContactPrivacy["dmPermission"] });
        }}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // The rows carry their own gutter; pull them out of the screen's padding.
  root: { marginHorizontal: -Spacing.four },
  pad: { paddingHorizontal: Spacing.three },
});
