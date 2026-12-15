import type { FinanceState } from "@/lib/shop-finance/state";

/** Shared look for the finance forms (client-safe: no hooks, no server imports). */
export const FIELD =
  "rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

export const BTN_PRIMARY =
  "rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_DANGER =
  "rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_GHOST =
  "rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink-soft transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

/** Inline result of a finance form action. */
export function FormMessage({ state }: { state: FinanceState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm font-medium text-rose-700">
        {state.error}
      </p>
    );
  }
  if (state.done) {
    return (
      <p role="status" className="text-sm font-medium text-emerald-700">
        {state.done}
      </p>
    );
  }
  return null;
}
