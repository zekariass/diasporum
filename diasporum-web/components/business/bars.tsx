/** Ranked amounts as horizontal bars; each bar carries its name and value, so no axis is needed. */
export function Bars({ rows }: { rows: { key: string; label: string; text: string; value: number }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-3.5">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-3 text-sm leading-[18px]">
            <span className="min-w-0 truncate text-ink">{r.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">{r.text}</span>
          </div>
          <div aria-hidden="true" className="h-2.5">
            <div className="h-2.5 rounded-r bg-brand-600" style={{ width: `${((Math.max(r.value, 0) / top) * 100).toFixed(1)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
