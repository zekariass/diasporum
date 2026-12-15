import Link from "next/link";

export interface FilterField {
  name: string;
  label: string;
  value: string | undefined;
  options: { value: string; label: string }[];
  /** Label of the "no filter" option. */
  any: string;
}

const SELECT =
  "rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

/**
 * Filters as a plain GET form (no client JS): the page reads the values back from its search
 * params. `hidden` keeps parameters such as the active tab.
 */
export function FilterBar({
  action,
  fields,
  hidden,
  clearHref,
}: {
  action: string;
  fields: FilterField[];
  hidden?: Record<string, string>;
  clearHref: string;
}) {
  return (
    <form action={action} method="get" className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white p-4">
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {fields.map((f) => (
        <label key={f.name} className="block">
          <span className="text-xs font-medium text-ink-soft">{f.label}</span>
          <select name={f.name} defaultValue={f.value ?? ""} className={`${SELECT} mt-1 block max-w-56`}>
            <option value="">{f.any}</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        type="submit"
        className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
      >
        Filter
      </button>
      <Link href={clearHref} className="py-2 text-sm font-semibold text-ink-soft hover:underline">
        Clear
      </Link>
    </form>
  );
}
