/**
 * Interface language for the whole app: loads the saved "App language"
 * choice before the first screen renders (so nothing flashes in English),
 * and lets Settings change it.
 *
 * `t()` reads a module-level language, so screens rendered before a change
 * keep their old strings until they render again. The root layout keys its
 * navigator on `language`: a change remounts the screens, which then render
 * in the new language, while Expo Router keeps the navigation state, so the
 * member stays where they were (on Settings).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import {
  applyLayoutDirection,
  resolveAppLanguage,
  setLanguage,
  useLanguage,
  type LanguagePreference,
} from "./index";
import { loadLanguagePreference, saveLanguagePreference } from "./language-preference";

export interface AppLanguageContextValue {
  /** What the member chose: "system" or a language code. */
  preference: LanguagePreference;
  /** The language the interface is in now. */
  language: string;
  setPreference: (preference: LanguagePreference) => void;
}

const AppLanguageContext = createContext<AppLanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<LanguagePreference | null>(null);
  const language = useLanguage();

  useEffect(() => {
    let active = true;
    void loadLanguagePreference().then((stored) => {
      if (!active) return;
      setLanguage(resolveAppLanguage(stored));
      setPreferenceState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  const setPreference = useCallback((next: LanguagePreference) => {
    setPreferenceState(next);
    setLanguage(resolveAppLanguage(next));
    // Takes effect at the next launch if the direction changes (none of the
    // current languages is right to left).
    applyLayoutDirection();
    void saveLanguagePreference(next);
  }, []);

  const value = useMemo<AppLanguageContextValue | null>(
    () => (preference === null ? null : { preference, language, setPreference }),
    [preference, language, setPreference],
  );

  // Held back until the saved choice is known; the splash screen covers it.
  if (value === null) return null;
  return <AppLanguageContext.Provider value={value}>{children}</AppLanguageContext.Provider>;
}

/** The App language setting. Without a provider: follows the device, read-only. */
export function useAppLanguage(): AppLanguageContextValue {
  const ctx = useContext(AppLanguageContext);
  const language = useLanguage();
  if (ctx) return ctx;
  return { preference: "system", language, setPreference: () => {} };
}
