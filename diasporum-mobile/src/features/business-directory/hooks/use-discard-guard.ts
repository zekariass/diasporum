/**
 * Asks before leaving a form with unsaved edits (back button, swipe back,
 * hardware back). Pass `busy` while a save is in flight so the navigation
 * that follows a successful save is never intercepted.
 */
import { useEffect, useState } from "react";

import { usePreventRemove } from "expo-router";
import { appAlert } from "@/shared/components/alert-host";

export function useDiscardGuard(dirty: boolean, busy = false): void {
  // The blocked action is replayed from an effect, after the render that
  // switched the guard off has committed.
  const [leave, setLeave] = useState<{ run: () => void } | null>(null);

  usePreventRemove(dirty && !busy && !leave, ({ repeat }) => {
    appAlert("Discard changes?", "What you edited here hasn't been saved.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => setLeave({ run: repeat }) },
    ]);
  });

  useEffect(() => {
    leave?.run();
  }, [leave]);
}
