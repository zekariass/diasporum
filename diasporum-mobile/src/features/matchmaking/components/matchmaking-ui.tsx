import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { blackAlpha, StaticColors, type ThemeTokens } from '@/constants/theme';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { NavBackCluster } from "@/core/navigation/nav-drawer-button";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { PrimaryButton } from "@/shared/components/primary-button";
import { FormInput } from "@/shared/components/form-input";
import { KeyboardAvoiding } from "@/shared/components/keyboard-aware-scroll-view";
import {
  needsOptionSheet,
  OptionSheet,
} from "@/shared/components/option-sheet";
import { matchmakingError } from "../services/matchmaking-errors";
import { useTheme } from "@/hooks/use-theme";
import { useSession } from "@/core/session/session-provider";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { useMatchmakingRealtime } from "../hooks/use-matchmaking-realtime";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import type { Choice } from "../types/matchmaking-options";
import type { ReferenceOption } from "../types/matchmaking-types";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { SheetModal } from "@/shared/components/sheet-modal";

export function ScreenHeader({
  title,
  subtitle,
  back = true,
  navMenu = false,
  action,
}: {
  title: string;
  subtitle?: string;
  back?: boolean;
  /** Feature root (Dating entry states): global-nav hamburger instead of back. */
  navMenu?: boolean;
  action?: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      {navMenu ? <NavBackCluster /> : back ? (
        <Pressable
          onPress={safeBackOrHome}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={25} color={theme.text} />
        </Pressable>
      ) : null}
      <View style={styles.headerCopy}>
        <ThemedText type="title" style={styles.headerTitle}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function Section({
  title,
  hint,
  children,
  compact = false,
  framed = false,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  compact?: boolean;
  framed?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View
      style={[
        styles.section,
        framed && {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
        },
        framed && styles.sectionFramed,
      ]}
    >
      <ThemedText type="subtitle" style={compact && styles.sectionTitleCompact}>
        {title}
      </ThemedText>
      {hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
      {children}
    </View>
  );
}

/** Horizontally scrollable icon+label pill tabs — never compress, they scroll. */
export function PillTabBar({
  tabs,
  active,
  onChange,
  variant = "pills",
}: {
  tabs: {
    key: string;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
  }[];
  active: string;
  onChange: (key: string) => void;
  variant?: "pills" | "stacked";
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const layouts = useRef(new Map<string, { x: number; width: number }>());
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabBar}
      contentContainerStyle={styles.tabBarContent}
    >
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.label} tab`}
            onLayout={(event) =>
              layouts.current.set(tab.key, {
                x: event.nativeEvent.layout.x,
                width: event.nativeEvent.layout.width,
              })
            }
            onPress={() => {
              onChange(tab.key);
              const layout = layouts.current.get(tab.key);
              if (layout) {
                scrollRef.current?.scrollTo({
                  x: Math.max(0, layout.x - Spacing.four),
                  animated: true,
                });
              }
            }}
            style={[
              variant === "stacked" ? styles.tabStack : styles.tabPill,
              variant === "pills" && {
                backgroundColor: selected
                  ? theme.brandSubtle
                  : theme.backgroundElement,
                borderColor: selected ? theme.brand : theme.border,
              },
              variant === "stacked" && {
                borderBottomColor: selected ? theme.brand : "transparent",
              },
            ]}
          >
            <Ionicons
              name={tab.icon}
              size={variant === "stacked" ? 20 : 15}
              color={selected ? theme.brand : theme.textSecondary}
            />
            <ThemedText
              style={{
                color: selected ? theme.brand : theme.textSecondary,
                fontWeight: selected ? "800" : "600",
                fontSize: variant === "stacked" ? 12 : 13,
              }}
            >
              {tab.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Card list of icon-chip → label → value rows with hairline dividers. */
export function ListCard({
  items,
}: {
  items: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    value: string;
  }[];
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  if (!items.length) return null;
  return (
    <View
      style={[
        styles.listCard,
        { borderColor: theme.border, backgroundColor: theme.backgroundElement },
      ]}
    >
      {items.map((item, index) => (
        <View
          key={`${item.label}-${index}`}
          style={[
            styles.listRow,
            index > 0 && {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.border,
            },
          ]}
        >
          <View
            style={[styles.listIcon, { backgroundColor: theme.brandSubtle }]}
          >
            <Ionicons name={item.icon} size={17} color={theme.brand} />
          </View>
          <View style={styles.listCopy}>
            <ThemedText
              type="small"
              themeColor="textSecondary"
              style={styles.listLabel}
            >
              {item.label}
            </ThemedText>
            <ThemedText style={styles.listValue}>{item.value}</ThemedText>
          </View>
        </View>
      ))}
    </View>
  );
}

export function ChoiceChips({
  label,
  choices,
  value,
  onChange,
  multi = false,
  required = false,
}: {
  label: string;
  choices: (Choice | ReferenceOption)[];
  value: string | null | string[];
  onChange: (value: string | null | string[]) => void;
  multi?: boolean;
  required?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const [sheetOpen, setSheetOpen] = useState(false);
  const normalized = choices.map((choice) => ({
    id: "value" in choice ? choice.value : choice.id,
    label: choice.label,
  }));
  if (needsOptionSheet(normalized.length)) {
    const selectedOptions = normalized.filter((option) =>
      selected.includes(option.id),
    );
    return (
      <View style={styles.field} accessibilityLabel={label}>
        <ThemedText style={styles.label}>
          {label}
          {required ? " *" : ""}
        </ThemedText>
        <Pressable
          onPress={() => setSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={
            selectedOptions.length
              ? `${label}: ${selectedOptions.length} selected`
              : `${label}: choose`
          }
          style={[
            styles.select,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.border,
            },
          ]}
        >
          <ThemedText
            numberOfLines={1}
            style={[
              styles.selectText,
              !selectedOptions.length && { color: theme.textSecondary },
            ]}
          >
            {selectedOptions.length
              ? selectedOptions.map((option) => option.label).join(", ")
              : "Select"}
          </ThemedText>
          <Ionicons
            name="chevron-down"
            size={15}
            color={theme.textSecondary}
          />
        </Pressable>
        {multi ? (
          <OptionSheet
            visible={sheetOpen}
            title={label}
            options={normalized}
            multi
            values={selected}
            onChange={onChange}
            onClose={() => setSheetOpen(false)}
          />
        ) : (
          <OptionSheet
            visible={sheetOpen}
            title={label}
            options={normalized}
            value={typeof value === "string" ? value : null}
            onSelect={onChange}
            clearLabel={required ? undefined : "Not specified"}
            onClose={() => setSheetOpen(false)}
          />
        )}
      </View>
    );
  }
  const choose = (next: string) => {
    if (multi) {
      onChange(
        selected.includes(next)
          ? selected.filter((item) => item !== next)
          : [...selected, next],
      );
    } else {
      onChange(selected.includes(next) && !required ? null : next);
    }
  };
  return (
    <View style={styles.field} accessibilityLabel={label}>
      <ThemedText style={styles.label}>
        {label}
        {required ? " *" : ""}
      </ThemedText>
      <View style={styles.chips}>
        {choices.map((choice) => {
          const choiceValue = "value" in choice ? choice.value : choice.id;
          const active = selected.includes(choiceValue);
          return (
            <Pressable
              key={choiceValue}
              onPress={() => choose(choiceValue)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label}: ${choice.label}`}
              style={[
                styles.chip,
                {
                  backgroundColor: active
                    ? theme.brand
                    : theme.backgroundElement,
                  borderColor: active ? theme.brand : theme.border,
                },
              ]}
            >
              <ThemedText
                style={[styles.chipText, active && styles.selectedChipText]}
              >
                {choice.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Dropdown select for long option lists (e.g. ~195 countries). Renders a
 * field that opens a modal list — optionally searchable — instead of a
 * wall of chips. Optional fields get a "Not specified" row to clear.
 */
export function SelectField({
  label,
  options,
  value,
  onChange,
  required = false,
  searchable = false,
}: {
  label: string;
  options: (Choice | ReferenceOption)[];
  value: string | null;
  onChange: (value: string | null) => void;
  required?: boolean;
  searchable?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const normalized = options.map((option) => ({
    id: "value" in option ? option.value : option.id,
    label: option.label,
  }));
  const selected = normalized.find((option) => option.id === value);
  const trimmed = query.trim().toLowerCase();
  const filtered = trimmed
    ? normalized.filter((option) =>
        option.label.toLowerCase().includes(trimmed),
      )
    : normalized;

  const choose = (id: string | null) => {
    setOpen(false);
    setQuery("");
    onChange(id);
  };

  return (
    <View style={styles.field} accessibilityLabel={label}>
      <ThemedText style={styles.label}>
        {label}
        {required ? " *" : ""}
      </ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={
          selected ? `${label}: ${selected.label}` : `${label}: choose`
        }
        style={[
          styles.select,
          {
            backgroundColor: theme.backgroundElement,
            borderColor: theme.border,
          },
        ]}
      >
        <ThemedText
          numberOfLines={1}
          style={[
            styles.selectText,
            !selected && { color: theme.textSecondary },
          ]}
        >
          {selected?.label ?? "Select"}
        </ThemedText>
        <Ionicons name="chevron-down" size={15} color={theme.textSecondary} />
      </Pressable>
      <SheetModal
        transparent
        visible={open}
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <KeyboardAvoiding style={styles.modalRoot}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
            {/* Inner pressable swallows taps so the card itself doesn't dismiss. */}
            <Pressable
              onPress={() => {}}
              style={[
                styles.selectCard,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                },
              ]}
            >
              {searchable ? (
                <View
                  style={[
                    styles.searchBox,
                    {
                      borderColor: theme.border,
                      backgroundColor: theme.background,
                    },
                  ]}
                >
                  <Ionicons
                    name="search"
                    size={15}
                    color={theme.textSecondary}
                  />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search"
                    placeholderTextColor={theme.textSecondary}
                    autoFocus
                    accessibilityLabel={`Search ${label}`}
                    style={[styles.searchInput, { color: theme.text }]}
                  />
                </View>
              ) : null}
              <FlatList
                data={filtered}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={20}
                ListHeaderComponent={
                  required ? undefined : (
                    <Pressable
                      onPress={() => choose(null)}
                      accessibilityRole="button"
                      accessibilityLabel={`${label}: none`}
                      style={styles.option}
                    >
                      <ThemedText type="small" themeColor="textSecondary">
                        Not specified
                      </ThemedText>
                    </Pressable>
                  )
                }
                ListEmptyComponent={
                  <ThemedText
                    type="small"
                    themeColor="textSecondary"
                    style={styles.option}
                  >
                    No matches
                  </ThemedText>
                }
                renderItem={({ item }) => {
                  const active = item.id === value;
                  return (
                    <Pressable
                      onPress={() => choose(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`${label}: ${item.label}`}
                      style={[
                        styles.option,
                        active && { backgroundColor: theme.brandSubtle },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.optionText,
                          active && { color: theme.brand },
                        ]}
                      >
                        {item.label}
                      </ThemedText>
                    </Pressable>
                  );
                }}
              />
            </Pressable>
          </Pressable>
        </KeyboardAvoiding>
      </SheetModal>
    </View>
  );
}

export const REPORT_REASONS = [
  "SPAM",
  "SCAM",
  "HARASSMENT",
  "HATE",
  "SEXUAL_MISCONDUCT",
  "IMPERSONATION",
  "PRIVACY",
  "OTHER",
].map((value) => {
  const words = value.replaceAll("_", " ").toLowerCase();
  return { value, label: words.charAt(0).toUpperCase() + words.slice(1) };
});

export function SafetyActions({
  onReport,
  onBlock,
  blocked = false,
  disabled = false,
}: {
  onReport: (reason: string, details: string) => Promise<unknown>;
  onBlock: () => Promise<unknown>;
  blocked?: boolean;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<"report" | "block" | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (busy.current || !mode || (mode === "report" && !reason)) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      if (mode === "report") await onReport(reason!, details);
      else await onBlock();
      setFeedback(
        mode === "report"
          ? "Report sent. Your identity is kept private."
          : "Member blocked. You can still report them here.",
      );
      setMode(null);
    } catch (failure) {
      setError(
        matchmakingError(
          failure,
          "This safety action could not be completed. Please retry.",
        ),
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <Section
      title="Your safety matters"
      hint="Reporting is private. You never need to unblock someone to report them."
    >
      {mode === "report" ? (
        <>
          <SelectField
            label="Report reason"
            required
            options={REPORT_REASONS}
            value={reason}
            onChange={setReason}
          />
          <FormInput
            label="What happened? (optional)"
            value={details}
            onChangeText={setDetails}
            multiline
            maxLength={4000}
          />
        </>
      ) : null}
      {mode === "block" ? (
        <ThemedText>
          Block this member? This closes your match and chat and prevents
          further contact. Unblocking will not restore the match.
        </ThemedText>
      ) : null}
      {mode ? (
        <>
          <PrimaryButton
            label={mode === "report" ? "Send report" : "Confirm block"}
            variant={mode === "block" ? "danger" : "primary"}
            disabled={disabled || (mode === "report" && !reason)}
            loading={pending}
            onPress={() => void submit()}
          />
          <PrimaryButton
            label="Cancel"
            variant="ghost"
            disabled={pending}
            onPress={() => setMode(null)}
          />
        </>
      ) : (
        <>
          <PrimaryButton
            label="Report member"
            variant="ghost"
            disabled={disabled}
            onPress={() => {
              setMode("report");
              setFeedback(null);
            }}
          />
          {!blocked ? (
            <PrimaryButton
              label="Block member"
              variant="danger"
              disabled={disabled}
              onPress={() => {
                setMode("block");
                setFeedback(null);
              }}
            />
          ) : null}
        </>
      )}
      {feedback ? (
        <ThemedText accessibilityRole="alert">{feedback}</ThemedText>
      ) : null}
      {error ? (
        <ThemedText themeColor="error" accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </Section>
  );
}

/**
 * Bottom-sheet chrome around SafetyActions — backdrop, handle, header, and a
 * scrollable body. Shared by the candidate profile and the swipe deck card.
 */
export function SafetySheet({
  visible,
  onClose,
  blocked = false,
  disabled = false,
  onReport,
  onBlock,
}: {
  visible: boolean;
  onClose: () => void;
  blocked?: boolean;
  disabled?: boolean;
  onReport: (reason: string, details: string) => Promise<unknown>;
  onBlock: () => Promise<unknown>;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <SheetModal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoiding style={styles.sheetRoot}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close safety options"
        />
        <SafeAreaView
          edges={["bottom"]}
          style={[styles.safetySheet, { backgroundColor: theme.background }]}
        >
          <View
            style={[styles.sheetHandle, { backgroundColor: theme.border }]}
          />
          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeaderCopy}>
              <ThemedText type="subtitle">Safety & privacy</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Your identity stays private when you report
              </ThemedText>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={[
                styles.sheetClose,
                { backgroundColor: theme.backgroundElement },
              ]}
            >
              <Ionicons name="close" size={21} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <SafetyActions
              blocked={blocked}
              disabled={disabled}
              onReport={onReport}
              onBlock={onBlock}
            />
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoiding>
    </SheetModal>
  );
}

export function ToggleRow({
  label,
  hint,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleCopy}>
        <ThemedText style={styles.toggleLabel}>{label}</ThemedText>
        {hint ? (
          <ThemedText type="small" themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: theme.border, true: theme.brand }}
        thumbColor={theme.staticWhite}
        accessibilityLabel={label}
      />
    </View>
  );
}

export type DatingSection =
  | "home"
  | "matches"
  | "messages"
  | "likes"
  | "profile";

/** Overlapping hearts — the matches glyph. */
export function MatchesGlyph({
  active,
  activeColor,
  inactiveColor,
  inactiveFill,
}: {
  active: boolean;
  activeColor: string;
  inactiveColor: string;
  inactiveFill: string;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={styles.matchesGlyph}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Ionicons
        name={active ? "heart" : "heart-outline"}
        size={19}
        color={active ? activeColor : inactiveColor}
        style={styles.matchesHeartBack}
      />
      <Ionicons
        name="heart"
        size={19}
        color={active ? activeColor : inactiveFill}
        style={styles.matchesHeartFront}
      />
    </View>
  );
}

/**
 * Live badge counts for the dating section tabs — matches and received likes use the
 * first-page totals, unread conversations use the messaging unread endpoint.
 * Realtime match events refresh all three so the counts stay current.
 */
function useDatingBadgeCounts() {
  const api = useMatchmakingApi();
  const { apiClient } = useSession();
  const messaging = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const [counts, setCounts] = useState({ matches: 0, likes: 0, unread: 0 });
  const refresh = useCallback(() => {
    void Promise.allSettled([
      api.matches(),
      api.receivedLikes(),
      messaging.unreadCount({ mailbox: ["DATING"] }),
    ]).then(([matches, likes, unread]) =>
      setCounts({
        matches:
          matches.status === "fulfilled" ? matches.value.items.length : 0,
        likes: likes.status === "fulfilled" ? likes.value.items.length : 0,
        unread: unread.status === "fulfilled" ? (unread.value.total ?? 0) : 0,
      }),
    );
  }, [api, messaging]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useMatchmakingRealtime(refresh);
  return counts;
}

/**
 * Dating sections — Discover · Matches · Messages · Likes · Profile — as a
 * rounded segmented track under the screen header, with match / unread /
 * like counts ("Likes · 4"). The track scrolls sideways when the labels do
 * not fit. The app tab bar stays at the bottom (rendered by each dating
 * screen), so Dating never swaps in a bottom bar of its own.
 */
export function DatingSectionTabs({
  active = "home",
  onHome,
  onLikes,
}: {
  active?: DatingSection;
  onHome?: () => void;
  onLikes?: () => void;
}) {
  const counts = useDatingBadgeCounts();
  const theme = useTheme();

  const items: {
    key: DatingSection;
    label: string;
    badge?: number;
    onPress: () => void;
  }[] = [
    {
      key: "home",
      label: "Discover",
      onPress: onHome ?? (() => router.replace("/(app)/matchmaking" as never)),
    },
    {
      key: "likes",
      label: "Likes",
      badge: counts.likes,
      onPress:
        onLikes ??
        (() => router.replace("/(app)/matchmaking?tab=received" as never)),
    },
    {
      key: "matches",
      label: "Matches",
      badge: counts.matches,
      onPress: () => router.replace("/(app)/matchmaking/matches" as never),
    },
    {
      key: "messages",
      label: "Messages",
      badge: counts.unread,
      onPress: () => router.replace("/(app)/matchmaking/messages" as never),
    },
    {
      key: "profile",
      label: "Profile",
      onPress: () => router.replace("/(app)/matchmaking/profile" as never),
    },
  ];

  return (
    <View style={datingTabStyles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[datingTabStyles.track, { backgroundColor: theme.selected }]}
        contentContainerStyle={datingTabStyles.trackContent}
        accessibilityRole="tablist"
        accessibilityLabel="Dating navigation"
      >
        {items.map((item) => {
          const badge = item.badge ?? 0;
          const selected = active === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => {
                if (selected) return;
                haptic.selection();
                item.onPress();
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`Dating ${item.label.toLowerCase()}`}
              accessibilityValue={badge > 0 ? { text: `${badge} new` } : undefined}
              style={({ pressed }) => [
                datingTabStyles.segment,
                selected && [
                  { backgroundColor: theme.surfaceRaised },
                  Elevation[1],
                ],
                pressed && !selected && { opacity: 0.7 },
              ]}
            >
              <ThemedText
                style={TextStyles.labelSmall}
                themeColor={selected ? "textPrimary" : "textSecondary"}
                numberOfLines={1}
              >
                {badge > 0 ? `${item.label} · ${badge}` : item.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const datingTabStyles = StyleSheet.create({
  wrap: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  track: { flexGrow: 0, borderRadius: BorderRadius.full },
  trackContent: { flexGrow: 1, padding: 4, gap: 2 },
  segment: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
  },
});

export function EmptyState({
  title,
  body,
  icon = "heart-outline",
  action,
}: {
  title: string;
  body: string;
  icon?: keyof typeof Ionicons.glyphMap;
  action?: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <View
        style={[styles.emptyIcon, { backgroundColor: theme.brandSubtle }]}
      >
        <Ionicons name={icon} size={30} color={theme.brand} />
      </View>
      <ThemedText type="subtitle" style={styles.centerText}>
        {title}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.centerText}>
        {body}
      </ThemedText>
      {action}
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  header: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  back: { padding: Spacing.one },
  headerCopy: { flex: 1 },
  headerTitle: { fontSize: 25, lineHeight: 31 },
  section: { gap: Spacing.three },
  sectionFramed: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.xl,
    padding: Spacing.four,
  },
  sectionTitleCompact: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  field: { gap: Spacing.two },
  label: { fontSize: 14, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: 9,
  },
  chipText: { fontSize: 13, lineHeight: 17 },
  select: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  selectText: { fontSize: 15, flexShrink: 1 },
  modalRoot: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: blackAlpha(0.45),
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
  },
  selectCard: {
    alignSelf: "stretch",
    maxWidth: 360,
    maxHeight: 400,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    margin: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    minHeight: 42,
  },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: Spacing.two },
  option: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  optionText: { fontSize: 15 },
  selectedChipText: { color: StaticColors.white, fontWeight: "700" },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  toggleCopy: { flex: 1, gap: 3 },
  toggleLabel: { fontSize: 15, fontWeight: "600" },
  matchesGlyph: { width: 34, height: 26 },
  matchesHeartBack: { position: "absolute", left: 0, top: 3, opacity: 0.55 },
  matchesHeartFront: { position: "absolute", right: 0, top: 4 },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  modalBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: blackAlpha(0.55),
  },
  safetySheet: {
    maxHeight: "88%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: 10,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
  },
  sheetHeaderCopy: { flex: 1, gap: 3 },
  sheetClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetContent: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
  },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.five,
    gap: Spacing.three,
    flexGrow: 1,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  centerText: { textAlign: "center" },
  tabBar: { flexGrow: 0 },
  tabBarContent: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  tabPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 90,
    flexShrink: 0,
    justifyContent: "center",
  },
  tabStack: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minWidth: 82,
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
    borderBottomWidth: 2,
    flexShrink: 0,
  },
  listCard: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  listIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  listCopy: { flex: 1, gap: 2 },
  listLabel: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    fontWeight: "600",
  },
  listValue: { fontSize: 15, fontWeight: "700" },
});
