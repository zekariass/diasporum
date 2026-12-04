/**
 * Toast — short, non-blocking confirmation above the tab bar, with an
 * optional action ("Posted · View"). Announced to screen readers.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §20.
 *
 * Usage: wrap the app group in <ToastProvider>, then
 *   const toast = useToast(); toast.show("Link copied");
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  FadeInDown,
  FadeOutDown,
  useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { TextStyles } from "@/shared/theme/text-styles";
import { StaticColors } from '@/constants/theme';

interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  /** ms; default 4000 */
  duration?: number;
}

interface ToastState extends ToastOptions {
  id: number;
  message: string;
}

interface ToastApi {
  show: (message: string, options?: ToastOptions) => void;
  hide: () => void;
}

const NOOP: ToastApi = { show: () => {}, hide: () => {} };
const ToastContext = createContext<ToastApi>(NOOP);

/** Toast API; a no-op outside the provider (e.g. isolated component tests). */
export function useToast(): ToastApi {
  return useContext(ToastContext);
}

/** Distance from the bottom edge: clears the tab bar on tab screens. */
const BOTTOM_OFFSET = 64;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setToast(null);
  }, []);

  const show = useCallback(
    (message: string, options: ToastOptions = {}) => {
      if (timer.current) clearTimeout(timer.current);
      seq.current += 1;
      setToast({ id: seq.current, message, ...options });
      AccessibilityInfo.announceForAccessibility?.(message);
      timer.current = setTimeout(hide, options.duration ?? 4000);
    },
    [hide],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const api = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast ? <ToastView key={toast.id} toast={toast} onHide={hide} /> : null}
    </ToastContext.Provider>
  );
}

function ToastView({ toast, onHide }: { toast: ToastState; onHide: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { bottom: insets.bottom + BOTTOM_OFFSET }]}
    >
      <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.duration(220)}
        exiting={reduceMotion ? undefined : FadeOutDown.duration(160)}
        style={[
          styles.toast,
          {
            backgroundColor: theme.elevated,
            borderColor: theme.border,
          },
        ]}
        accessibilityLiveRegion="polite"
        testID="toast"
      >
        <ThemedText style={[TextStyles.body, styles.message]} numberOfLines={2}>
          {toast.message}
        </ThemedText>
        {toast.actionLabel && toast.onAction ? (
          <Pressable
            onPress={() => {
              onHide();
              toast.onAction?.();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={toast.actionLabel}
          >
            <ThemedText style={[TextStyles.button, { color: theme.primary }]}>
              {toast.actionLabel}
            </ThemedText>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
  },
  toast: {
    width: "100%",
    maxWidth: 560,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  message: { flex: 1 },
});
