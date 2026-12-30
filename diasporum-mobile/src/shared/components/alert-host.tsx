/**
 * appAlert — drop-in replacement for `Alert.alert` that renders the themed
 * AppAlert card instead of the platform dialog.
 *
 *   appAlert("Couldn't save", "Please try again.");
 *   appAlert("Delete post?", undefined, [
 *     { text: "Cancel", style: "cancel" },
 *     { text: "Delete", style: "destructive", onPress: remove },
 *   ]);
 *
 * Same arguments as `Alert.alert`, but unlike the Android dialog there is no
 * three-button limit: every button is shown, stacked, with Cancel last.
 * `<AlertHost />` is mounted once at the root; alerts raised while one is up
 * queue behind it. With no host mounted (isolated component tests) it falls
 * back to the native `Alert.alert`, so existing `Alert` spies keep working.
 */
import React, { useEffect, useState } from "react";
import { Alert, type AlertButton, type AlertOptions } from "react-native";

import {
  AppAlert,
  type AppAlertAction,
  type AppAlertTone,
} from "./app-alert";
import { t } from "@/core/i18n";

interface AlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons?: AlertButton[];
  options?: AlertOptions;
}

let present: ((request: AlertRequest) => void) | null = null;
let seq = 0;

export function appAlert(
  ...args: [
    title: string,
    message?: string,
    buttons?: AlertButton[],
    options?: AlertOptions,
  ]
): void {
  if (!present) {
    // Forward exactly what was passed, so `Alert.alert` spies see the same call.
    // eslint-disable-next-line no-restricted-syntax -- the one sanctioned fallback
    Alert.alert(...args);
    return;
  }
  const [title, message, buttons, options] = args;
  seq += 1;
  present({ id: seq, title, message, buttons, options });
}

const ERROR_TITLE =
  /^(could\s?n[o’']?t|can[’']?t|cannot|unable|failed|error|something went wrong|not (available|allowed)|invalid)/i;
const SUCCESS_TITLE =
  /(submitted|saved|sent|done|success|thank|copied|updated|created|published|confirmed|added|restored)\b/i;

/** Picks the card's tone icon from what the alert says. */
export function toneFor(title: string, buttons: AlertButton[]): AppAlertTone {
  if (ERROR_TITLE.test(title.trim())) return "error";
  if (buttons.some((b) => b.style === "destructive")) return "warning";
  if (SUCCESS_TITLE.test(title)) return "success";
  return "info";
}

/**
 * Native buttons → AppAlert actions. A lone confirming button is filled;
 * several choices stay quiet so none looks like the default; Cancel goes last.
 */
export function actionsFor(buttons: AlertButton[]): AppAlertAction[] {
  const list = buttons.length > 0 ? buttons : [{ text: t("common.ok") }];
  const choices = list.filter((b) => b.style !== "cancel");
  const plain = choices.filter((b) => b.style !== "destructive");
  const toAction = (b: AlertButton): AppAlertAction => ({
    label: b.text ?? t("common.ok"),
    onPress: b.onPress ? () => b.onPress?.() : undefined,
    style:
      b.style === "cancel"
        ? "cancel"
        : b.style === "destructive"
          ? "destructive"
          : plain.length === 1 || b.isPreferred
            ? "primary"
            : "default",
  });
  return [
    ...choices.map(toAction),
    ...list.filter((b) => b.style === "cancel").map(toAction),
  ];
}

export function AlertHost() {
  const [queue, setQueue] = useState<AlertRequest[]>([]);

  useEffect(() => {
    present = (request) => setQueue((q) => [...q, request]);
    return () => {
      present = null;
    };
  }, []);

  const current = queue[0];
  const next = () => setQueue((q) => q.slice(1));

  if (!current) return null;

  const buttons = current.buttons ?? [];
  const cancel = buttons.find((b) => b.style === "cancel");
  // Tapping outside means "no": only when the alert offers a way out —
  // a Cancel button, or a plain notice with nothing to decide.
  const dismissable = cancel != null || buttons.length <= 1;

  return (
    // One Modal stays up while queued alerts swap in — presenting a new
    // Modal while the previous one animates out fails on iOS.
    <AppAlert
      visible
      title={current.title}
      message={current.message}
      tone={toneFor(current.title, buttons)}
      actions={actionsFor(buttons)}
      onDismiss={next}
      onBackdropPress={() => {
        if (!dismissable) return;
        next();
        if (cancel) cancel.onPress?.();
        else if (buttons.length === 1 && buttons[0].style !== "destructive") {
          // A one-button notice: dismissing is acknowledging it.
          buttons[0].onPress?.();
        }
        current.options?.onDismiss?.();
      }}
    />
  );
}
