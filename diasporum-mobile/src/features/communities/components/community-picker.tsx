/**
 * CommunityPicker — reusable community-selection field.
 *
 * Renders a form-style trigger row that opens `CommunityPickerSheet`. Two
 * candidate sources:
 *   - "joined" (default): the user's ACTIVE memberships from the session —
 *     the only communities they may publish to (the backend enforces this).
 *   - "catalogue": the full taxonomy catalogue — debounced remote search +
 *     paged load-more via `useCommunitySearch` (discovery/admin targeting).
 *
 * Controlled in both modes:
 *   mode="single"   → value: CommunityRef | null, onChange(ref | null)
 *   mode="multiple" → value: CommunityRef[],    onChange(refs)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type {
  CommunityPickerSource,
  CommunityRef,
} from "../types/community-targeting.types";
import { useJoinedCommunities } from "../hooks/use-joined-communities";
import { useCommunitySearch } from "../hooks/use-community-search";
import { CommunityPickerSheet } from "./community-picker-sheet";
import { SelectedCommunityChips } from "./selected-community-chips";

interface CommunityPickerBaseProps {
  /** Field label above the trigger row. */
  label?: string;
  placeholder?: string;
  /** Sheet title (defaults to "Select community"/"Select communities"). */
  title?: string;
  disabled?: boolean;
  source?: CommunityPickerSource;
  /** Catalogue-only filters (origin country, page size, active flag). */
  catalogueParams?: {
    originCountryId?: string;
    active?: boolean;
    pageSize?: number;
  };
  /** Ids to hide from the candidate list (e.g. an already-fixed origin). */
  excludeIds?: string[];
  hint?: string;
  error?: string;
  required?: boolean;
  emptyText?: string;
  searchPlaceholder?: string;
  /** Show removable chips under the trigger (multiple mode, default true). */
  showChips?: boolean;
}

export type CommunityPickerProps = CommunityPickerBaseProps &
  (
    | {
        mode: "single";
        value: CommunityRef | null;
        onChange: (community: CommunityRef | null) => void;
        maxSelections?: never;
      }
    | {
        mode: "multiple";
        value: CommunityRef[];
        onChange: (communities: CommunityRef[]) => void;
        maxSelections?: number;
      }
  );

export function CommunityPicker(props: CommunityPickerProps) {
  const {
    label,
    placeholder = "Choose a community",
    title,
    disabled = false,
    source = "joined",
    catalogueParams,
    excludeIds,
    hint,
    error,
    required = false,
    emptyText,
    searchPlaceholder,
    showChips = true,
  } = props;
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [remoteQuery, setRemoteQuery] = useState("");
  /** Latest selection — VirtualizedList caches row callbacks, so `toggle`
   *  must never read `props.value` from a stale closure. */
  const selectedRef = useRef<CommunityRef[]>([]);

  // ---- candidate list -------------------------------------------------
  const joined = useJoinedCommunities();
  const search = useCommunitySearch(remoteQuery, {
    enabled: source === "catalogue" && open,
    originCountryId: catalogueParams?.originCountryId,
    active: catalogueParams?.active ?? true,
    pageSize: catalogueParams?.pageSize,
  });

  const excluded = useMemo(
    () => new Set(excludeIds ?? []),
    [excludeIds],
  );
  const items = useMemo(() => {
    const base = source === "catalogue" ? search.items : joined.communities;
    if (excluded.size === 0) return base;
    return base.filter((c) => !excluded.has(c.id));
  }, [source, search.items, joined.communities, excluded]);

  const loading =
    source === "catalogue" ? search.loading : joined.loading;
  const listError = source === "catalogue" ? search.error : null;

  // ---- selection -------------------------------------------------------
  const selected = useMemo<CommunityRef[]>(
    () =>
      props.mode === "single"
        ? props.value
          ? [props.value]
          : []
        : props.value,
    [props.mode, props.value],
  );
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const close = useCallback(() => {
    setOpen(false);
    setRemoteQuery("");
  }, []);

  const toggle = useCallback(
    (community: CommunityRef) => {
      if (props.mode === "single") {
        props.onChange(community);
        close();
        return;
      }
      const current = selectedRef.current;
      if (current.some((c) => c.id === community.id)) {
        props.onChange(current.filter((c) => c.id !== community.id));
      } else {
        if (
          props.maxSelections != null &&
          current.length >= props.maxSelections
        ) {
          return;
        }
        props.onChange([...current, community]);
      }
    },
    [props, close],
  );

  const clear = useCallback(() => {
    if (props.mode === "multiple") props.onChange([]);
  }, [props]);

  const triggerText =
    props.mode === "single"
      ? (props.value?.name ?? placeholder)
      : selected.length > 0
        ? selected.map((c) => c.name).join(", ")
        : placeholder;
  const hasValue = selected.length > 0;
  const sheetTitle =
    title ?? (props.mode === "single" ? "Select community" : "Select communities");

  return (
    <View style={styles.field}>
      {label ? (
        <ThemedText style={styles.label}>
          {label}
          {required ? (
            <ThemedText style={[styles.label, { color: theme.error }]}>
              {" "}
              *
            </ThemedText>
          ) : null}
        </ThemedText>
      ) : null}

      <Pressable
        onPress={() => {
          if (!disabled) setOpen(true);
        }}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={
          hasValue ? `${label ?? "Community"}: ${triggerText}` : (label ?? placeholder)
        }
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.trigger,
          {
            borderColor: error ? theme.error : theme.border,
            backgroundColor: theme.backgroundElement,
          },
          pressed && !disabled && styles.pressed,
          disabled && styles.disabled,
        ]}
      >
        <View
          style={[
            styles.triggerIcon,
            { backgroundColor: theme.primarySurface },
          ]}
        >
          <Ionicons
            name="people-outline"
            size={16}
            color={theme.primary}
          />
        </View>
        <ThemedText
          style={[
            styles.triggerText,
            !hasValue && { color: theme.textSecondary },
          ]}
          numberOfLines={1}
        >
          {triggerText}
        </ThemedText>
        <Ionicons
          name="chevron-down"
          size={16}
          color={theme.textSecondary}
        />
      </Pressable>

      {error ? (
        <ThemedText
          style={[styles.hint, { color: theme.error }]}
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : hint ? (
        <ThemedText themeColor="textSecondary" style={styles.hint}>
          {hint}
        </ThemedText>
      ) : null}

      {props.mode === "multiple" && showChips ? (
        <SelectedCommunityChips
          communities={props.value}
          onRemove={(c) =>
            props.onChange(
              props.value.filter((v) => v.id !== c.id),
            )
          }
        />
      ) : null}

      <CommunityPickerSheet
        visible={open}
        onClose={close}
        title={sheetTitle}
        mode={props.mode}
        items={items}
        loading={loading}
        loadingMore={search.loadingMore}
        hasMore={source === "catalogue" ? search.hasMore : false}
        onEndReached={source === "catalogue" ? search.loadMore : undefined}
        error={listError}
        onRetry={search.retry}
        selected={selected}
        onToggle={toggle}
        onConfirm={close}
        onClear={props.mode === "multiple" ? clear : undefined}
        maxSelections={
          props.mode === "multiple" ? props.maxSelections : undefined
        }
        emptyText={
          emptyText ??
          (source === "joined"
            ? "You haven't joined any communities yet."
            : "No communities found.")
        }
        searchPlaceholder={searchPlaceholder}
        onSearchChange={
          source === "catalogue" ? setRemoteQuery : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.two },
  label: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 17 },
  trigger: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three - 4,
  },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.5 },
  triggerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  triggerText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },
});
