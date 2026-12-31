/** People passed on in dating, with a way to bring one back. Part of Premium. */
import React, { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useMemberBenefits } from "@/features/billing/hooks/use-member-benefits";
import { findBenefit } from "@/features/billing/utils/plan-benefits";
import { useTheme } from "@/hooks/use-theme";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { useToast } from "@/shared/components/social/toast";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { DatingHeader } from "../components/dating-header";
import { DatingError, DatingScreen, PillButton } from "../components/dating-kit";
import { DatingAvatar } from "../components/dating-avatar";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { usePagedMatchmaking } from "../hooks/use-paged-matchmaking";
import { matchmakingError } from "../services/matchmaking-errors";
import type { PublicMatchmakingProfile } from "../types/matchmaking-types";

const idOf = (p: PublicMatchmakingProfile) => p.userId;

function PassesList() {
  const theme = useTheme();
  const toast = useToast();
  const api = useMatchmakingApi();
  const fetcher = useCallback((cursor?: string) => api.passes(cursor), [api]);
  const page = usePagedMatchmaking(fetcher, idOf, t("datingExtras.passesFailed"));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bringBack = async (person: PublicMatchmakingProfile) => {
    if (busy) return;
    setBusy(person.userId);
    setError(null);
    try {
      await api.bringBack(person.userId);
      page.remove(person.userId);
      toast.show(t("datingExtras.broughtBack", { name: person.displayName }));
    } catch (cause) {
      setError(matchmakingError(cause, t("datingExtras.bringBackFailed")));
    } finally {
      setBusy(null);
    }
  };

  if (page.loading) return <RowSkeleton rows={5} avatarSize={52} label={t("common.loading")} />;
  if (page.error && page.items.length === 0) return <DatingError message={page.error} onRetry={page.refresh} />;
  return (
    <FlatList
      data={page.items}
      extraData={busy}
      keyExtractor={idOf}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={page.refreshing} onRefresh={page.refresh} tintColor={theme.brand} />}
      onEndReached={page.loadMore}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        page.items.length > 0 ? (
          <View style={styles.intro}>
            <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
              {t("datingExtras.passesIntro")}
            </ThemedText>
            {error ? (
              <ThemedText accessibilityRole="alert" style={[TextStyles.caption, { color: theme.danger }]}>
                {error}
              </ThemedText>
            ) : null}
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <StateView
          icon="arrow-undo-outline"
          title={t("datingExtras.passesNone")}
          body={t("datingExtras.passesNoneBody")}
        />
      }
      ListFooterComponent={page.loadingMore ? <ActivityIndicator style={styles.more} color={theme.brand} /> : undefined}
      renderItem={({ item, index }) => {
        const last = index === page.items.length - 1;
        return (
          // One white card, built from the rows so the list stays virtualised.
          <View
            style={[
              styles.row,
              { backgroundColor: theme.surfaceRaised },
              index === 0 && styles.first,
              last && styles.last,
            ]}
          >
            <DatingAvatar photoUrl={item.photoUrl} avatarKey={item.avatarKey} name={item.displayName} size={AVATAR} />
            <View style={styles.copy}>
              <ThemedText style={TextStyles.name} numberOfLines={1}>
                {item.age == null ? item.displayName : `${item.displayName}, ${item.age}`}
              </ThemedText>
              {item.city || item.country ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                  {[item.city, item.country].filter(Boolean).join(", ")}
                </ThemedText>
              ) : null}
            </View>
            <PillButton
              label={t("datingExtras.bringBack")}
              accessibilityLabel={t("datingExtras.bringBackLabel", { name: item.displayName })}
              loading={busy === item.userId}
              disabled={busy !== null}
              onPress={() => void bringBack(item)}
              style={styles.button}
            />
            {last ? null : <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />}
          </View>
        );
      }}
    />
  );
}

export default function PassesScreen() {
  const plan = useMemberBenefits();
  return (
    <DatingScreen>
      <DatingHeader title={t("datingExtras.passes")} />
      {!plan ? (
        <RowSkeleton rows={5} avatarSize={52} label={t("common.loading")} />
      ) : findBenefit(plan.benefits, "MATCHMAKING_SECOND_LOOK") ? (
        <PassesList />
      ) : (
        <StateView
          icon="diamond-outline"
          title={t("premium.secondLook")}
          body={t("premium.secondLookDetail")}
          actionLabel={t("datingExtras.seePremium")}
          onAction={() => router.push("/(app)/billing/plans" as never)}
        />
      )}
    </DatingScreen>
  );
}

const AVATAR = 52;

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.five, flexGrow: 1 },
  intro: { paddingTop: Spacing.two, paddingBottom: Spacing.three, gap: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: Spacing.three - 4,
    paddingHorizontal: Spacing.three,
  },
  first: { borderTopLeftRadius: BorderRadius.lg, borderTopRightRadius: BorderRadius.lg },
  last: { borderBottomLeftRadius: BorderRadius.lg, borderBottomRightRadius: BorderRadius.lg },
  divider: {
    position: "absolute",
    left: Spacing.three + AVATAR + 12,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  button: { minWidth: 96 },
  more: { padding: Spacing.three },
});
