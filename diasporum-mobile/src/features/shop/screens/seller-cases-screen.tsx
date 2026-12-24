/**
 * Seller "Buyer cases" — problems buyers reported to the marketplace about this
 * shop's orders. The seller answers each case once, while it is waiting for
 * them (before the due date); a marketplace moderator then decides it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { ShopEmpty } from "../components/shop-ui";
import { CaseDetailBody, CaseSummaryCard } from "../components/case-card";
import { buildCaseResponse, canRespondToCase, caseErrorMessage, MAX_CASE_TEXT } from "../utils/cases";
import type { BuyerCaseView } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

export default function SellerCasesScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [cases, setCases] = useState<BuyerCaseView[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (nextCursor?: string) => {
    if (!shopId) {
      setError("Missing shop.");
      setCases([]);
      return;
    }
    if (busy.current) return;
    busy.current = true;
    if (nextCursor) setLoadingMore(true);
    try {
      const page = await api.shopCases(shopId, nextCursor);
      setCases((current) => {
        if (!nextCursor || !current) return page.items;
        const ids = new Set(current.map((c) => c.id));
        return [...current, ...page.items.filter((c) => !ids.has(c.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      const message = caseErrorMessage(cause, "Could not load cases.");
      if (nextCursor) appAlert("Cases", message);
      else {
        setError(message);
        setCases([]);
      }
    } finally {
      busy.current = false;
      setLoadingMore(false);
    }
  }, [api, shopId]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const respond = async (caseId: string) => {
    const response = buildCaseResponse(reply);
    if (!response || !shopId) return;
    setSaving(true);
    try {
      const updated = await api.respondToCase(shopId, caseId, response);
      setCases((current) => current?.map((c) => (c.id === caseId ? updated : c)) ?? current);
      setReplyTo(null);
      setReply("");
    } catch (cause) {
      appAlert("Could not respond", caseErrorMessage(cause));
      void load();
    } finally {
      setSaving(false);
    }
  };

  const awaiting = cases?.filter(canRespondToCase).length ?? 0;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Buyer cases</ThemedText>
        </View>
        {error ? (
          <ErrorState message={error} onRetry={() => { setCases(null); setError(null); void load(); }} />
        ) : cases === null ? (
          <LoadingScreen />
        ) : (
          <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 24 }}>
            {awaiting > 0 ? (
              <View style={{ backgroundColor: theme.warningSurface, borderRadius: 14, padding: 14, gap: 4 }}>
                <ThemedText type="smallBold" style={{ color: theme.warning }}>
                  {awaiting} case{awaiting === 1 ? "" : "s"} waiting for your response
                </ThemedText>
                <ThemedText type="small" style={{ color: theme.text }}>
                  You can respond once to each case before its due date. After that the marketplace
                  team reviews it and may refund the buyer from this order.
                </ThemedText>
              </View>
            ) : null}
            {cases.length === 0 ? (
              <ShopEmpty icon="shield-checkmark-outline" title="No buyer cases"
                message="Problems buyers report to the marketplace about your orders appear here." />
            ) : cases.map((c) => {
              const open = expanded === c.id || canRespondToCase(c);
              return (
                <View key={c.id} style={{ backgroundColor: theme.backgroundElement,
                  borderRadius: 14, padding: 14, gap: 10 }}>
                  <CaseSummaryCard item={c} perspective="seller"
                    onPress={() => setExpanded((current) => (current === c.id ? null : c.id))} />
                  {open ? <CaseDetailBody item={c} perspective="seller" /> : null}
                  {canRespondToCase(c) ? (
                    replyTo === c.id ? (
                      <View style={{ gap: 8 }}>
                        <TextInput value={reply} onChangeText={setReply} multiline maxLength={MAX_CASE_TEXT}
                          placeholder="Explain your side — tracking, photos you sent, what you offered…"
                          placeholderTextColor={theme.textMuted}
                          style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                            paddingHorizontal: 12, paddingVertical: 10, color: theme.text,
                            minHeight: 100, textAlignVertical: "top" }} />
                        <ThemedText type="small" style={{ color: theme.textSecondary }}>
                          You can only respond once — it is shared with the marketplace team and the buyer.
                        </ThemedText>
                        <View style={{ flexDirection: "row", gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <PrimaryButton label="Send response" loading={saving}
                              disabled={!buildCaseResponse(reply)}
                              onPress={() => void respond(c.id)} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <PrimaryButton label="Cancel" variant="secondary"
                              onPress={() => { setReplyTo(null); setReply(""); }} />
                          </View>
                        </View>
                      </View>
                    ) : (
                      <Pressable onPress={() => { setReplyTo(c.id); setReply(""); }}
                        accessibilityRole="button"
                        style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Ionicons name="chatbox-outline" size={15} color={theme.brand} />
                        <ThemedText type="small" style={{ color: theme.brand }}>Respond</ThemedText>
                      </Pressable>
                    )
                  ) : null}
                  <Pressable accessibilityRole="link"
                    onPress={() => router.push(
                      `/(app)/shop/seller/order-detail?shopId=${shopId}&orderId=${c.sellerOrderId}` as never)}>
                    <ThemedText type="small" style={{ color: theme.brand }}>View order</ThemedText>
                  </Pressable>
                </View>
              );
            })}
            {cursor ? (
              <PrimaryButton label="Load more cases" variant="ghost" loading={loadingMore}
                onPress={() => void load(cursor)} />
            ) : null}
          </KeyboardAwareScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
