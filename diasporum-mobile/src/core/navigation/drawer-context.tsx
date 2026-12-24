/**
 * Navigation drawer state — coordinates the app drawers:
 *   left      → FeatureDrawer (global feature navigation, every feature)
 *   right     → the CURRENT FEATURE's registered drawer (filters, sorting,
 *               feature sub-navigation); a no-op where none is registered
 *   community → CommunityDrawer (community switching; reached from the
 *               FeatureDrawer footer and the feed header)
 *
 * Drawers open from header buttons only — no screen-edge swipes, which
 * belong to the system Back gesture.
 *
 * A single nullable `openDrawer` value enforces mutual exclusion — opening one
 * drawer closes any other. Mounted once inside (app)/_layout.
 *
 * Three contexts keep re-renders contained:
 *  - control  (openDrawer + open/close actions) — header buttons
 *  - registry (stable register/clear functions)  — feature registrations
 *  - node     (the registered right-drawer node)  — only RightDrawerHost
 * Re-registering a node on every feature-screen render therefore never
 * re-renders the screens themselves (no update loops).
 *
 * Outside the provider (unit tests rendering a single screen) every hook
 * degrades to no-ops instead of throwing.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";

export type DrawerSide = "left" | "right";
export type OpenDrawer = DrawerSide | "community";

interface NavigationDrawerContextValue {
  readonly openDrawer: OpenDrawer | null;
  openLeft(): void;
  /** Opens the current feature's drawer; no-op when none is registered. */
  openRight(): void;
  openCommunity(): void;
  close(): void;
}

export interface RightDrawerRegistry {
  /** Sets the right drawer on behalf of `owner` (last writer wins). */
  set(owner: symbol, node: React.ReactNode): void;
  /** Clears it — only if `owner` still holds the registration. */
  clear(owner: symbol): void;
}

const NOOP_CONTROL: NavigationDrawerContextValue = {
  openDrawer: null,
  openLeft: () => {},
  openRight: () => {},
  openCommunity: () => {},
  close: () => {},
};

const ControlContext = createContext<NavigationDrawerContextValue | null>(null);
const RegistryContext = createContext<RightDrawerRegistry | null>(null);
const NodeContext = createContext<React.ReactNode>(null);

export function NavigationDrawerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer | null>(null);
  const [registration, setRegistration] = useState<{
    owner: symbol;
    node: React.ReactNode;
  } | null>(null);
  // Read synchronously by openRight (gesture/button) without re-rendering.
  const ownerRef = useRef<symbol | null>(null);

  const openLeft = useCallback(() => setOpenDrawer("left"), []);
  const openRight = useCallback(() => {
    if (ownerRef.current) setOpenDrawer("right");
  }, []);
  const openCommunity = useCallback(() => setOpenDrawer("community"), []);
  const close = useCallback(() => setOpenDrawer(null), []);

  const registry = useMemo<RightDrawerRegistry>(
    () => ({
      set: (owner, node) => {
        ownerRef.current = owner;
        setRegistration({ owner, node });
      },
      clear: (owner) => {
        if (ownerRef.current !== owner) return;
        ownerRef.current = null;
        setRegistration(null);
        // A feature drawer must not stay open once its feature is left.
        setOpenDrawer((d) => (d === "right" ? null : d));
      },
    }),
    [],
  );

  const control = useMemo(
    () => ({ openDrawer, openLeft, openRight, openCommunity, close }),
    [openDrawer, openLeft, openRight, openCommunity, close],
  );

  return (
    <ControlContext.Provider value={control}>
      <RegistryContext.Provider value={registry}>
        <NodeContext.Provider value={registration?.node ?? null}>
          {children}
        </NodeContext.Provider>
      </RegistryContext.Provider>
    </ControlContext.Provider>
  );
}

export function useNavigationDrawers(): NavigationDrawerContextValue {
  return useContext(ControlContext) ?? NOOP_CONTROL;
}

/** Low-level registry (null outside the provider). */
export function useRightDrawerRegistry(): RightDrawerRegistry | null {
  return useContext(RegistryContext);
}

/** The registered right-drawer node — read by RightDrawerHost only. */
export function useRegisteredRightDrawer(): React.ReactNode {
  return useContext(NodeContext);
}
