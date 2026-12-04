"use client";

import { useActionState, useState } from "react";
import { resolveReport, type ActionState } from "@/app/admin-console/(dashboard)/moderation/actions";
import { MUTE_DAYS_MAX, REASON_MAX, type ModerationAction } from "@/lib/moderation/types";

const LABELS: Record<ModerationAction, string> = {
  DISMISS: "Dismiss report",
  REMOVE_CONTENT: "Remove content",
  MUTE: "Mute author from posting",
  BAN: "Ban author",
};

/** Decision form for one open report. Only actions the report supports are offered. */
export function ReportActions({ reportId, removable, hasAuthor }: { reportId: string; removable: boolean; hasAuthor: boolean }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(resolveReport, {});
  const [action, setAction] = useState<ModerationAction>("DISMISS");
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("7");
  const options = (Object.keys(LABELS) as ModerationAction[]).filter(
    (a) => a === "DISMISS" || (a === "REMOVE_CONTENT" ? removable : hasAuthor),
  );
  const field =
    "rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (action !== "DISMISS" && !window.confirm(`${LABELS[action]}? The decision is recorded.`)) e.preventDefault();
      }}
      className="space-y-3"
    >
      <input type="hidden" name="reportId" value={reportId} />
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm">
          <span className="sr-only">Action</span>
          <select name="action" value={action} onChange={(e) => setAction(e.target.value as ModerationAction)} className={field}>
            {options.map((a) => (
              <option key={a} value={a}>
                {LABELS[a]}
              </option>
            ))}
          </select>
        </label>
        {(action === "MUTE" || action === "BAN") && (
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Days
            <input
              name="days"
              type="number"
              min={1}
              max={MUTE_DAYS_MAX}
              required={action === "MUTE"}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className={`${field} w-24`}
            />
            {action === "BAN" && <span className="text-xs text-muted">empty = permanent</span>}
          </label>
        )}
      </div>
      <label className="block">
        <span className="sr-only">Reason</span>
        <textarea
          name="reason"
          rows={2}
          required
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={action === "REMOVE_CONTENT" ? "Reason — the author sees this" : "Reason for the record"}
          className={`${field} block w-full resize-y`}
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium text-rose-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending || !reason.trim()}
        className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Working…" : LABELS[action]}
      </button>
    </form>
  );
}
