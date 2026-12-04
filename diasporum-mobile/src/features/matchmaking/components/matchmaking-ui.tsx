import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccentColors, whiteAlpha, blackAlpha, StaticColors, type ThemeTokens } from '@/constants/theme';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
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
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useSession } from "@/core/session/session-provider";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { useMatchmakingRealtime } from "../hooks/use-matchmaking-realtime";
import {
  discoveryModeSnapshot,
  loadDiscoveryMode,
} from "../utils/discovery-mode";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { Choice } from "../types/matchmaking-options";
import type { ReferenceOption } from "../types/matchmaking-types";
import { useThemedStyles } from '@/hooks/use-themed-styles';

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
                  ? theme.primarySurface
                  : theme.backgroundElement,
                borderColor: selected ? theme.primary : theme.border,
              },
              variant === "stacked" && {
                borderBottomColor: selected ? theme.primary : "transparent",
              },
            ]}
          >
            <Ionicons
              name={tab.icon}
              size={variant === "stacked" ? 20 : 15}
              color={selected ? theme.primary : theme.textSecondary}
            />
            <ThemedText
              style={{
                color: selected ? theme.primary : theme.textSecondary,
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
            style={[styles.listIcon, { backgroundColor: theme.primarySurface }]}
          >
            <Ionicons name={item.icon} size={17} color={theme.primary} />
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
                    ? theme.primary
                    : theme.backgroundElement,
                  borderColor: active ? theme.primary : theme.border,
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
      <Modal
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
                        active && { backgroundColor: theme.primarySurface },
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.optionText,
                          active && { color: theme.primary },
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
      </Modal>
    </View>
  );
}

const REPORT_REASONS = [
  "SPAM",
  "SCAM",
  "HARASSMENT",
  "HATE",
  "SEXUAL_MISCONDUCT",
  "IMPERSONATION",
  "PRIVACY",
  "OTHER",
].map((value) => ({ value, label: value.replaceAll("_", " ").toLowerCase() }));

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
    <Modal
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
    </Modal>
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
        trackColor={{ false: theme.border, true: theme.primary }}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function ProfilePhoto({
  uri,
  name,
  size = 88,
}: {
  uri: string | null;
  name: string;
  size?: number;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={style}
        contentFit="cover"
        accessibilityLabel={`${name} profile photo`}
        transition={150}
      />
    );
  }
  return (
    <View
      style={[
        style,
        styles.photoPlaceholder,
        { backgroundColor: theme.primarySurface },
      ]}
      accessibilityLabel={`${name} photo hidden`}
    >
      <Ionicons name="person" size={size * 0.45} color={theme.primary} />
    </View>
  );
}

export type DiscoveryMode = "swipe" | "browse";

export type DatingSection =
  | "home"
  | "matches"
  | "messages"
  | "likes"
  | "profile";

/** Two stacked cards — the swipe-deck glyph. */
export function SwipeGlyph({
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
  const stroke = active ? activeColor : inactiveColor;
  return (
    <View
      style={styles.swipeGlyph}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <View
        style={[
          styles.glyphCard,
          styles.swipeCardBack,
          { borderColor: stroke },
        ]}
      />
      <View
        style={[
          styles.glyphCard,
          styles.swipeCardFront,
          {
            borderColor: stroke,
            backgroundColor: active ? activeColor : inactiveFill,
          },
        ]}
      />
    </View>
  );
}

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

/** Purple count pill pinned to a tab icon; hidden at 0, capped at 99+. */
function CountBadge({ count }: { count: number }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.countBadge, { backgroundColor: theme.primary }]}>
      <ThemedText style={styles.badgeText}>
        {count > 99 ? "99+" : count}
      </ThemedText>
    </View>
  );
}

/** Red unread pill pinned to the raised center button. */
function UnreadBadge({ count }: { count: number }) {
  const styles = useThemedStyles(createStyles);
  if (count <= 0) return null;
  return (
    <View style={styles.unreadBadge}>
      <ThemedText style={styles.badgeText}>
        {count > 99 ? "99+" : count}
      </ThemedText>
    </View>
  );
}

/**
 * Live badge counts for the dating bar — matches and received likes use the
 * first-page totals, unread conversations use the messaging unread endpoint.
 * Realtime match events refresh all three so the bar stays current.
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
 * Dating-specific navigation kept separate from the app's primary tab bar:
 * a screen-colored bar with a hairline separator, a top-edge pill indicator
 * on the active tab, and a raised circular Messages button in the center.
 */
export function DatingBottomNavigation({
  active = "home",
  onHome,
  onLikes,
  mode,
}: {
  active?: DatingSection;
  onHome?: () => void;
  onLikes?: () => void;
  /** Live discovery view mode; falls back to the persisted mode snapshot. */
  mode?: DiscoveryMode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const scheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const counts = useDatingBadgeCounts();
  const [storedMode, setStoredMode] = useState<DiscoveryMode>(
    discoveryModeSnapshot,
  );
  useEffect(() => {
    if (mode !== undefined) return;
    void loadDiscoveryMode().then(setStoredMode);
  }, [mode]);
  const discoverMode = mode ?? storedMode;
  const inactive = scheme === "dark" ? theme.categoryGeneral : theme.text;
  const inactiveFill = scheme === "dark" ? theme.borderDefault : AccentColors.mediaBlack;
  const separator =
    scheme === "dark" ? whiteAlpha(0.15) : blackAlpha(0.30);

  const glyph = (key: DatingSection, selected: boolean) => {
    const color = selected ? theme.primary : inactive;
    switch (key) {
      case "home":
        return discoverMode === "browse" ? (
          <Ionicons name="grid-outline" size={23} color={color} />
        ) : (
          <SwipeGlyph
            active={selected}
            activeColor={theme.primary}
            inactiveColor={inactive}
            inactiveFill={inactiveFill}
          />
        );
      case "matches":
        return (
          <MatchesGlyph
            active={selected}
            activeColor={theme.primary}
            inactiveColor={inactive}
            inactiveFill={inactiveFill}
          />
        );
      case "likes":
        return (
          <Ionicons
            name={selected ? "heart" : "heart-outline"}
            size={23}
            color={color}
          />
        );
      case "profile":
        return (
          <Ionicons
            name={selected ? "person" : "person-outline"}
            size={23}
            color={color}
          />
        );
      default:
        return null;
    }
  };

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
      key: "matches",
      label: "Matches",
      badge: counts.matches,
      onPress: () => router.replace("/(app)/matchmaking/matches" as never),
    },
    {
      key: "messages",
      label: "Messages",
      onPress: () => router.replace("/(app)/matchmaking/messages" as never),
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
      key: "profile",
      label: "Profile",
      onPress: () => router.replace("/(app)/matchmaking/profile" as never),
    },
  ];

  return (
    <View
      style={[
        styles.datingNav,
        {
          backgroundColor: theme.background,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
      accessibilityRole="tablist"
      accessibilityLabel="Dating navigation"
    >
      <View
        style={[styles.datingNavSeparator, { backgroundColor: separator }]}
      />
      <View style={styles.datingNavBar}>
        {items.map((item) => {
          const selected = active === item.key;
          if (item.key === "messages") {
            return (
              <View key={item.key} style={styles.datingNavCenterCell}>
                <Pressable
                  onPress={item.onPress}
                  accessibilityRole="tab"
                  accessibilityLabel="Dating messages"
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.datingNavCenterWrap,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View
                    style={[
                      styles.datingNavCenterOuter,
                      {
                        backgroundColor: theme.background,
                        borderColor: separator,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.datingNavCenterCircle,
                        {
                          backgroundColor: theme.primary,
                          shadowColor: theme.primary,
                        },
                      ]}
                    >
                      <Ionicons name="chatbubbles" size={22} color={StaticColors.white} />
                      <UnreadBadge count={counts.unread} />
                    </View>
                  </View>
                </Pressable>
              </View>
            );
          }
          return (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              accessibilityRole="tab"
              accessibilityLabel={`Dating ${item.label.toLowerCase()}`}
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.datingNavItem,
                pressed && { opacity: 0.75 },
              ]}
            >
              {selected ? (
                <View
                  style={[
                    styles.datingNavIndicator,
                    { backgroundColor: theme.primary },
                  ]}
                />
              ) : null}
              <View style={styles.datingNavIconWrap}>
                {glyph(item.key, selected)}
                <CountBadge count={item.badge ?? 0} />
              </View>
              <ThemedText
                style={[
                  styles.datingNavLabel,
                  {
                    color: selected ? theme.primary : inactive,
                    fontWeight: selected ? "700" : "500",
                  },
                ]}
              >
                {item.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Static placeholder cards shown while discovery loads. */
export function DiscoverySkeleton({ mode }: { mode: DiscoveryMode }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const placeholder = [
    styles.skeleton,
    { backgroundColor: theme.backgroundElement },
  ];
  if (mode === "swipe") {
    return (
      <View style={styles.skeletonDeck}>
        <View style={[...placeholder, styles.skeletonCard]} />
      </View>
    );
  }
  return (
    <View style={styles.skeletonGrid}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.skeletonGridRow}>
          {[0, 1].map((col) => (
            <View key={col} style={[...placeholder, styles.skeletonGridCard]} />
          ))}
        </View>
      ))}
    </View>
  );
}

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
        style={[styles.emptyIcon, { backgroundColor: theme.primarySurface }]}
      >
        <Ionicons name={icon} size={30} color={theme.primary} />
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
  photoPlaceholder: { alignItems: "center", justifyContent: "center" },
  datingNav: { overflow: "visible" },
  datingNavSeparator: { height: StyleSheet.hairlineWidth },
  datingNavBar: {
    height: 64,
    flexDirection: "row",
    paddingHorizontal: 4,
  },
  datingNavItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  datingNavIndicator: {
    position: "absolute",
    top: 0,
    left: "50%",
    marginLeft: -12,
    width: 24,
    height: 2.5,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  datingNavIconWrap: {
    height: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  datingNavLabel: { fontSize: 11, lineHeight: 14 },
  datingNavCenterCell: { width: 62, alignItems: "center" },
  datingNavCenterWrap: { marginTop: -18 },
  datingNavCenterOuter: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  datingNavCenterCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.55,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  countBadge: {
    position: "absolute",
    top: -7,
    right: -10,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: StaticColors.white, fontSize: 10, fontWeight: "800" },
  unreadBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.danger,
    borderWidth: 1.5,
    borderColor: StaticColors.white,
  },
  swipeGlyph: { width: 28, height: 24 },
  glyphCard: {
    position: "absolute",
    width: 16,
    height: 20,
    borderWidth: 1.6,
    borderRadius: 4,
  },
  swipeCardBack: { right: 2, top: 3, opacity: 0.7 },
  swipeCardFront: {
    left: 2,
    top: 1,
    transform: [{ rotate: "-12deg" }],
  },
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
  skeleton: { borderRadius: BorderRadius.lg },
  skeletonDeck: { flex: 1, padding: Spacing.four },
  skeletonCard: { flex: 1, borderRadius: BorderRadius.xl, opacity: 0.7 },
  skeletonGrid: {
    flex: 1,
    gap: Spacing.two,
    paddingHorizontal: Spacing.three * 0.3,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
  },
  skeletonGridRow: { flexDirection: "row", gap: Spacing.two },
  skeletonGridCard: {
    flex: 1,
    aspectRatio: 0.75,
    borderRadius: 20,
    opacity: 0.7,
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
