/**
 * CommunityAudienceSelector — chooses how content is distributed.
 *
 * Controlled: `value: CommunityTargeting | null`, `onChange(targeting)`.
 * The feature decides which `modes` are supported (only rendered modes can
 * be picked) and can mark individual modes unavailable with a reason —
 * entitlement/upgrade gates stay honest UI, not hidden business logic.
 *
 * Mode semantics follow the platform contracts:
 *   - PRIMARY_COMMUNITY      → the user's current (active) community
 *   - SELECTED_COMMUNITIES   → explicit list via CommunityPickerSheet
 *   - ALL_SAME_ORIGIN        → dynamic match on the author's origin country
 *   - ALL_SAME_CURRENT_COUNTRY → dynamic match on the author's current country
 *
 * The component never submits anything — callers map the model to their
 * feature DTO (see `utils/community-targeting.utils.ts`).
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { useSession } from "@/core/session/session-provider";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type {
  CommunityRef,
  CommunityTargeting,
  CommunityTargetingMode,
  CommunityTargetingModeAvailability,
} from "../types/community-targeting.types";
import {
  DEFAULT_AUDIENCE_COPY,
  communityRefFromView,
  dedupeIds,
} from "../utils/community-targeting.utils";
import { useJoinedCommunities } from "../hooks/use-joined-communities";
import { CommunityAudienceOption } from "./community-audience-option";
import { CommunityPickerSheet } from "./community-picker-sheet";
import { SelectedCommunityChips } from "./selected-community-chips";

const MODE_ICONS: Record<
  CommunityTargetingMode,
  keyof typeof Ionicons.glyphMap
> = {
  PRIMARY_COMMUNITY: "people-outline",
  SELECTED_COMMUNITIES: "checkbox-outline",
  ALL_SAME_ORIGIN: "flag-outline",
  ALL_SAME_CURRENT_COUNTRY: "earth-outline",
};

export interface CommunityAudienceSelectorProps {
  /** Controlled targeting model (null = nothing chosen yet). */
  value: CommunityTargeting | null;
  onChange: (targeting: CommunityTargeting) => void;
  /** Modes the feature supports, in display order. Others are not rendered. */
  modes: readonly CommunityTargetingMode[];
  /** Per-mode availability — disabled options render with `reason`. */
  availability?: Partial<
    Record<CommunityTargetingMode, CommunityTargetingModeAvailability>
  >;
  /** Candidate communities for SELECTED_COMMUNITIES (defaults to the user's
   *  joined communities from the session). */
  communities?: CommunityRef[];
  /** The "originating" community for PRIMARY_COMMUNITY — defaults to the
   *  session's active community. */
  primaryCommunityId?: string;
  /** Client-side cap for SELECTED_COMMUNITIES (backend still enforces). */
  maxSelections?: number;
  /** Copy overrides per mode. */
  labels?: Partial<
    Record<CommunityTargetingMode, { label?: string; description?: string }>
  >;
  /** Title for the communities sheet (SELECTED_COMMUNITIES). */
  pickerTitle?: string;
}

export function CommunityAudienceSelector({
  value,
  onChange,
  modes,
  availability,
  communities,
  primaryCommunityId,
  maxSelections,
  labels,
  pickerTitle = "Select communities",
}: CommunityAudienceSelectorProps) {
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const joined = useJoinedCommunities();
  const [pickerOpen, setPickerOpen] = useState(false);

  const candidates = communities ?? joined.communities;
  const originCountryId = session?.profile?.originCountryId ?? null;
  const currentCountryId = session?.profile?.currentCountryId ?? null;
  const homeCommunityId =
    primaryCommunityId ??
    session?.activeCommunityId ??
    joined.defaultCommunityId;

  // ---- selected refs for SELECTED_COMMUNITIES ---------------------------
  // Names must survive edit-restore: seed from the candidate list, then fetch
  // any unknown id once (e.g. a previously targeted community since left).
  const [extraRefs, setExtraRefs] = useState<ReadonlyMap<string, CommunityRef>>(
    () => new Map(),
  );
  const refById = useMemo(() => {
    const map = new Map<string, CommunityRef>(
      candidates.map((c) => [c.id, c] as const),
    );
    extraRefs.forEach((v, k) => map.set(k, v));
    return map;
  }, [candidates, extraRefs]);

  const selectedIds = useMemo(
    () =>
      value?.mode === "SELECTED_COMMUNITIES"
        ? dedupeIds(value.communityIds)
        : [],
    [value],
  );
  // FlatList row callbacks can be stale — read the latest ids from a ref.
  const idsRef = useRef<string[]>(selectedIds);
  useEffect(() => {
    idsRef.current = selectedIds;
  }, [selectedIds]);

  useEffect(() => {
    if (value?.mode !== "SELECTED_COMMUNITIES") return;
    const missing = value.communityIds.filter((id) => !refById.has(id));
    if (missing.length === 0) return;
    const api = createTaxonomyApi(apiClient);
    let cancelled = false;
    void Promise.all(
      missing.map((id) =>
        api.community(id).then(communityRefFromView).catch(() => null),
      ),
    ).then((resolved) => {
      if (cancelled) return;
      setExtraRefs((prev) => {
        const next = new Map(prev);
        resolved.forEach((r, i) => {
          // Keep a nameable placeholder even when the lookup fails so the
          // chip stays removable instead of rendering a raw UUID.
          next.set(missing[i], r ?? { id: missing[i], name: "Unavailable" });
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [value, refById, apiClient]);

  const selectedRefs = useMemo(
    () =>
      selectedIds.map(
        (id) => refById.get(id) ?? { id, name: "Unavailable" },
      ),
    [selectedIds, refById],
  );

  // ---- option availability + selection ---------------------------------

  const availabilityOf = useCallback(
    (mode: CommunityTargetingMode): CommunityTargetingModeAvailability => {
      const base = availability?.[mode];
      if (base) return base;
      if (mode === "PRIMARY_COMMUNITY" && !homeCommunityId) {
        return { enabled: false, reason: "No active community set." };
      }
      if (mode === "ALL_SAME_ORIGIN" && !originCountryId) {
        return {
          enabled: false,
          reason: "Set your origin country in your profile first.",
        };
      }
      if (mode === "ALL_SAME_CURRENT_COUNTRY" && !currentCountryId) {
        return {
          enabled: false,
          reason: "Set your current country in your profile first.",
        };
      }
      return { enabled: true };
    },
    [availability, homeCommunityId, originCountryId, currentCountryId],
  );

  const select = useCallback(
    (mode: CommunityTargetingMode) => {
      if (!availabilityOf(mode).enabled) return;
      switch (mode) {
        case "PRIMARY_COMMUNITY":
          if (homeCommunityId) {
            onChange({ mode, communityId: homeCommunityId });
          }
          return;
        case "SELECTED_COMMUNITIES":
          onChange({ mode, communityIds: selectedIds });
          // Picking the explicit mode opens the sheet — the chips/button stay
          // available for follow-up edits after it closes.
          setPickerOpen(true);
          return;
        case "ALL_SAME_ORIGIN":
          if (originCountryId) onChange({ mode, originCountryId });
          return;
        case "ALL_SAME_CURRENT_COUNTRY":
          if (currentCountryId) {
            onChange({ mode, destinationCountryId: currentCountryId });
          }
          return;
      }
    },
    [
      availabilityOf,
      homeCommunityId,
      selectedIds,
      originCountryId,
      currentCountryId,
      onChange,
    ],
  );

  const toggleCommunity = useCallback(
    (community: CommunityRef) => {
      const current = idsRef.current;
      const next = current.includes(community.id)
        ? current.filter((id) => id !== community.id)
        : [...current, community.id];
      setExtraRefs((prev) =>
        prev.has(community.id) ? prev : new Map(prev).set(community.id, community),
      );
      onChange({ mode: "SELECTED_COMMUNITIES", communityIds: next });
    },
    [onChange],
  );

  // Reach hint for dynamic modes — how many joined communities actually match.
  const reachHint = useMemo(() => {
    if (value?.mode === "ALL_SAME_ORIGIN" && originCountryId) {
      const n = candidates.filter(
        (c) => c.originCountryId === originCountryId,
      ).length;
      return n > 0
        ? `${n} of your joined ${n === 1 ? "community matches" : "communities match"} your origin.`
        : "None of your joined communities match your origin yet.";
    }
    if (value?.mode === "ALL_SAME_CURRENT_COUNTRY" && currentCountryId) {
      const n = candidates.filter(
        (c) => c.destinationCountryId === currentCountryId,
      ).length;
      return n > 0
        ? `${n} of your joined ${n === 1 ? "community matches" : "communities match"} your current country.`
        : "None of your joined communities match your current country yet.";
    }
    return null;
  }, [value, candidates, originCountryId, currentCountryId]);

  return (
    <View style={styles.wrap}>
      {modes.map((mode) => {
        const copy = {
          label: labels?.[mode]?.label ?? DEFAULT_AUDIENCE_COPY[mode].label,
          description:
            labels?.[mode]?.description ??
            DEFAULT_AUDIENCE_COPY[mode].description,
        };
        const modeAvailability = availabilityOf(mode);
        const selected = value?.mode === mode;
        return (
          <View key={mode} style={styles.optionBlock}>
            <CommunityAudienceOption
              icon={MODE_ICONS[mode]}
              label={copy.label}
              description={copy.description}
              selected={selected}
              onPress={() => select(mode)}
              disabled={!modeAvailability.enabled}
              disabledReason={modeAvailability.reason}
            />
            {mode === "SELECTED_COMMUNITIES" && selected ? (
              <View style={styles.selectedBlock}>
                {selectedRefs.length > 0 ? (
                  <SelectedCommunityChips
                    communities={selectedRefs}
                    onRemove={toggleCommunity}
                  />
                ) : null}
                <Pressable
                  onPress={() => setPickerOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Choose communities"
                  style={({ pressed }) => [
                    styles.chooseBtn,
                    {
                      borderColor: theme.primary,
                      backgroundColor: theme.primarySurface,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={16}
                    color={theme.primary}
                  />
                  <ThemedText
                    style={[styles.chooseText, { color: theme.primary }]}
                  >
                    {selectedIds.length > 0
                      ? `Edit communities (${selectedIds.length})`
                      : "Choose communities"}
                  </ThemedText>
                </Pressable>
              </View>
            ) : null}
          </View>
        );
      })}

      {reachHint ? (
        <ThemedText style={styles.hint} themeColor="textSecondary">
          {reachHint}
        </ThemedText>
      ) : null}

      <CommunityPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={pickerTitle}
        mode="multiple"
        items={candidates}
        loading={communities == null && joined.loading}
        selected={selectedRefs}
        onToggle={toggleCommunity}
        onConfirm={() => setPickerOpen(false)}
        maxSelections={maxSelections}
        emptyText="You haven't joined any communities yet."
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  optionBlock: { gap: Spacing.two },
  selectedBlock: {
    gap: Spacing.two,
    paddingLeft: Spacing.one,
    paddingBottom: Spacing.one,
  },
  chooseBtn: {
    alignSelf: "flex-start",
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
  },
  chooseText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  pressed: { opacity: 0.72 },
  hint: { fontSize: 12, lineHeight: 16, paddingTop: 2 },
});
