"use client";

import { useState, useTransition } from "react";
import type { ActionState } from "./action-form";

/** Runs one change at a time; what was typed stays when it doesn't work. */
export function useChange() {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (change: () => Promise<ActionState>, done?: () => void) => {
    setError(null);
    start(async () => {
      const result = await change();
      start(() => {
        if (result.error) setError(result.error);
        else done?.();
      });
    });
  };
  return { error, busy, run };
}
