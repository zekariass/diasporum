/**
 * Per-FEATURE right drawers.
 *
 * A feature's route group renders <FeatureRightDrawerScope> in its _layout.
 * The scope owns the feature's single global right-drawer registration: it
 * forwards its drawer to the app-level registry while the feature (any of its
 * screens) is focused, and clears it when the user leaves the feature (blur)
 * or the feature is unmounted — so a drawer can never leak into the next
 * feature. Sub-screens (detail, checkout, edit…) inherit it because the
 * layout stays focused while they are pushed on its stack.
 *
 * Content comes from:
 *  - `fallback` on the scope — static content (feature menus), always there;
 *  - `useFeatureRightDrawer(node)` from a screen inside the scope — dynamic
 *    content bound to that screen's state (filters/sorting); it overrides the
 *    fallback while that screen is mounted (it stays mounted under pushed
 *    sub-screens).
 *
 * Without a scope (single-screen feature or a unit test) the hook registers
 * globally for the lifetime of the calling component.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useIsFocused } from "expo-router";

import { useRightDrawerRegistry } from "./drawer-context";

interface ScopeValue {
  set(owner: symbol, node: React.ReactNode): void;
  clear(owner: symbol): void;
}

const ScopeContext = createContext<ScopeValue | null>(null);

/**
 * Registers `node` as the current feature's right drawer (null = none from
 * this caller). Re-registers whenever `node` changes; clears on unmount.
 */
export function useFeatureRightDrawer(node: React.ReactNode | null): void {
  const scope = useContext(ScopeContext);
  const registry = useRightDrawerRegistry();
  const [owner] = useState(() => Symbol("feature-right-drawer"));
  const target = scope ?? registry;

  useEffect(() => {
    if (!target) return;
    if (node == null) {
      target.clear(owner);
      return;
    }
    target.set(owner, node);
  }, [target, owner, node]);

  useEffect(() => {
    if (!target) return;
    return () => target.clear(owner);
  }, [target, owner]);
}

export function FeatureRightDrawerScope({
  fallback = null,
  children,
}: {
  /** Static drawer content used when no screen supplies its own. */
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const registry = useRightDrawerRegistry();
  const focused = useIsFocused();
  const [owner] = useState(() => Symbol("feature-scope"));
  const [screen, setScreen] = useState<{ owner: symbol; node: React.ReactNode } | null>(null);

  const scope = useMemo<ScopeValue>(
    () => ({
      set: (by, node) => setScreen({ owner: by, node }),
      clear: (by) => setScreen((cur) => (cur?.owner === by ? null : cur)),
    }),
    [],
  );

  const effective = screen?.node ?? fallback;

  useEffect(() => {
    if (!registry) return;
    if (focused && effective != null) registry.set(owner, effective);
    else registry.clear(owner);
  }, [registry, owner, focused, effective]);

  useEffect(() => {
    if (!registry) return;
    return () => registry.clear(owner);
  }, [registry, owner]);

  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}
