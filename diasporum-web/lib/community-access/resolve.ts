/**
 * How a community module's switch resolves (mirrors `CommunityAccessPolicyService.rolloutEnabled`):
 * the community's own flag wins, then its destination country's, then the global one, and a
 * module with no flag anywhere is on. Flags can only switch off what a community offers anyway:
 * extended communities only ever offer feed, reels, matchmaking and community help.
 * Imports only erased types: unit-tested directly by Node's test runner.
 */
import type { AccessScope, ModuleFlag } from "./types.ts";

export type FlagSource = "community" | "country" | "global" | "default";

export interface ModuleState {
  moduleKey: string;
  /** Effective value at the scope. */
  enabled: boolean;
  /** Which level decided it. */
  source: FlagSource;
  /** The flag stored at exactly this scope, if any. */
  own: boolean | null;
}

/** Flags of each level above and at the scope; levels that don't apply are left empty. */
export interface ScopeFlags {
  community?: ModuleFlag[];
  country?: ModuleFlag[];
  global?: ModuleFlag[];
}

function lookup(flags: ModuleFlag[] | undefined, moduleKey: string): boolean | null {
  const flag = flags?.find((f) => f.moduleKey === moduleKey);
  return flag ? flag.enabled : null;
}

export function resolveModules(scope: AccessScope, modules: readonly string[], flags: ScopeFlags): ModuleState[] {
  return modules.map((moduleKey) => {
    const community = scope.kind === "community" ? lookup(flags.community, moduleKey) : null;
    const country = scope.kind === "global" ? null : lookup(flags.country, moduleKey);
    const global = lookup(flags.global, moduleKey);
    const own = scope.kind === "community" ? community : scope.kind === "country" ? country : global;
    if (community !== null) return { moduleKey, enabled: community, source: "community", own };
    if (country !== null) return { moduleKey, enabled: country, source: "country", own };
    if (global !== null) return { moduleKey, enabled: global, source: "global", own };
    return { moduleKey, enabled: true, source: "default", own };
  });
}

const SOURCE_TEXT: Record<FlagSource, string> = {
  community: "set for this community",
  country: "set for the country",
  global: "set globally",
  default: "default",
};

/** "On (set for the country)" or "Off (set globally)". */
export function stateText(state: Pick<ModuleState, "enabled" | "source">): string {
  return `${state.enabled ? "On" : "Off"} (${SOURCE_TEXT[state.source]})`;
}

/** What switching the module at this scope does, for the confirmation. */
export function switchImpact(scope: AccessScope, enabled: boolean, where: string): string {
  const narrower =
    scope.kind === "global"
      ? " Countries and communities with their own setting keep it."
      : scope.kind === "country"
        ? " Communities with their own setting keep it."
        : "";
  return enabled
    ? `Switch this module on in ${where}?${narrower} Extended communities still only offer feed, reels, matchmaking and community help.`
    : `Switch this module off in ${where}? Members there lose it straight away.${narrower}`;
}
